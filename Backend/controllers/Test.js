const mongoose = require('mongoose')
const crypto = require('crypto')
const cloudinary = require('cloudinary').v2

const Test = require('../Models/Test')
const TestAttempt = require('../Models/TestAttempt')
const Job = require('../Models/Job')
const JobApplication = require('../Models/JobApplication')
const logger = require('../utils/logger')

const MAX_SNAPSHOT_BYTES = 2 * 1024 * 1024 // 2MB sir — a webcam frame, not a photo upload
const ALLOWED_SNAPSHOT_MIMES = ['image/jpeg', 'image/png', 'image/webp']

// ---------------------------------------------------------------------------
// recruiter-side sir
// ---------------------------------------------------------------------------

// POST /tests — create a draft test sir, attached to one of the recruiter's OWN jobs, questions
// can be added/edited until published. A job can only ever have one test (see the duplicate
// check below), matching the plan's "test lives inside a job" shape.
exports.createTest = async (req, res) => {
    try {
        const recruiterId = req?.User.id
        const { job: jobId, title, description, questions, totalMarks, timeLimitMinutes, maxViolations } = req.body

        const job = await Job.findOne({ _id: jobId, recruiter: recruiterId })
        if (!job) {
            return res.status(404).json({ success: false, message: 'Job not found' })
        }

        if (job.test) {
            return res.status(400).json({
                success: false,
                message: 'This job already has a test attached',
            })
        }

        const test = await Test.create({
            recruiter: recruiterId,
            job: jobId,
            title,
            description,
            questions,
            totalMarks,
            timeLimitMinutes,
            ...(maxViolations !== undefined ? { maxViolations } : {}),
        })

        job.test = test._id
        await job.save()

        return res.status(201).json({
            success: true,
            message: 'Test created',
            test,
        })
    } catch (error) {
        (req.log || logger).error('create test failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while creating the test',
        })
    }
}

// GET /tests — recruiter's own tests sir
exports.listMyTests = async (req, res) => {
    try {
        const recruiterId = req?.User.id

        const tests = await Test.find({ recruiter: recruiterId })
            .select('title status timeLimitMinutes maxViolations inviteCode createdAt updatedAt')
            .sort({ updatedAt: -1 })

        return res.status(200).json({
            success: true,
            tests,
        })
    } catch (error) {
        (req.log || logger).error('list tests failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while getting your tests',
        })
    }
}

// GET /tests/:testId sir — full definition, including correctAnswer (recruiter only ever sees their own)
exports.getTest = async (req, res) => {
    try {
        const recruiterId = req?.User.id
        const { testId } = req.params

        if (!mongoose.isValidObjectId(testId)) {
            return res.status(400).json({ success: false, message: 'Invalid test id' })
        }

        const test = await Test.findOne({ _id: testId, recruiter: recruiterId })
        if (!test) {
            return res.status(404).json({ success: false, message: 'Test not found' })
        }

        return res.status(200).json({ success: true, test })
    } catch (error) {
        (req.log || logger).error('get test failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while getting the test',
        })
    }
}

