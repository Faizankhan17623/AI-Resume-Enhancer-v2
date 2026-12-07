import { useEffect, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { useParams, useNavigate, Link } from 'react-router'
import { Helmet } from 'react-helmet-async'
import { motion, AnimatePresence } from 'motion/react'
import toast from 'react-hot-toast'
import Swal from 'sweetalert2'
import { FaUsers, FaCopy, FaCheckCircle, FaPlus, FaLock, FaChartBar, FaTrash, FaArrowLeft, FaEnvelope, FaEyeSlash } from 'react-icons/fa'
import RecruiterLayout from './RecruiterLayout'
import IconBtn from '../extra/IconBtn'
import Loading from '../extra/Loading'
import useRecruiterLock from '../../Hooks/useRecruiterLock'
import { GetJob, PublishJob, CloseJob, UpdateJob, UpdateInterviewEligibility, DeleteJob, SendJobInvite, GetJobInvites } from '../../Services/operations/Job'
import { PublishTest } from '../../Services/operations/Test'
import { swalDark } from '../../utils/accountShared'

const statusBadge = {
  draft: 'bg-richblack-700 text-richblack-200 border-richblack-600',
  published: 'bg-caribgreen-700/30 text-caribgreen-100 border-caribgreen-700',
  closed: 'bg-pink-700/30 text-pink-100 border-pink-700',
}

// the recruiter's own view of one job sir — status, the attached test (or a prompt to attach
// one), and the doorway into that job's applicants list
const JobDetailRecruiter = () => {
  const { jobId } = useParams()
  const dispatch = useDispatch()
  const navigate = useNavigate()
  const { token } = useSelector((state) => state.auth)
  const { currentJob: job, loading } = useSelector((state) => state.job)
  const [copied, setCopied] = useState(false)
  const { isLocked } = useRecruiterLock()

  const [compensationType, setCompensationType] = useState('')
  const [ctcMin, setCtcMin] = useState('')
  const [ctcMax, setCtcMax] = useState('')
  const [unpaidDurationMonths, setUnpaidDurationMonths] = useState('')
  const [certificateProvided, setCertificateProvided] = useState(false)
  const [savingComp, setSavingComp] = useState(false)
  const [interviewMinScore, setInterviewMinScore] = useState('')
  const [savingInterviewThreshold, setSavingInterviewThreshold] = useState(false)
  const [savingVisibility, setSavingVisibility] = useState(false)
  const [invites, setInvites] = useState([])
  const [loadingInvites, setLoadingInvites] = useState(false)
  const [inviteEmail, setInviteEmail] = useState('')
  const [sendingInvite, setSendingInvite] = useState(false)
  const [busy, setBusy] = useState(false)
  const [busyLabel, setBusyLabel] = useState('Working...')
  const withBusy = (label) => (next) => {
    if (next) setBusyLabel(label)
    setBusy(next)
  }

  useEffect(() => {
    dispatch(GetJob(jobId, token))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId])

  // seed the compensation form from the job once it loads sir — only while the recruiter hasn't
  // started editing (mirrors JobBuilder.jsx's companyNameOverride pattern), so a background
  // refetch after publish doesn't clobber an in-progress edit. Deliberately keyed on job?._id
  // rather than job itself — widening this to satisfy exhaustive-deps would re-run the seed on
  // every refetch of the SAME job (e.g. after handlePublish's own GetJob call below) and clobber
  // whatever the recruiter is mid-editing, which is exactly what this narrow key exists to avoid.
  useEffect(() => {
    if (!job) return
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCompensationType(job.compensationType || '')
    setCtcMin(job.ctcMin ?? '')
    setCtcMax(job.ctcMax ?? '')
    setUnpaidDurationMonths(job.unpaidDurationMonths ?? '')
    setCertificateProvided(!!job.certificateProvided)
    setInterviewMinScore(job.interviewEligibilityMinScore ?? '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?._id])

  // in-flight guard sir, per 2026-11-09 audit — loadInvites fires on mount and again after every
  // successful invite send; two back-to-back sends before the first GET resolves used to race,
  // and whichever response landed last won. loadingInvites was already tracked for the spinner,
  // reusing it here closes the race for free.
  const loadInvites = async () => {
    if (loadingInvites) return
    const result = await dispatch(GetJobInvites(jobId, token, setLoadingInvites))
    if (result) setInvites(result)
  }

  useEffect(() => {
    if (job?.visibility === 'invite_only') {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      loadInvites()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?._id, job?.visibility])

  const handleToggleVisibility = async () => {
    const nextVisibility = job.visibility === 'invite_only' ? 'public' : 'invite_only'
    await dispatch(UpdateJob(jobId, { visibility: nextVisibility }, token, setSavingVisibility))
  }

  const handleSendInvite = async (e) => {
    e.preventDefault()
    if (!inviteEmail.trim()) return toast.error("Enter the candidate's email")
    const invite = await dispatch(SendJobInvite(jobId, inviteEmail.trim(), token, setSendingInvite))
    if (invite) {
      setInviteEmail('')
      loadInvites()
    }
  }

  const handlePublish = async () => {
    const ok = await dispatch(PublishJob(jobId, token, withBusy('Publishing...')))
    if (ok) dispatch(GetJob(jobId, token))
  }

  const handleClose = () => {
    Swal.fire({
      ...swalDark,
      title: 'Close this job?',
      html: 'It will stop accepting new applications. There is no way to reopen it from here.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Close job',
      confirmButtonColor: '#C1443C',
    }).then((result) => {
      if (result.isConfirmed) dispatch(CloseJob(jobId, token, withBusy('Closing the job...')))
    })
  }

  // a test attached to a job is still its OWN separate document with its own draft/published
  // state sir — publishing the JOB never publishes its test (they're independent on purpose,
  // since a test can be edited further after the job itself already went live). Without a
  // Publish action reachable from here, a recruiter had to already know to visit the unrelated
  // "My Tests" page to find it — this button, plus the populated job.test status below, closes
  // that gap directly on the page the recruiter naturally lands on after creating the test.
  const handlePublishTest = async () => {
    await dispatch(PublishTest(job.test._id, token, withBusy('Publishing the test...')))
    dispatch(GetJob(jobId, token))
  }

  const handleCopyTestLink = () => {
    navigator.clipboard.writeText(`${window.location.origin}/Test/${job.test.inviteCode}`)
    toast.success("Test invite link copied")
  }

  const handleCopyLink = () => {
    navigator.clipboard.writeText(`${window.location.origin}/Jobs/${jobId}`)
    toast.success("Public job link copied")
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  const handleSaveCompensation = async () => {
    if (!compensationType) return toast.error("Pick paid or unpaid")
    if (compensationType === 'paid' && (!ctcMin || !ctcMax)) return toast.error("Enter both a minimum and maximum CTC")
    if (compensationType === 'unpaid' && !unpaidDurationMonths) return toast.error("Enter the internship/unpaid duration")

    await dispatch(UpdateJob(jobId, {
      compensationType,
      ctcMin: compensationType === 'paid' ? Number(ctcMin) : undefined,
      ctcMax: compensationType === 'paid' ? Number(ctcMax) : undefined,
      unpaidDurationMonths: compensationType === 'unpaid' ? Number(unpaidDurationMonths) : undefined,
      certificateProvided: compensationType === 'unpaid' ? certificateProvided : undefined,
    }, token, setSavingComp))
  }

  // leaving this blank keeps every completed_test applicant interview-eligible sir (no gate at
  // all) — see Models/Job.js's own comment on interviewEligibilityMinScore. Uses its OWN
  // endpoint (not UpdateJob) since UpdateJob only works on a 'draft' job — this threshold needs
  // to be settable on a published job too, see the action creator's own comment.
  const handleSaveInterviewThreshold = async () => {
    const value = interviewMinScore === '' ? undefined : Number(interviewMinScore)
    if (value !== undefined && (Number.isNaN(value) || value < 0 || value > 100)) {
      return toast.error("Enter a percentage between 0 and 100, or leave it blank")
    }
    await dispatch(UpdateInterviewEligibility(jobId, value, token, setSavingInterviewThreshold))
  }

  // a mistake sir, per direct request — deletes the job outright, every applicant gets an email
  // (see controllers/Job.js's deleteJob)
  const handleDelete = () => {
    Swal.fire({
      ...swalDark,
      title: 'Delete this job posting?',
      html: 'This cannot be undone. Every candidate who applied will be emailed that the posting was withdrawn.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Delete job',
      confirmButtonColor: '#C1443C',
    }).then((result) => {
      if (result.isConfirmed) dispatch(DeleteJob(jobId, token, navigate, withBusy('Deleting the job...')))
    })
  }

  if (loading || !job) {
    return (
      <RecruiterLayout>
        <Loading text="Loading the job..." />
      </RecruiterLayout>
    )
  }

  return (
    <RecruiterLayout>
      <Helmet>
        <title>{job.title} | Resumify Recruiter</title>
      </Helmet>

      <AnimatePresence>
      {(busy || savingComp) && (
        <motion.div
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          className="fixed inset-0 z-[60] flex items-center justify-center bg-[#17140F]/70 backdrop-blur-sm"
        >
          <Loading text={savingComp ? "Saving compensation..." : busyLabel} size="compact" />
        </motion.div>
      )}
      </AnimatePresence>

      <div className="max-w-3xl space-y-6">
        {/* no way back to My Jobs before this sir, per direct request */}
        <Link
          to="/Recruiter"
          className="inline-flex items-center gap-2 text-sm text-richblack-300 hover:text-richblack-5 transition-colors duration-200 cursor-pointer"
        >
          <FaArrowLeft className="text-xs" /> Back to My Jobs
        </Link>

        <div className="rounded-xl bg-richblack-800 shadow-md shadow-richblack-900/10 p-6">
          <div className="flex items-start justify-between gap-4 flex-wrap mb-4">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <h1 className="font-display text-xl text-richblack-5">{job.title}</h1>
                <span className={`px-2 py-0.5 text-[10px] font-bold uppercase rounded-full border ${statusBadge[job.status]}`}>
                  {job.status}
                </span>
              </div>
              <p className="text-sm text-warm-200">{job.companyName}</p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {job.status === 'draft' && (
                <span title={isLocked ? 'Locked until an admin approves your recruiter account' : undefined}>
                  <IconBtn
                    text="Publish"
                    onclick={handlePublish}
                    customClasses="text-sm px-4 py-2"
                    disabled={!job.compensationType || isLocked}
                  >
                    {isLocked && <FaLock />}
                  </IconBtn>
                </span>
              )}
              <button
                onClick={handleDelete}
                className="flex items-center gap-1.5 px-3 py-2 rounded-full border border-pink-700 text-pink-100 text-xs font-semibold hover:bg-pink-700/20 transition-colors duration-200 cursor-pointer"
              >
                <FaTrash className="text-[10px]" /> Delete
              </button>
              {job.status === 'published' && (
                <>
                  {job.visibility !== 'invite_only' && (
                  <button
                    onClick={handleCopyLink}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-full border border-richblack-600 text-richblack-100 text-xs font-semibold hover:bg-richblack-700 transition-colors duration-200 cursor-pointer"
                  >
                    {copied ? <FaCheckCircle className="text-caribgreen-100" /> : <FaCopy />}
                    {copied ? 'Copied' : 'Copy public link'}
                  </button>
                  )}
                  <button
                    onClick={handleClose}
                    disabled={isLocked}
                    title={isLocked ? 'Locked until an admin approves your recruiter account' : undefined}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-full border border-pink-700 text-pink-100 text-xs font-semibold hover:bg-pink-700/20 transition-colors duration-200 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isLocked && <FaLock className="text-[10px]" />} Close job
                  </button>
                </>
              )}
              <Link
                to={`/Recruiter/Jobs/${jobId}/applicants`}
                className="flex items-center gap-1.5 px-3 py-2 rounded-full border border-richblack-600 text-richblack-100 text-xs font-semibold hover:bg-richblack-700 transition-colors duration-200 cursor-pointer"
              >
                <FaUsers /> Applicants
              </Link>
              <Link
                to={`/Recruiter/Jobs/${jobId}/matches`}
                className="flex items-center gap-1.5 px-3 py-2 rounded-full border border-richblack-600 text-richblack-100 text-xs font-semibold hover:bg-richblack-700 transition-colors duration-200 cursor-pointer"
              >
                <FaUsers /> Matches
              </Link>
              <Link
                to={`/Recruiter/Jobs/${jobId}/analytics`}
                className="flex items-center gap-1.5 px-3 py-2 rounded-full border border-richblack-600 text-richblack-100 text-xs font-semibold hover:bg-richblack-700 transition-colors duration-200 cursor-pointer"
              >
                <FaChartBar /> Analytics
              </Link>
            </div>
          </div>

          {job.status === 'draft' && !job.compensationType && (
            <p className="text-xs text-yellow-25 mb-3">
              Add compensation details below before you can publish this job.
            </p>
          )}

          <p className="text-sm text-richblack-200 whitespace-pre-wrap">{job.description}</p>
        </div>

        <div className="rounded-xl bg-richblack-800 shadow-md shadow-richblack-900/10 p-6">
          <h2 className="text-sm font-semibold text-richblack-5 mb-1">Visibility</h2>
          <p className="text-xs text-richblack-400 mb-3">
            An invite-only job never appears on the public board — only candidates you directly
            invite can view and apply to it. This can only be changed while the job is a draft.
          </p>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => job.status === 'draft' && handleToggleVisibility()}
              disabled={job.status !== 'draft' || savingVisibility}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold border transition-colors duration-200 ${
                job.visibility === 'invite_only' ? 'bg-yellow-50 text-richblack-900 border-yellow-50' : 'border-richblack-600 text-richblack-200'
              } ${job.status !== 'draft' ? 'opacity-60 cursor-not-allowed' : 'hover:border-richblack-400 cursor-pointer'}`}
            >
              <FaEyeSlash className="text-xs" />
              {job.visibility === 'invite_only' ? 'Invite-only' : 'Public'}
            </button>
            {job.status !== 'draft' && (
              <span className="text-[11px] text-richblack-400">Locked once the job leaves draft</span>
            )}
          </div>
        </div>

        {job.visibility === 'invite_only' && (
          <div className="rounded-xl bg-richblack-800 shadow-md shadow-richblack-900/10 p-6">
            <h2 className="text-sm font-semibold text-richblack-5 mb-3">Invites</h2>
            <form onSubmit={handleSendInvite} className="flex gap-2 mb-4">
              <input
                type="email"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="candidate@example.com"
                className="flex-1 rounded-xl bg-richblack-900/60 border border-richblack-600 px-4 py-2.5 text-richblack-5 text-sm placeholder:text-richblack-400 focus:outline-none focus:border-yellow-50 transition-colors duration-200"
              />
              <IconBtn type="submit" text="Send invite" disabled={sendingInvite} customClasses="text-sm px-4 whitespace-nowrap">
                <FaEnvelope className="text-[10px]" />
              </IconBtn>
            </form>

            {loadingInvites ? (
              <p className="text-xs text-richblack-400">Loading invites...</p>
            ) : invites.length === 0 ? (
              <p className="text-xs text-richblack-400">No invites sent yet.</p>
            ) : (
              <div className="space-y-2">
                {invites.map((inv) => (
                  <div key={inv._id} className="flex items-center justify-between gap-3 rounded-lg bg-richblack-900/40 border border-richblack-700 px-4 py-2.5">
                    <span className="text-sm text-richblack-100 truncate">{inv.email}</span>
                    <span className={`shrink-0 px-2 py-0.5 text-[10px] font-bold uppercase rounded-full border ${
                      inv.status === 'applied'
                        ? 'bg-caribgreen-700/30 text-caribgreen-100 border-caribgreen-700'
                        : inv.status === 'expired'
                        ? 'bg-pink-700/30 text-pink-100 border-pink-700'
                        : 'bg-richblack-700 text-richblack-200 border-richblack-600'
                    }`}>
                      {inv.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="rounded-xl bg-richblack-800 shadow-md shadow-richblack-900/10 p-6">
          <h2 className="text-sm font-semibold text-richblack-5 mb-1">Compensation</h2>
          {/* draft-only lock added sir, per 2026-11-15 audit — same rule as the Visibility
              section right above (both go through updateJob, which rejects ANY edit once
              job.status !== 'draft'), but this section had no warning at all before, so editing
              compensation on an already-published job just produced a confusing 400 on save with
              no indication beforehand that it would fail */}
          <p className="text-xs text-richblack-400 mb-3">
            {job.status === 'draft'
              ? 'Pick how this role is compensated before publishing.'
              : 'Locked once the job leaves draft — close it and create a new one to change this.'}
          </p>
          <div className={`flex gap-3 mb-4 ${job.status !== 'draft' ? 'opacity-60 pointer-events-none' : ''}`}>
            <button
              type="button"
              onClick={() => setCompensationType('paid')}
              disabled={job.status !== 'draft'}
              className={`flex-1 py-2.5 rounded-xl text-sm font-semibold border transition-colors duration-200 cursor-pointer ${
                compensationType === 'paid' ? 'bg-yellow-50 text-richblack-900 border-yellow-50' : 'border-richblack-600 text-richblack-200 hover:border-richblack-400'
              }`}
            >
              Paid
            </button>
            <button
              type="button"
              onClick={() => setCompensationType('unpaid')}
              disabled={job.status !== 'draft'}
              className={`flex-1 py-2.5 rounded-xl text-sm font-semibold border transition-colors duration-200 cursor-pointer ${
                compensationType === 'unpaid' ? 'bg-yellow-50 text-richblack-900 border-yellow-50' : 'border-richblack-600 text-richblack-200 hover:border-richblack-400'
              }`}
            >
              Unpaid
            </button>
          </div>

          {compensationType === 'paid' && (
            <div className={`grid grid-cols-2 gap-3 mb-4 ${job.status !== 'draft' ? 'opacity-60 pointer-events-none' : ''}`}>
              <div>
                <label className="block text-xs font-semibold text-richblack-200 mb-1.5">Minimum CTC</label>
                <input type="number" min="0" value={ctcMin} onChange={(e) => setCtcMin(e.target.value)} disabled={job.status !== 'draft'} placeholder="e.g. 450000" className="w-full rounded-xl bg-richblack-900/60 border border-richblack-600 px-4 py-3 text-richblack-5 text-sm placeholder:text-richblack-400 focus:outline-none focus:border-yellow-50 transition-colors duration-200" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-richblack-200 mb-1.5">Maximum CTC</label>
                <input type="number" min="0" value={ctcMax} onChange={(e) => setCtcMax(e.target.value)} disabled={job.status !== 'draft'} placeholder="e.g. 880000" className="w-full rounded-xl bg-richblack-900/60 border border-richblack-600 px-4 py-3 text-richblack-5 text-sm placeholder:text-richblack-400 focus:outline-none focus:border-yellow-50 transition-colors duration-200" />
              </div>
            </div>
          )}

          {compensationType === 'unpaid' && (
            <div className={`space-y-3 mb-4 ${job.status !== 'draft' ? 'opacity-60 pointer-events-none' : ''}`}>
              <div>
                <label className="block text-xs font-semibold text-richblack-200 mb-1.5">Duration (months)</label>
                <input type="number" min="0" value={unpaidDurationMonths} onChange={(e) => setUnpaidDurationMonths(e.target.value)} disabled={job.status !== 'draft'} placeholder="e.g. 3" className="w-full rounded-xl bg-richblack-900/60 border border-richblack-600 px-4 py-3 text-richblack-5 text-sm placeholder:text-richblack-400 focus:outline-none focus:border-yellow-50 transition-colors duration-200" />
              </div>
              <label className="flex items-center gap-2 text-sm text-richblack-200 cursor-pointer">
                <input type="checkbox" checked={certificateProvided} onChange={(e) => setCertificateProvided(e.target.checked)} disabled={job.status !== 'draft'} />
                A completion certificate will be issued
              </label>
            </div>
          )}

          {compensationType && job.status === 'draft' && (
            <IconBtn text="Save compensation" onclick={handleSaveCompensation} disabled={savingComp} customClasses="text-sm" />
          )}
        </div>

        <div className="rounded-xl bg-richblack-800 shadow-md shadow-richblack-900/10 p-6">
          <h2 className="text-sm font-semibold text-richblack-5 mb-3">Proctored Test</h2>
          <p className="text-xs text-richblack-400 mb-3">
            Optional — a job can be published with or without a test. Without one, review
            applicants straight from their application and AI fit score.
          </p>
          {job.test ? (
            <div>
              <div className="flex items-center gap-2 mb-3">
                <span className={`px-2 py-0.5 text-[10px] font-bold uppercase rounded-full border ${
                  job.test.status === 'published'
                    ? 'bg-caribgreen-700/30 text-caribgreen-100 border-caribgreen-700'
                    : 'bg-richblack-700 text-richblack-200 border-richblack-600'
                }`}>
                  {job.test.status}
                </span>
                <span className="text-sm text-richblack-300 truncate">{job.test.title}</span>
              </div>

              {job.test.status === 'draft' ? (
                <div>
                  <p className="text-sm text-pink-100 mb-3">
                    This test is still a draft — candidates can't be invited to it until you publish it.
                  </p>
                  <span title={isLocked ? 'Locked until an admin approves your recruiter account' : undefined}>
                    <IconBtn
                      text="Publish this test"
                      onclick={handlePublishTest}
                      customClasses="text-sm px-4 py-2"
                      disabled={isLocked}
                    />
                  </span>
                </div>
              ) : (
                <div>
                  <p className="text-sm text-richblack-300 mb-3">
                    Manage its questions from the applicants list once candidates start applying.
                  </p>
                  {job.test.inviteCode && (
                    <button
                      onClick={handleCopyTestLink}
                      className="px-3 py-2 rounded-full border border-richblack-600 text-richblack-100 text-xs font-semibold hover:bg-richblack-700 transition-colors duration-200 cursor-pointer"
                    >
                      <FaCopy className="inline mr-1.5" /> Copy invite link
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div>
              <p className="text-sm text-richblack-300 mb-4">No test attached yet.</p>
              <span title={isLocked ? 'Locked until an admin approves your recruiter account' : undefined}>
                <IconBtn
                  text="Attach a test"
                  onclick={() => navigate(`/Recruiter/Jobs/${jobId}/Test`)}
                  customClasses="text-sm px-4 py-2"
                  disabled={isLocked}
                >
                  {isLocked ? <FaLock /> : <FaPlus />}
                </IconBtn>
              </span>
            </div>
          )}
        </div>

        <div className="rounded-xl bg-richblack-800 shadow-md shadow-richblack-900/10 p-6">
          <h2 className="text-sm font-semibold text-richblack-5 mb-1">Interview Eligibility</h2>
          <p className="text-xs text-richblack-400 mb-3">
            Optional — only candidates scoring at or above this percentage on the test can be
            scheduled for an interview. Leave blank to allow scheduling for anyone who completes
            the test, regardless of score.
          </p>
          <div className="flex items-center gap-3">
            <div className="flex-1 max-w-[160px]">
              <input
                type="number" min="0" max="100"
                value={interviewMinScore}
                onChange={(e) => setInterviewMinScore(e.target.value)}
                placeholder="e.g. 90"
                className="w-full rounded-xl bg-richblack-900/60 border border-richblack-600 px-4 py-3 text-richblack-5 text-sm placeholder:text-richblack-400 focus:outline-none focus:border-yellow-50 transition-colors duration-200"
              />
            </div>
            <span className="text-sm text-richblack-400">%</span>
            <IconBtn text="Save" onclick={handleSaveInterviewThreshold} disabled={savingInterviewThreshold} customClasses="text-sm" />
          </div>
        </div>
      </div>
    </RecruiterLayout>
  )
}

export default JobDetailRecruiter
