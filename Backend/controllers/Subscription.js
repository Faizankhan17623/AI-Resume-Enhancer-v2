const crypto = require('crypto')
const jwt = require('jsonwebtoken')
const RazorpayInstance = require('../utils/Razorpay')
const RazorpaySubscription = require('../Models/RazorpaySubscription')
const User = require('../Models/User')
const { PLANS } = require('../utils/Plans')
const { RECRUITER_PLANS } = require('../utils/RecruiterPlans')
const { getRazorpayPlanId } = require('../utils/RazorpaySubscriptionPlans')
const { withTransaction } = require('../utils/withTransaction')
const logger = require('../utils/logger')
const { safeSignatureEqual } = require('../utils/safeSignatureEqual')

// Recurring auto-renewal via Razorpay Subscriptions sir — a SEPARATE system from the existing
// one-time-Order flow (controllers/Payment.js / controllers/RecruiterPayment.js), which stays
// exactly as-is for anyone who doesn't opt into auto-renewal. Mirrors those two controllers'
// security mechanics throughout (payment-session cookie, HMAC verification, atomic idempotent
// activation in a transaction) — see their own header comments for the full reasoning behind
// each of those; not re-explained here.
//
// ONE controller for both User and Recruiter scope (not two near-duplicates like Payment.js/
// RecruiterPayment.js are) because RazorpaySubscription.js already unifies the two in one
// collection via `scope` — but `scope` is NEVER trusted from the client body here. Every
// handler below re-derives it from req.User.role, since the two sides write to completely
// different User fields (Subscription/SubType/SubscriptionExpires vs recruiterPlan/
// recruiterPlanExpiresAt) and a client-supplied scope could otherwise let a User-role account
// request a Recruiter-scope activation (or vice versa) against its own account.
const SUBSCRIPTION_SESSION_COOKIE = 'subscriptionSession'
const SESSION_MINUTES = 30

const sessionCookieOptions = {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    maxAge: SESSION_MINUTES * 60 * 1000,
}

// a large-but-finite total_count sir — Razorpay requires one (no "forever" option). 120 monthly
// cycles = 10 years, 120 yearly cycles = 120 years; either way this subscription outlives any
// realistic account lifetime, and cancelSubscription is how a user actually stops it before then.
const TOTAL_BILLING_CYCLES = 120

// role -> scope sir, the only place this mapping exists. isUser/isApprovedRecruiter route gates
// already guarantee req.User.role is 'User' or 'Recruiter' by the time a handler below runs.
const scopeForRole = (role) => (role === 'Recruiter' ? 'Recruiter' : 'User')

const plansFor = (scope) => (scope === 'Recruiter' ? RECRUITER_PLANS : PLANS)

// shared activation step sir — mirrors activatePaidOrder/activateRecruiterOrder's shape exactly:
// one transaction, idempotent via a status-filtered findOneAndUpdate. `extend` controls whether
// this is a FRESH activation (first charge) or a RENEWAL (subscription.charged) — a renewal must
// always push expiry forward from "now" (not stack onto a possibly-already-expired previous
// date), same as a fresh purchase would.
const activateSubscription = async (razorpaySubscriptionId, { fromStatuses }) => {
    return withTransaction(async (session) => {
        const sub = await RazorpaySubscription.findOneAndUpdate(
            { razorpaySubscriptionId, status: { $in: fromStatuses } },
            {
                status: 'active',
                currentStart: new Date(),
            },
            { returnDocument: 'after', session }
        )

        if (!sub) {
            const existing = await RazorpaySubscription.findOne({ razorpaySubscriptionId }).session(session)
            if (!existing) return null
            return { subscription: existing, alreadyProcessed: true }
        }

        const plan = plansFor(sub.scope)[sub.plan]
        const validityDays = plan.billingCycles[sub.billingCycle].validityDays
        const expires = new Date(Date.now() + validityDays * 24 * 60 * 60 * 1000)

        await RazorpaySubscription.updateOne({ _id: sub._id }, { currentEnd: expires }, { session })

        if (sub.scope === 'Recruiter') {
            await User.findByIdAndUpdate(
                sub.user,
                { recruiterPlan: sub.plan, recruiterPlanExpiresAt: expires },
                { session }
            )
        } else {
            await User.findByIdAndUpdate(
                sub.user,
                {
                    Subscription: true,
                    SubType: sub.plan,
                    SubscriptionExpires: expires,
                    count: 0,
                    planExpiryRemindersSent: [],
                },
                { session }
            )
        }

        return { subscription: sub, plan, expires, alreadyProcessed: false }
    })
}

