// Subscription schemas sir — see controllers/Subscription.js. `scope` is validated here as a
// request-shape check only; the controller never TRUSTS a client-supplied scope for which User
// fields to update, it always re-derives scope from req.User.role server-side (see that
// controller's own comment). This schema just rejects a malformed body with a 400 before the
// controller runs, same division of labor as every other validate()'d route.

const { z } = require('zod')

const scope = z.enum(['User', 'Recruiter'], { error: 'Please pick a valid plan scope' })
const plan = z.enum(['Pro', 'ProMax'], { error: 'Please pick a valid plan' })
const billingCycle = z.enum(['monthly', 'yearly'], { error: 'Please pick monthly or yearly billing' })

const createSubscriptionSchema = z.object({ scope, plan, billingCycle })

const verifySubscriptionSchema = z.object({
    razorpay_payment_id: z.string().min(1, 'Payment id is required'),
    razorpay_subscription_id: z.string().min(1, 'Subscription id is required'),
    razorpay_signature: z.string().min(1, 'Signature is required'),
})

module.exports = {
    createSubscriptionSchema,
    verifySubscriptionSchema,
}
