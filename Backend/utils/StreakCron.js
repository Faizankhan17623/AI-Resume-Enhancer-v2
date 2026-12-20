const { scheduleJob } = require('./scheduler')
const logger = require('./logger')
const User = require('../Models/User')
const Review = require('../Models/Review')
const Resume = require('../Models/Resume')
const MockInterview = require('../Models/MockInterview')
const mailSender = require('./Nodemailer')
const { notify } = require('./NotificationLog')
const { escapeHtml } = require('./escapeHtml')

// day-window helper sir — returns [startOfDay, endOfDay] N days ago, in UTC, so the query
// catches exactly "N days ago" regardless of what time the cron actually runs
const dayWindow = (daysAgo) => {
    const start = new Date()
    start.setUTCHours(0, 0, 0, 0)
    start.setUTCDate(start.getUTCDate() - daysAgo)
    const end = new Date(start)
    end.setUTCDate(end.getUTCDate() + 1)
    return { start, end }
}

// name/label/topIssue are user-controlled (firstName, resume nickname, formatting-check text)
// sir, per 2026-12-13 audit — escaped here the same way Templates/ReferralSuccess.js already
// does, since these builders live in utils/ and were missed by that earlier sweep

const streakBreakEmailHtml = (name, streak) => `
    <div style="font-family: sans-serif;">
        <h2>Don't lose your ${streak}-day streak, ${escapeHtml(name)}!</h2>
        <p>You haven't used AI Resume Enhancer today. Do one quick review to keep your streak alive.</p>
    </div>
`

const winBackEmailHtml = (name) => `
    <div style="font-family: sans-serif;">
        <h2>We miss you, ${escapeHtml(name)}!</h2>
        <p>It's been a couple weeks since your last resume review. Come back and see how your score has room to grow.</p>
    </div>
`

const digestEmailHtml = (name, { count, bestScore, latestScore, improvement }) => `
    <div style="font-family: sans-serif;">
        <h2>Your week on AI Resume Enhancer, ${escapeHtml(name)}</h2>
        <p>Here's how your resume did this week:</p>
        <ul>
            <li><strong>${count}</strong> review${count === 1 ? '' : 's'} run</li>
            <li>Best score: <strong>${bestScore}</strong>/100</li>
            <li>Latest score: <strong>${latestScore}</strong>/100</li>
            <li>Change since your first review this week: <strong>${improvement >= 0 ? '+' : ''}${improvement}</strong></li>
        </ul>
        <p>Keep iterating — every review gets you closer to an interview.</p>
    </div>
`

const interviewPrepEmailHtml = (name, streak) => `
    <div style="font-family: sans-serif;">
        <h2>Keep your interview skills sharp, ${escapeHtml(name)}</h2>
        <p>You're on a ${streak}-day streak — nice work. It's been a week since your last mock interview session, though. A quick practice round keeps your answers ready for the real thing.</p>
    </div>
`

const healthCheckEmailHtml = (name, { label, score, topIssue }) => `
    <div style="font-family: sans-serif;">
        <h2>Monthly resume health check, ${escapeHtml(name)}</h2>
        <p>Here's how <strong>${escapeHtml(label)}</strong> is doing on ATS formatting:</p>
        <p style="font-size:28px;font-weight:bold;margin:12px 0;">${score}/100</p>
        ${topIssue
            ? `<p><strong>Top thing to fix:</strong> ${escapeHtml(topIssue)}</p>`
            : `<p>No formatting issues detected — nice work.</p>`
        }
        <p>Log in any time to re-scan or run a fresh ATS review against a new job description.</p>
    </div>
`

