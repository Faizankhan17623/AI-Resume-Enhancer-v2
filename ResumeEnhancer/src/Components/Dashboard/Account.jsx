import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useDispatch, useSelector } from 'react-redux'
import { Link, useNavigate } from 'react-router'
import { Helmet } from 'react-helmet-async'
import { motion, AnimatePresence } from 'motion/react'
import Swal from 'sweetalert2'
import toast from 'react-hot-toast'
import { FaCrown, FaFileAlt, FaComments, FaSignOutAlt, FaBell, FaLock, FaShieldAlt, FaTrash, FaEdit, FaDownload, FaCheck, FaTimes, FaUserFriends, FaCopy, FaGift, FaSync } from 'react-icons/fa'
import DashboardLayout from './DashboardLayout'
import ShareTestimonialCard from './ShareTestimonialCard'
import ReferralDashboardModal from './ReferralDashboardModal'
import Loading from '../extra/Loading'
import IconBtn from '../extra/IconBtn'
import PasswordInput from '../extra/PasswordInput'
import PageTransition from '../extra/PageTransition'
import { GetProfile, UpdateNotificationPrefs, ChangePassword, UpdateFirstName, UpdateLastName, UpdateEmail, UpdateNumber, ExportMyData, GetReferralStats, GetCreditHistory } from '../../Services/operations/User'
import { GetPushSubscriptionStatus, EnablePushNotifications, DisablePushNotifications } from '../../Services/operations/Notification'
import { GetPaymentHistory } from '../../Services/operations/Payment'
import { GetMySubscription, CancelSubscription } from '../../Services/operations/Subscription'
import { LogoutUser, DeleteAccount } from '../../Services/operations/Auth'
import { getInitial, getAvatarColor } from '../../utils/avatar'
import { swalDark, passwordInputClass, passwordLabelClass, passwordErrorClass } from '../../utils/accountShared'
import { formatPlanExpiryDate } from '../../utils/formatDate'

// Support/Admin only sir — a normal User has nothing here worth showing, the badge would
// just be noise ("User" on every single account)
const roleBadge = {
  Admin: 'bg-pink-700/30 text-pink-100 border-pink-700',
  Support: 'bg-blue-700/30 text-blue-25 border-blue-700',
}

// small on/off switch sir — used for notification preferences, shared with RecruiterAccount.jsx
export const Toggle = ({ checked, onChange, label, hint, disabled }) => (
  <div className="flex items-center justify-between py-3">
    <div>
      <p className="text-sm font-medium text-richblack-5">{label}</p>
      {hint && <p className="text-xs text-richblack-400 mt-0.5">{hint}</p>}
    </div>
    <button
      type="button"
      onClick={() => onChange(!checked)}
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      className={`relative w-11 h-6 rounded-full shrink-0 transition-colors duration-200 ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'} ${checked ? 'bg-yellow-50' : 'bg-richblack-600'}`}
    >
      <motion.span
        layout
        transition={{ type: 'spring', stiffness: 500, damping: 30 }}
        className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-richblack-900"
        style={{ x: checked ? 20 : 0 }}
      />
    </button>
  </div>
)

const statusChip = {
  paid: 'bg-caribgreen-700/30 text-caribgreen-25 border-caribgreen-700',
  created: 'bg-yellow-700/30 text-yellow-25 border-yellow-700',
  failed: 'bg-pink-700/30 text-pink-100 border-pink-700',
}

