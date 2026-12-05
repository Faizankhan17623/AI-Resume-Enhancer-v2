const express = require('express')
const route = express.Router()
const { Auth, isRecruiter, isApprovedRecruiter, isUser } = require('../Middlewares/Auth.js')
const { validate } = require('../Middlewares/Validate.js')
const { grammarCheckLimiter, authedWriteLimiter } = require('../Middlewares/RateLimit.js')
const {
    createJobSchema,
    updateJobSchema,
    applyToJobSchema,
    setApplicationOutcomeSchema,
    updateApplicantNotesSchema,
    bulkInviteApplicantsSchema,
    bulkApplicationOutcomeSchema,
    updateInterviewEligibilitySchema,
    sendJobInviteSchema,
    jobIdParamSchema,
} = require('../Validation/schemas.js')
const {
    createJob,
    listMyJobs,
    getJob,
    updateJob,
    publishJob,
    closeJob,
    closeExpiredJobsForRecruiter,
    deleteJob,
    getJobApplicants,
    getJobAnalytics,
    getRecruiterOverviewAnalytics,
    inviteApplicantToTest,
    toggleShortlist,
    updateApplicantNotes,
    setApplicationOutcome,
    bulkInviteApplicantsToTest,
    bulkSetApplicationOutcome,
    listPublicJobs,
    getPublicJob,
    applyToJob,
    listMyApplications,
    updateInterviewEligibilityThreshold,
    toggleSavedJob,
    listSavedJobs,
} = require('../controllers/Job.js')
const {
    sendJobInvite,
    listJobInvites,
    getJobInviteByToken,
} = require('../controllers/JobInvite.js')

// applyToJob is multipart/form-data sir (the resume PDF rides as req.files.resume, alongside the
// structured form fields) — express-fileupload puts the OTHER form fields on req.body as plain
// strings, so the structured payload is sent as a single JSON-stringified 'data' field and parsed
// back into an object HERE, before the validate() middleware's Zod schema ever sees it.
const parseMultipartJson = (req, res, next) => {
    if (typeof req.body?.data === 'string') {
        try {
            req.body = JSON.parse(req.body.data)
        } catch {
            return res.status(400).json({ success: false, message: 'Invalid application data' })
        }
    }
    next()
}

// job postings sir — recruiter-management routes are isRecruiter only, public routes need no
// auth at all, candidate routes are isUser only. Same strict role isolation as Routes/Test.js.
//
// route ORDER matters here sir: '/jobs/mine' and '/jobs/public/:jobId' must be declared before
// '/jobs/:jobId', otherwise Express would match 'mine'/'public' as a :jobId value first.