// weekly summary of review activity sir — only to users who actually ran a review in the last 7 days,
// a quiet user gets nothing here (that's what the win-back nudge below is for)
const sendWeeklyDigest = async () => {
    const since = new Date()
    since.setUTCDate(since.getUTCDate() - 7)

    const reviews = await Review.find({ createdAt: { $gte: since } })
        .select('user atsScore createdAt')
        .sort({ createdAt: 1 })

    if (!reviews.length) return

    // group by user sir — oldest to newest so first/last land correctly
    const byUser = new Map()
    for (const r of reviews) {
        const key = String(r.user)
        if (!byUser.has(key)) byUser.set(key, [])
        byUser.get(key).push(r.atsScore)
    }

    const users = await User.find({ _id: { $in: [...byUser.keys()] }, notifyDigest: true }).select('email firstName')

    for (const user of users) {
        const scores = byUser.get(String(user._id)) || []
        if (!scores.length) continue
        const stats = {
            count: scores.length,
            bestScore: Math.max(...scores),
            latestScore: scores[scores.length - 1],
            improvement: scores[scores.length - 1] - scores[0],
        }
        mailSender(user.email, 'Your weekly resume review digest', digestEmailHtml(user.firstName, stats))
            .catch((err) => logger.error('weekly digest email failed', { err: err }))
        notify({
            user: user._id,
            type: 'digest',
            title: 'Your weekly resume review digest',
            message: `${stats.count} review${stats.count === 1 ? '' : 's'} this week, latest score ${stats.latestScore}/100.`,
            link: '/Dashboard/History',
        })
    }
}

// "streak about to break" nudge sir — day 6 of activity, day 7 would break it if they skip today
const sendStreakBreakNudges = async () => {
    const { start, end } = dayWindow(6)
    const users = await User.find({
        lastActivityDate: { $gte: start, $lt: end },
        currentStreak: { $gte: 6 },
        notifyStreak: true,
    }).select('email firstName currentStreak')

    for (const user of users) {
        mailSender(user.email, 'Your streak is about to end', streakBreakEmailHtml(user.firstName, user.currentStreak))
            .catch((err) => logger.error('streak-break email failed', { err: err }))
        notify({
            user: user._id,
            type: 'streak-break',
            title: `Don't lose your ${user.currentStreak}-day streak!`,
            message: 'You haven\'t used AI Resume Enhancer today. Do one quick review to keep it alive.',
            link: '/Dashboard/New-Review',
        })
    }
}

// win-back nudge sir — no activity in 14 days
const sendWinBackNudges = async () => {
    const { start, end } = dayWindow(14)
    const users = await User.find({
        lastActivityDate: { $gte: start, $lt: end },
        notifyWinBack: true,
    }).select('email firstName')

    for (const user of users) {
        mailSender(user.email, 'We miss you at AI Resume Enhancer', winBackEmailHtml(user.firstName))
            .catch((err) => logger.error('win-back email failed', { err: err }))
        notify({
            user: user._id,
            type: 'win-back',
            title: 'We miss you!',
            message: 'It\'s been a couple weeks since your last resume review. Come back and see how your score has room to grow.',
            link: '/Dashboard/New-Review',
        })
    }
}

// monthly resume health check sir — re-surfaces the STORED formattingCheck (from Resume.js,
// computed once at upload time) for each user's default resume. Deliberately no fresh AI call
// and no JD needed here: it's a free, deterministic nudge, not a full re-review.
const sendMonthlyHealthCheck = async () => {
    const defaults = await Resume.find({ isDefault: true, 'formattingCheck.score': { $ne: null } })
        .select('user label originalFilename formattingCheck')

    if (!defaults.length) return

    const users = await User.find({
        _id: { $in: defaults.map((r) => r.user) },
        notifyHealthCheck: true,
    }).select('email firstName')
    const usersById = new Map(users.map((u) => [String(u._id), u]))

    for (const resume of defaults) {
        const user = usersById.get(String(resume.user))
        if (!user) continue

        const topIssue = resume.formattingCheck.issues?.[0]?.message || null
        mailSender(
            user.email,
            'Your monthly resume health check',
            healthCheckEmailHtml(user.firstName, {
                label: resume.label || resume.originalFilename || 'your resume',
                score: resume.formattingCheck.score,
                topIssue,
            })
        ).catch((err) => logger.error('health-check email failed', { err: err }))
        notify({
            user: user._id,
            type: 'health-check',
            title: 'Your monthly resume health check',
            message: `${resume.label || resume.originalFilename || 'Your resume'} scored ${resume.formattingCheck.score}/100 on ATS formatting.`,
            link: '/Dashboard/Resumes',
        })
    }
}

