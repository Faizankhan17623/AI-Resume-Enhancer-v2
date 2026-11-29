import { useEffect, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { Helmet } from 'react-helmet-async'
import { motion } from 'motion/react'
import { FaCheckCircle, FaShieldAlt, FaLock, FaSync } from 'react-icons/fa'
import Navbar from '../Home/Navbar'
import Footer from '../Home/Footer'
import Loading from '../extra/Loading'
import { GetAllRecruiterPlans, BuyRecruiterPlan } from '../../Services/operations/RecruiterPayment'
import { BuySubscription } from '../../Services/operations/Subscription'
import { GetProfile } from '../../Services/operations/User'

// Recruiter's own pre-payment review/order-details page sir — same layout as the User side's
// Home/PlanCheckout.jsx, wired to the entirely separate Recruiter plan/payment system instead
// (Backend/utils/RecruiterPlans.js, /recruiter/payment/* routes, Services/operations/RecruiterPayment.js).
const PLAN_LABELS = {
  Pro: 'Pro',
  ProMax: 'Pro Max',
}

const RecruiterPlanCheckout = () => {
  const { planKey } = useParams()
  const [searchParams] = useSearchParams()
  const dispatch = useDispatch()
  const navigate = useNavigate()
  const { user, token } = useSelector((state) => state.auth)

  const [plans, setPlans] = useState([])
  const [loading, setLoading] = useState(true)
  // a failed GetAllRecruiterPlans fetch used to leave `plans` empty, and isInvalidPlan requires
  // plans.length > 0 to fire — so the page fell through to the main render with an undefined
  // plan/cycleData, showing a broken checkout (₹undefined, no Subscribe price) right before a
  // real payment sir, per 2026-11-27 audit. RecruiterPricing.jsx already got this fix.
  const [loadError, setLoadError] = useState(false)
  const initialCycle = searchParams.get('cycle') === 'yearly' ? 'yearly' : 'monthly'
  const [cycle, setCycle] = useState(initialCycle)
  // defaults to 'onetime' sir — same reasoning as PlanCheckout.jsx's own toggle
  const [renewalMode, setRenewalMode] = useState('onetime')
  const [agreed, setAgreed] = useState(false)
  const [buying, setBuying] = useState(false)
  const [buyingText, setBuyingText] = useState('')
  // "now" snapshotted once via useState's lazy initializer sir, same reasoning as
  // Home/PlanCheckout.jsx's nowMs — Date.now() read directly during render (even inside useMemo)
  // is an impure call the React Compiler rejects
  const [nowMs] = useState(() => Date.now())

  // RecruiterRoute already guarantees a logged-in Recruiter got this far sir, see RecruiterPricing.jsx
  useEffect(() => {
    (async () => {
      setLoading(true)
      const result = await dispatch(GetAllRecruiterPlans())
      setPlans(result || [])
      setLoadError(result === null)
      setLoading(false)
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const plan = plans.find((p) => p.key === planKey)
  const cycleData = plan?.billingCycles?.[cycle]

  // DD/MM/YYYY + "7 days, 3 days and 1 day" wording sir, matching PlanCheckout.jsx — per
  // 2026-11-08 audit (copy-consistency finding), extending the 2026-11-08 User-checkout-only
  // change here too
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

  const handleSubscribe = () => {
    // same double-submit guard as PlanCheckout.jsx, per 2026-11-08 audit
    if (!plan || !cycleData || !agreed || buying) return
    setBuying(true)
    const onDone = () => {
      dispatch(GetProfile(token))
      navigate('/Recruiter/Account')
    }
    if (renewalMode === 'autorenew') {
      dispatch(BuySubscription(planKey, cycle, token, user, onDone, handleLoadingChange))
    } else {
      dispatch(BuyRecruiterPlan(planKey, token, user, onDone, handleLoadingChange, cycle))
    }
  }

  const isInvalidPlan = !loading && plans.length > 0 && (!plan || !plan.billingCycles)

  return (
    <div className="min-h-screen w-full bg-richblack-900 flex flex-col">
      <Helmet>
        <title>Recruiter Checkout | Resumify</title>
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
        ) : loadError ? (
          <div className="rounded-xl bg-richblack-800 border border-richblack-700 p-16 text-center flex flex-col items-center">
            <p className="text-richblack-200">Could not load the plans, please try again.</p>
          </div>
        ) : isInvalidPlan ? (
          <div className="rounded-xl bg-richblack-800 border border-richblack-700 p-16 text-center flex flex-col items-center">
            <p className="text-richblack-200">That plan doesn't exist, or isn't a paid plan.</p>
            <button
              onClick={() => navigate('/Recruiter/Account')}
              className="mt-5 px-5 py-2.5 text-sm font-semibold text-richblack-900 bg-yellow-50 rounded-full hover:brightness-110 transition-all duration-200 cursor-pointer"
            >
              Back to your account
            </button>
          </div>
        ) : (
          <>
            <div className="mb-10 text-center">
              <span className="inline-block mb-4 px-3.5 py-1 text-xs font-bold rounded-full bg-richblack-800 text-warm-200 border border-richblack-700">
                RECRUITER CHECKOUT
              </span>
              <h1 className="font-display font-bold text-3xl lg:text-4xl text-richblack-5 tracking-tight">
                Subscribe to {PLAN_LABELS[planKey] || planKey}
              </h1>
              <p className="mt-3 text-richblack-200">Review your plan and billing cycle before you pay.</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-8">
              {['monthly', 'yearly'].map((c) => {
                const data = plan?.billingCycles?.[c]
                if (!data) return null
                const selected = cycle === c
                return (
                  <button
                    key={c}
                    onClick={() => setCycle(c)}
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
                        ₹{data.priceInRupees.toLocaleString('en-IN')}
                      </span>
                      <span className="text-xs text-richblack-300 mb-0.5">/ {c === 'yearly' ? 'year' : 'month'}</span>
                    </div>
                    {/* real per-plan savings sir, computed from this plan's own monthly/yearly
                        prices — Pro and ProMax have different savings %, a single hardcoded
                        number was wrong for one of them (same bug class fixed on RecruiterPricing.jsx,
                        2026-11-08 audit) */}
                    {c === 'yearly' && plan?.billingCycles?.monthly && (
                      <span className="mt-2 inline-block px-2 py-0.5 text-[10px] font-bold rounded-full bg-caribgreen-700/30 text-caribgreen-100">
                        Save {Math.round((1 - data.priceInRupees / (plan.billingCycles.monthly.priceInRupees * 12)) * 100)}% vs monthly
                      </span>
                    )}
                  </button>
                )
              })}
            </div>

            {/* GST line-item removed per direct request (2026-11-07) sir — same reasoning as
                PlanCheckout.jsx: total charged is unchanged, display-only simplification. */}
            <div className="rounded-2xl bg-richblack-800 border border-richblack-700 p-6 mb-6">
              <h2 className="text-sm font-bold text-richblack-5 mb-4">Order details</h2>
              <div className="flex justify-between text-richblack-5 font-bold text-base">
                <span>Recruiter {PLAN_LABELS[planKey] || planKey} — {cycle === 'yearly' ? 'Yearly' : 'Monthly'}</span>
                <span>₹{cycleData?.priceInRupees.toLocaleString('en-IN')}</span>
              </div>
            </div>

            {/* One-time vs auto-renew sir — same toggle/copy pattern as PlanCheckout.jsx, see
                that file's own comments for the full reasoning. */}
            <div className="grid grid-cols-2 gap-3 mb-6">
              <button
                onClick={() => setRenewalMode('onetime')}
                className={`flex items-center justify-center gap-2 rounded-xl p-3 text-sm font-semibold border transition-all duration-200 cursor-pointer ${
                  renewalMode === 'onetime'
                    ? 'bg-richblack-800 border-yellow-50 text-richblack-5'
                    : 'bg-richblack-800/60 border-richblack-700 text-richblack-300 hover:border-richblack-500'
                }`}
              >
                One-time
              </button>
              <button
                onClick={() => setRenewalMode('autorenew')}
                className={`flex items-center justify-center gap-2 rounded-xl p-3 text-sm font-semibold border transition-all duration-200 cursor-pointer ${
                  renewalMode === 'autorenew'
                    ? 'bg-richblack-800 border-yellow-50 text-richblack-5'
                    : 'bg-richblack-800/60 border-richblack-700 text-richblack-300 hover:border-richblack-500'
                }`}
              >
                <FaSync className="text-xs" /> Auto-renew
              </button>
            </div>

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
                    {cycle === 'yearly' ? 'year' : 'month'} automatically until I cancel, for Recruiter{' '}
                    {PLAN_LABELS[planKey] || planKey}, and I've read the Refund Policy.</>
                  : <>I agree this is a one-time charge of ₹{cycleData?.priceInRupees.toLocaleString('en-IN')} for{' '}
                    {cycle === 'yearly' ? 'one year' : 'one month'} of Recruiter {PLAN_LABELS[planKey] || planKey}, and
                    I've read the Refund Policy.</>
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
    </div>
  )
}

export default RecruiterPlanCheckout