// recruiter management sir — isApprovedRecruiter chained right after isRecruiter on every one
// of these: isRecruiter confirms the role, isApprovedRecruiter confirms an Admin has actually
// cleared them (see Middlewares/Auth.js). A locked (pending/rejected) Recruiter 403s here.
// authedWriteLimiter added sir, per 2026-12-06 code-scanning review — this whole file had no
// dedicated limiter on any write route, unlike every other write-heavy route file in the app
// (same gap Career.js/Message.js/BuiltResume.js already had closed). GETs stay unlimited, same
// convention as everywhere else — globalLimiter already covers reads app-wide.
route.post('/jobs', Auth, isRecruiter, isApprovedRecruiter, authedWriteLimiter, validate({ body: createJobSchema }), createJob)
route.get('/jobs/mine', Auth, isRecruiter, isApprovedRecruiter, listMyJobs)
route.post('/jobs/close-expired', Auth, isRecruiter, isApprovedRecruiter, authedWriteLimiter, closeExpiredJobsForRecruiter)
route.get('/jobs/analytics-overview', Auth, isRecruiter, isApprovedRecruiter, getRecruiterOverviewAnalytics)
route.get('/jobs/:jobId/applicants', Auth, isRecruiter, isApprovedRecruiter, validate({ params: jobIdParamSchema }), getJobApplicants)
route.post('/jobs/:jobId/applicants/bulk-invite', Auth, isRecruiter, isApprovedRecruiter, authedWriteLimiter, validate({ params: jobIdParamSchema, body: bulkInviteApplicantsSchema }), bulkInviteApplicantsToTest)
route.patch('/jobs/:jobId/applicants/bulk-status', Auth, isRecruiter, isApprovedRecruiter, authedWriteLimiter, validate({ params: jobIdParamSchema, body: bulkApplicationOutcomeSchema }), bulkSetApplicationOutcome)
route.get('/jobs/:jobId/analytics', Auth, isRecruiter, isApprovedRecruiter, validate({ params: jobIdParamSchema }), getJobAnalytics)
route.post('/jobs/:jobId/publish', Auth, isRecruiter, isApprovedRecruiter, authedWriteLimiter, validate({ params: jobIdParamSchema }), publishJob)
route.post('/jobs/:jobId/close', Auth, isRecruiter, isApprovedRecruiter, authedWriteLimiter, validate({ params: jobIdParamSchema }), closeJob)
route.delete('/jobs/:jobId', Auth, isRecruiter, isApprovedRecruiter, authedWriteLimiter, validate({ params: jobIdParamSchema }), deleteJob)
route.patch('/jobs/:jobId', Auth, isRecruiter, isApprovedRecruiter, authedWriteLimiter, validate({ params: jobIdParamSchema, body: updateJobSchema }), updateJob)
// works regardless of draft/published status sir — see controllers/Job.js's own comment on why
// this can't just be folded into updateJob above
route.patch('/jobs/:jobId/interview-eligibility', Auth, isRecruiter, isApprovedRecruiter, authedWriteLimiter, validate({ params: jobIdParamSchema, body: updateInterviewEligibilitySchema }), updateInterviewEligibilityThreshold)
// candidate's saved jobs sir — MUST be declared before 'GET /jobs/:jobId' below, otherwise
// Express matches :jobId='saved' first and this route is silently unreachable (verified: Express
// matches path patterns in REGISTRATION order regardless of role-check middleware differences)
route.get('/jobs/saved', Auth, isUser, listSavedJobs)
route.get('/jobs/:jobId', Auth, isRecruiter, isApprovedRecruiter, validate({ params: jobIdParamSchema }), getJob)

route.patch('/jobs/:jobId/save', Auth, isUser, authedWriteLimiter, validate({ params: jobIdParamSchema }), toggleSavedJob)

// invite-only job invites sir — recruiter-managed, see Models/Job.js's visibility field and
// controllers/JobInvite.js. Declared before '/jobs/:jobId' above already covers these since
// they're all sub-paths of a specific :jobId, so no route-order conflict.
route.post('/jobs/:jobId/invite', Auth, isRecruiter, isApprovedRecruiter, authedWriteLimiter, validate({ params: jobIdParamSchema, body: sendJobInviteSchema }), sendJobInvite)
route.get('/jobs/:jobId/invites', Auth, isRecruiter, isApprovedRecruiter, validate({ params: jobIdParamSchema }), listJobInvites)

// public — no auth required
route.get('/public/jobs', listPublicJobs)
route.get('/public/jobs/invite/:token', getJobInviteByToken)
route.get('/public/jobs/:jobId', validate({ params: jobIdParamSchema }), getPublicJob)

// candidate side
// grammarCheckLimiter sir, per 2026-11-15 audit — applyToJob does a PDF parse + Cloudinary
// upload + AI fit-score call per request, a heavier cost profile than grammar-check's own PDF
// parse alone, so it reuses that same tight 10/min fail-closed limiter rather than relying on
// the loose app-wide globalLimiter alone
route.post('/jobs/:jobId/apply', Auth, isUser, grammarCheckLimiter, parseMultipartJson, validate({ params: jobIdParamSchema, body: applyToJobSchema }), applyToJob)
route.get('/job-applications/mine', Auth, isUser, listMyApplications)
route.post('/job-applications/:applicationId/invite', Auth, isRecruiter, isApprovedRecruiter, authedWriteLimiter, inviteApplicantToTest)
route.patch('/job-applications/:applicationId/shortlist', Auth, isRecruiter, isApprovedRecruiter, authedWriteLimiter, toggleShortlist)
route.patch('/job-applications/:applicationId/notes', Auth, isRecruiter, isApprovedRecruiter, authedWriteLimiter, validate({ body: updateApplicantNotesSchema }), updateApplicantNotes)
route.patch('/job-applications/:applicationId/status', Auth, isRecruiter, isApprovedRecruiter, authedWriteLimiter, validate({ body: setApplicationOutcomeSchema }), setApplicationOutcome)

module.exports = route