// POST /subscriptions — start a new auto-renewing subscription sir. scope/plan/billingCycle
// shape-checked by validate() already; scope is re-derived from the role below regardless (see
// this file's header comment), so a mismatched client-sent scope is simply ignored, not trusted.
exports.createSubscription = async (req, res) => {
    try {
        const id = req.User.id
        const scope = scopeForRole(req.User.role)
        const { plan, billingCycle } = req.body

        const plans = plansFor(scope)
        if (!plans[plan] || !plans[plan].billingCycles) {
            return res.status(400).json({ success: false, message: 'Please pick a valid plan (Pro or ProMax)' })
        }
        if (!plans[plan].billingCycles[billingCycle]) {
            return res.status(400).json({ success: false, message: 'Please pick monthly or yearly billing' })
        }

        let razorpayPlanId
        try {
            razorpayPlanId = getRazorpayPlanId(scope, plan, billingCycle)
        } catch (err) {
            logger.error('subscription plan id not configured', { err, scope, plan, billingCycle })
            return res.status(503).json({ success: false, message: 'Auto-renewal is not available for this plan yet, please use the one-time purchase option instead' })
        }

        const subscription = await RazorpayInstance.subscriptions.create({
            plan_id: razorpayPlanId,
            customer_notify: 1,
            total_count: TOTAL_BILLING_CYCLES,
            notes: {
                userId: String(id),
                scope,
                plan,
                billingCycle,
            },
        })

        await RazorpaySubscription.create({
            user: id,
            scope,
            plan,
            billingCycle,
            razorpaySubscriptionId: subscription.id,
            razorpayPlanId,
            status: 'created',
        })

        const sessionToken = jwt.sign(
            { razorpaySubscriptionId: subscription.id, userId: String(id), scope, plan, billingCycle },
            process.env.JWT_PRIVATE_KEY,
            { expiresIn: `${SESSION_MINUTES}m` }
        )
        res.cookie(SUBSCRIPTION_SESSION_COOKIE, sessionToken, sessionCookieOptions)

        return res.status(200).json({
            success: true,
            message: 'Subscription created successfully',
            subscriptionId: subscription.id,
            key: process.env.RAZORPAY_KEY_ID,
        })
    } catch (error) {
        logger.error('failed to create subscription', { err: error, userId: req?.User?.id })
        return res.status(500).json({ success: false, message: 'Something went wrong while creating the subscription' })
    }
}

