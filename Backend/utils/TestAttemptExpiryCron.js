// Abandoned proctored-test attempt expiry sir.
//
// startAttempt (controllers/Test.js) sets endsAt = startedAt + test.timeLimitMinutes the moment a
// candidate starts, and the server treats that as the real deadline — but ONLY when the candidate
// actually calls submitAnswers or logViolation afterwards. A candidate who just closes the tab or
// loses connection mid-test, without tripping enough violations to auto-end it, leaves the attempt
// sitting at 'in-progress' forever, and the linked JobApplication stuck at 'invited_to_test' /
// mid-test with no way forward — nothing was sweeping this state. Same "make the stored state
// agree with the effective state" idea as JobExpiryCron.js/TestInviteExpiryCron.js.
//
// Idempotent by construction sir: the query only matches 'in-progress' attempts with a past
// endsAt, and the update sets exactly status:'terminated_timeout', so a second run matches
// nothing. Mirrors submitAnswers's own late-submit branch — same terminal status, same
// JobApplication sync (status:{$nin:['rejected','hired']} -> 'completed_test') — except there are
// no answers to grade, so score stays null exactly like a candidate who submitted nothing.

const TestAttempt = require('../Models/TestAttempt')
const JobApplication = require('../Models/JobApplication')
const { scheduleJob } = require('./scheduler')
const logger = require('./logger')

/**
 * Terminates every in-progress test attempt whose server-side deadline has passed, and syncs
 * the linked job application the same way a normal (on-time) submission does.
 * Exported separately from the schedule so it can be tested and run on demand.
 *
 * @returns {Promise<number>} how many attempts were expired
 */
const expireStaleTestAttempts = async () => {
    const now = new Date()

    const stale = await TestAttempt.find(
        { status: 'in-progress', endsAt: { $lt: now } },
        { _id: 1, test: 1, candidate: 1 }
    )
    if (stale.length === 0) return 0

    const attemptIds = stale.map((a) => a._id)

    await TestAttempt.updateMany(
        { _id: { $in: attemptIds }, status: 'in-progress' },
        { $set: { status: 'terminated_timeout', submittedAt: now } }
    )

    await Promise.all(
        stale.map((a) =>
            JobApplication.updateOne(
                { candidate: a.candidate, testAttempt: a._id, status: { $nin: ['rejected', 'hired'] } },
                { status: 'completed_test' }
            )
        )
    )

    logger.info('expired abandoned test attempts', { expired: stale.length })
    return stale.length
}

// hourly sir — same cadence as JobExpiryCron/TestInviteExpiryCron, an abandoned attempt isn't
// something anyone is watching to the minute
const startTestAttemptExpiryCron = () => {
    scheduleJob({
        name: 'test-attempt-expiry',
        schedule: '0 * * * *',
        leaseMs: 5 * 60 * 1000,
        task: expireStaleTestAttempts,
    })
}

module.exports = { expireStaleTestAttempts, startTestAttemptExpiryCron }