// PATCH /tests/:testId sir — only while still a draft, matches how MockInterview/BuiltResume
// lock down editing once a flow is "live" elsewhere
exports.updateTest = async (req, res) => {
    try {
        const recruiterId = req?.User.id
        const { testId } = req.params

        if (!mongoose.isValidObjectId(testId)) {
            return res.status(400).json({ success: false, message: 'Invalid test id' })
        }

        const test = await Test.findOne({ _id: testId, recruiter: recruiterId })
        if (!test) {
            return res.status(404).json({ success: false, message: 'Test not found' })
        }

        if (test.status !== 'draft') {
            return res.status(400).json({
                success: false,
                message: 'Only a draft test can be edited — close it and create a new one instead',
            })
        }

        const { title, description, questions, totalMarks, timeLimitMinutes, maxViolations } = req.body
        if (title !== undefined) test.title = title
        if (description !== undefined) test.description = description
        if (questions !== undefined) test.questions = questions
        if (totalMarks !== undefined) test.totalMarks = totalMarks
        if (timeLimitMinutes !== undefined) test.timeLimitMinutes = timeLimitMinutes
        if (maxViolations !== undefined) test.maxViolations = maxViolations

        // the schema-level refine (Validation/schemas.js) only catches a mismatch when BOTH
        // questions and totalMarks are present in the SAME patch — a patch that only touches
        // one of them can't be checked there. Re-verify against the document's final state
        // here as the real, unconditional gate, same as publishTest's own check below.
        const marksSum = test.questions.reduce((sum, q) => sum + q.marks, 0)
        if (marksSum !== test.totalMarks) {
            return res.status(400).json({
                success: false,
                message: `Question marks must add up to exactly the total marks (currently ${marksSum} of ${test.totalMarks})`,
            })
        }

        await test.save()

        return res.status(200).json({ success: true, message: 'Test updated', test })
    } catch (error) {
        (req.log || logger).error('update test failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while updating the test',
        })
    }
}

// POST /tests/:testId/publish sir — mints the invite code, candidates can only start an
// attempt once a test is published
exports.publishTest = async (req, res) => {
    try {
        const recruiterId = req?.User.id
        const { testId } = req.params

        if (!mongoose.isValidObjectId(testId)) {
            return res.status(400).json({ success: false, message: 'Invalid test id' })
        }

        const test = await Test.findOne({ _id: testId, recruiter: recruiterId })
        if (!test) {
            return res.status(404).json({ success: false, message: 'Test not found' })
        }

        if (!test.questions.length) {
            return res.status(400).json({
                success: false,
                message: 'Add at least one question before publishing',
            })
        }

        // the hard gate sir — question marks must sum to EXACTLY totalMarks. The schema-level
        // refine (Validation/schemas.js) only catches this on a create/update call that
        // happens to carry both fields together; this is the one check that's never skippable.
        const marksSum = test.questions.reduce((sum, q) => sum + q.marks, 0)
        if (marksSum !== test.totalMarks) {
            return res.status(400).json({
                success: false,
                message: `Question marks add up to ${marksSum}, but the test is set to ${test.totalMarks} total marks — fix the question marks or the total before publishing`,
            })
        }

        let publishedTest = test
        if (test.status === 'draft') {
            // atomic status-still-draft guard sir, per 2026-11-27 audit — same race Job.js's
            // publishJob was already fixed for. The plain read-then-save this replaced let two
            // concurrent publish requests (double-click, or a retry after a slow response) both
            // read status:'draft', both generate a DIFFERENT inviteCode, and both .save() —
            // whichever write landed last silently won, so the recruiter could copy/share the
            // FIRST inviteCode shown in the UI while the DB actually held the second, making
            // every candidate who got that first link hit "This test link is invalid."
            const inviteCode = crypto.randomBytes(6).toString('hex')
            const claimed = await Test.findOneAndUpdate(
                { _id: testId, recruiter: recruiterId, status: 'draft' },
                { $set: { inviteCode, status: 'published' } },
                { returnDocument: 'after' }
            )
            // a concurrent request already won the claim sir — re-read so we return the
            // inviteCode that's ACTUALLY stored, never the one this losing request generated
            publishedTest = claimed || await Test.findById(testId)
        }

        return res.status(200).json({
            success: true,
            message: 'Test published',
            inviteCode: publishedTest.inviteCode,
            test: publishedTest,
        })
    } catch (error) {
        (req.log || logger).error('publish test failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while publishing the test',
        })
    }
}