// POST /subscriptions/verify sir — mirrors verifyPayment/verifyRecruiterPayment, but the HMAC
// payload shape is DIFFERENT for a subscription: paymentId|subscriptionId, not orderId|paymentId
// (see node_modules/razorpay/dist/utils/razorpay-utils.js's validatePaymentVerification — that's
// Razorpay's own SDK confirming this exact format, not a guess).
exports.verifySubscription = async (req, res) => {
    try {
        const id = req.User.id
        const { razorpay_payment_id, razorpay_subscription_id, razorpay_signature } = req.body

        if (typeof razorpay_payment_id !== 'string' || typeof razorpay_subscription_id !== 'string' || typeof razorpay_signature !== 'string') {
            return res.status(400).json({ success: false, message: 'Payment id, subscription id and signature are required' })
        }
        if (!razorpay_payment_id || !razorpay_subscription_id || !razorpay_signature) {
            return res.status(400).json({ success: false, message: 'Payment id, subscription id and signature are required' })
        }

        const sessionToken = req.cookies?.[SUBSCRIPTION_SESSION_COOKIE]
        if (!sessionToken) {
            return res.status(400).json({ success: false, message: 'Your subscription session has expired, please start again' })
        }

        let session
        try {
            session = jwt.verify(sessionToken, process.env.JWT_PRIVATE_KEY)
        } catch {
            res.clearCookie(SUBSCRIPTION_SESSION_COOKIE)
            return res.status(400).json({ success: false, message: 'Your subscription session has expired, please start again' })
        }

        if (session.razorpaySubscriptionId !== razorpay_subscription_id || session.userId !== String(id)) {
            res.clearCookie(SUBSCRIPTION_SESSION_COOKIE)
            return res.status(400).json({ success: false, message: 'This subscription does not match your session, please start again' })
        }

        const existing = await RazorpaySubscription.findOne({ razorpaySubscriptionId: razorpay_subscription_id, user: id })
        if (existing && existing.status === 'active') {
            res.clearCookie(SUBSCRIPTION_SESSION_COOKIE)
            return res.status(200).json({ success: true, message: 'Subscription already verified', plan: existing.plan })
        }

        const expectedSignature = crypto
            .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
            .update(`${razorpay_payment_id}|${razorpay_subscription_id}`)
            .digest('hex')

        if (!safeSignatureEqual(expectedSignature, razorpay_signature)) {
            await RazorpaySubscription.findOneAndUpdate(
                { razorpaySubscriptionId: razorpay_subscription_id, user: id },
                { status: 'halted' }
            )
            res.clearCookie(SUBSCRIPTION_SESSION_COOKIE)
            return res.status(400).json({ success: false, message: 'Subscription verification failed' })
        }

        const activation = await activateSubscription(razorpay_subscription_id, {
            fromStatuses: ['created', 'authenticated', 'halted'],
        })

        if (!activation) {
            return res.status(404).json({ success: false, message: 'Subscription not found for this user' })
        }

        res.clearCookie(SUBSCRIPTION_SESSION_COOKIE)

        if (activation.alreadyProcessed) {
            return res.status(200).json({ success: true, message: 'Subscription already verified', plan: activation.subscription.plan })
        }

        return res.status(200).json({
            success: true,
            message: `Subscription active, you are now on the ${activation.plan.name} plan with auto-renewal`,
            plan: activation.subscription.plan,
            expiresAt: activation.expires,
        })
    } catch (error) {
        logger.error('failed to verify subscription', { err: error, userId: req?.User?.id })
        return res.status(500).json({ success: false, message: 'Something went wrong while verifying the subscription' })
    }
}

