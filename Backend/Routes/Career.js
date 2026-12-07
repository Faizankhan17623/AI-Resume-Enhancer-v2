const express = require('express')
const route = express.Router()
const { Auth, isUser, isRecruiter, isApprovedRecruiter } = require('../Middlewares/Auth')
const { validate } = require('../Middlewares/Validate')
const { authedWriteLimiter } = require('../Middlewares/RateLimit')
const { applicationCopilotSchema } = require('../Validation/schemas')
const { smartMatchSchema, createRoadmapSchema, createFollowUpSchema, toggleFollowUpSchema, interviewFeedbackSchema } = require('../Validation/Career')
const c = require('../controllers/Career')
// authedWriteLimiter added sir, per 2026-12-06 code-scanning review — this GET does 4 DB
// queries plus an in-memory match computation per call, the same cost profile as the write
// routes below that already carry this limiter, so it gets one too despite being a read.
route.get('/career/overview', Auth, isUser, authedWriteLimiter, c.getOverview)
// authedWriteLimiter added sir, per 2026-11-16 audit — the one write route in this file still
// missing it, despite doing multiple DB reads/populates per call just like its siblings below
route.post('/career/application-copilot', Auth, isUser, authedWriteLimiter, validate({ body: applicationCopilotSchema }), c.applicationCopilot)
route.post('/career/match', Auth, isUser, authedWriteLimiter, validate({ body: smartMatchSchema }), c.smartMatch)
route.post('/career/roadmap', Auth, isUser, authedWriteLimiter, validate({ body: createRoadmapSchema }), c.createRoadmap)
route.get('/career/follow-ups', Auth, isUser, c.listFollowUps)
route.post('/career/follow-ups', Auth, isUser, authedWriteLimiter, validate({ body: createFollowUpSchema }), c.createFollowUp)
route.patch('/career/follow-ups/:followUpId', Auth, isUser, authedWriteLimiter, validate({ body: toggleFollowUpSchema }), c.toggleFollowUp)
// authedWriteLimiter added sir, per 2026-12-08 code-scanning review — this one was the only
// authenticated per-user route in the file with no limiter at all, unlike every sibling here
route.get('/career/profile', Auth, isUser, authedWriteLimiter, c.getProfile)
// authedWriteLimiter added sir, per 2026-12-07 audit — the one write route in this file still
// missing it, same gap class as getOverview/applicationCopilot above
route.post('/career/profile/share', Auth, isUser, authedWriteLimiter, c.shareProfile)
route.get('/public/career/:shareId', c.getSharedProfile)
route.get('/public/jobs/:jobId/trust', c.jobTrust)
route.post('/career/interview-feedback', Auth, isUser, authedWriteLimiter, validate({ body: interviewFeedbackSchema }), c.interviewFeedback)
route.get('/jobs/:jobId/candidate-matches', Auth, isRecruiter, isApprovedRecruiter, c.recruiterMatches)
module.exports = route