// GET /tests/:testId/attempts sir — candidates who've taken this test, for the recruiter's dashboard
exports.getTestAttempts = async (req, res) => {
    try {
        const recruiterId = req?.User.id
        const { testId } = req.params

        if (!mongoose.isValidObjectId(testId)) {
            return res.status(400).json({ success: false, message: 'Invalid test id' })
        }

        const test = await Test.findOne({ _id: testId, recruiter: recruiterId }).select('_id')
        if (!test) {
            return res.status(404).json({ success: false, message: 'Test not found' })
        }

        const attempts = await TestAttempt.find({ test: testId })
            .populate('candidate', 'firstName lastName email')
            .select('candidate status violationCount score startedAt submittedAt createdAt')
            .sort({ createdAt: -1 })

        return res.status(200).json({ success: true, attempts })
    } catch (error) {
        (req.log || logger).error('get test attempts failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while getting the attempts',
        })
    }
}

// GET /test-attempts/:attemptId sir — full violation timeline + answers, recruiter only,
// and only for a test THEY own (ownership checked via the populated test's recruiter field)
exports.getAttemptDetail = async (req, res) => {
    try {
        const recruiterId = req?.User.id
        const { attemptId } = req.params

        if (!mongoose.isValidObjectId(attemptId)) {
            return res.status(400).json({ success: false, message: 'Invalid attempt id' })
        }

        // test.job populated (title only) sir — AttemptDetail.jsx's back button needs the job id
        // to link to /Recruiter/Jobs/:jobId/Applicants; the title just makes that link readable
        // instead of a bare "Back"
        const attempt = await TestAttempt.findById(attemptId)
            .populate({ path: 'test', populate: { path: 'job', select: 'title' } })
            .populate('candidate', 'firstName lastName email')

        if (!attempt || !attempt.test) {
            return res.status(404).json({ success: false, message: 'Attempt not found' })
        }

        if (!attempt.test.recruiter.equals(recruiterId)) {
            return res.status(403).json({
                success: false,
                message: 'You do not have access to this attempt',
            })
        }

        return res.status(200).json({ success: true, attempt })
    } catch (error) {
        (req.log || logger).error('get attempt detail failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while getting the attempt',
        })
    }
}

// ---------------------------------------------------------------------------
// candidate-side sir — plain 'User' accounts, gated with isUser same as every other
// product feature (see Middlewares/Auth.js)
// ---------------------------------------------------------------------------

// shared by previewTest and startAttempt below sir — same invite-validity checks either way
// (test exists+published, candidate was invited, not already done, invite not expired). Returns
// { error: {status, body} } on failure, or { test, application, attemptRecord } on success.
// attemptRecord is included so startAttempt doesn't have to re-query it.
const validateTestAccess = async (inviteCode, candidateId) => {
    const test = await Test.findOne({ inviteCode, status: 'published' })
    if (!test) {
        return { error: { status: 404, body: { success: false, message: 'This test link is invalid or no longer active' } } }
    }

    // apply-then-invite gate sir — a candidate can only access THIS job's test once the
    // recruiter has explicitly invited them (JobApplication.status === 'invited_to_test', set by
    // controllers/Job.js's inviteApplicantToTest). Having a valid invite code alone is no longer
    // enough; it identifies the test, this identifies who's allowed to take it.
    const application = await JobApplication.findOne({ job: test.job, candidate: candidateId })
    if (!application || !['invited_to_test', 'completed_test'].includes(application.status)) {
        return { error: { status: 403, body: { success: false, code: 'NOT_INVITED', message: 'You need to be invited by the recruiter to take this test — apply to the job first' } } }
    }

    // one query covers resume/already-done/expired below sir
    const attemptRecord = await TestAttempt.findOne({ test: test._id, candidate: candidateId })

    if (attemptRecord && attemptRecord.status !== 'in-progress') {
        return { error: { status: 400, body: { success: false, code: 'ALREADY_COMPLETED', message: 'You have already completed this test' } } }
    }

    // the 5-hour invite window sir, per direct request — only relevant if no attempt exists at
    // all yet (an in-progress attempt takes priority: a slow connection mid-test shouldn't
    // retroactively expire it). `code` lets the frontend show a dedicated "this test has expired"
    // screen instead of a generic error.
    const inviteExpired = !attemptRecord
        && application.status === 'invited_to_test'
        && application.testInviteExpiresAt
        && application.testInviteExpiresAt < new Date()
    if (inviteExpired) {
        return { error: { status: 410, body: { success: false, code: 'INVITE_EXPIRED', message: 'This test invite has expired — better luck next time' } } }
    }

    return { test, application, attemptRecord }
}