// POST /subscriptions/webhook sir — server-to-server from Razorpay, mounted with express.raw()
// in index.js exactly like the two existing payment webhooks (see this repo's Backend/index.js).
// Covers subscription.activated (first charge — same as verifySubscription, in case the client
// disconnects before calling it), subscription.charged (every RECURRING renewal — this is the
// entire point of auto-renewal, nothing else in this codebase re-charges a user), and
// subscription.cancelled/subscription.halted (status bookkeeping only).
exports.subscriptionWebhook = async (req, res) => {
    try {
        const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET
        if (!webhookSecret) {
            logger.error('RAZORPAY_WEBHOOK_SECRET is not set, rejecting subscription webhook call')
            return res.status(503).json({ success: false, message: 'Webhook not configured' })
        }

        const signature = req.headers['x-razorpay-signature']
        if (!signature) {
            return res.status(400).json({ success: false, message: 'Missing signature header' })
        }

        const expectedSignature = crypto
            .createHmac('sha256', webhookSecret)
            .update(req.body)
            .digest('hex')

        if (!safeSignatureEqual(expectedSignature, signature)) {
            logger.warn('subscription webhook signature mismatch, rejecting')
            return res.status(400).json({ success: false, message: 'Invalid signature' })
        }

        const event = JSON.parse(req.body.toString('utf8'))
        const subEntity = event.payload?.subscription?.entity
        const razorpaySubscriptionId = subEntity?.id

        if (typeof razorpaySubscriptionId !== 'string' || !razorpaySubscriptionId) {
            logger.warn('subscription webhook had no subscription id in payload, ignoring', { event: event.event })
            return res.status(200).json({ success: true, message: 'No subscription id in payload, ignored' })
        }

        switch (event.event) {
            case 'subscription.activated': {
                const activation = await activateSubscription(razorpaySubscriptionId, {
                    fromStatuses: ['created', 'authenticated', 'halted'],
                })
                if (!activation) {
                    logger.warn('subscription.activated webhook for unknown subscription, ignoring', { razorpaySubscriptionId })
                } else {
                    logger.info('subscription activated via webhook', { razorpaySubscriptionId, alreadyProcessed: activation.alreadyProcessed })
                }
                return res.status(200).json({ success: true, message: 'Event processed' })
            }

            // the recurring renewal charge sir — this is what makes it "auto-renewal" rather than
            // a one-time subscription. Mongoose's status filter below is what stops two deliveries
            // of the SAME charged event from extending expiry twice: this handler deliberately
            // does NOT filter on status (unlike activateSubscription's 'created'->'active' path),
            // since a subscription is already 'active' every time it renews — idempotency instead
            // comes from re-checking currentEnd hasn't already moved past what Razorpay reports
            // for this cycle.
            case 'subscription.charged': {
                const paymentEntity = event.payload?.payment?.entity
                const razorpayCurrentEnd = subEntity?.current_end ? new Date(subEntity.current_end * 1000) : null

                const result = await withTransaction(async (session) => {
                    const sub = await RazorpaySubscription.findOne({ razorpaySubscriptionId }).session(session)
                    if (!sub) return null

                    // already recorded this exact renewal sir — Razorpay retries webhooks, and a
                    // duplicate delivery must not extend the subscription a second time
                    if (razorpayCurrentEnd && sub.currentEnd && sub.currentEnd.getTime() >= razorpayCurrentEnd.getTime()) {
                        return { sub, alreadyProcessed: true }
                    }

                    const plan = plansFor(sub.scope)[sub.plan]
                    const validityDays = plan.billingCycles[sub.billingCycle].validityDays
                    const expires = razorpayCurrentEnd || new Date(Date.now() + validityDays * 24 * 60 * 60 * 1000)

                    await RazorpaySubscription.updateOne(
                        { _id: sub._id },
                        { status: 'active', currentEnd: expires },
                        { session }
                    )

                    if (sub.scope === 'Recruiter') {
                        await User.findByIdAndUpdate(
                            sub.user,
                            { recruiterPlan: sub.plan, recruiterPlanExpiresAt: expires },
                            { session }
                        )
                    } else {
                        await User.findByIdAndUpdate(
                            sub.user,
                            {
                                Subscription: true,
                                SubType: sub.plan,
                                SubscriptionExpires: expires,
                                count: 0,
                                planExpiryRemindersSent: [],
                            },
                            { session }
                        )
                    }

                    return { sub, plan, expires, alreadyProcessed: false }
                })

                if (!result) {
                    logger.warn('subscription.charged webhook for unknown subscription, ignoring', { razorpaySubscriptionId })
                } else {
                    logger.info('subscription renewed via webhook', { razorpaySubscriptionId, paymentId: paymentEntity?.id, alreadyProcessed: result.alreadyProcessed })
                }
                return res.status(200).json({ success: true, message: 'Event processed' })
            }

            // halted sir — Razorpay could not collect a renewal charge (expired/declined card) and
            // is retrying per its own retry schedule. This is NOT the same as cancelled: the
            // mandate still exists and may recover on a later retry, so access is left alone here
            // (the plan simply expires naturally via SubscriptionExpires/recruiterPlanExpiresAt
            // if the retries never succeed) — only the status is updated so the UI can show it.
            case 'subscription.halted': {
                await RazorpaySubscription.updateOne({ razorpaySubscriptionId }, { status: 'halted' })
                logger.info('subscription halted', { razorpaySubscriptionId })
                return res.status(200).json({ success: true, message: 'Event processed' })
            }

            case 'subscription.cancelled':
            case 'subscription.completed':
            case 'subscription.expired': {
                const statusMap = { 'subscription.cancelled': 'cancelled', 'subscription.completed': 'completed', 'subscription.expired': 'expired' }
                await RazorpaySubscription.updateOne({ razorpaySubscriptionId }, { status: statusMap[event.event] })
                logger.info('subscription status updated via webhook', { razorpaySubscriptionId, status: statusMap[event.event] })
                return res.status(200).json({ success: true, message: 'Event processed' })
            }

            default:
                logger.info('subscription webhook event ignored', { event: event.event })
                return res.status(200).json({ success: true, message: 'Event ignored' })
        }
    } catch (error) {
        logger.error('subscription webhook failed', { err: error })
        return res.status(500).json({ success: false, message: 'Something went wrong while processing the subscription webhook' })
    }
}

