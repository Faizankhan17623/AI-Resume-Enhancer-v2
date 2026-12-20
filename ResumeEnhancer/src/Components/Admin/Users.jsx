import { useState, useEffect } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { useSearchParams } from 'react-router'
import { Helmet } from 'react-helmet-async'
import { motion, AnimatePresence } from 'motion/react'
import Swal from 'sweetalert2'
import { FaSearch, FaTrash, FaBan, FaUndo, FaCoins, FaWrench, FaFileDownload, FaGift, FaSkullCrossbones } from 'react-icons/fa'
import AdminLayout from './AdminLayout'
import { swalDark } from '../../utils/accountShared'
import Loading from '../extra/Loading'
import PageTransition from '../extra/PageTransition'
import Pagination from '../extra/Pagination'
import { useMinDurationFlag } from '../../Hooks/useMinDurationFlag'
import { GetUsers, UpdateUserRole, BulkUpdateUserRole, UpdateUserPlan, AdjustCredits, GrantCreditsToAll, BanUser, BulkBanUsers, BulkSendWinBackEmail, BulkDeleteUsers, DeleteUser, PermanentlySuspendSupport } from '../../Services/operations/Admin'
import { downloadCsv } from '../../utils/csvExport'
import { getProviderMeta } from '../../utils/authProvider'
import UserDetailModal from './UserDetailModal'

const USER_CSV_COLUMNS = [
  { key: 'firstName', label: 'First name' },
  { key: 'lastName', label: 'Last name' },
  { key: 'email', label: 'Email' },
  { key: 'role', label: 'Role' },
  { key: 'plan', label: 'Plan' },
  { key: 'signUpMethod', label: 'Sign-up method' },
  { key: 'credits', label: 'Credits used' },
  { key: 'status', label: 'Status' },
  { key: 'joined', label: 'Joined' },
]

// common ban reasons sir, per direct request — a quick pick instead of retyping the same
// explanation every time. SweetAlert2's <select> input returns the OBJECT KEY on selection, not
// the display label, so each key here is already the exact string that gets stored as the ban
// reason — no separate mapping step needed. 'other' is the one key handleBan treats specially
// (opens the existing freeform textarea instead of using the key literally).
const SUSPENSION_REASON_PRESETS = {
  'Spam or abusive behavior on the platform': 'Spam or abuse',
  'Fraudulent activity (fake payments, referral abuse, etc.)': 'Fraudulent activity',
  'Violation of the platform\'s terms of service': 'Terms of service violation',
  'Multiple fake/duplicate accounts': 'Multiple fake accounts',
  'Harassment of another user or staff member': 'Harassment',
  other: 'Other — type your own reason',
}

// Support only ever sees User/Recruiter accounts sir (matches the backend's own restriction in
// Admin.js's getUsers — a Support caller filtering by role=Support there now falls back to the
// allowed set anyway, but the option shouldn't even be offered in the first place)
const ADMIN_ROLE_FILTER_OPTIONS = [
  { value: '', label: 'All' },
  { value: 'User', label: 'Users' },
  { value: 'Support', label: 'Support' },
  { value: 'Recruiter', label: 'Recruiter' },
]
const SUPPORT_ROLE_FILTER_OPTIONS = [
  { value: '', label: 'All' },
  { value: 'User', label: 'Users' },
  { value: 'Recruiter', label: 'Recruiter' },
]