// weekly interview-practice nudge sir — ProMax only (MockInterview.js is gated to that plan, see
// its own comment), and only for users with an ACTIVE streak: this reinforces the daily habit a
// streak already represents rather than being a generic "come try this feature" ad to someone who
// isn't engaged right now (that's what sendWinBackNudges above is already for). currentStreak >= 3
// avoids nudging someone on day 1-2 of a streak who's likely still exploring other features first.
const sendInterviewPrepNudges = async () => {
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)

    const recentPractice = await MockInterview.distinct('user', { createdAt: { $gte: sevenDaysAgo } })
    const recentPracticeSet = new Set(recentPractice.map(String))

    const candidates = await User.find({
        SubType: 'ProMax',
        Subscription: true,
        currentStreak: { $gte: 3 },
        notifyInterviewPrep: true,
    }).select('email firstName currentStreak')

    for (const user of candidates) {
        if (recentPracticeSet.has(String(user._id))) continue

        mailSender(user.email, 'Time for a quick interview practice round', interviewPrepEmailHtml(user.firstName, user.currentStreak))
            .catch((err) => logger.error('interview-prep email failed', { err: err }))
        notify({
            user: user._id,
            type: 'interview-prep',
            title: 'Time for a quick interview practice round',
            message: `You're on a ${user.currentStreak}-day streak — keep it up with a mock interview session.`,
            link: '/Dashboard/Mock-Interview',
        })
    }
}

// registered once from index.js sir. Every job goes through scheduleJob, which takes a
// cluster-wide lease first — these all send real email, so running once per instance meant
// users received duplicate nudges on any multi-instance deploy.
// Leases are generous (10 min) because each job loops over users sending mail.
const startStreakCron = () => {
    // daily 09:00 UTC
    scheduleJob({
        name: 'streak-nudges',
        schedule: '0 9 * * *',
        leaseMs: 10 * 60 * 1000,
        task: async () => {
            await sendStreakBreakNudges()
            await sendWinBackNudges()
        },
    })

    // weekly digest sir — Monday 08:00 UTC, so it never competes with the daily nudges above
    scheduleJob({
        name: 'weekly-digest',
        schedule: '0 8 * * 1',
        leaseMs: 10 * 60 * 1000,
        task: sendWeeklyDigest,
    })

    // monthly health check sir — 1st of the month, 08:00 UTC
    scheduleJob({
        name: 'monthly-health-check',
        schedule: '0 8 1 * *',
        leaseMs: 10 * 60 * 1000,
        task: sendMonthlyHealthCheck,
    })

    // weekly interview-prep nudge sir — Wednesday 08:00 UTC, spaced away from the Monday digest
    scheduleJob({
        name: 'interview-prep-nudges',
        schedule: '0 8 * * 3',
        leaseMs: 10 * 60 * 1000,
        task: sendInterviewPrepNudges,
    })
}

// task functions are exported too sir, so a one-shot runner (scripts/runJob.js, used by the
// GitHub Actions schedule) can invoke a single job without starting the whole cron process
module.exports = {
    startStreakCron,
    sendWeeklyDigest,
    sendStreakBreakNudges,
    sendWinBackNudges,
    sendMonthlyHealthCheck,
    sendInterviewPrepNudges,
    // exported for controllers/Admin.js's bulkSendWinBackEmail sir — the manual on-demand
    // trigger of this exact same content for an admin-picked subset, rather than duplicating
    // the HTML string in a second file
    winBackEmailHtml,
    // exported for testing the 2026-12-13 escaping fix sir — these 4 were previously private
    streakBreakEmailHtml,
    digestEmailHtml,
    interviewPrepEmailHtml,
    healthCheckEmailHtml,
}
