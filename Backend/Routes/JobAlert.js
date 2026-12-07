const express = require('express')
const route = express.Router()
const { Auth, isUser } = require('../Middlewares/Auth.js')
const { validate } = require('../Middlewares/Validate.js')
const { authedWriteLimiter } = require('../Middlewares/RateLimit.js')
const { createJobAlertSchema, updateJobAlertSchema } = require('../Validation/schemas.js')
const { createJobAlert, listJobAlerts, updateJobAlert, deleteJobAlert } = require('../controllers/JobAlert.js')

// candidate-only sir — recruiters post jobs, they don't get alerted about their own board
// authedWriteLimiter added sir, per 2026-12-07 audit — same defense-in-depth every other write
// route in the app already has
route.post('/job-alerts', Auth, isUser, authedWriteLimiter, validate({ body: createJobAlertSchema }), createJobAlert)
route.get('/job-alerts', Auth, isUser, listJobAlerts)
route.patch('/job-alerts/:alertId', Auth, isUser, authedWriteLimiter, validate({ body: updateJobAlertSchema }), updateJobAlert)
route.delete('/job-alerts/:alertId', Auth, isUser, authedWriteLimiter, deleteJobAlert)

module.exports = route