const Users = () => {
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [roleFilter, setRoleFilter] = useState('')
  const [selected, setSelected] = useState([])
  const [grantingCredits, setGrantingCredits] = useState(false)
  // one shared full-screen loader sir for every row-level/bulk mutation on this page (role
  // change, plan change, credit grant, ban/restore, permanent suspend, delete) — replaces each
  // action's own toast.loading with the real centered spinner, same withBusyLabel-style pattern
  // Dashboard/Account.jsx already uses.
  const [rowBusy, setRowBusy] = useState(false)
  const [rowBusyLabel, setRowBusyLabel] = useState('Working...')
  const withRowBusy = (label) => (next) => {
    if (next) setRowBusyLabel(label)
    setRowBusy(next)
  }
  const [searchParams, setSearchParams] = useSearchParams()
  // opens straight to a user's detail drawer sir when arriving from the global admin
  // search (?highlight=<userId>) — the modal fetches by id, so it doesn't matter whether
  // that user is even on the currently loaded page. Lazy init, not an effect, since the
  // param is already known synchronously at mount
  const [detailUserId, setDetailUserId] = useState(() => searchParams.get('highlight'))
  // shows a real loader for at least 4s on a role-filter switch sir — the plain
  // {loading && users.length === 0} check below never re-fires here since the PREVIOUS filter's
  // list is still populated while the new one loads, so a switch used to just silently swap
  // the table with no feedback at all
  const [switchingRole, triggerSwitchingRole] = useMinDurationFlag(4000)
  const dispatch = useDispatch()
  const { token, user: me } = useSelector((state) => state.auth)
  const { users, usersPagination, loading, fetchErrors } = useSelector((state) => state.admin)
  const isAdmin = me?.role === 'Admin'
  const roleFilterOptions = isAdmin ? ADMIN_ROLE_FILTER_OPTIONS : SUPPORT_ROLE_FILTER_OPTIONS
  // only rows an admin can actually act on sir — same rule as the single-row ban button
  const selectableIds = users.filter((row) => row._id !== me?.id).map((row) => row._id)
  const allSelected = selectableIds.length > 0 && selectableIds.every((id) => selected.includes(id))

  useEffect(() => {
    dispatch(GetUsers(token, page, search, roleFilter))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, roleFilter])

  useEffect(() => {
    if (searchParams.get('highlight')) {
      setSearchParams((prev) => {
        prev.delete('highlight')
        return prev
      }, { replace: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleSearch = (e) => {
    e.preventDefault()
    setPage(1)
    setSelected([])
    dispatch(GetUsers(token, 1, search, roleFilter))
  }

  const handleRoleFilterChange = (e) => {
    triggerSwitchingRole()
    setRoleFilter(e.target.value)
    setPage(1)
    setSelected([])
  }

  const handlePageChange = (nextPage) => {
    setPage(nextPage)
    setSelected([])
  }

  const toggleSelectAll = () => {
    setSelected(allSelected ? [] : selectableIds)
  }

  const toggleSelectOne = (userId) => {
    setSelected((prev) => prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId])
  }

  const handleBulkBan = async (banned) => {
    if (banned) {
      // same rule as the single-row suspend above sir — a reason is required whenever the
      // selection includes a Support account (matches the backend's own check in
      // Admin.js's bulkBanUsers)
      const includesSupport = users.some((row) => selected.includes(row._id) && row.role === 'Support')
      const { value, isConfirmed } = await Swal.fire({
        ...swalDark,
        title: `Suspend ${selected.length} account${selected.length === 1 ? '' : 's'}?`,
        html: includesSupport ? 'This selection includes a Support account — they get exactly ONE appeal, ever, before this becomes final.' : undefined,
        input: 'text',
        inputPlaceholder: 'Reason for the ban',
        customClass: { input: 'swal-dark-select' },
        inputValidator: includesSupport
          ? (value) => (!value || !value.trim()) ? 'A reason is required when the selection includes a Support account' : undefined
          : undefined,
        showCancelButton: true,
        confirmButtonText: 'Suspend all',
        confirmButtonColor: '#C1443C',
      })
      if (!isConfirmed) return
      dispatch(BulkBanUsers(selected, true, value || '', token, page, search, roleFilter, withRowBusy('Suspending accounts...')))
    } else {
      const { isConfirmed } = await Swal.fire({
        ...swalDark,
        title: `Restore ${selected.length} account${selected.length === 1 ? '' : 's'}?`,
        showCancelButton: true,
        confirmButtonText: 'Restore all',
      })
      if (!isConfirmed) return
      dispatch(BulkBanUsers(selected, false, '', token, page, search, roleFilter, withRowBusy('Restoring accounts...')))
    }
    setSelected([])
  }

  // role is only ever 'Support' now sir — the backend enforces the same one-transition-only
  // rule (see Backend/controllers/Admin.js's bulkUpdateUserRole), this is just the confirm dialog
  const handleBulkRoleChange = async (role) => {
    const { isConfirmed } = await Swal.fire({
      ...swalDark,
      title: `Promote ${selected.length} account${selected.length === 1 ? '' : 's'} to Support?`,
      showCancelButton: true,
      confirmButtonText: 'Promote to Support',
    })
    if (!isConfirmed) return
    dispatch(BulkUpdateUserRole(selected, role, token, page, search, roleFilter, withRowBusy(`Moving accounts to ${role}...`)))
    setSelected([])
  }

  // manual on-demand trigger of the same win-back nudge the 14-day-inactivity cron already
  // sends automatically sir, per direct request — no confirm dialog needed, sending an email
  // reminder is non-destructive unlike ban/role-change above
  const handleBulkNudge = () => {
    dispatch(BulkSendWinBackEmail(selected, token, page, search, roleFilter, withRowBusy('Sending emails...')))
    setSelected([])
  }

  // ask how many bonus credits to grant this one user sir — bonus-only, positive amounts only,
  // always emails the user. Matches handleGrantCreditsToAll below, just scoped to one row.
  const handleCredits = async (target) => {
    const { value } = await Swal.fire({
      ...swalDark,
      title: 'Grant bonus credits',
      html: `
        <p style="font-size:13px;color:#B8B0A0;margin-bottom:10px;">${target.email} has used ${target.count} credits so far. This grants bonus credits and emails them.</p>
        <input id="swal-credits" type="number" min="1" placeholder="How many credits to give?" class="swal2-input" style="margin:0 0 8px;">
        <input id="swal-reason" type="text" placeholder="Reason (optional, shown in the bonus email)" class="swal2-input" style="margin:0;">
      `,
      showCancelButton: true,
      focusConfirm: false,
      confirmButtonText: 'Grant credits',
      preConfirm: () => ({
        credits: parseInt(document.getElementById('swal-credits').value),
        reason: document.getElementById('swal-reason').value,
      }),
    })
    if (value?.credits > 0) dispatch(AdjustCredits(target._id, value.credits, value.reason, token, page, search, roleFilter, withRowBusy('Granting bonus credits...')))
  }

  // broadcast a bonus to every User account sir — the strongest confirm dialog in this file,
  // matches the blast radius (every user gets an email + a credit change in one shot)
  const handleGrantCreditsToAll = async () => {
    const { value } = await Swal.fire({
      ...swalDark,
      title: 'Grant bonus credits to ALL users',
      html: `
        <p style="font-size:13px;color:#B8B0A0;margin-bottom:10px;">Every User account gets this many bonus credits, and an email notifying them. This cannot be undone.</p>
        <input id="swal-credits" type="number" min="1" placeholder="0" class="swal2-input" style="margin:0 0 8px;">
        <input id="swal-reason" type="text" placeholder="Reason (optional, shown in the email)" class="swal2-input" style="margin:0;">
      `,
      showCancelButton: true,
      focusConfirm: false,
      confirmButtonText: 'Grant to everyone',
      confirmButtonColor: '#C1443C',
      preConfirm: () => ({
        credits: parseInt(document.getElementById('swal-credits').value),
        reason: document.getElementById('swal-reason').value,
      }),
    })
    if (!value?.credits || value.credits <= 0) return

    const confirm = await Swal.fire({
      ...swalDark,
      title: `Really grant ${value.credits} credits to every user?`,
      text: 'This is your last chance to cancel.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Yes, grant it',
      confirmButtonColor: '#C1443C',
    })
    if (!confirm.isConfirmed) return

    setGrantingCredits(true)
    const result = await dispatch(GrantCreditsToAll(value.credits, value.reason, token))
    setGrantingCredits(false)

    if (result) {
      Swal.fire({
        ...swalDark,
        icon: 'success',
        title: 'Credits granted',
        text: result,
        confirmButtonText: 'Done',
      })
    }
  }

  const handleBan = async (target) => {
    if (target.isBanned) {
      // confirm before restoring sir, per 2026-12-13 audit — every sibling action on this page
      // (bulk restore, suspend, delete) already confirms first; this one didn't, so a misclick
      // on a densely packed action row instantly un-banned a fraud/abuse account with no undo
      const { isConfirmed } = await Swal.fire({
        ...swalDark,
        title: `Restore ${target.email}?`,
        showCancelButton: true,
        confirmButtonText: 'Restore',
      })
      if (!isConfirmed) return
      dispatch(BanUser(target._id, false, '', token, page, search, roleFilter, withRowBusy('Restoring the account...')))
      return
    }
    // Support is one-way sir (see the role <select>'s own disabled state above) — suspension is
    // the only path off a Support account from here on, and the backend now requires a reason
    // for that specific case (Backend/controllers/Admin.js's banUser). Enforced here too so the
    // prompt itself explains why, instead of a generic error toast after a blank submit.
    const isSupportTarget = target.role === 'Support'

    // preset picker first sir, per direct request — a dropdown of common ban reasons plus an
    // "Other" fallback that opens the existing freeform textarea. Two separate Swal.fire calls
    // rather than one combined dialog: SweetAlert2's own input types are mutually exclusive
    // (can't show a <select> AND a <textarea> in one prompt), and this keeps the common case
    // (pick a preset, done) to a single click instead of always showing a textarea to edit.
    const { value: presetChoice, isConfirmed: pickedPreset } = await Swal.fire({
      ...swalDark,
      title: `Suspend ${target.email}?`,
      html: isSupportTarget ? 'Support accounts get exactly ONE appeal, ever, before this becomes final.' : undefined,
      input: 'select',
      inputOptions: SUSPENSION_REASON_PRESETS,
      inputPlaceholder: 'Choose a reason',
      customClass: { input: 'swal-dark-select' },
      inputValidator: (value) => (!value) ? 'Pick a reason, or choose Other to type your own' : undefined,
      showCancelButton: true,
      confirmButtonText: 'Next',
      confirmButtonColor: '#C1443C',
    })
    if (!pickedPreset) return

    let reason = presetChoice
    if (presetChoice === 'other') {
      const { value, isConfirmed } = await Swal.fire({
        ...swalDark,
        title: `Suspend ${target.email}?`,
        input: 'text',
        inputPlaceholder: 'Reason for the ban',
        customClass: { input: 'swal-dark-select' },
        inputValidator: isSupportTarget
          ? (value) => (!value || !value.trim()) ? 'A reason is required when suspending a Support account' : undefined
          : undefined,
        showCancelButton: true,
        confirmButtonText: 'Suspend',
        confirmButtonColor: '#C1443C',
      })
      if (!isConfirmed) return
      reason = value || ''
    }

    dispatch(BanUser(target._id, true, reason, token, page, search, roleFilter, withRowBusy('Suspending the account...')))
  }

  // standalone permanent-suspend sir — no pending appeal required first, unlike the "Reject
  // appeal" action in UserDetailModal.jsx (the other path to this same state, for when an
  // appeal was already filed). Support-only, since that's the only role this whole one-way/
  // suspend-only/one-appeal policy applies to.
  const handlePermanentlySuspend = async (target) => {
    const { value, isConfirmed } = await Swal.fire({
      ...swalDark,
      title: `Permanently suspend ${target.email}?`,
      html: 'This is final — no appeal will be offered, even if none has been submitted yet. The account can still log in, but every page will show only the permanent-suspension notice.',
      input: 'text',
      inputPlaceholder: 'Reason for the permanent suspension',
      customClass: { input: 'swal-dark-select' },
      inputValidator: (value) => (!value || !value.trim()) ? 'A reason is required' : undefined,
      showCancelButton: true,
      confirmButtonText: 'Permanently suspend',
      confirmButtonColor: '#C1443C',
    })
    if (isConfirmed) dispatch(PermanentlySuspendSupport(target._id, value, token, page, search, roleFilter, withRowBusy('Permanently suspending the account...')))
  }

  // deliberate, explicit action sir — not a casual dropdown, since this is revenue-adjacent
  // (fixing a failed webhook, honoring a refund, a manual giveaway)
  const handleFixPlan = async (target) => {
    const { value: plan, isConfirmed } = await Swal.fire({
      ...swalDark,
      title: `Set ${target.email}'s plan`,
      text: `Current plan: ${target.SubType === 'ProMax' ? 'Pro Max' : (target.SubType || 'Basic')}. Only do this for refunds, failed webhooks, or giveaways.`,
      input: 'select',
      inputOptions: { Basic: 'Basic', Pro: 'Pro', ProMax: 'Pro Max' },
      inputValue: target.SubType || 'Basic',
      customClass: { input: 'swal-dark-select' },
      showCancelButton: true,
      confirmButtonText: 'Set plan',
    })
    if (isConfirmed && plan) dispatch(UpdateUserPlan(target._id, plan, token, page, search, roleFilter, withRowBusy('Updating the plan...')))
  }

  // exports just the currently-loaded page sir — matches the current search/role filter,
  // not the whole database, since this is client-side from data already on screen
  const handleExportCsv = () => {
    const rows = users.map((row) => ({
      firstName: row.firstName,
      lastName: row.lastName,
      email: row.email,
      role: row.role,
      plan: row.SubType === 'ProMax' ? 'Pro Max' : (row.SubType || 'Basic'),
      signUpMethod: getProviderMeta(row.provider).label,
      credits: row.count,
      status: row.isBanned ? 'Banned' : (row.Verified ? 'Active' : 'Unverified'),
      joined: new Date(row.createdAt).toLocaleDateString(),
    }))
    downloadCsv(`users-page-${page}.csv`, rows, USER_CSV_COLUMNS)
  }

  // the most destructive bulk action on this page sir — every job/application/invite/chat/
  // review the selection owns goes with it (same cascade as the single-row delete above, see
  // Backend/controllers/Admin.js's bulkDeleteUsers). Typing the exact count is a higher bar than
  // the single-delete's plain confirm, on purpose, since a bulk click affects N accounts at once.
  const handleBulkDelete = async () => {
    const { value, isConfirmed } = await Swal.fire({
      ...swalDark,
      title: `Delete ${selected.length} account${selected.length === 1 ? '' : 's'}?`,
      html: `Their chats, reviews, and (if Recruiter) jobs/applications go too. This cannot be undone. Type <b>${selected.length}</b> to confirm.`,
      input: 'text',
      inputPlaceholder: `Type ${selected.length} to confirm`,
      customClass: { input: 'swal-dark-select' },
      inputValidator: (value) => value !== String(selected.length) ? `Type ${selected.length} to confirm` : undefined,
      showCancelButton: true,
      confirmButtonText: 'Delete forever',
      confirmButtonColor: '#C1443C',
    })
    if (!isConfirmed || value !== String(selected.length)) return
    dispatch(BulkDeleteUsers(selected, token, page, search, roleFilter, withRowBusy('Deleting accounts...')))
    setSelected([])
  }

  const handleDelete = (target) => {
    Swal.fire({
      ...swalDark,
      title: `Delete ${target.email}?`,
      text: 'Their chats and reviews go too. This cannot be undone.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Delete forever',
      confirmButtonColor: '#C1443C',
    }).then((result) => {
      if (result.isConfirmed) dispatch(DeleteUser(target._id, token, page, search, roleFilter, withRowBusy('Deleting the user...')))
    })
  }

  return (
    <AdminLayout title="Users">
      <Helmet>
        <title>Admin — Users | Resumify</title>
      </Helmet>

      {/* full-screen loader sir while the broadcast credit grant is in flight — the request only
          resolves once the DB write for every user has actually landed (emails are sent
          fire-and-forget server-side after), so this hides the instant the real work is done */}
      <AnimatePresence>
      {grantingCredits && (
        <motion.div
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          className="fixed inset-0 z-[60] flex items-center justify-center bg-[#17140F]/70 backdrop-blur-sm"
        >
          <Loading text="Granting bonus credits to everyone..." />
        </motion.div>
      )}
      </AnimatePresence>

      <AnimatePresence>
      {rowBusy && (
        <motion.div
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          className="fixed inset-0 z-[60] flex items-center justify-center bg-[#17140F]/70 backdrop-blur-sm"
        >
          <Loading text={rowBusyLabel} size="compact" />
        </motion.div>
      )}
      </AnimatePresence>

      <PageTransition className="max-w-7xl mx-auto px-6 py-8">

        {/* Search + role filter sir — Admin accounts never appear in this list regardless of filter */}
        <div className="flex flex-wrap gap-3 mb-6">
          <form onSubmit={handleSearch} className="flex gap-3 flex-1 max-w-md">
            <div className="relative flex-1">
              <FaSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 text-richblack-400 text-sm" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name or email..."
                className="w-full rounded-lg bg-richblack-800 border border-richblack-600 pl-10 pr-4 py-2.5 text-richblack-5 text-sm placeholder:text-richblack-400 focus:outline-none focus:border-yellow-50 transition-colors duration-200"
              />
            </div>
            <button type="submit" className="px-4 py-2.5 text-sm font-semibold bg-yellow-50 text-richblack-900 rounded-full hover:brightness-110 transition-all duration-200 cursor-pointer">
              Search
            </button>
          </form>
          <select
            value={roleFilter}
            onChange={handleRoleFilterChange}
            className="rounded-lg bg-richblack-800 border border-richblack-600 px-4 py-2.5 text-sm text-richblack-5 cursor-pointer focus:outline-none focus:border-yellow-50 transition-colors duration-200"
          >
            {roleFilterOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
          <button
            onClick={handleExportCsv}
            disabled={users.length === 0}
            title="Export this page as CSV"
            className="flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-richblack-100 border border-richblack-600 rounded-lg hover:bg-richblack-800 disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-200 cursor-pointer"
          >
            <FaFileDownload /> Export CSV
          </button>
          {isAdmin && (
            <button
              onClick={handleGrantCreditsToAll}
              title="Grant bonus credits to every User account, with an email notification"
              // filled at rest sir, not just on hover — the old `text-caribgreen-25
              // border-caribgreen-700 hover:bg-caribgreen-700/20` had no background until
              // hovered, so the resting state was pale mint text directly on the page
              // background. caribgreen-700 (near-black, fixed across both themes per this
              // app's accent-color convention — see index.css's light/dark blocks) is nearly
              // invisible as a plain border in light mode with nothing behind it; filling it in
              // as the button's actual background at rest, like the approved-status badges
              // elsewhere in Admin already do, is what makes caribgreen-25 text legible in
              // BOTH themes instead of only reading correctly in dark mode.
              className="flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-caribgreen-25 bg-caribgreen-700 border border-caribgreen-700 rounded-lg hover:bg-caribgreen-600 transition-all duration-200 cursor-pointer"
            >
              <FaGift /> Grant bonus to all
            </button>
          )}
        </div>

        {/* Bulk action bar sir — Admin only, only shows once something's selected */}
        {isAdmin && selected.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 mb-4 rounded-lg bg-richblack-800 border border-richblack-600 px-4 py-3">
            <span className="text-sm text-richblack-100 font-medium">{selected.length} selected</span>
            <button
              onClick={() => handleBulkBan(true)}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-pink-700/20 text-pink-100 border border-pink-700 hover:bg-pink-700/30 transition-colors duration-200 cursor-pointer"
            >
              Suspend selected
            </button>
            <button
              onClick={() => handleBulkBan(false)}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-caribgreen-700/20 text-caribgreen-25 border border-caribgreen-700 hover:bg-caribgreen-700/30 transition-colors duration-200 cursor-pointer"
            >
              Restore selected
            </button>
            {/* the ONLY role change available anywhere in this page sir, per direct request —
                a role is otherwise final. Recruiter is granted exclusively through the
                recruiter-application approval flow (Admin/RecruiterApplications.jsx), never
                here. handleBulkRoleChange itself only ever sends 'Support' now (see below), this
                button is just the one remaining trigger for it. */}
            <button
              onClick={() => handleBulkRoleChange('Support')}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-700/20 text-blue-100 border border-blue-700 hover:bg-blue-700/30 transition-colors duration-200 cursor-pointer"
            >
              Promote to Support
            </button>
            <button
              onClick={handleBulkNudge}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-yellow-700/20 text-yellow-25 border border-yellow-700 hover:bg-yellow-700/30 transition-colors duration-200 cursor-pointer"
            >
              Send nudge email
            </button>
            <button
              onClick={handleBulkDelete}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-pink-700/30 text-pink-25 border border-pink-700 hover:bg-pink-700/50 transition-colors duration-200 cursor-pointer"
            >
              Delete selected
            </button>
            <button
              onClick={() => setSelected([])}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg text-richblack-300 hover:text-richblack-5 transition-colors duration-200 cursor-pointer"
            >
              Clear
            </button>
          </div>
        )}

        {switchingRole || (loading && users.length === 0) ? (
          <Loading text="Loading the users..." />
        ) : fetchErrors.users ? (
          <p className="text-sm text-richblack-300 py-10 text-center">Could not load the users, please try again.</p>
        ) : (
          <div className={loading ? 'opacity-50 pointer-events-none transition-opacity duration-200' : 'transition-opacity duration-200'}>
            {/* Mobile card list sir — the table below is desktop/tablet only (lg+), this is
                the same data/actions as one card per user, no horizontal scroll needed */}
            <div className="lg:hidden space-y-3">
              {users.map((row) => (
                <div key={row._id} className={`rounded-xl bg-richblack-800 shadow-md shadow-richblack-900/10 p-4 ${row.isBanned ? 'opacity-60' : ''}`}>
                  <div className="flex items-start justify-between gap-3 mb-3">
                    <div className="flex items-start gap-2 min-w-0">
                      {isAdmin && row._id !== me?.id && (
                        <input
                          type="checkbox"
                          checked={selected.includes(row._id)}
                          onChange={() => toggleSelectOne(row._id)}
                          className="mt-1 cursor-pointer"
                          aria-label="Select user"
                        />
                      )}
                      <button onClick={() => setDetailUserId(row._id)} className="min-w-0 text-left cursor-pointer group">
                        <p className="font-medium text-richblack-5 truncate group-hover:underline">{row.firstName} {row.lastName}</p>
                        <p className="text-xs text-richblack-400 truncate">{row.email}</p>
                      </button>
                    </div>
                    {row.isBanned ? (
                      <span className="shrink-0 flex flex-col items-end gap-1">
                        <span
                          title={row.banReason ? `Reason: ${row.banReason}` : 'No reason recorded'}
                          className="px-2.5 py-0.5 text-[10px] font-bold rounded-full bg-pink-700/30 text-pink-100 border border-pink-700 cursor-help"
                        >
                          {row.permanentlySuspended ? 'PERMANENT' : 'BANNED'}
                        </span>
                        {row.suspensionAppeal?.status === 'pending' && (
                          <span
                            title={row.suspensionAppeal.message}
                            className="px-2.5 py-0.5 text-[10px] font-bold rounded-full bg-yellow-700/20 text-yellow-25 border border-yellow-700 cursor-help"
                          >
                            APPEALED
                          </span>
                        )}
                      </span>
                    ) : row.Verified ? (
                      <span className="shrink-0 px-2.5 py-0.5 text-[10px] font-bold rounded-full bg-caribgreen-700/30 text-caribgreen-25 border border-caribgreen-700">ACTIVE</span>
                    ) : (
                      <span className="shrink-0 px-2.5 py-0.5 text-[10px] font-bold rounded-full bg-richblack-700 text-richblack-200 border border-richblack-600">UNVERIFIED</span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-3 mb-3">
                    <div>
                      <label className="text-[10px] text-richblack-400 block mb-1">Role</label>
                      {/* a role is final sir, per direct request — the only action left here is
                          promoting a plain User to Support. Recruiter is granted exclusively
                          through the recruiter-application approval flow, never from this page. */}
                      <div className="flex items-center gap-2">
                        <span className="rounded-md bg-richblack-700 border border-richblack-600 px-2 py-1.5 text-xs text-richblack-5">{row.role}</span>
                        {isAdmin && row.role === 'User' && row._id !== me?.id && (
                          <button
                            onClick={() => dispatch(UpdateUserRole(row._id, 'Support', token, page, search, roleFilter, withRowBusy('Promoting to Support...')))}
                            title="Promote to Support"
                            className="shrink-0 px-2 py-1.5 text-[10px] font-semibold rounded-md bg-blue-700/20 text-blue-100 border border-blue-700 hover:bg-blue-700/30 transition-colors duration-200 cursor-pointer"
                          >
                            → Support
                          </button>
                        )}
                      </div>
                    </div>
                    <div>
                      <label className="text-[10px] text-richblack-400 block mb-1">Plan</label>
                      <span className="inline-block w-full rounded-md bg-richblack-700 border border-richblack-600 px-2 py-1.5 text-xs text-richblack-5">
                        {row.SubType === 'ProMax' ? 'Pro Max' : (row.SubType || 'Basic')}
                      </span>
                    </div>
                    <div>
                      <label className="text-[10px] text-richblack-400 block mb-1">Sign-up</label>
                      {(() => {
                        const { label, icon: Icon } = getProviderMeta(row.provider)
                        return (
                          <span className="inline-flex items-center gap-1.5 w-full rounded-md bg-richblack-700 border border-richblack-600 px-2 py-1.5 text-xs text-richblack-5">
                            <Icon className="text-sm text-richblack-400" /> {label}
                          </span>
                        )
                      })()}
                    </div>
                  </div>

                  <div className="flex items-center justify-between">
                    <p className="text-xs text-richblack-300">
                      <span className="font-mono">{row.count}</span> credits used
                      {row.bonusCredits > 0 && <span className="text-yellow-50"> · <span className="font-mono">{row.bonusCredits}</span> bonus</span>}
                      {' '}· joined {new Date(row.createdAt).toLocaleDateString()}
                    </p>
                    <div className="flex gap-1 shrink-0">
                      {/* credits/plan are a User-only concept sir (Backend/utils/Plans.js) — an
                          Admin viewing a Support row (the only non-User role that can appear
                          here, since Admins never show up in this list at all) previously still
                          saw both these buttons even though the backend now rejects them */}
                      {row.role === 'User' && (
                        <button onClick={() => handleCredits(row)} aria-label="Grant bonus credits" title="Grant bonus credits"
                          className="p-2 rounded-md text-yellow-50 hover:bg-richblack-700 transition-colors duration-200 cursor-pointer">
                          <FaCoins className="text-sm" />
                        </button>
                      )}
                      {isAdmin && (
                        <>
                          {row.role === 'User' && (
                            <button onClick={() => handleFixPlan(row)} aria-label="Fix plan" title="Fix plan (refund/webhook/giveaway)"
                              className="p-2 rounded-md text-blue-100 hover:bg-richblack-700 transition-colors duration-200 cursor-pointer">
                              <FaWrench className="text-sm" />
                            </button>
                          )}
                          <button onClick={() => handleBan(row)} aria-label={row.isBanned ? "Restore user" : "Suspend user"} title={row.isBanned ? "Restore" : "Suspend"}
                            className="p-2 rounded-md text-pink-100 hover:bg-richblack-700 transition-colors duration-200 cursor-pointer">
                            {row.isBanned ? <FaUndo className="text-sm" /> : <FaBan className="text-sm" />}
                          </button>
                          {/* Support-only standalone permanent suspend sir — no pending appeal
                              required first, unlike the "Reject appeal" action in
                              UserDetailModal.jsx. Hidden once already permanently suspended,
                              there's nothing further this action could do. */}
                          {row.role === 'Support' && !row.permanentlySuspended && (
                            <button onClick={() => handlePermanentlySuspend(row)} aria-label="Permanently suspend" title="Permanently suspend (final, no appeal)"
                              className="p-2 rounded-md bg-pink-700/25 text-pink-25 hover:bg-pink-700/40 transition-colors duration-200 cursor-pointer">
                              <FaSkullCrossbones className="text-sm" />
                            </button>
                          )}
                          <button onClick={() => handleDelete(row)} aria-label="Delete user" title="Delete"
                            className="p-2 rounded-md text-pink-200 hover:bg-richblack-700 transition-colors duration-200 cursor-pointer">
                            <FaTrash className="text-sm" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ))}
              {users.length === 0 && (
                <p className="text-sm text-richblack-300 py-10 text-center">No users found sir.</p>
              )}
            </div>

            <div className="hidden lg:block rounded-xl bg-richblack-800 shadow-md shadow-richblack-900/10 overflow-x-auto">
              <table className="w-full text-sm min-w-[900px]">
                <thead>
                  <tr className="text-left text-xs text-richblack-400 border-b border-richblack-700">
                    {isAdmin && (
                      <th className="p-4 w-10">
                        <input type="checkbox" checked={allSelected} onChange={toggleSelectAll} className="cursor-pointer" aria-label="Select all" />
                      </th>
                    )}
                    <th className="p-4">User</th>
                    <th className="p-4">Role</th>
                    <th className="p-4">Plan</th>
                    <th className="p-4">Sign-up</th>
                    <th className="p-4">Credits</th>
                    <th className="p-4">Status</th>
                    <th className="p-4">Joined</th>
                    <th className="p-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-richblack-700">
                  {users.map((row) => (
                    <tr key={row._id} className={`${row.isBanned ? 'opacity-60' : ''}`}>
                      {isAdmin && (
                        <td className="p-4">
                          {row._id !== me?.id && (
                            <input
                              type="checkbox"
                              checked={selected.includes(row._id)}
                              onChange={() => toggleSelectOne(row._id)}
                              className="cursor-pointer"
                              aria-label="Select user"
                            />
                          )}
                        </td>
                      )}
                      <td className="p-4">
                        <button onClick={() => setDetailUserId(row._id)} className="text-left cursor-pointer group">
                          <p className="font-medium text-richblack-5 group-hover:underline">{row.firstName} {row.lastName}</p>
                          <p className="text-xs text-richblack-400">{row.email}</p>
                        </button>
                      </td>
                      <td className="p-4">
                        {/* a role is final sir, per direct request — the only action left here is
                            promoting a plain User to Support. Recruiter is granted exclusively
                            through the recruiter-application approval flow, never from this page. */}
                        <div className="flex items-center gap-2">
                          <span className="rounded-md bg-richblack-700 border border-richblack-600 px-2 py-1.5 text-xs text-richblack-5">{row.role}</span>
                          {isAdmin && row.role === 'User' && row._id !== me?.id && (
                            <button
                              onClick={() => dispatch(UpdateUserRole(row._id, 'Support', token, page, search, roleFilter, withRowBusy('Promoting to Support...')))}
                              title="Promote to Support"
                              className="shrink-0 px-2 py-1.5 text-[10px] font-semibold rounded-md bg-blue-700/20 text-blue-100 border border-blue-700 hover:bg-blue-700/30 transition-colors duration-200 cursor-pointer"
                            >
                              → Support
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="p-4">
                        <span className="inline-block rounded-md bg-richblack-700 border border-richblack-600 px-2 py-1.5 text-xs text-richblack-5">
                          {row.SubType === 'ProMax' ? 'Pro Max' : (row.SubType || 'Basic')}
                        </span>
                      </td>
                      <td className="p-4">
                        {(() => {
                          const { label, icon: Icon } = getProviderMeta(row.provider)
                          return (
                            <span title={label} className="inline-flex items-center gap-1.5 text-xs text-richblack-200">
                              <Icon className="text-sm text-richblack-400" /> {label}
                            </span>
                          )
                        })()}
                      </td>
                      <td className="p-4 font-mono text-richblack-100">
                        {row.count}
                        {row.bonusCredits > 0 && <span className="text-yellow-50 ml-1.5" title="Bonus credits available">+{row.bonusCredits}</span>}
                      </td>
                      <td className="p-4">
                        {row.isBanned ? (
                          <span className="flex flex-col items-start gap-1">
                            <span
                              title={row.banReason ? `Reason: ${row.banReason}` : 'No reason recorded'}
                              className="px-2.5 py-0.5 text-[10px] font-bold rounded-full bg-pink-700/30 text-pink-100 border border-pink-700 cursor-help"
                            >
                              {row.permanentlySuspended ? 'PERMANENT' : 'BANNED'}
                            </span>
                            {row.suspensionAppeal?.status === 'pending' && (
                              <span
                                title={row.suspensionAppeal.message}
                                className="px-2.5 py-0.5 text-[10px] font-bold rounded-full bg-yellow-700/20 text-yellow-25 border border-yellow-700 cursor-help"
                              >
                                APPEALED
                              </span>
                            )}
                          </span>
                        ) : row.Verified ? (
                          <span className="px-2.5 py-0.5 text-[10px] font-bold rounded-full bg-caribgreen-700/30 text-caribgreen-25 border border-caribgreen-700">ACTIVE</span>
                        ) : (
                          <span className="px-2.5 py-0.5 text-[10px] font-bold rounded-full bg-richblack-700 text-richblack-200 border border-richblack-600">UNVERIFIED</span>
                        )}
                      </td>
                      <td className="p-4 text-xs text-richblack-300">{new Date(row.createdAt).toLocaleDateString()}</td>
                      <td className="p-4">
                        <div className="flex justify-end gap-2">
                          {/* credits/plan are a User-only concept sir — see the mobile card view
                              above for the full reasoning */}
                          {row.role === 'User' && (
                            <button onClick={() => handleCredits(row)} title="Grant bonus credits"
                              className="p-2 rounded-md text-yellow-50 hover:bg-richblack-700 transition-colors duration-200 cursor-pointer">
                              <FaCoins className="text-sm" />
                            </button>
                          )}
                          {isAdmin && (
                            <>
                              {row.role === 'User' && (
                                <button onClick={() => handleFixPlan(row)} title="Fix plan (refund/webhook/giveaway)"
                                  className="p-2 rounded-md text-blue-100 hover:bg-richblack-700 transition-colors duration-200 cursor-pointer">
                                  <FaWrench className="text-sm" />
                                </button>
                              )}
                              <button onClick={() => handleBan(row)} title={row.isBanned ? "Restore" : "Suspend"}
                                className="p-2 rounded-md text-pink-100 hover:bg-richblack-700 transition-colors duration-200 cursor-pointer">
                                {row.isBanned ? <FaUndo className="text-sm" /> : <FaBan className="text-sm" />}
                              </button>
                              {row.role === 'Support' && !row.permanentlySuspended && (
                                <button onClick={() => handlePermanentlySuspend(row)} title="Permanently suspend (final, no appeal)"
                                  className="p-2 rounded-md bg-pink-700/25 text-pink-25 hover:bg-pink-700/40 transition-colors duration-200 cursor-pointer">
                                  <FaSkullCrossbones className="text-sm" />
                                </button>
                              )}
                              <button onClick={() => handleDelete(row)} title="Delete"
                                className="p-2 rounded-md text-pink-200 hover:bg-richblack-700 transition-colors duration-200 cursor-pointer">
                                <FaTrash className="text-sm" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination sir */}
            {usersPagination && usersPagination.pages > 1 && (
              <Pagination page={page} totalPages={usersPagination.pages} onPageChange={handlePageChange} />
            )}
          </div>
        )}
      </PageTransition>
      <UserDetailModal userId={detailUserId} onClose={() => setDetailUserId(null)} page={page} search={search} roleFilter={roleFilter} />
    </AdminLayout>
  )
}

export default Users