// one inline-editable profile field sir (name/email/phone) — click the pencil, edit, save or
// cancel; onSave returns true/false so the field only exits edit mode on a real success.
// `saving` here still gates the pencil buttons (disabled mid-save), while the actual visible
// loader is the shared full-screen overlay in Account below, driven by the same onSave call
// via its own onLoadingChange param
//
// requirePassword sir, per 2026-11-15 audit — only the Email field sets this. The backend now
// requires currentPassword to change the account email (re-auth before a takeover-sensitive
// change, matching the password-change screen's own pattern), so this field grows one extra
// password input only when that's actually required, instead of every field paying for it.
export const EditableField = ({ label, value, onSave, type = 'text', requirePassword = false }) => {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const [currentPassword, setCurrentPassword] = useState('')
  const [saving, setSaving] = useState(false)

  const startEdit = () => {
    setDraft(value)
    setCurrentPassword('')
    setEditing(true)
  }

  const save = async () => {
    if (draft.trim() === value) {
      setEditing(false)
      return
    }
    setSaving(true)
    const ok = await onSave(draft.trim(), currentPassword)
    setSaving(false)
    if (ok) setEditing(false)
  }

  return (
    <div className="flex items-center justify-between py-3 gap-3">
      <div className="min-w-0 flex-1">
        <p className="text-xs text-richblack-400">{label}</p>
        {editing ? (
          <>
            <input
              type={type}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              aria-label={`Edit ${label}`}
              autoFocus
              className="mt-1 w-full rounded-lg bg-richblack-900 border border-richblack-600 px-3 py-1.5 text-sm text-richblack-5 focus:outline-none focus:border-yellow-50 transition-colors duration-200"
            />
            {requirePassword && (
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Confirm current password"
                aria-label="Confirm current password"
                className="mt-1.5 w-full rounded-lg bg-richblack-900 border border-richblack-600 px-3 py-1.5 text-sm text-richblack-5 placeholder:text-richblack-500 focus:outline-none focus:border-yellow-50 transition-colors duration-200"
              />
            )}
          </>
        ) : (
          <p className="text-sm text-richblack-5 mt-0.5 truncate">{value}</p>
        )}
      </div>
      {editing ? (
        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={save}
            disabled={saving || (requirePassword && !currentPassword)}
            aria-label={`Save ${label}`}
            className="p-2 text-caribgreen-100 hover:bg-richblack-700 rounded-full transition-colors duration-200 cursor-pointer disabled:opacity-50"
          >
            <FaCheck className="text-xs" />
          </button>
          <button
            onClick={() => setEditing(false)}
            disabled={saving}
            aria-label={`Cancel editing ${label}`}
            className="p-2 text-pink-200 hover:bg-richblack-700 rounded-full transition-colors duration-200 cursor-pointer disabled:opacity-50"
          >
            <FaTimes className="text-xs" />
          </button>
        </div>
      ) : (
        <button
          onClick={startEdit}
          aria-label={`Edit ${label}`}
          className="p-2 shrink-0 text-richblack-300 hover:text-yellow-50 hover:bg-richblack-700 rounded-full transition-colors duration-200 cursor-pointer"
        >
          <FaEdit className="text-xs" />
        </button>
      )}
    </div>
  )
}

