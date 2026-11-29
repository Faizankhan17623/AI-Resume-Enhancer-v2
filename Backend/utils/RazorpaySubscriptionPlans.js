// Maps {scope, plan, billingCycle} -> a Razorpay Plan id (plan_xxx) sir. The actual ids differ
// between the test and live Razorpay accounts (and are created once, by hand, via
// scripts/createRazorpaySubscriptionPlans.js), so they live in env vars rather than hardcoded
// here — see Backend/.env.example for the full list and where they come from.

const ENV_VAR_NAMES = {
    User: {
        Pro: { monthly: 'RAZORPAY_PLAN_USER_PRO_MONTHLY', yearly: 'RAZORPAY_PLAN_USER_PRO_YEARLY' },
        ProMax: { monthly: 'RAZORPAY_PLAN_USER_PROMAX_MONTHLY', yearly: 'RAZORPAY_PLAN_USER_PROMAX_YEARLY' },
    },
    Recruiter: {
        Pro: { monthly: 'RAZORPAY_PLAN_RECRUITER_PRO_MONTHLY', yearly: 'RAZORPAY_PLAN_RECRUITER_PRO_YEARLY' },
        ProMax: { monthly: 'RAZORPAY_PLAN_RECRUITER_PROMAX_MONTHLY', yearly: 'RAZORPAY_PLAN_RECRUITER_PROMAX_YEARLY' },
    },
}

// fails loud at the point of use sir, not with an undefined plan_id silently reaching Razorpay's
// API (which would surface as a confusing 400 from Razorpay itself, far from the actual cause)
const getRazorpayPlanId = (scope, plan, billingCycle) => {
    const envVarName = ENV_VAR_NAMES[scope]?.[plan]?.[billingCycle]
    if (!envVarName) {
        throw new Error(`No Razorpay plan mapping for scope=${scope} plan=${plan} billingCycle=${billingCycle}`)
    }

    const planId = process.env[envVarName]
    if (!planId) {
        throw new Error(`${envVarName} is not set — run scripts/createRazorpaySubscriptionPlans.js and add the printed plan id to your .env`)
    }

    return planId
}

module.exports = { getRazorpayPlanId, ENV_VAR_NAMES }
