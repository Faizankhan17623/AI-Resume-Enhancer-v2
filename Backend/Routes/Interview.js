const express = require('express')
const route = express.Router()
const { Auth, isRecruiter, isApprovedRecruiter, isUser } = require('../Middlewares/Auth.js')
const { validate } = require('../Middlewares/Validate.js')
const { authedWriteLimiter } = require('../Middlewares/RateLimit.js')
const {
    scheduleInterviewSchema,
    confirmSlotSchema,
    cancelInterviewSchema,
    submitInterviewFeedbackSchema,
} = require('../Validation/schemas.js')
const {
    scheduleInterview,
    confirmSlot,
    cancelInterview,
    listMyInterviews,
    getInterviewForApplication,
    submitInterviewFeedback,
} = require('../controllers/Interview.js')

// interview scheduling sir — same strict role isolation as Routes/Job.js. Route ORDER matters:
// '/interviews/mine' must be declared before any '/interviews/:scheduleId' route, same reasoning
// as Routes/Job.js's own '/jobs/mine' comment.
// authedWriteLimiter added sir, per 2026-12-07 audit — same defense-in-depth every other write
// route in the app already has
route.get('/interviews/mine', Auth, isUser, listMyInterviews)
route.post('/interviews/:scheduleId/confirm', Auth, isUser, authedWriteLimiter, validate({ body: confirmSlotSchema }), confirmSlot)
// either role can cancel sir — the controller itself checks which one this caller actually is
route.patch('/interviews/:scheduleId/cancel', Auth, authedWriteLimiter, validate({ body: cancelInterviewSchema }), cancelInterview)

route.post('/job-applications/:applicationId/schedule-interview', Auth, isRecruiter, isApprovedRecruiter, authedWriteLimiter, validate({ body: scheduleInterviewSchema }), scheduleInterview)
route.get('/job-applications/:applicationId/interview', Auth, isRecruiter, isApprovedRecruiter, getInterviewForApplication)
route.post('/interviews/:scheduleId/feedback', Auth, isRecruiter, isApprovedRecruiter, authedWriteLimiter, validate({ body: submitInterviewFeedbackSchema }), submitInterviewFeedback)

module.exports = route
