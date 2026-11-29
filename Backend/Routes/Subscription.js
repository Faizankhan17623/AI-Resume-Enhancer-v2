const express = require('express')
const route = express.Router()
const { Auth, isUserOrRecruiter } = require('../Middlewares/Auth.js')
const { validate } = require('../Middlewares/Validate.js')
const { authedWriteLimiter } = require('../Middlewares/RateLimit.js')
const { createSubscriptionSchema, verifySubscriptionSchema } = require('../Validation/schemas.js')
const {
    createSubscription,
    verifySubscription,
    subscriptionWebhook,
    cancelSubscription,
    getMySubscription,
} = require('../controllers/Subscription.js')

// recurring auto-renewal sir, via Razorpay Subscriptions — a separate opt-in system alongside
// the existing one-time-Order flow in Routes/Payment.js/Routes/RecruiterPayment.js, which these
// routes do not touch or replace. One route set serves BOTH User and Recruiter accounts (unlike
// Payment.js/RecruiterPayment.js's deliberate split) since every handler re-derives scope from
// req.User.role itself — see controllers/Subscription.js's header comment.
//
// isUserOrRecruiter lets both roles through (same gate Routes/Testimonial.js already uses for
// its one shared feature) — declaring the SAME path twice with isUser then isRecruiter, the way
// every other domain splits User vs Recruiter, would be a bug here: Express matches the FIRST
// registration for a given request, so a Recruiter would always hit the isUser-gated route first
// and 403 before ever reaching the isRecruiter one.
//
// requireApprovedIfRecruiter below is this route's own approval gate: isApprovedRecruiter itself
// can't be chained directly since a plain User account has no recruiterApplication field to
// check against (it would just no-op for them, which is harmless, but isApprovedRecruiter's own
// doc comment assumes it always follows isRecruiter) — this inline version only applies the
// check when the role actually IS Recruiter, identical logic to isApprovedRecruiter otherwise.
const requireApprovedIfRecruiter = (req, res, next) => {
    if (req.User.role !== 'Recruiter') return next()
    const status = req.User.recruiterApplication?.status
    if (status && status !== 'approved') {
        return res.status(403).json({
            success: false,
            locked: true,
            approvalStatus: status,
            message: status === 'rejected'
                ? 'Your recruiter application was not approved, please contact support'
                : 'Your recruiter account is pending admin approval before you can do this',
        })
    }
    next()
}

route.post('/subscriptions', Auth, isUserOrRecruiter, requireApprovedIfRecruiter, authedWriteLimiter, validate({ body: createSubscriptionSchema }), createSubscription)
route.post('/subscriptions/verify', Auth, isUserOrRecruiter, requireApprovedIfRecruiter, authedWriteLimiter, validate({ body: verifySubscriptionSchema }), verifySubscription)
route.post('/subscriptions/cancel', Auth, isUserOrRecruiter, requireApprovedIfRecruiter, authedWriteLimiter, cancelSubscription)
route.get('/subscriptions/mine', Auth, isUserOrRecruiter, requireApprovedIfRecruiter, getMySubscription)

// server-to-server from Razorpay sir — no Auth, no validate() (req.body here is the raw Buffer
// the signature is computed over — see index.js's express.raw() mounting for this exact path,
// matching /payment/webhook and /recruiter/payment/webhook). Trust comes entirely from the HMAC
// signature check inside subscriptionWebhook.
route.post('/subscriptions/webhook', subscriptionWebhook)

module.exports = route
