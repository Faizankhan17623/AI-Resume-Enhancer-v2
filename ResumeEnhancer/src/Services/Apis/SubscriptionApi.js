import BASE_URL from '../../utils/backendUrl'

// one shared endpoint map for BOTH User and Recruiter auto-renewal sir, unlike
// PaymentApi.js/RecruiterPaymentApi.js's deliberate split — these routes genuinely are shared
// on the backend (Backend/Routes/Subscription.js), scope is derived server-side from the
// logged-in user's role, never sent by the client
export const SubscriptionData = {
    createsubscription: BASE_URL + "/subscriptions",
    verifysubscription: BASE_URL + "/subscriptions/verify",
    cancelsubscription: BASE_URL + "/subscriptions/cancel",
    mysubscription: BASE_URL + "/subscriptions/mine",
}