// invite-a-friend card sir — User-only. A Recruiter equivalent lives at its OWN reachable page,
// Recruiter/RecruiterAccount.jsx (/Recruiter/Account) — this component briefly also tried to
// render for Recruiter accounts here, but PrivateRoute.jsx redirects every Recruiter away from
// /Dashboard/Account before this page ever mounts, so that branch was dead code. Fetches its own
// data independently rather than riding GetProfile, since it's a small, occasionally-viewed
// panel, not something the rest of the app needs on every profile load.
const ReferralCard = ({ token }) => {
  const [stats, setStats] = useState(null)
  const [dashboardOpen, setDashboardOpen] = useState(false)

  useEffect(() => {
    GetReferralStats(token)().then(setStats)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!stats) return null

  const referralUrl = `${window.location.origin}/Signup?ref=${stats.referralCode}`
  const capped = stats.referralCount >= stats.maxReferrals

  return (
    <>
      <div className="rounded-xl bg-richblack-800 shadow-md shadow-richblack-900/10 p-6">
        <h2 className="font-display text-lg text-richblack-5 mb-1 flex items-center gap-2">
          <FaUserFriends className="text-yellow-50 text-base" /> Invite Friends
        </h2>
        <p className="text-xs text-richblack-400 mb-4">
          Share your link — you and your friend each get {stats.bonusCredits} bonus AI credits once they sign up and log in.
        </p>
        <div className="flex items-center gap-2 rounded-lg bg-richblack-900/60 border border-richblack-600 px-4 py-2.5">
          <p className="text-xs text-richblack-200 truncate flex-1">{referralUrl}</p>
          <button
            onClick={() => {
              navigator.clipboard.writeText(referralUrl)
              toast.success('Copied to clipboard')
            }}
            className="text-richblack-300 hover:text-yellow-50 transition-colors duration-200 cursor-pointer shrink-0"
            title="Copy link"
          >
            <FaCopy className="text-sm" />
          </button>
        </div>
        <div className="flex items-center justify-between mt-3">
          <p className="text-xs text-richblack-400">
            {stats.referralCount} of {stats.maxReferrals} referrals used
            {capped && " — you've reached the limit for bonus credits"}
          </p>
          <button
            onClick={() => setDashboardOpen(true)}
            className="text-xs font-semibold text-yellow-50 hover:underline cursor-pointer shrink-0"
          >
            View dashboard
          </button>
        </div>
      </div>
      <ReferralDashboardModal open={dashboardOpen} onClose={() => setDashboardOpen(false)} token={token} />
    </>
  )
}

// shows the user where their bonus credits came from sir — a staff grant (Admin/Support, name
// withheld on purpose, just "our team") or their own referral-signup bonus. Same self-fetch
// pattern as ReferralCard above. Renders nothing if the user has never received a bonus credit.
const sourceLabel = {
  admin_grant: 'Granted by our team',
  referral_bonus: 'Referral signup bonus',
}

const CreditHistoryCard = ({ token }) => {
  const [data, setData] = useState(null)

  useEffect(() => {
    GetCreditHistory(token)().then(setData)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!data || data.entries.length === 0) return null

  return (
    <div className="rounded-xl bg-richblack-800 shadow-md shadow-richblack-900/10 p-6">
      <div className="flex items-center justify-between mb-1">
        <h2 className="font-display text-lg text-richblack-5 flex items-center gap-2">
          <FaGift className="text-yellow-50 text-base" /> Bonus Credit History
        </h2>
        <span className="text-yellow-50 font-mono font-bold text-sm">+{data.totalReceived}</span>
      </div>
      <p className="text-xs text-richblack-400 mb-4">Every bonus credit you've received, and why.</p>
      <div className="divide-y divide-richblack-700">
        {data.entries.map((entry, i) => (
          <div key={i} className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
            <div className="min-w-0">
              <p className="text-sm text-richblack-5">{sourceLabel[entry.source] || 'Bonus credit'}</p>
              {entry.reason && <p className="text-xs text-richblack-400 mt-0.5 truncate">{entry.reason}</p>}
              <p className="text-xs text-richblack-400 mt-0.5">{new Date(entry.date).toDateString()}</p>
            </div>
            <span className="text-caribgreen-100 font-mono font-bold text-sm shrink-0">+{entry.credits}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

// auto-renewal status/cancel card sir — shared by both the User Account page (here) and
// RecruiterAccount.jsx, same as Toggle/EditableField above. Self-fetches via GetMySubscription
// (the backend derives scope from the logged-in account's role, so this component never needs
// to know or care which side it's rendering for) and renders nothing at all if no subscription
// exists yet — a plain one-time-purchase user sees no new UI, matching the auto-renew toggle's
// own "default is unchanged behavior" principle.
export const SubscriptionCard = ({ token }) => {
  const dispatch = useDispatch()
  const { mySubscription, loading } = useSelector((state) => state.subscription)
  const [cancelling, setCancelling] = useState(false)

  useEffect(() => {
    dispatch(GetMySubscription(token))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (loading || !mySubscription) return null

  const statusLabel = {
    created: 'Setting up',
    authenticated: 'Setting up',
    active: 'Active',
    pending: 'Payment pending',
    halted: 'Payment failed — retrying',
    cancelled: 'Cancelled',
    completed: 'Completed',
    expired: 'Expired',
  }[mySubscription.status] || mySubscription.status

  const isCancellable = ['created', 'authenticated', 'active', 'halted'].includes(mySubscription.status)

  const handleCancel = () => {
    Swal.fire({
      ...swalDark,
      title: 'Cancel auto-renewal?',
      html: `Your subscription will stop renewing. You'll keep access until${
        mySubscription.currentEnd ? ` <strong>${formatPlanExpiryDate(mySubscription.currentEnd)}</strong>` : ' the end of your current billing period'
      }, then it will not be charged again.`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Cancel auto-renewal',
      confirmButtonColor: '#C1443C',
    }).then((result) => {
      if (result.isConfirmed) dispatch(CancelSubscription(token, setCancelling))
    })
  }

  return (
    <div className="rounded-xl bg-richblack-800 shadow-md shadow-richblack-900/10 p-6">
      <div className="flex items-center justify-between mb-1">
        <h2 className="font-display text-lg text-richblack-5 flex items-center gap-2">
          <FaSync className="text-caribgreen-100 text-base" /> Auto-renewal
        </h2>
        <span className="px-2.5 py-0.5 text-[10px] font-bold uppercase rounded-full border bg-caribgreen-700/30 text-caribgreen-25 border-caribgreen-700">
          {statusLabel}
        </span>
      </div>
      <p className="text-xs text-richblack-400 mb-4">
        {mySubscription.plan} — billed {mySubscription.billingCycle === 'yearly' ? 'yearly' : 'monthly'}
        {mySubscription.currentEnd && <> · next charge <span className="text-richblack-5">{formatPlanExpiryDate(mySubscription.currentEnd)}</span></>}
      </p>
      {isCancellable && (
        <button
          onClick={handleCancel}
          disabled={cancelling}
          className="px-4 py-2 text-sm font-semibold text-pink-100 border border-pink-700 rounded-full hover:bg-pink-700/20 transition-all duration-200 cursor-pointer disabled:opacity-50"
        >
          {cancelling ? 'Cancelling...' : 'Cancel auto-renewal'}
        </button>
      )}
    </div>
  )
}

const Account = () => {
  const dispatch = useDispatch()
  const navigate = useNavigate()
  const { token } = useSelector((state) => state.auth)
  const { profile, loading } = useSelector((state) => state.profile)
  const { history } = useSelector((state) => state.payment)
  const [changingPassword, setChangingPassword] = useState(false)
  // getValues (not watch) sir for the cross-field password checks below — watch() returns a
  // live-subscribing function the React Compiler can't safely memoize around ("incompatible
  // library" warning); getValues() reads the current value on-demand with no subscription, which
  // is react-hook-form's own recommended shape for a one-off "compare to another field" validate
  // check like this (as opposed to something that needs to re-render as the other field changes)
  const { register: registerPassword, handleSubmit: handlePasswordSubmit, getValues: getPasswordValues, reset: resetPasswordForm, formState: { errors: passwordErrors } } = useForm()

  // one shared full-screen loader sir for every field-level action on this page (name/email/
  // phone edits, notification toggles, password change, data export) — replaces each action's
  // own toast.loading with the real centered spinner. Plain useState here, NOT
  // useMinDurationLoading/useMinDurationFlag — the artificial minimum-visible-duration pattern
  // is Admin-only (per explicit instruction): a User-facing loader shows for exactly as long as
  // the backend actually takes, never padded out to a fixed length the way Admin's filter/tab
  // switches are.
  const [busy, setBusy] = useState(false)
  const [busyLabel, setBusyLabel] = useState('Saving...')

  const withBusyLabel = (label, onLoadingChange) => (next) => {
    if (next) setBusyLabel(label)
    onLoadingChange(next)
  }

  useEffect(() => {
    dispatch(GetProfile(token))
    dispatch(GetPaymentHistory(token))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // real Web Push sir, per direct request — this checks THIS BROWSER's own subscription state,
  // separate from any notify* preference: a user could have granted permission on their phone
  // but not this laptop, so the toggle can't just read off the user object like the email ones do
  const [pushEnabled, setPushEnabled] = useState(false)
  const [pushBusy, setPushBusy] = useState(false)
  useEffect(() => {
    dispatch(GetPushSubscriptionStatus()).then((enabled) => {
      setPushEnabled(enabled)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleTogglePush = async (wantEnabled) => {
    const success = wantEnabled
      ? await dispatch(EnablePushNotifications(token, setPushBusy))
      : await dispatch(DisablePushNotifications(token, setPushBusy))
    if (success) setPushEnabled(wantEnabled)
  }

  const onChangePassword = async (data) => {
    setChangingPassword(true)
    await dispatch(ChangePassword(data.oldPassword, data.newPassword, data.confirmNewPassword, token, () => resetPasswordForm(), withBusyLabel('Updating your password...', setBusy)))
    setChangingPassword(false)
  }

  const handleDeleteAccount = () => {
    Swal.fire({
      ...swalDark,
      title: 'Delete your account?',
      html: 'Your account will be suspended immediately and permanently deleted in 2 days. Log back in before then to undo this.<br/><br/>Type <b>delete my account</b> below to confirm.',
      icon: 'warning',
      input: 'text',
      inputPlaceholder: 'delete my account',
      customClass: { input: 'swal-dark-select' },
      inputValidator: (value) => {
        if ((value || '').trim().toLowerCase() !== 'delete my account') {
          return 'Please type "delete my account" exactly to confirm'
        }
      },
      showCancelButton: true,
      confirmButtonText: 'Delete my account',
      confirmButtonColor: '#C1443C',
    }).then((result) => {
      if (result.isConfirmed) dispatch(DeleteAccount(token, navigate))
    })
  }

  if (loading || !profile) {
    return (
      <DashboardLayout title="My account">
        <Loading text="Loading your account..." />
      </DashboardLayout>
    )
  }

  const { user, plan, activity } = profile
  // credits bar sir — null limit means unlimited
  const creditsPercent = plan.creditsLimit ? Math.min(100, (plan.creditsUsed / plan.creditsLimit) * 100) : 0

  return (
    <DashboardLayout title="My account">
      <Helmet>
        <title>My Account | Resumify</title>
      </Helmet>

      <AnimatePresence>
      {busy && (
        <motion.div
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          className="fixed inset-0 z-[60] flex items-center justify-center bg-[#17140F]/70 backdrop-blur-sm"
        >
          <Loading text={busyLabel} size="compact" />
        </motion.div>
      )}
      </AnimatePresence>

      <PageTransition className="h-full overflow-y-auto max-w-5xl mx-auto px-4 lg:px-6 py-8 space-y-5">

        {/* Profile card sir */}
        <div className="rounded-xl bg-richblack-800 shadow-md shadow-richblack-900/10 p-6 flex flex-col md:flex-row md:items-center gap-6">
          <div
            style={{ backgroundColor: getAvatarColor(user) }}
            className="w-16 h-16 rounded-full flex items-center justify-center shrink-0 text-2xl font-semibold text-white"
          >
            {getInitial(user)}
          </div>
          <div className="flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <p className="font-display text-xl text-richblack-5">{user.firstName} {user.lastName}</p>
              {/* Support/Admin only sir — a plain User sees nothing here, per Faizan's request */}
              {roleBadge[user.role] && (
                <span className={`flex items-center gap-1.5 px-2.5 py-0.5 text-[10px] font-bold uppercase rounded-full border ${roleBadge[user.role]}`}>
                  <FaShieldAlt /> {user.role}
                </span>
              )}
            </div>
            <p className="text-sm text-richblack-300 mt-0.5">{user.email}</p>
            <p className="text-sm text-richblack-400 mt-0.5">{user.CountryCode} {user.number}</p>
          </div>
          <div className="flex flex-col gap-2 text-right">
            <span className="text-xs text-richblack-400">Member since {new Date(user.createdAt).toDateString()}</span>
            <button
              onClick={() => dispatch(LogoutUser(navigate))}
              className="flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold text-pink-100 border border-pink-700 rounded-full hover:bg-pink-700/20 transition-all duration-200 cursor-pointer"
            >
              <FaSignOutAlt /> Logout
            </button>
          </div>
        </div>

        {/* Plan + usage row sir */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">

          {/* Plan card */}
          <div className="rounded-xl bg-richblack-800 shadow-md shadow-richblack-900/10 p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-lg text-richblack-5">Your Plan</h2>
              <span className="flex items-center gap-1.5 px-3 py-1 text-xs font-bold rounded-full bg-yellow-900/15 text-yellow-100">
                <FaCrown /> {plan.name}
              </span>
            </div>

            {/* credits bar sir */}
            <div className="mb-2 flex justify-between text-sm">
              <span className="text-richblack-200">AI credits used</span>
              <span className="text-richblack-5 font-mono font-bold">
                {plan.creditsUsed}{plan.creditsLimit ? ` / ${plan.creditsLimit}` : ' (unlimited)'}
              </span>
            </div>
            {plan.creditsLimit && (
              <div className="w-full h-2.5 rounded-full bg-richblack-700 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-700 ${creditsPercent >= 90 ? 'bg-pink-200' : creditsPercent >= 60 ? 'bg-yellow-50' : 'bg-caribgreen-100'}`}
                  style={{ width: `${creditsPercent}%` }}
                />
              </div>
            )}
            {plan.bonusCredits > 0 && (
              <div className="mt-3 flex justify-between text-sm">
                <span className="text-richblack-200">Bonus credits available</span>
                <span className="text-yellow-50 font-mono font-bold">+{plan.bonusCredits}</span>
              </div>
            )}

            {plan.expiresAt && (
              <p className="mt-4 text-xs text-richblack-300">
                Valid until <span className="text-richblack-5 font-medium">{formatPlanExpiryDate(plan.expiresAt)}</span>
              </p>
            )}

            {plan.key !== 'ProMax' && (
              <Link to="/Pricing" className="inline-block mt-5">
                <IconBtn text="Upgrade plan" customClasses="text-sm" />
              </Link>
            )}
          </div>

          {/* Activity card */}
          <div className="rounded-xl bg-richblack-800 shadow-md shadow-richblack-900/10 p-6">
            <h2 className="font-display text-lg text-richblack-5 mb-5">Your Activity</h2>
            <div className="grid grid-cols-2 gap-4">
              <Link to="/Dashboard/History" className="rounded-lg bg-yellow-900/5 shadow-sm shadow-richblack-900/10 p-4 hover:shadow-md transition-all duration-200">
                <FaFileAlt className="text-blue-100 mb-2" />
                <p className="font-display text-2xl text-richblack-5">{activity.reviewCount}</p>
                <p className="text-xs text-richblack-300 mt-0.5">ATS Reviews</p>
              </Link>
              <Link to="/Dashboard/Chats" className="rounded-lg bg-yellow-900/5 shadow-sm shadow-richblack-900/10 p-4 hover:shadow-md transition-all duration-200">
                <FaComments className="text-caribgreen-100 mb-2" />
                <p className="font-display text-2xl text-richblack-5">{activity.chatCount}</p>
                <p className="text-xs text-richblack-300 mt-0.5">Coach Chats</p>
              </Link>
            </div>
          </div>
        </div>

        {/* Auto-renewal status/cancel sir — self-hides when no subscription exists */}
        <SubscriptionCard token={token} />

        {/* Notification preferences sir — per-type opt-out, all on by default */}
        <div className="rounded-xl bg-richblack-800 shadow-md shadow-richblack-900/10 p-6">
          <h2 className="font-display text-lg text-richblack-5 mb-1 flex items-center gap-2">
            <FaBell className="text-yellow-50 text-base" /> Email Notifications
          </h2>
          <p className="text-xs text-richblack-400 mb-2">Choose which emails you'd like to receive from us.</p>
          <div className="divide-y divide-richblack-700">
            <Toggle
              label="Streak reminders"
              hint="A nudge when your activity streak is about to break"
              checked={user.notifyStreak !== false}
              onChange={(value) => dispatch(UpdateNotificationPrefs({ notifyStreak: value }, token, withBusyLabel('Saving...', setBusy)))}
            />
            <Toggle
              label="Win-back emails"
              hint="A note if you haven't reviewed a resume in a couple weeks"
              checked={user.notifyWinBack !== false}
              onChange={(value) => dispatch(UpdateNotificationPrefs({ notifyWinBack: value }, token, withBusyLabel('Saving...', setBusy)))}
            />
            <Toggle
              label="Weekly digest"
              hint="A weekly summary of your review activity and score progress"
              checked={user.notifyDigest !== false}
              onChange={(value) => dispatch(UpdateNotificationPrefs({ notifyDigest: value }, token, withBusyLabel('Saving...', setBusy)))}
            />
            <Toggle
              label="Monthly resume health check"
              hint="A monthly ATS formatting score for your default resume"
              checked={user.notifyHealthCheck !== false}
              onChange={(value) => dispatch(UpdateNotificationPrefs({ notifyHealthCheck: value }, token, withBusyLabel('Saving...', setBusy)))}
            />
            {user.SubType === 'ProMax' && (
              <Toggle
                label="Interview practice reminders"
                hint="A weekly nudge to run a mock interview if you're on a streak but haven't practiced lately"
                checked={user.notifyInterviewPrep !== false}
                onChange={(value) => dispatch(UpdateNotificationPrefs({ notifyInterviewPrep: value }, token, withBusyLabel('Saving...', setBusy)))}
              />
            )}
          </div>
        </div>

        {/* Real Web Push sir, per direct request — a separate card from Email Notifications
            above since this is per-BROWSER (needs OS permission on this device), not a stored
            user preference. Respects the same notify* flags above once enabled — turning off
            e.g. "Win-back emails" also stops the matching push, see Backend/utils/
            NotificationLog.js's PUSH_PREF_FIELD mapping. */}
        <div className="rounded-xl bg-richblack-800 shadow-md shadow-richblack-900/10 p-6">
          <h2 className="font-display text-lg text-richblack-5 mb-1 flex items-center gap-2">
            <FaBell className="text-yellow-50 text-base" /> Push Notifications
          </h2>
          <p className="text-xs text-richblack-400 mb-2">
            Get a notification on this device even when Resumify isn't open. Uses the same
            preferences above — turn off a category there and its push stops too.
          </p>
          <Toggle
            label="Enable on this device"
            hint={pushEnabled ? "You'll get notifications here even with the site closed." : "Off — you'll only see notifications inside the app."}
            checked={pushEnabled}
            onChange={handleTogglePush}
            disabled={pushBusy}
          />
        </div>

        {/* Invite friends sir — User-only here. A Recruiter has their own reachable equivalent
            at /Recruiter/Account (this page is never reached by a Recruiter, see PrivateRoute) */}
        {user.role === 'User' && <ReferralCard token={token} />}

        {/* Bonus credit history sir — User-only, self-hides when there's nothing to show */}
        {user.role === 'User' && <CreditHistoryCard token={token} />}

        {/* Share a homepage testimonial sir — User-only, mirrors isUser on the backend */}
        {user.role === 'User' && <ShareTestimonialCard />}

        {/* Edit profile sir — inline-editable name/email/phone */}
        <div className="rounded-xl bg-richblack-800 shadow-md shadow-richblack-900/10 p-6">
          <h2 className="font-display text-lg text-richblack-5 mb-1 flex items-center gap-2">
            <FaEdit className="text-yellow-50 text-base" /> Edit Profile
          </h2>
          <p className="text-xs text-richblack-400 mb-2">Click the pencil next to a field to update it.</p>
          <div className="max-w-2xl mx-auto grid grid-cols-1 sm:grid-cols-2 gap-x-8">
            <div className="divide-y divide-richblack-700">
              <EditableField
                label="First name"
                value={user.firstName}
                onSave={(v) => dispatch(UpdateFirstName(v, token, withBusyLabel('Saving...', setBusy)))}
              />
              <EditableField
                label="Last name"
                value={user.lastName}
                onSave={(v) => dispatch(UpdateLastName(v, token, withBusyLabel('Saving...', setBusy)))}
              />
            </div>
            <div className="divide-y divide-richblack-700">
              <EditableField
                label="Email"
                value={user.email}
                type="email"
                requirePassword
                onSave={(v, currentPassword) => dispatch(UpdateEmail(v, currentPassword, token, withBusyLabel('Saving...', setBusy)))}
              />
              <EditableField
                label="Phone number"
                value={user.number}
                type="tel"
                requirePassword
                onSave={(v, currentPassword) => dispatch(UpdateNumber(v, currentPassword, token, withBusyLabel('Saving...', setBusy)))}
              />
            </div>
          </div>
        </div>

        {/* Change password sir — shown for every account now, OAuth accounts included. An
            OAuth signup gets a shared "Oauth123" placeholder hashed in as its starting
            password (see GoogleAuth.js etc), which is what they type as their Current
            Password the first time they set a real one here. */}
        <div className="rounded-xl bg-richblack-800 shadow-md shadow-richblack-900/10 p-6">
          <h2 className="font-display text-lg text-richblack-5 mb-1 flex items-center gap-2">
            <FaLock className="text-yellow-50 text-base" /> Change Password
          </h2>
          <p className="text-xs text-richblack-400 mb-4">Use a strong password you don't use anywhere else.</p>
          {user.provider !== 'local' && (
            <p className="text-xs text-yellow-50 mb-4">
              You signed up with {user.provider.charAt(0).toUpperCase() + user.provider.slice(1)} — your current password is <span className="font-mono">Oauth123</span>. Set a new one below to also enable email/password sign-in.
            </p>
          )}

          <form onSubmit={handlePasswordSubmit(onChangePassword)} className="max-w-md mx-auto space-y-4">
            <div>
              <label className={passwordLabelClass}>Current Password</label>
              <PasswordInput
                inputClass={passwordInputClass}
                register={registerPassword}
                name="oldPassword"
                validation={{ required: "Current password is required" }}
              />
              {passwordErrors.oldPassword && <p className={passwordErrorClass}>{passwordErrors.oldPassword.message}</p>}
            </div>

            <div>
              <label className={passwordLabelClass}>New Password</label>
              <PasswordInput
                inputClass={passwordInputClass}
                register={registerPassword}
                name="newPassword"
                validation={{
                  required: "New password is required",
                  minLength: { value: 8, message: "Minimum 8 characters" },
                  validate: (value) => value !== getPasswordValues("oldPassword") || "New password cannot be the same as your current password"
                }}
              />
              {passwordErrors.newPassword && <p className={passwordErrorClass}>{passwordErrors.newPassword.message}</p>}
            </div>

            <div>
              <label className={passwordLabelClass}>Confirm New Password</label>
              <PasswordInput
                inputClass={passwordInputClass}
                register={registerPassword}
                name="confirmNewPassword"
                validation={{
                  required: "Please confirm the new password",
                  validate: (value) => value === getPasswordValues("newPassword") || "Passwords do not match"
                }}
              />
              {passwordErrors.confirmNewPassword && <p className={passwordErrorClass}>{passwordErrors.confirmNewPassword.message}</p>}
            </div>

            <IconBtn
              type="submit"
              text={changingPassword ? "Updating..." : "Update password"}
              disabled={changingPassword}
              customClasses="text-sm"
            />
          </form>
        </div>

        {/* Payment history sir */}
        <div className="rounded-xl bg-richblack-800 shadow-md shadow-richblack-900/10 p-6">
          <h2 className="font-display text-lg text-richblack-5 mb-4">Payment History</h2>
          {history.length === 0 ? (
            <p className="text-sm text-richblack-300 py-4 text-center">No payments yet — you are on the free plan.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-richblack-400 border-b border-richblack-700">
                    <th className="pb-3 pr-4">Plan</th>
                    <th className="pb-3 pr-4">Amount</th>
                    <th className="pb-3 pr-4">Status</th>
                    <th className="pb-3 pr-4">Order ID</th>
                    <th className="pb-3">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-richblack-700">
                  {history.map((payment) => (
                    <tr key={payment._id} className="text-richblack-100">
                      <td className="py-3 pr-4 font-medium text-richblack-5">{payment.plan}</td>
                      <td className="py-3 pr-4 font-mono">₹{payment.amount / 100}</td>
                      <td className="py-3 pr-4">
                        <span className={`px-2.5 py-0.5 text-[10px] font-bold uppercase rounded-full border ${statusChip[payment.status] || statusChip.created}`}>
                          {payment.status}
                        </span>
                      </td>
                      <td className="py-3 pr-4 font-mono text-xs text-richblack-300">{payment.orderId}</td>
                      <td className="py-3 text-xs text-richblack-300">{new Date(payment.createdAt).toDateString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Export my data sir — GDPR-style self-service dump, distinct from account deletion */}
        <div className="rounded-xl bg-richblack-800 shadow-md shadow-richblack-900/10 p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h2 className="font-display text-lg text-richblack-5 mb-1 flex items-center gap-2">
              <FaDownload className="text-yellow-50 text-base" /> Export My Data
            </h2>
            <p className="text-xs text-richblack-400">
              Download a copy of your reviews, chats, cover letters, resumes, and payment history as a JSON file.
            </p>
          </div>
          <button
            onClick={() => dispatch(ExportMyData(token, withBusyLabel('Preparing your data export...', setBusy)))}
            className="shrink-0 px-4 py-2.5 text-sm font-semibold text-richblack-100 border border-richblack-600 rounded-full hover:bg-richblack-700 hover:text-richblack-5 transition-all duration-200 cursor-pointer"
          >
            Download my data
          </button>
        </div>

        {/* Danger zone sir — suspends immediately, permanently deletes after a 2-day recovery window */}
        <div className="rounded-xl bg-richblack-800 shadow-md shadow-richblack-900/10 p-6 border border-pink-700/40 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h2 className="font-display text-lg text-pink-100 mb-1 flex items-center gap-2">
              <FaTrash className="text-base" /> Delete Account
            </h2>
            <p className="text-xs text-richblack-400">
              This suspends your account right away. It's permanently deleted after 2 days — log back in before then to recover it.
            </p>
          </div>
          <button
            onClick={handleDeleteAccount}
            className="shrink-0 px-4 py-2.5 text-sm font-semibold text-pink-100 border border-pink-700 rounded-full hover:bg-pink-700/20 transition-all duration-200 cursor-pointer"
          >
            Delete my account
          </button>
        </div>
      </PageTransition>
    </DashboardLayout>
  )
}

export default Account