// POST /subscriptions/cancel sir — the user cancels their OWN subscription only (ownership
// checked via the query filter below, not a separate read-then-check, so there is no window
// where a stale read could let the wrong user's id slip through). cancel_at_cycle_end:true
// (second positional arg to the SDK's cancel(), NOT an options object — see
// node_modules/razorpay/dist/resources/subscriptions.js) keeps access until the period already
// paid for ends, rather than cutting it off immediately.
exports.cancelSubscription = async (req, res) => {
    try {
        const id = req.User.id
        const scope = scopeForRole(req.User.role)
        const sub = await RazorpaySubscription.findOne({ user: id, scope, status: { $in: ['created', 'authenticated', 'active', 'halted'] } })

        if (!sub) {
            return res.status(404).json({ success: false, message: 'No active subscription found' })
        }

        await RazorpayInstance.subscriptions.cancel(sub.razorpaySubscriptionId, true)

        // separate try/catch sir, per 2026-12-13 audit — if THIS write throws, Razorpay has
        // already genuinely cancelled the mandate but our local row still reads active/created.
        // It self-heals once the subscription.cancelled webhook arrives, but logging it
        // distinctly means an error here is never confused with "the Razorpay call itself
        // failed" (the outer catch below), which is what actually left nothing cancelled.
        try {
            await RazorpaySubscription.updateOne(
                { _id: sub._id },
                { status: 'cancelled', cancelledAt: new Date(), cancelledBy: id }
            )
        } catch (dbError) {
            logger.error('subscription cancelled on Razorpay but local DB update failed — relying on webhook to reconcile', {
                err: dbError, userId: req?.User?.id, razorpaySubscriptionId: sub.razorpaySubscriptionId,
            })
        }

        return res.status(200).json({
            success: true,
            message: 'Your subscription has been cancelled — you will keep access until the current billing period ends, then it will not renew.',
        })
    } catch (error) {
        logger.error('failed to cancel subscription', { err: error, userId: req?.User?.id })
        return res.status(500).json({ success: false, message: 'Something went wrong while cancelling the subscription' })
    }
}

// GET /subscriptions/mine sir — scope derived from role, same as createSubscription, never from
// a query param: a User account can only ever see its own User-scope row, a Recruiter account
// only its own Recruiter-scope row.
exports.getMySubscription = async (req, res) => {
    try {
        const id = req.User.id
        const scope = scopeForRole(req.User.role)

        const subscription = await RazorpaySubscription.findOne({ user: id, scope })
            .select('plan billingCycle status currentStart currentEnd cancelledAt createdAt')
            .sort({ createdAt: -1 })

        return res.status(200).json({ success: true, subscription: subscription || null })
    } catch (error) {
        logger.error('failed to get subscription', { err: error, userId: req?.User?.id })
        return res.status(500).json({ success: false, message: 'Something went wrong while getting your subscription' })
    }
}
