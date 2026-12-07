// Stuck-refund reconciliation sir.
//
// THE PROBLEM: AdminSystem.js's refundPayment claims a payment atomically (status: 'paid' ->
// 'refunding') right before calling Razorpay's refund API, then writes 'refunded' once Razorpay
// confirms. A Razorpay-call failure rolls the claim back to 'paid' in the catch block — but a
// hard process crash (OOM-kill, deploy restart) between the Razorpay call SUCCEEDING and that
// final payment.save() landing leaves the row stuck at 'refunding' forever: money's already back
// with the customer, but our own dashboard never shows it, and no admin can re-trigger the refund
// since AdminSystem.js's own code only ever claims a 'paid' payment.
//
// THE FIX: same orphan-sweep idea as CreditReconcileCron.js, but instead of guessing which way to
// roll an orphan back, this asks Razorpay itself — the one honest source of truth for whether
// money actually moved. A 'refunding' row past the grace window gets its real Razorpay payment
// fetched; refunded there -> finish the write exactly like the controller's success branch would
// have. Not refunded there -> the crash happened before the API call ever landed, same as a
// network failure, so it rolls back to 'paid' exactly like the controller's own catch block does.

const Payment = require('../Models/Payment')
const RazorpayInstance = require('../utils/Razorpay')
const { scheduleJob } = require('./scheduler')
const { logSystemAction } = require('./AdminLog')
const logger = require('./logger')

// 10 minutes sir — comfortably longer than any real Razorpay API round trip, so a still-in-flight
// (not yet crashed) refund call is never mistaken for an orphan
const GRACE_MS = 10 * 60 * 1000

const reconcileStuckRefunds = async () => {
    const cutoff = new Date(Date.now() - GRACE_MS)

    const stuck = await Payment.find({ status: 'refunding', updatedAt: { $lt: cutoff } })
    if (stuck.length === 0) return 0

    let resolved = 0
    for (const payment of stuck) {
        try {
            const razorpayPayment = await RazorpayInstance.payments.fetch(payment.paymentId)

            if (razorpayPayment.amount_refunded > 0) {
                // Razorpay really did refund this sir — finish the write the crash interrupted.
                // refundId isn't on the payment fetch response, so this reconstructs what it can;
                // an admin can still see the real refund on Razorpay's own dashboard by paymentId.
                await Payment.updateOne(
                    { _id: payment._id, status: 'refunding' },
                    {
                        $set: {
                            status: 'refunded',
                            refundAmount: razorpayPayment.amount_refunded,
                            refundedAt: new Date(),
                        },
                    }
                )
                logger.warn('reconciled a stuck refund that had actually succeeded on Razorpay', { paymentId: payment._id })
            } else {
                // never actually refunded sir — the crash happened before the Razorpay call
                // landed, same conclusion the controller's own catch block reaches on failure
                await Payment.updateOne({ _id: payment._id, status: 'refunding' }, { $set: { status: 'paid' } })
                logger.warn('rolled back a stuck refund claim that never reached Razorpay', { paymentId: payment._id })
            }
            logSystemAction('PAYMENT_REFUND_RECONCILED', { _id: payment.user }, { paymentId: payment._id })
            resolved += 1
        } catch (err) {
            // leave it stuck sir rather than guess — the next run tries again
            logger.error('failed to reconcile a stuck refund', { err, paymentId: payment._id })
        }
    }

    return resolved
}

// every 5 minutes sir — same cadence as CreditReconcileCron, catches a stuck refund within 15
// minutes of the crash at the latest
const startPaymentRefundReconcileCron = () => {
    scheduleJob({
        name: 'payment-refund-reconcile',
        schedule: '*/5 * * * *',
        leaseMs: 5 * 60 * 1000,
        task: reconcileStuckRefunds,
    })
}

module.exports = { reconcileStuckRefunds, startPaymentRefundReconcileCron }
