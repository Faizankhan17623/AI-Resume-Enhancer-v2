import { useEffect, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { Helmet } from 'react-helmet-async'
import { motion, AnimatePresence } from 'motion/react'
import Swal from 'sweetalert2'
import { FaCheck, FaTimes, FaUserTie, FaGlobe, FaFileDownload } from 'react-icons/fa'
import toast from 'react-hot-toast'
import AdminLayout from './AdminLayout'
import PageTransition from '../extra/PageTransition'
import Loading from '../extra/Loading'
import { useMinDurationFlag } from '../../Hooks/useMinDurationFlag'
import { fadeUp, staggerContainer } from '../../utils/motion'
import { GetRecruiterApplications, ApproveRecruiterApplication, RejectRecruiterApplication, FetchRecruiterApplicationsForExport } from '../../Services/operations/Admin'
import { downloadCsv } from '../../utils/csvExport'

const swalDark = { background: '#1F1C16', color: '#F3EFE6', confirmButtonColor: '#2F6F5E', cancelButtonColor: '#3A3428' }

const STATUS_FILTERS = [
  { label: 'Pending', value: 'pending' },
  { label: 'Approved', value: 'approved' },
  { label: 'Rejected', value: 'rejected' },
]

const STATUS_BADGE = {
  pending: 'bg-yellow-700/20 text-yellow-25 border-yellow-700',
  approved: 'bg-caribgreen-700/30 text-caribgreen-25 border-caribgreen-700',
  rejected: 'bg-pink-700/20 text-pink-100 border-pink-700',
}

const EXPORT_COLUMNS = [
  { key: 'firstName', label: 'First name' },
  { key: 'lastName', label: 'Last name' },
  { key: 'email', label: 'Email' },
  { key: 'role', label: 'Account role' },
  { key: 'companyName', label: 'Company' },
  { key: 'companyWebsite', label: 'Company website' },
  { key: 'companySize', label: 'Company size' },
  { key: 'location', label: 'Location' },
  { key: 'hiringNeeds', label: 'Hiring needs' },
  { key: 'status', label: 'Application status' },
  { key: 'applicationDate', label: 'Application date' },
  { key: 'dateBasis', label: 'Date basis' },
  { key: 'reviewedAt', label: 'Reviewed at' },
  { key: 'rejectionReason', label: 'Rejection reason' },
]

const localDateValue = (date) => {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const datePlusDays = (value, days) => {
  const date = new Date(`${value}T00:00:00.000Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

const dateDifference = (startDate, endDate) => (
  (Date.parse(`${endDate}T00:00:00.000Z`) - Date.parse(`${startDate}T00:00:00.000Z`)) / 86400000
)

// Admin-only approval queue for recruiter self-signup sir — verification is a manual judgment
// call based on company name/brand, not an automated check (per the user's explicit ask)
const RecruiterApplications = () => {
  const [statusFilter, setStatusFilter] = useState('pending')
  // shows a real loader for at least 4s on a status-tab switch sir — see Hooks/useMinDurationFlag.js
  const [switchingTab, triggerSwitchingTab] = useMinDurationFlag(4000)
  const [rowBusy, setRowBusy] = useState(false)
  const [rowBusyLabel, setRowBusyLabel] = useState('Working...')
  const [showExportOptions, setShowExportOptions] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const withRowBusy = (label) => (next) => {
    if (next) setRowBusyLabel(label)
    setRowBusy(next)
  }
  const dispatch = useDispatch()
  const { token, user } = useSelector((state) => state.auth)
  const { recruiterApplications, loading } = useSelector((state) => state.admin)
  const isAdmin = user?.role === 'Admin'

  const handleStatusFilterChange = (value) => {
    triggerSwitchingTab()
    setStatusFilter(value)
  }

  useEffect(() => {
    dispatch(GetRecruiterApplications(token, statusFilter))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter])

  const handleApprove = async (applicant) => {
    const { isConfirmed } = await Swal.fire({
      ...swalDark,
      title: `Approve ${applicant.email} as a Recruiter?`,
      text: `${applicant.recruiterApplication?.companyName} will be able to post jobs immediately.`,
      showCancelButton: true,
      confirmButtonText: 'Approve',
    })
    if (isConfirmed) dispatch(ApproveRecruiterApplication(applicant._id, token, statusFilter, withRowBusy('Approving...')))
  }

  const handleReject = async (applicant) => {
    const { value, isConfirmed } = await Swal.fire({
      ...swalDark,
      title: `Reject ${applicant.email}'s application?`,
      input: 'text',
      inputPlaceholder: 'Reason (optional, shown to the applicant)',
      customClass: { input: 'swal-dark-select' },
      showCancelButton: true,
      confirmButtonText: 'Reject',
      confirmButtonColor: '#C1443C',
    })
    if (isConfirmed) dispatch(RejectRecruiterApplication(applicant._id, value || '', token, statusFilter, withRowBusy('Rejecting...')))
  }

  const exportApplications = async (rangeStart, rangeEnd) => {
    setExporting(true)
    try {
      const { applicants = [], legacyCount = 0 } = await FetchRecruiterApplicationsForExport(token, rangeStart, rangeEnd)
      const rows = applicants.map((applicant) => {
        const application = applicant.recruiterApplication || {}
        const hasSubmissionDate = Boolean(application.submittedAt)
        const date = application.submittedAt || applicant.createdAt
        return {
          firstName: applicant.firstName,
          lastName: applicant.lastName,
          email: applicant.email,
          role: applicant.role,
          companyName: application.companyName,
          companyWebsite: application.companyWebsite,
          companySize: application.companySize,
          location: application.location,
          hiringNeeds: application.hiringNeeds,
          status: application.status,
          applicationDate: date ? new Date(date).toISOString() : '',
          dateBasis: hasSubmissionDate ? 'Application submission date' : 'Account creation date (legacy fallback)',
          reviewedAt: application.reviewedAt ? new Date(application.reviewedAt).toISOString() : '',
          rejectionReason: application.rejectionReason,
        }
      })
      const filename = rangeStart && rangeEnd
        ? `recruiter-applications-${rangeStart}-to-${rangeEnd}.csv`
        : 'recruiter-applications-all.csv'
      downloadCsv(filename, rows, EXPORT_COLUMNS)
      toast.success(`Exported ${rows.length} recruiter application${rows.length === 1 ? '' : 's'}${legacyCount ? `; ${legacyCount} legacy record(s) use account creation date` : ''}.`)
    } catch (error) {
      toast.error(error?.response?.data?.message || error.message || 'Could not export recruiter applications')
    } finally {
      setExporting(false)
    }
  }

  const handleDateExport = () => {
    if (!startDate || !endDate) {
      toast.error('Choose both a start date and an end date.')
      return
    }
    const today = localDateValue(new Date())
    if (endDate < startDate || dateDifference(startDate, endDate) > 27 || endDate > today) {
      toast.error('Choose a valid date range of no more than 28 days, ending today or earlier.')
      return
    }
    exportApplications(startDate, endDate)
  }

  return (
    <AdminLayout title="Recruiter Applications">
      <Helmet>
        <title>Admin — Recruiter Applications | Resumify</title>
      </Helmet>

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

      <PageTransition className="max-w-4xl mx-auto px-6 py-8 space-y-6">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <h2 className="font-display text-lg text-richblack-5 flex items-center gap-2">
            <FaUserTie className="text-yellow-50" /> Recruiter applications
          </h2>
          <div className="flex items-center gap-3 flex-wrap">
          {isAdmin && (
            <button
              type="button"
              onClick={() => setShowExportOptions((shown) => !shown)}
              aria-expanded={showExportOptions}
              className="inline-flex items-center gap-2 rounded-lg border border-richblack-600 px-3 py-2 text-xs font-semibold text-richblack-100 hover:bg-richblack-700 transition-colors cursor-pointer"
            >
              <FaFileDownload /> Export Recruiter Applications
            </button>
          )}
          <div className="flex items-center gap-1 bg-richblack-800 rounded-lg p-1">
            {STATUS_FILTERS.map((f) => (
              <button
                key={f.value}
                onClick={() => handleStatusFilterChange(f.value)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors duration-200 cursor-pointer ${
                  statusFilter === f.value ? 'bg-yellow-50 text-richblack-900' : 'text-richblack-300 hover:text-richblack-5'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          </div>
        </div>

        {isAdmin && showExportOptions && (
          <div className="rounded-xl border border-richblack-700 bg-richblack-800 p-4 space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <p className="text-sm text-richblack-200">Export all recruiter application statuses as CSV.</p>
              <button
                type="button"
                disabled={exporting}
                onClick={() => exportApplications()}
                className="rounded-lg bg-caribgreen-700 px-3 py-2 text-xs font-semibold text-white hover:bg-caribgreen-600 disabled:opacity-50 cursor-pointer"
              >
                {exporting ? 'Preparing export…' : 'Export all applications (CSV)'}
              </button>
            </div>
            <div className="border-t border-richblack-700 pt-4 space-y-3">
              <p className="text-sm text-richblack-200">Choose a date range (maximum 28 days, inclusive).</p>
              <div className="flex flex-wrap items-end gap-3">
                <label className="space-y-1 text-xs text-richblack-300">
                  <span>Start date</span>
                  <input type="date" value={startDate} max={localDateValue(new Date())} onChange={(event) => setStartDate(event.target.value)} className="block rounded-md border border-richblack-600 bg-richblack-900 px-3 py-2 text-richblack-50" />
                </label>
                <label className="space-y-1 text-xs text-richblack-300">
                  <span>End date</span>
                  <input type="date" value={endDate} min={startDate || undefined} max={startDate ? [localDateValue(new Date()), datePlusDays(startDate, 27)].sort()[0] : localDateValue(new Date())} onChange={(event) => setEndDate(event.target.value)} className="block rounded-md border border-richblack-600 bg-richblack-900 px-3 py-2 text-richblack-50" />
                </label>
                <button
                  type="button"
                  disabled={exporting || !startDate || !endDate}
                  onClick={handleDateExport}
                  className="rounded-lg bg-yellow-50 px-3 py-2 text-xs font-semibold text-richblack-900 hover:bg-yellow-100 disabled:opacity-50 cursor-pointer"
                >
                  Export selected dates (CSV)
                </button>
              </div>
              <p className="text-xs text-richblack-400">Older applications without a submission timestamp are matched using account creation date and labeled in the export.</p>
            </div>
          </div>
        )}

        <div className="space-y-3">
          {switchingTab || (loading && recruiterApplications.length === 0) ? (
            <Loading text="Loading recruiter applications..." />
          ) : recruiterApplications.length === 0 ? (
            <p className="text-sm text-richblack-300 py-6 text-center">Nothing here.</p>
          ) : (
            <motion.div variants={staggerContainer(0.05)} initial={false} animate="show" className="space-y-3">
              <AnimatePresence>
                {recruiterApplications.map((applicant) => (
                  <motion.div
                    key={applicant._id}
                    layout
                    variants={fadeUp}
                    exit={{ opacity: 0, x: -20 }}
                    className="rounded-xl border border-richblack-700 bg-richblack-800 p-5 flex items-start justify-between gap-4 flex-wrap"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-3 flex-wrap">
                        <p className="font-bold text-richblack-5">{applicant.recruiterApplication?.companyName}</p>
                        <span className={`px-2 py-0.5 text-[10px] font-bold rounded-full border uppercase ${STATUS_BADGE[applicant.recruiterApplication?.status]}`}>
                          {applicant.recruiterApplication?.status}
                        </span>
                      </div>
                      <p className="text-xs text-richblack-400 mt-1">
                        {applicant.firstName} {applicant.lastName} · {applicant.email}
                      </p>
                      <p className="text-xs text-richblack-400 mt-1">
                        {applicant.recruiterApplication?.companySize && `${applicant.recruiterApplication.companySize} employees`}
                        {applicant.recruiterApplication?.companySize && applicant.recruiterApplication?.location && ' · '}
                        {applicant.recruiterApplication?.location}
                      </p>
                      {applicant.recruiterApplication?.companyWebsite && (
                        <a
                          href={applicant.recruiterApplication.companyWebsite}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center gap-1.5 text-xs text-blue-100 hover:underline mt-2"
                        >
                          <FaGlobe /> {applicant.recruiterApplication.companyWebsite}
                        </a>
                      )}
                      {applicant.recruiterApplication?.hiringNeeds && (
                        <p className="text-sm text-richblack-200 mt-2">"{applicant.recruiterApplication.hiringNeeds}"</p>
                      )}
                      {applicant.recruiterApplication?.status === 'rejected' && applicant.recruiterApplication?.rejectionReason && (
                        <p className="text-xs text-pink-100 mt-2">Rejected: {applicant.recruiterApplication.rejectionReason}</p>
                      )}
                    </div>
                    {isAdmin && applicant.recruiterApplication?.status === 'pending' && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          onClick={() => handleApprove(applicant)}
                          title="Approve"
                          className="p-2 rounded-lg text-caribgreen-25 hover:bg-richblack-700 transition-colors duration-200 cursor-pointer"
                        >
                          <FaCheck className="text-sm" />
                        </button>
                        <button
                          onClick={() => handleReject(applicant)}
                          title="Reject"
                          className="p-2 rounded-lg text-pink-200 hover:bg-richblack-700 transition-colors duration-200 cursor-pointer"
                        >
                          <FaTimes className="text-sm" />
                        </button>
                      </div>
                    )}
                  </motion.div>
                ))}
              </AnimatePresence>
            </motion.div>
          )}
        </div>
      </PageTransition>
    </AdminLayout>
  )
}

export default RecruiterApplications