// 2MB sir — same size the old public static file was, kept identical so the Mbps math in
// utils/speedTest.js doesn't need to change, only where the bytes come from
const SPEED_PROBE_SIZE = 2 * 1024 * 1024
// generated once at process start sir, not per-request — this is bandwidth to measure a
// connection, not something that needs fresh randomness every call, and regenerating 2MB on
// every hit would be pure wasted CPU for zero benefit
const SPEED_PROBE_BUFFER = crypto.randomBytes(SPEED_PROBE_SIZE)

// GET /test-attempts/speed-probe sir — replaces the old public/speedtest-probe.bin static file.
// That file sat on Vercel with zero gating: any request from anywhere on the internet cost real
// bandwidth, not just genuine candidates running TestConsent.jsx's speed check. Auth + isUser +
// speedProbeLimiter (Middlewares/RateLimit.js) means only a logged-in candidate can hit this, and
// only a handful of times a minute — the actual ceiling this check ever needs.
exports.speedProbe = (req, res) => {
    res.setHeader('Content-Type', 'application/octet-stream')
    res.setHeader('Cache-Control', 'no-store')
    res.send(SPEED_PROBE_BUFFER)
}

// GET /test-attempts/preview/:inviteCode sir — read-only, runs the exact same validity checks as
// startAttempt below but creates NOTHING: no TestAttempt, no endsAt clock. Lets TestConsent.jsx
// show the rules/camera-check/speed-check screens (and catch NOT_INVITED/ALREADY_COMPLETED/
// INVITE_EXPIRED up front) without starting the exam timer — that only happens once startAttempt
// itself is called, at the end of TestConsent's flow.
exports.previewTest = async (req, res) => {
    try {
        const candidateId = req?.User.id
        const { inviteCode } = req.params

        const result = await validateTestAccess(inviteCode, candidateId)
        if (result.error) return res.status(result.error.status).json(result.error.body)

        const { test, attemptRecord } = result
        return res.status(200).json({
            success: true,
            test: {
                title: test.title,
                description: test.description,
                totalMarks: test.totalMarks,
                maxViolations: test.maxViolations,
            },
            // tells TestConsent.jsx to skip straight to StartAttempt (which will itself resume
            // this attempt) rather than run the camera/speed checks again for a refresh mid-test
            resuming: attemptRecord?.status === 'in-progress',
        })
    } catch (error) {
        (req.log || logger).error('preview test failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while loading the test',
        })
    }
}

