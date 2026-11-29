const mongoose = require('mongoose')

// Tracks a Razorpay Subscription mandate (recurring auto-charge), separate from Payment.js /
// RecruiterPayment.js which only ever record one-time Orders sir. One collection for BOTH User
// and Recruiter plans — `scope` tells them apart, same way Payment vs RecruiterPayment are kept
// as separate collections today, just unified here since a subscription mandate's lifecycle
// (created -> authenticated -> active -> paused/halted/cancelled/completed, per Razorpay's own
// subscription.* webhook event names) is identical shape for both sides; only which User field
// it renews (SubType/SubscriptionExpires vs recruiterPlan/recruiterPlanExpires) differs, and that
// stays in the activation code, not the schema.
//
// NOT wired into any controller/route yet sir — this is schema-only scaffolding. Per 2026-11-27
// planning, going further (creating Razorpay Plan objects, wiring checkout to
// subscriptions.create, handling the recurring webhooks) is blocked on confirming Razorpay
// Subscriptions is actually activated on the account (the Plan-object creation call 401'd;
// never confirmed activated or not since). Do not build the activation/webhook code until that's
// confirmed — a schema with nothing writing to it is harmless; API calls against an unactivated
// feature are not.
const razorpaySubscriptionSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.ObjectId,
            ref: 'User',
            required: true,
            index: true
        },
        // which side of the app this mandate renews sir — see Plans.js (User) vs
        // RecruiterPlans.js (Recruiter); same 'Pro'/'ProMax' plan key strings, two unrelated
        // tables, so scope disambiguates which one `plan` below refers to
        scope: {
            type: String,
            enum: ['User', 'Recruiter'],
            required: true
        },
        plan: {
            type: String,
            enum: ['Pro', 'ProMax'],
            required: true
        },
        billingCycle: {
            type: String,
            enum: ['monthly', 'yearly'],
            required: true
        },
        // razorpay subscription id (sub_xxx) sir — the mandate itself, created once and reused
        // for every recurring charge Razorpay makes against it
        razorpaySubscriptionId: {
            type: String,
            required: true,
            unique: true
        },
        // razorpay plan id (plan_xxx) sir — the Plan object this subscription was created
        // against (Razorpay requires one per price point, unlike a one-time Order's ad-hoc
        // amount). Not a Mongo ref — these live only in Razorpay, looked up by plan+billingCycle.
        razorpayPlanId: {
            type: String,
            required: true
        },
        // mirrors Razorpay's own subscription.* webhook/status vocabulary sir, so a webhook
        // handler can set this directly off the event without translating — see
        // https://razorpay.com/docs/payments/subscriptions/ (status field)
        status: {
            type: String,
            enum: ['created', 'authenticated', 'active', 'pending', 'halted', 'cancelled', 'completed', 'expired'],
            default: 'created'
        },
        // set once Razorpay confirms the first successful charge sir — a 'created'/'authenticated'
        // mandate exists but has not actually charged anyone yet
        currentStart: {
            type: Date,
        },
        currentEnd: {
            type: Date,
        },
        // set when the user or an admin explicitly cancels sir — distinct from Razorpay's own
        // 'cancelled' status timestamp-wise, since Razorpay only reports status, not when/who
        cancelledAt: {
            type: Date,
        },
        cancelledBy: {
            type: mongoose.Schema.ObjectId,
            ref: 'User',
        },
    },
    { timestamps: true }
)

module.exports = mongoose.model('RazorpaySubscription', razorpaySubscriptionSchema)
