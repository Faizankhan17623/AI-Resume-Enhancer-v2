import toast from "react-hot-toast";
import { apiConnector } from '../apiConnector.js'
import { logApiError } from '../logApiError.js'
import { setUser } from '../../Slices/authSlice.js'
import { setMySubscription, setLoading } from '../../Slices/subscriptionSlice.js'
import { SubscriptionData } from '../Apis/SubscriptionApi.js'
import { loadRazorpayScript } from '../razorpay.js'

// recurring auto-renewal sir, via Razorpay Subscriptions — a SEPARATE flow from Payment.js's
// BuyPlan / RecruiterPayment.js's BuyRecruiterPlan, which stay untouched for the one-time-order
// option. ONE function serves BOTH User and Recruiter accounts (the backend already derives scope
// from the logged-in user's role, see Backend/controllers/Subscription.js's header comment) — the
// only place that still needs to branch per-scope here is which User field setUser updates
// (SubType vs recruiterPlan), same distinction BuyPlan/BuyRecruiterPlan each hardcode one side of.
const { createsubscription, verifysubscription, cancelsubscription, mysubscription } = SubscriptionData

export function BuySubscription(plan, billingCycle, token, user, onVerified, onLoadingChange) {
    return async (dispatch) => {
        onLoadingChange?.(true, "Setting up your subscription...")
        try {
            const scriptLoaded = await loadRazorpayScript()
            if (!scriptLoaded) {
                throw new Error("Could not load the payment window, check your connection")
            }

            // this also sets the 30-minute subscription-session cookie sir, same mechanics as
            // BuyPlan's create-order step
            const createResponse = await apiConnector("POST", createsubscription, { plan, billingCycle }, {
                Authorization: `Bearer ${token}`
            })

            if (!createResponse.data.success) {
                throw new Error(createResponse.data.message)
            }

            const { subscriptionId, key } = createResponse.data

            const options = {
                key,
                // subscription_id sir — NOT amount/currency/order_id. Razorpay derives both the
                // amount and the recurring schedule from the Plan object server-side once this is
                // set; passing amount/currency alongside it is for a one-time Order only (see
                // Payment.js's BuyPlan) and has no place in subscription-mode checkout.
                subscription_id: subscriptionId,
                name: "Resumify",
                description: `${plan} plan — auto-renews every ${billingCycle === 'yearly' ? 'year' : 'month'}`,
                prefill: {
                    name: `${user?.firstName || ''} ${user?.lastName || ''}`,
                    email: user?.email || ''
                },
                theme: { color: "#FFD60A" },
                modal: {
                    ondismiss: function () {
                        toast("Payment window closed, you have not been charged", { icon: 'ℹ️' })
                    }
                },
                handler: async function (razorpayResponse) {
                    // subscription checkout's handler callback gives razorpay_subscription_id
                    // sir, not razorpay_order_id — matches controllers/Subscription.js's own
                    // verifySubscription destructuring exactly
                    onLoadingChange?.(true, "Verifying your subscription...")
                    try {
                        const verifyResponse = await apiConnector("POST", verifysubscription, {
                            razorpay_payment_id: razorpayResponse.razorpay_payment_id,
                            razorpay_subscription_id: razorpayResponse.razorpay_subscription_id,
                            razorpay_signature: razorpayResponse.razorpay_signature
                        }, {
                            Authorization: `Bearer ${token}`
                        })

                        if (!verifyResponse.data.success) {
                            throw new Error(verifyResponse.data.message)
                        }

                        toast.success(verifyResponse.data.message)

                        // recruiterPlan vs SubType sir — never the same field, same split
                        // BuyPlan/BuyRecruiterPlan each hardcode one side of (see their own
                        // comments); here it's one function for both, so it branches on role
                        dispatch(setUser(
                            user?.role === 'Recruiter'
                                ? { ...user, recruiterPlan: verifyResponse.data.plan }
                                : { ...user, SubType: verifyResponse.data.plan }
                        ))

                        onVerified?.()
                    } catch (error) {
                        logApiError("Error verifying the subscription", error)
                        toast.error(error?.response?.data?.message || "Subscription verification failed")
                    } finally {
                        onLoadingChange?.(false)
                    }
                }
            }

            const razorpayWindow = new window.Razorpay(options)
            razorpayWindow.on("payment.failed", function () {
                toast.error("The payment failed, you have not been charged")
            })
            razorpayWindow.open()
        } catch (error) {
            logApiError("Error starting the subscription", error)
            toast.error(error?.response?.data?.message || "Could not start the subscription")
        } finally {
            onLoadingChange?.(false)
        }
    }
}

export function GetMySubscription(token) {
    return async (dispatch) => {
        dispatch(setLoading(true))
        try {
            const response = await apiConnector("GET", mysubscription, null, {
                Authorization: `Bearer ${token}`
            })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            dispatch(setMySubscription(response.data.subscription))
        } catch (error) {
            logApiError("Error fetching your subscription", error)
        } finally {
            dispatch(setLoading(false))
        }
    }
}

export function CancelSubscription(token, onDone) {
    return async (dispatch) => {
        try {
            const response = await apiConnector("POST", cancelsubscription, null, {
                Authorization: `Bearer ${token}`
            })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            toast.success(response.data.message)
            dispatch(GetMySubscription(token))
            onDone?.(true)
        } catch (error) {
            logApiError("Error cancelling the subscription", error)
            toast.error(error?.response?.data?.message || "Could not cancel the subscription")
            onDone?.(false)
        }
    }
}