// POST /test-attempts/start/:inviteCode sir — creates the attempt and computes the
// server-side deadline (endsAt) that the countdown timer and the submit-timeout check below
// both trust over anything the client reports. Called only once TestConsent.jsx's camera + speed
// checks have both passed — this is genuinely where the exam clock starts, per direct request.
exports.startAttempt = async (req, res) => {
    try {
        const candidateId = req?.User.id
        const { inviteCode } = req.params

        const result = await validateTestAccess(inviteCode, candidateId)
        if (result.error) return res.status(result.error.status).json(result.error.body)

        const { test, application, attemptRecord } = result

        const testPayload = {
            title: test.title,
            description: test.description,
            questions: sanitizeQuestions(test.questions),
            totalMarks: test.totalMarks,
            maxViolations: test.maxViolations,
        }

        // resume an existing in-progress attempt sir rather than letting a refresh start a
        // second clock — same "one active session" shape as MockInterview's status check
        if (attemptRecord?.status === 'in-progress') {
            return res.status(200).json({
                success: true,
                message: 'Resuming your in-progress attempt',
                attempt: attemptRecord,
                test: testPayload,
                // hydrates the frontend's Redux answers map on resume sir, per 2026-12-13 audit
                // — otherwise a resumed session always starts from a blank answers object even
                // though the attempt document itself has whatever was last autosaved
                savedAnswers: attemptRecord.answers || [],
            })
        }

        const startedAt = new Date()
        const endsAt = new Date(startedAt.getTime() + test.timeLimitMinutes * 60 * 1000)

        let attempt
        try {
            attempt = await TestAttempt.create({
                test: test._id,
                candidate: candidateId,
                startedAt,
                endsAt,
            })
        } catch (createErr) {
            // race-proof backstop sir — the unique {test,candidate} index (Models/TestAttempt.js)
            // catches the narrow window between the two findOne checks above and this create()
            // call, where two near-simultaneous requests could otherwise both pass the checks
            // and both try to create an attempt
            if (createErr.code === 11000) {
                return res.status(400).json({
                    success: false,
                    code: 'ALREADY_COMPLETED',
                    message: 'You have already completed this test',
                })
            }
            throw createErr
        }

        // links this attempt back to the application sir, so the recruiter's applicants list
        // (controllers/Job.js's getJobApplicants) can show attempt status/score/violations
        application.testAttempt = attempt._id
        await application.save()

        return res.status(201).json({
            success: true,
            message: 'Test started',
            attempt,
            test: testPayload,
        })
    } catch (error) {
        (req.log || logger).error('start attempt failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while starting the test',
        })
    }
}

// never send correctAnswer to the candidate sir — marks DOES go through, so the candidate can
// see how much each question is worth while taking the test
const sanitizeQuestions = (questions) =>
    questions.map((q) => ({ _id: q._id, prompt: q.prompt, type: q.type, options: q.options, marks: q.marks }))

// auto-grades the mcq questions sir, summing MARKS earned rather than counting correct
// answers — matches the recruiter's own totalMarks scale (e.g. 68 out of a 100-mark test)
// instead of a 0-100 percentage. Text questions are still left for the recruiter to read
// manually, same limitation as before.
const scoreAnswers = (questions, answers) => {
    const byId = new Map(answers.map((a) => [String(a.questionId), a.answer]))
    let earned = 0
    let gradable = 0
    for (const q of questions) {
        if (q.type !== 'mcq' || !q.correctAnswer) continue
        gradable += 1
        if (byId.get(String(q._id)) === q.correctAnswer) earned += q.marks
    }
    return gradable ? earned : null
}

// PUT /test-attempts/:attemptId/answers sir — autosave, called on a debounce from
// ProctoredTestRunner as the candidate types, per 2026-12-13 audit must-fix: answers previously
// lived only in Redux memory until final submit, so a refresh/crash mid-test wiped everything
// typed so far while the server clock (endsAt) kept counting down regardless. Only ever touches
// an 'in-progress' attempt — never overwrites a completed/terminated one's final answers.
exports.saveAnswers = async (req, res) => {
    try {
        const candidateId = req?.User.id
        const { attemptId } = req.params
        const { answers } = req.body

        if (!mongoose.isValidObjectId(attemptId)) {
            return res.status(400).json({ success: false, message: 'Invalid attempt id' })
        }

        const updated = await TestAttempt.findOneAndUpdate(
            { _id: attemptId, candidate: candidateId, status: 'in-progress' },
            { answers: answers || [] },
            { returnDocument: 'after' }
        ).select('_id')
        if (!updated) {
            return res.status(400).json({ success: false, message: 'This test attempt has already ended' })
        }

        return res.status(200).json({ success: true })
    } catch (error) {
        (req.log || logger).error('save answers failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while saving your answers',
        })
    }
}

