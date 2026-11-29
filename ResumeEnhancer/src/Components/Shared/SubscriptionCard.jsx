import { useEffect, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import Swal from 'sweetalert2'
import { FaSync } from 'react-icons/fa'
import { GetMySubscription, CancelSubscription } from '../../Services/operations/Subscription'
import { swalDark } from '../../utils/accountShared'
import { formatPlanExpiryDate } from '../../utils/formatDate'

// auto-renewal status/cancel card sir — shared by both the User Account page
// (Dashboard/Account.jsx) and RecruiterAccount.jsx. Self-fetches via GetMySubscription (the
// backend derives scope from the logged-in account's role, so this component never needs to
// know or care which side it's rendering for) and renders nothing at all if no subscription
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
