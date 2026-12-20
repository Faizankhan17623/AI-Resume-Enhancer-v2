import { useEffect, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { Helmet } from 'react-helmet-async'
import { motion } from 'motion/react'
import { FaCheckCircle, FaShieldAlt, FaLock, FaSync } from 'react-icons/fa'
import Navbar from './Navbar'
import Footer from './Footer'
import Loading from '../extra/Loading'
import { GetAllPlans } from '../../Services/operations/Payment'
import { BuyPlan } from '../../Services/operations/Payment'
import { BuySubscription } from '../../Services/operations/Subscription'

// pre-payment review/order-details page sir — the separate step the reference screenshots
// showed between "pick a plan" (Pricing.jsx) and actually opening Razorpay: pick monthly vs
// yearly (again, changeable here too), see the exact GST breakdown and total due today, an
// auto-renew disclosure, and a final Subscribe button. All the real purchase logic (Razorpay
// script + create-order + verify) still lives in Services/operations/Payment.js's BuyPlan —
// this page is just a UI wrapper that calls it with the chosen billingCycle.
const PLAN_LABELS = {
  Pro: 'Pro',
  ProMax: 'Pro Max',
}

const PlanCheckout = () => {
  const { planKey } = useParams()
  const [searchParams] = useSearchParams()
  const dispatch = useDispatch()
  const navigate = useNavigate()
  const { plans, loading } = useSelector((state) => state.payment)
  const { user, token, isLoggedIn } = useSelector((state) => state.auth)

  const initialCycle = searchParams.get('cycle') === 'yearly' ? 'yearly' : 'monthly'
  const [cycle, setCycle] = useState(initialCycle)
  // defaults to 'onetime' sir — the existing, proven behavior. A user who never notices or
  // cares about auto-renew gets exactly what they always got.
  const [renewalMode, setRenewalMode] = useState('onetime')
  const [agreed, setAgreed] = useState(false)
  const [buying, setBuying] = useState(false)
  const [buyingText, setBuyingText] = useState('')
  // payment verified sir — shows a full-screen loader for 5s before redirecting to /Dashboard,
  // per direct request, instead of an instant jump straight off the checkout page
  const [paymentDone, setPaymentDone] = useState(false)
  // "now" snapshotted once via useState's lazy initializer sir, not read inline during render —
  // Date.now() called directly in a render body (even inside useMemo) is an impure call the React
  // Compiler rejects; a lazy initializer runs exactly once at mount, which it accepts
  const [nowMs] = useState(() => Date.now())

  useEffect(() => {
    if (!isLoggedIn) {
      navigate('/Login')
      return
    }
    if (plans.length === 0) dispatch(GetAllPlans())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // re-confirm required on a term change sir, per 2026-12-13 audit — without this, checking
  // "I agree" under one cycle/renewalMode then switching to a materially different one (e.g.
  // monthly one-time -> yearly auto-renew) left the box checked and Subscribe immediately
  // clickable for terms the candidate never actually saw checked. Reset directly in each click
  // handler below (setCycle/setRenewalMode) rather than a useEffect, which React's own
  // react-hooks/set-state-in-effect rule flags as an avoidable extra render pass.
  const changeCycle = (c) => { setCycle(c); setAgreed(false) }
  const changeRenewalMode = (mode) => { setRenewalMode(mode); setAgreed(false) }

  const plan = plans.find((p) => p.key === planKey)
  const cycleData = plan?.billingCycles?.[cycle]

  // next-renewal date sir, per direct request (2026-11-08) — DD/MM/YYYY style now, this page
  // only. The actual reminder emails (Backend/utils/PlanExpiryReminderCron.js) still use their
  // own "17 August 2026" style — left untouched per direct request, so this page's date no
  // longer matches those emails' wording exactly, just the day itself.
  const renewalDateFormatted = cycleData
    ? new Date(nowMs + cycleData.validityDays * 24 * 60 * 60 * 1000).toLocaleDateString('en-GB', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      })
    : ''

  const handleLoadingChange = (isLoading, text) => {
    setBuying(isLoading)
    setBuyingText(text || '')
  }

  // 5s success loader sir, per direct request, then on to /Dashboard
  useEffect(() => {
    if (!paymentDone) return
    const timer = setTimeout(() => navigate('/Dashboard'), 5000)
    return () => clearTimeout(timer)
  }, [paymentDone, navigate])

  const handleSubscribe = () => {
    // buying's own setState happens inside the async thunk, one tick after this click sir — a
    // second rapid click before that render lands would otherwise slip through and open two
    // Razorpay sessions. Set it synchronously here too, per 2026-11-08 audit.
    if (!plan || !cycleData || !agreed || buying) return
    setBuying(true)
    if (renewalMode === 'autorenew') {
      dispatch(BuySubscription(planKey, cycle, token, user, () => setPaymentDone(true), handleLoadingChange))
    } else {
      dispatch(BuyPlan(planKey, token, user, () => setPaymentDone(true), handleLoadingChange, cycle))
    }
  }

  // invalid/unknown plan key sir (e.g. someone typed /Checkout/Basic by hand — Basic is free,
  // has no billingCycles, nothing to check out here)
  const isInvalidPlan = !loading && plans.length > 0 && (!plan || !plan.billingCycles)

  return (
    <div className="min-h-screen w-full bg-richblack-900 flex flex-col">
      <Helmet>
        <title>Checkout | Resumify</title>
      </Helmet>
      <Navbar />

      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
        className="flex-1 max-w-3xl mx-auto px-6 py-14 w-full"
      >
        {loading ? (
          <Loading text="Loading the plan..." />
        ) : isInvalidPlan ? (
          <div className="rounded-xl bg-richblack-800 border border-richblack-700 p-16 text-center flex flex-col items-center">
            <p className="text-richblack-200">That plan doesn't exist, or isn't a paid plan.</p>
            <button
              onClick={() => navigate('/Pricing')}
              className="mt-5 px-5 py-2.5 text-sm font-semibold text-richblack-900 bg-yellow-50 rounded-full hover:brightness-110 transition-all duration-200 cursor-pointer"
            >
              Back to pricing
            </button>
          </div>
        ) : (
          <>
            <div className="mb-10 text-center">
              <span className="inline-block mb-4 px-3.5 py-1 text-xs font-bold rounded-full bg-richblack-800 text-warm-200 border border-richblack-700">
                CHECKOUT
              </span>
              <h1 className="font-display font-bold text-3xl lg:text-4xl text-richblack-5 tracking-tight">
                Subscribe to {PLAN_LABELS[planKey] || planKey}
              </h1>
              <p className="mt-3 text-richblack-200">Review your plan and billing cycle before you pay.</p>
            </div>

            {/* Monthly / Yearly selectable cards sir — same idea as the reference screenshots'
                checkout step, letting the candidate change their mind about cycle right here too */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-8">
              {['monthly', 'yearly'].map((c) => {
                const data = plan?.billingCycles?.[c]
                if (!data) return null
                const selected = cycle === c
                return (
                  <button
                    key={c}
                    onClick={() => changeCycle(c)}
                    className={`text-left rounded-2xl p-5 border transition-all duration-200 cursor-pointer ${
                      selected
                        ? 'bg-richblack-800 border-yellow-50 shadow-[0_0_30px_-12px_rgba(111,191,168,0.35)]'
                        : 'bg-richblack-800 border-richblack-700 hover:border-richblack-500'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-richblack-5 capitalize">{c}</span>
                      {selected && <FaCheckCircle className="text-caribgreen-100" />}
                    </div>
                    <div className="mt-2 flex items-end gap-1">
                      <span className="text-2xl font-extrabold text-richblack-5 font-mono">
                        {/* both cycles show the BASE price sir, matching Pricing.jsx — GST +
                            service charge only shown in the Order details breakdown below,
                            never here. Yearly moved onto this same base+GST+service structure
                            on 2026-11-08, same as monthly already was. */}
                        ₹{data.basePriceInRupees.toLocaleString('en-IN')}
                      </span>
                      <span className="text-xs text-richblack-300 mb-0.5">/ {c === 'yearly' ? 'year' : 'month'}</span>
                    </div>
                    {/* real per-plan savings sir, computed from this plan's own monthly/yearly
                        prices instead of a hardcoded number — matches the fix applied to
                        RecruiterPlanCheckout.jsx on the same audit pass */}
                    {c === 'yearly' && plan?.billingCycles?.monthly && (
                      <span className="mt-2 inline-block px-2 py-0.5 text-[10px] font-bold rounded-full bg-caribgreen-700/30 text-caribgreen-100">
                        Save {Math.round((1 - data.priceInRupees / (plan.billingCycles.monthly.priceInRupees * 12)) * 100)}% vs monthly
                      </span>
                    )}
                  </button>
                )
              })}
            </div>

            {/* Order details sir — base + 18% GST + a flat service charge shown as separate lines
                above the total. Both monthly and yearly now use this same buildCycle structure
                (see Backend/utils/Plans.js) — yearly moved off the old flat-total scheme on
                2026-11-08, once the user set a real yearly base + its own service charge. */}
            <div className="rounded-2xl bg-richblack-800 border border-richblack-700 p-6 mb-6">
              <h2 className="text-sm font-bold text-richblack-5 mb-4">Order details</h2>
              <div className="flex justify-between text-richblack-5 font-bold text-base">
                <span>{PLAN_LABELS[planKey] || planKey} — {cycle === 'yearly' ? 'Yearly' : 'Monthly'}</span>
                <span>₹{cycleData?.priceInRupees.toLocaleString('en-IN')}</span>
              </div>
              {cycleData && (
                <div className="mt-4 pt-4 border-t border-richblack-700 space-y-2 text-sm">
                  <div className="flex justify-between text-richblack-300">
                    <span>Base price</span>
                    <span>₹{cycleData.basePriceInRupees.toLocaleString('en-IN')}</span>
                  </div>
                  <div className="flex justify-between text-richblack-300">
                    <span>GST (18%)</span>
                    <span>₹{cycleData.gstInRupees.toLocaleString('en-IN')}</span>
                  </div>
                  {cycleData.serviceChargeInRupees > 0 && (
                    <div className="flex justify-between text-richblack-300">
                      <span>Service charge</span>
                      <span>₹{cycleData.serviceChargeInRupees.toLocaleString('en-IN')}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-richblack-5 font-bold pt-2 border-t border-richblack-700">
                    <span>Total</span>
                    <span>₹{cycleData.priceInRupees.toLocaleString('en-IN')}</span>
                  </div>
                </div>
              )}
            </div>

            {/* One-time vs auto-renew sir — two-option choice, defaults to one-time (the
                existing, proven behavior). Auto-renew calls BuySubscription (Razorpay
                Subscriptions, a real recurring mandate) instead of BuyPlan's one-time Order. */}
            <div className="grid grid-cols-2 gap-3 mb-6">
              <button
                onClick={() => changeRenewalMode('onetime')}
                className={`flex items-center justify-center gap-2 rounded-xl p-3 text-sm font-semibold border transition-all duration-200 cursor-pointer ${
                  renewalMode === 'onetime'
                    ? 'bg-richblack-800 border-yellow-50 text-richblack-5'
                    : 'bg-richblack-800/60 border-richblack-700 text-richblack-300 hover:border-richblack-500'
                }`}
              >
                One-time
              </button>
              <button
                onClick={() => changeRenewalMode('autorenew')}
                className={`flex items-center justify-center gap-2 rounded-xl p-3 text-sm font-semibold border transition-all duration-200 cursor-pointer ${
                  renewalMode === 'autorenew'
                    ? 'bg-richblack-800 border-yellow-50 text-richblack-5'
                    : 'bg-richblack-800/60 border-richblack-700 text-richblack-300 hover:border-richblack-500'
                }`}
              >
                <FaSync className="text-xs" /> Auto-renew
              </button>
            </div>

            {/* Auto-renew disclosure sir — copy flips entirely based on renewalMode. One-time:
                a Razorpay Order, not a subscription API — disclosure of what happens at the END
                of the cycle, not an actual recurring mandate (unchanged from before this toggle
                existed). Auto-renew: a REAL Razorpay Subscription mandate — yearly here means a
                genuine once-a-year recurring re-charge, a functionally different thing from the
                one-time yearly option's single upfront payment, so this must say so plainly and
                never let a user think the two are the same. */}
            {renewalMode === 'autorenew' ? (
              <div className="rounded-2xl bg-richblack-800/60 border border-richblack-700 p-5 mb-6 flex gap-3">
                <FaSync className="text-caribgreen-100 mt-0.5 shrink-0" />
                <p className="text-xs text-richblack-300 leading-relaxed">
                  This sets up automatic {cycle === 'yearly' ? 'yearly' : 'monthly'} billing: Razorpay will
                  charge you ₹{cycleData?.priceInRupees.toLocaleString('en-IN')} every{' '}
                  {cycle === 'yearly' ? 'year' : 'month'} until you cancel — this is a real recurring mandate,
                  not a one-time payment.{' '}
                  {cycle === 'yearly' && (
                    <>A yearly auto-renew charge is one real payment per year, not a single upfront year like the
                    one-time yearly option above. </>
                  )}
                  You can cancel anytime from your account — you'll keep access until the period you already
                  paid for ends.
                </p>
              </div>
            ) : (
              <div className="rounded-2xl bg-richblack-800/60 border border-richblack-700 p-5 mb-6 flex gap-3">
                <FaShieldAlt className="text-warm-200 mt-0.5 shrink-0" />
                <p className="text-xs text-richblack-300 leading-relaxed">
                  This is a one-time charge for your {cycle === 'yearly' ? 'full year' : 'month'} of access.
                  Your plan will not renew automatically — it's valid until{' '}
                  <strong className="text-richblack-100">{renewalDateFormatted}</strong>. We'll email you
                  7 days, 3 days and 1 day before that date, and again on the day it expires, so you can renew at the
                  then-current price of ₹{cycleData?.priceInRupees.toLocaleString('en-IN')}. No card is stored.
                </p>
              </div>
            )}

            {/* Payment method sir */}
            <div className="rounded-2xl bg-richblack-800 border border-richblack-700 p-5 mb-6">
              <h2 className="text-sm font-bold text-richblack-5 mb-2">Payment method</h2>
              <p className="text-xs text-richblack-300">
                Cards, UPI, netbanking and wallets via Razorpay's secure checkout — you'll pick one on the next step.
              </p>
            </div>

            <label className="flex items-start gap-2.5 mb-6 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={agreed}
                onChange={(e) => setAgreed(e.target.checked)}
                className="mt-1 accent-yellow-50 cursor-pointer"
              />
              <span className="text-xs text-richblack-300 leading-relaxed">
                {renewalMode === 'autorenew'
                  ? <>I agree to be charged ₹{cycleData?.priceInRupees.toLocaleString('en-IN')} every{' '}
                    {cycle === 'yearly' ? 'year' : 'month'} automatically until I cancel, for{' '}
                    {PLAN_LABELS[planKey] || planKey}, and I've read the Refund Policy.</>
                  : <>I agree this is a one-time charge of ₹{cycleData?.priceInRupees.toLocaleString('en-IN')} for{' '}
                    {cycle === 'yearly' ? 'one year' : 'one month'} of {PLAN_LABELS[planKey] || planKey}, and I've read
                    the Refund Policy.</>
                }
              </span>
            </label>

            <button
              onClick={handleSubscribe}
              disabled={!agreed || buying}
              className="w-full py-3 text-sm font-bold rounded-full bg-yellow-50 text-richblack-900 hover:brightness-110 transition-all duration-200 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center gap-2"
            >
              <FaLock className="text-xs" />
              {buying
                ? (buyingText || 'Setting up...')
                : renewalMode === 'autorenew'
                  ? `Subscribe — ₹${cycleData?.priceInRupees.toLocaleString('en-IN') || ''}/${cycle === 'yearly' ? 'yr' : 'mo'}`
                  : `Subscribe — ₹${cycleData?.priceInRupees.toLocaleString('en-IN') || ''}`}
            </button>
          </>
        )}
      </motion.div>

      <Footer />

      {/* success loader sir, per direct request (2026-11-08) — full-screen overlay for 5s after
          verification succeeds, then on to /Dashboard (see the paymentDone effect above), instead
          of an instant redirect straight off this page.
          Literal dark color sir, NOT bg-richblack-900 — that token flips to a pale cream in light
          mode (see index.css's :root override), which made this overlay render as a near-
          invisible wash with the checkout page ghosting through underneath it in light mode.
          This overlay's whole job is to solidly block the page regardless of theme, so it needs
          a color that stays dark in both. */}
      {paymentDone && (
        <div className="fixed inset-0 z-[60] flex flex-col items-center justify-center gap-4 bg-[#17140F]/95 backdrop-blur-sm">
          <FaCheckCircle className="text-5xl text-caribgreen-100" />
          <div className="w-14 h-14 border-4 border-yellow-50 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-[#F3EFE6] font-semibold text-lg">Payment successful — taking you to your dashboard...</p>
        </div>
      )}
    </div>
  )
}

export default PlanCheckout