// POST /test-attempts/:attemptId/answers sir — normal completion path
exports.submitAnswers = async (req, res) => {
    try {
        const candidateId = req?.User.id
        const { attemptId } = req.params
        const { answers } = req.body

        if (!mongoose.isValidObjectId(attemptId)) {
            return res.status(400).json({ success: false, message: 'Invalid attempt id' })
        }

        const attempt = await TestAttempt.findOne({ _id: attemptId, candidate: candidateId }).populate('test')
        if (!attempt) {
            return res.status(404).json({ success: false, message: 'Attempt not found' })
        }

        if (attempt.status !== 'in-progress') {
            return res.status(400).json({
                success: false,
                message: 'This test attempt has already ended',
            })
        }

        // server is the source of truth on time sir, never the client's own countdown —
        // a late submit still lands here as a timeout rather than a completion
        const timedOut = Date.now() > attempt.endsAt.getTime()
        const status = timedOut ? 'terminated_timeout' : 'completed'
        const score = scoreAnswers(attempt.test.questions, answers || [])

        // atomic status: 'in-progress' -> terminal sir, per 2026-11-10 audit — same race class
        // logViolation already closes below: the plain findOne-then-save above could let two
        // concurrent submits both pass the in-progress check and both save. Re-checked here so
        // only the first write wins; the loser gets the same "already ended" response as a retry.
        const updated = await TestAttempt.findOneAndUpdate(
            { _id: attemptId, candidate: candidateId, status: 'in-progress' },
            { answers: answers || [], status, submittedAt: new Date(), score },
            { returnDocument: 'after' }
        )
        if (!updated) {
            return res.status(400).json({
                success: false,
                message: 'This test attempt has already ended',
            })
        }

        // the applicant's status now reflects "done with the test step" sir, regardless of
        // WHICH terminal state ended it — the recruiter cares that it's finished and reviewable,
        // the specific reason (timeout vs clean submit vs violations) is on the attempt itself.
        //
        // status: {$nin: ['rejected','hired']} sir, per 2026-11-14 audit — setApplicationOutcome
        // can reject an application at ANY stage, including mid-test, by design. Without this
        // guard, the candidate finishing their test a few seconds later would silently overwrite
        // that rejection back to 'completed_test' with no log and no one noticing.
        await JobApplication.updateOne(
            { job: attempt.test.job, candidate: candidateId, testAttempt: attempt._id, status: { $nin: ['rejected', 'hired'] } },
            { status: 'completed_test' }
        )

        return res.status(200).json({
            success: true,
            message: timedOut ? 'Time was up — your answers were auto-submitted' : 'Test submitted',
            status: updated.status,
            score: updated.score,
        })
    } catch (error) {
        (req.log || logger).error('submit answers failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while submitting the test',
        })
    }
}

// POST /test-attempts/:attemptId/violations sir — multipart, field name 'snapshot'.
// Uploads the webcam frame to Cloudinary and atomically appends the violation event. If the
// running count reaches (test.maxViolations + 1) the attempt is terminated in the SAME update,
// closing the race a second concurrent violation request could otherwise hit.
exports.logViolation = async (req, res) => {
    try {
        const candidateId = req?.User.id
        const { attemptId } = req.params

        if (!mongoose.isValidObjectId(attemptId)) {
            return res.status(400).json({ success: false, message: 'Invalid attempt id' })
        }

        // 'tab-switch' sir, per 2026-11-15 audit — fired from the browser's own
        // visibilitychange/blur events, no camera frame exists for that moment so no snapshot is
        // sent or required, unlike the webcam-based 'look-away' type which always has one
        const violationType = req.body?.type === 'tab-switch' ? 'tab-switch' : 'look-away'

        const snapshot = req.files?.snapshot
        let snapshotUrl
        if (violationType === 'look-away') {
            if (!snapshot) {
                return res.status(400).json({ success: false, message: 'A snapshot image is required' })
            }
            if (!ALLOWED_SNAPSHOT_MIMES.includes(snapshot.mimetype)) {
                return res.status(400).json({ success: false, message: 'Snapshot must be a JPG, PNG, or WEBP image' })
            }
            if (snapshot.size > MAX_SNAPSHOT_BYTES) {
                return res.status(400).json({ success: false, message: 'Snapshot must be under 2MB' })
            }
        }

        const attempt = await TestAttempt.findOne({ _id: attemptId, candidate: candidateId }).populate('test')
        if (!attempt) {
            return res.status(404).json({ success: false, message: 'Attempt not found' })
        }

        if (attempt.status !== 'in-progress') {
            return res.status(400).json({ success: false, message: 'This test attempt has already ended' })
        }

        if (violationType === 'look-away') {
            // 15s timeout sir, per 2026-12-07 audit — this had no timeout at all (Cloudinary's
            // own SDK default is 60s), so a stalled Cloudinary response could hang a candidate's
            // violation report well past anything the proctoring UI expects
            const upload = await cloudinary.uploader.upload(
                `data:${snapshot.mimetype};base64,${snapshot.data.toString('base64')}`,
                {
                    folder: 'test-violations',
                    public_id: `${attemptId}-${Date.now()}`,
                    timeout: 15000,
                }
            )
            snapshotUrl = upload.secure_url
        }

        const maxViolations = attempt.test.maxViolations || 4
        const terminatesAt = maxViolations + 1

        // atomic sir — $push the event and $inc the counter in one write, then decide the
        // resulting status from the document AS UPDATED, not from a stale in-memory count
        const updated = await TestAttempt.findOneAndUpdate(
            { _id: attemptId, candidate: candidateId, status: 'in-progress' },
            {
                $push: { violations: { type: violationType, snapshotUrl } },
                $inc: { violationCount: 1 },
            },
            { returnDocument: 'after' }
        )

        if (!updated) {
            return res.status(400).json({ success: false, message: 'This test attempt has already ended' })
        }

        let finalStatus = updated.status
        if (updated.violationCount >= terminatesAt && updated.status === 'in-progress') {
            // atomic termination sir, per 2026-11-09 audit — the plain updated.save() above
            // raced against itself: if two violation requests both passed the $inc above close
            // enough together (client retry/double-fire), both could read status:'in-progress' in
            // memory and both call save(), double-writing submittedAt and double-firing the
            // JobApplication update below. findOneAndUpdate filtered on status:'in-progress'
            // means only the first of the two actually terminates the attempt; the second sees
            // terminated === null and skips, same "already ended" outcome either way but with no
            // duplicate write.
            const terminated = await TestAttempt.findOneAndUpdate(
                { _id: attemptId, candidate: candidateId, status: 'in-progress' },
                { status: 'terminated_violations', submittedAt: new Date() },
                { returnDocument: 'after' }
            )

            if (terminated) {
                finalStatus = terminated.status

                // the frontend's own follow-up submitAnswers call (see ProctoredTestRunner.jsx's
                // endTest) will find attempt.status already non-'in-progress' by the time it lands
                // and 400 out before reaching ITS JobApplication update — so this is the only place
                // a violation-terminated attempt actually flips the applicant to 'completed_test'.
                //
                // status: {$nin: ['rejected','hired']} sir, per 2026-11-14 audit — same guard as
                // submitAnswers' own JobApplication update above, for the same reason: a rejection
                // mid-test must never be silently overwritten once the attempt itself terminates.
                await JobApplication.updateOne(
                    { job: attempt.test.job, candidate: candidateId, testAttempt: attemptId, status: { $nin: ['rejected', 'hired'] } },
                    { status: 'completed_test' }
                )
            } else {
                finalStatus = 'terminated_violations'
            }
        }

        return res.status(200).json({
            success: true,
            violationCount: updated.violationCount,
            maxViolations,
            status: finalStatus,
            terminated: finalStatus !== 'in-progress',
        })
    } catch (error) {
        (req.log || logger).error('log violation failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while recording the violation',
        })
    }
}
