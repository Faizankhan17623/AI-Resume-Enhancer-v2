const mongoose = require('mongoose')
const crypto = require('crypto')
const logger = require('../utils/logger')
const jwt = require('jsonwebtoken')

const User = require('../Models/User')
const Chat = require('../Models/Chat')
const Review = require('../Models/Review')
const Payment = require('../Models/Payment')
const Job = require('../Models/Job')
const JobApplication = require('../Models/JobApplication')
const JobAlert = require('../Models/JobAlert')
const JobInvite = require('../Models/JobInvite')
const { PLANS, getEffectivePlan } = require('../utils/Plans')
const { logAction } = require('../utils/AdminLog')
const mailSender = require('../utils/Nodemailer.js')
const { supportPromotionTemplate } = require('../Templates/supportPromotionTemplate.js')
const { creditBonusTemplate } = require('../Templates/CreditBonus.js')
const { supportSuspendedTemplate } = require('../Templates/SupportSuspended.js')
const { supportRestoredTemplate } = require('../Templates/SupportRestored.js')
const { supportAppealFinalTemplate } = require('../Templates/SupportAppealFinal.js')
const { winBackEmailHtml } = require('../utils/StreakCron.js')
const { notify } = require('../utils/NotificationLog.js')
const { passwordResetTemplate } = require('../Templates/passwordResetTemplate.js')
const { jobWithdrawnTemplate } = require('../Templates/JobWithdrawn')

// everything the admin dashboard needs lives here sir — every route is behind Auth + isAdmin

// shared by the single and bulk role-change endpoints sir — best-effort, never fails the
// actual role change if mail hiccups
const sendSupportPromotionEmailIfNeeded = async (user, oldRole, newRole) => {
    if (oldRole !== 'User' || newRole !== 'Support') return
    try {
        await mailSender(
            user.email,
            "You've Been Promoted to Support",
            supportPromotionTemplate(`${user.firstName} ${user.lastName}`)
        )
    } catch (mailError) {
        // bare logger sir — this is a shared helper, called with a user, not a request
        logger.error('Failed to send support-promotion email', { err: mailError })
    }
}

// GET /admin/stats — the headline numbers + the last-30-days graphs in ONE call sir
exports.getDashboardStats = async (req, res) => {
    try {
        const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
        const now = new Date()

        // run all the independent counts in parallel sir — one slow query shouldn't stack on another
        const [
            totalUsers,
            verifiedUsers,
            proUsers,
            proMaxUsers,
            totalReviews,
            totalChats,
            bannedUsers,
            publishedJobs,
            pendingRecruiterApplications,
            avgScoreAgg,
            revenueAgg,
            signupsPerDay,
            reviewsPerDay,
            revenuePerDay,
        ] = await Promise.all([
            User.countDocuments(),
            User.countDocuments({ Verified: true }),
            // only ACTIVE paid subs count sir — expired ones are Basic again
            User.countDocuments({ Subscription: true, SubType: 'Pro', SubscriptionExpires: { $gt: now } }),
            User.countDocuments({ Subscription: true, SubType: 'ProMax', SubscriptionExpires: { $gt: now } }),
            Review.countDocuments(),
            Chat.countDocuments(),
            // three small system-health counts sir, per direct request — genuinely missing from
            // this page before (Overview.jsx had no banned-user, published-job, or pending-
            // recruiter-approval visibility at all until now)
            User.countDocuments({ isBanned: true }),
            Job.countDocuments({ status: 'published' }),
            // still role:'User' while pending sir — approveRecruiterApplication is what flips
            // role to 'Recruiter', only once approved (see controllers/Admin.js there)
            User.countDocuments({ 'recruiterApplication.status': 'pending' }),
            Review.aggregate([
                { $group: { _id: null, avgScore: { $avg: '$atsScore' } } }
            ]),
            Payment.aggregate([
                { $match: { status: 'paid' } },
                { $group: { _id: null, total: { $sum: '$amount' }, count: { $sum: 1 } } }
            ]),
            // the three 30-day time series for the dashboard graphs sir
            User.aggregate([
                { $match: { createdAt: { $gte: thirtyDaysAgo } } },
                { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, count: { $sum: 1 } } },
                { $sort: { _id: 1 } }
            ]),
            Review.aggregate([
                { $match: { createdAt: { $gte: thirtyDaysAgo } } },
                { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, count: { $sum: 1 }, avgScore: { $avg: '$atsScore' } } },
                { $sort: { _id: 1 } }
            ]),
            Payment.aggregate([
                { $match: { status: 'paid', createdAt: { $gte: thirtyDaysAgo } } },
                { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, amountPaise: { $sum: '$amount' }, count: { $sum: 1 } } },
                // rupees, not paise sir — matches the headline "Revenue" stat card above
                { $addFields: { amount: { $round: [{ $divide: ['$amountPaise', 100] }, 0] } } },
                { $project: { amountPaise: 0 } },
                { $sort: { _id: 1 } }
            ]),
        ])

        return res.status(200).json({
            success: true,
            stats: {
                users: {
                    total: totalUsers,
                    verified: verifiedUsers,
                    banned: bannedUsers,
                    // plan split sir — Basic is everyone without an active paid sub
                    plans: {
                        Basic: totalUsers - proUsers - proMaxUsers,
                        Pro: proUsers,
                        ProMax: proMaxUsers,
                    },
                    // conversion % straight for the dashboard card sir
                    paidConversion: totalUsers ? Number((((proUsers + proMaxUsers) / totalUsers) * 100).toFixed(1)) : 0,
                },
                jobs: {
                    published: publishedJobs,
                },
                recruiterApplications: {
                    pending: pendingRecruiterApplications,
                },
                usage: {
                    totalReviews,
                    totalChats,
                    avgAtsScore: avgScoreAgg[0] ? Math.round(avgScoreAgg[0].avgScore) : 0,
                },
                revenue: {
                    // amounts are in paise sir, same as Razorpay stores them
                    totalPaise: revenueAgg[0]?.total || 0,
                    totalRupees: Math.round((revenueAgg[0]?.total || 0) / 100),
                    paidOrders: revenueAgg[0]?.count || 0,
                },
            },
            charts: {
                signupsPerDay,
                reviewsPerDay,
                revenuePerDay,
            }
        })
    } catch (error) {
        (req.log || logger).error('get dashboard stats failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while getting the dashboard stats',
        })
    }
}

// GET /admin/users?page=1&limit=20&search=foo&role=User — paginated user list with search sir
// Admins are always excluded from this list — it's a user/support management view, not an admin directory.
exports.getUsers = async (req, res) => {
    try {
        const page = Math.max(1, parseInt(req.query.page) || 1)
        const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20))
        const search = (req.query.search || '').trim()
        const role = (req.query.role || '').trim()

        // Support sees ONLY User and Recruiter accounts sir — never Admin (already excluded for
        // everyone below) and never OTHER Support accounts either, per direct request. An Admin
        // caller keeps the original behaviour: anything but Admin, including Support.
        const isSupportCaller = req.User.role === 'Support'
        const allowedRoles = isSupportCaller ? ['User', 'Recruiter'] : ['User', 'Support', 'Recruiter']
        const filter = allowedRoles.includes(role) ? { role } : { role: { $in: allowedRoles } }
        if (search) {
            const safe = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
            filter.$or = [
                { email: { $regex: safe, $options: 'i' } },
                { firstName: { $regex: safe, $options: 'i' } },
                { lastName: { $regex: safe, $options: 'i' } },
            ]
        }

        const [users, total] = await Promise.all([
            User.find(filter)
                .select('firstName lastName email role isBanned banReason permanentlySuspended suspensionAppeal Verified Subscription SubType SubscriptionExpires count bonusCredits createdAt provider')
                .sort({ createdAt: -1 })
                .skip((page - 1) * limit)
                .limit(limit),
            User.countDocuments(filter),
        ])

        return res.status(200).json({
            success: true,
            // effectivePlan, not the raw SubType sir — an expired Pro keeps SubType:'Pro' stored
            // until the reconcile job demotes them (utils/SubscriptionReconcileCron.js), so the
            // raw column showed support/admin staff a lapsed user as an active paying customer.
            // Both are returned: effectivePlan is what they HAVE, SubType is what's on record.
            users: users.map((u) => ({
                ...u.toObject(),
                effectivePlan: getEffectivePlan(u).key,
            })),
            pagination: {
                page,
                limit,
                total,
                pages: Math.ceil(total / limit),
            }
        })
    } catch (error) {
        (req.log || logger).error('get users failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while getting the users',
        })
    }
}

// GET /admin/users/:userId — one user with their activity summary sir
exports.getUserDetail = async (req, res) => {
    try {
        const { userId } = req.params

        if (!mongoose.isValidObjectId(userId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid user id',
            })
        }

        const user = await User.findById(userId)
            .select('-password -token -resetPasswordToken -resetPasswordExpires')

        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User not found',
            })
        }

        // staff accounts excluded sir, per 2026-11-14 audit — same gap as updateUserAdminNote/
        // resendPasswordReset already had fixed (2026-11-09): this route is isSupport (admits
        // both Admin and Support), and had no role check at all, letting a Support agent who
        // knows/guesses an Admin's userId read that Admin's full profile (adminNote,
        // tokenVersion, ban state, email) plus their review/payment history below.
        if (user.role === 'Admin') {
            return res.status(403).json({ success: false, message: 'Admin accounts cannot be targeted this way' })
        }

        // their activity in parallel sir
        const [reviewCount, chatCount, reviews, payments] = await Promise.all([
            Review.countDocuments({ user: userId }),
            Chat.countDocuments({ user: userId }),
            Review.find({ user: userId }).select('jdTitle atsScore verdict plan createdAt').sort({ createdAt: -1 }).limit(10),
            Payment.find({ user: userId }).select('plan amount status orderId createdAt').sort({ createdAt: -1 }).limit(10),
        ])

        return res.status(200).json({
            success: true,
            user,
            activity: {
                reviewCount,
                chatCount,
                recentReviews: reviews,
                recentPayments: payments,
            }
        })
    } catch (error) {
        (req.log || logger).error('get user detail failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while getting the user',
        })
    }
}

// PATCH /admin/users/:userId/note sir — Admin/Support-only, per direct request. Deliberately
// a single freeform field that overwrites on every save (a sticky note, not a log of entries —
// see Models/User.js's own comment on adminNote), so this just sets it directly rather than
// appending. Not shown to the user themselves anywhere — publicUser() (utils/session.js) never
// includes it.
exports.updateUserAdminNote = async (req, res) => {
    try {
        const actorId = req?.User.id
        const { userId } = req.params
        const { note } = req.body

        if (!mongoose.isValidObjectId(userId)) {
            return res.status(400).json({ success: false, message: 'Invalid user id' })
        }

        // staff accounts excluded sir, per 2026-11-09 audit — this route is isSupport (admits
        // both Admin and Support), but unlike every other Support-reachable endpoint in this file
        // (see getUsers' own "Support sees ONLY User and Recruiter, never Admin" comment) this one
        // had no role check at all, letting a Support agent who knows/guesses an Admin's userId
        // write a note onto that Admin's own record.
        const targetForRoleCheck = await User.findById(userId).select('role')
        if (!targetForRoleCheck) {
            return res.status(404).json({ success: false, message: 'User not found' })
        }
        if (targetForRoleCheck.role === 'Admin') {
            return res.status(403).json({ success: false, message: 'Admin accounts cannot be targeted this way' })
        }

        const user = await User.findByIdAndUpdate(
            userId,
            { adminNote: note || '' },
            { returnDocument: 'after' }
        ).select('firstName lastName email adminNote')

        if (!user) {
            return res.status(404).json({ success: false, message: 'User not found' })
        }

        logAction(actorId, 'ADMIN_NOTE_UPDATED', user, {})

        return res.status(200).json({ success: true, message: 'Note saved', user })
    } catch (error) {
        (req.log || logger).error('update admin note failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while saving this note',
        })
    }
}

// POST /admin/users/:userId/resend-reset sir, per direct request — Support/Admin one-click
// trigger of the exact same reset-token + email flow controllers/user.js's forgotPassword uses,
// just keyed by userId (looked up here) instead of email (typed by the user themselves). Useful
// when a user calls in locked out and can't get to the forgot-password page themselves.
exports.resendPasswordReset = async (req, res) => {
    try {
        const { userId } = req.params

        if (!mongoose.isValidObjectId(userId)) {
            return res.status(400).json({ success: false, message: 'Invalid user id' })
        }

        // staff accounts excluded sir, per 2026-11-09 audit — same gap/fix as updateUserAdminNote
        // above: a Support agent could otherwise trigger a password-reset token + email for an
        // Admin's own account
        const targetForRoleCheck = await User.findById(userId).select('role')
        if (!targetForRoleCheck) {
            return res.status(404).json({ success: false, message: 'User not found' })
        }
        if (targetForRoleCheck.role === 'Admin') {
            return res.status(403).json({ success: false, message: 'Admin accounts cannot be targeted this way' })
        }

        const token = crypto.randomBytes(20).toString('hex')
        const user = await User.findByIdAndUpdate(
            userId,
            {
                resetPasswordToken: token,
                // 5 minutes sir, per direct request — same window as the self-serve forgot-password
                // flow (controllers/user.js), kept in sync deliberately
                resetPasswordExpires: Date.now() + 5 * 60 * 1000,
            },
            { returnDocument: 'after' }
        ).select('firstName lastName email')

        if (!user) {
            return res.status(404).json({ success: false, message: 'User not found' })
        }

        const frontendUrl = process.env.FRONTEND_URL
            ? process.env.FRONTEND_URL.split(',')[0].trim().replace(/\/+$/, '')
            : 'http://localhost:5173'
        const url = `${frontendUrl}/reset-password/${token}`

        try {
            await mailSender(
                user.email,
                'Reset Your Password',
                passwordResetTemplate(`${user.firstName} ${user.lastName}`, url)
            )
        } catch (mailError) {
            (req.log || logger).error('resend password reset mail failed', { err: mailError, userId })
            return res.status(502).json({ success: false, message: 'Could not send the reset email — please try again' })
        }

        return res.status(200).json({ success: true, message: `Reset link sent to ${user.email}` })
    } catch (error) {
        (req.log || logger).error('resend password reset failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while sending the reset link',
        })
    }
}

// PATCH /admin/users/:userId/role — promote/demote sir, body: { role: 'User' | 'Support' | 'Recruiter' }
// Admin is deliberately NOT settable here — granting/removing Admin access is a manual,
// out-of-band operation, never something reachable from this UI.
exports.updateUserRole = async (req, res) => {
    try {
        const adminId = req?.User.id
        const { userId } = req.params
        const { role } = req.body

        if (!mongoose.isValidObjectId(userId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid user id',
            })
        }

        // the ONLY role change this endpoint allows any more sir, per direct request — a
        // Recruiter role is granted exclusively through the recruiter-application approval flow
        // (approveRecruiterApplication below), never through this generic editor, and a role is
        // otherwise final: no User<->Recruiter, no demoting anyone, nothing but a straight
        // User -> Support promotion.
        if (role !== 'Support') {
            return res.status(400).json({
                success: false,
                message: "This action can only promote a User to Support",
            })
        }

        // an admin cannot demote themselves sir — otherwise the last admin can lock everyone out
        if (userId === adminId) {
            return res.status(400).json({
                success: false,
                message: 'You cannot change your own admin access',
            })
        }

        // read the old role first sir so the audit log records from → to
        const user = await User.findById(userId).select('firstName lastName email role')

        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User not found',
            })
        }

        if (user.role !== 'User') {
            return res.status(400).json({
                success: false,
                message: 'Only a plain User account can be promoted to Support',
            })
        }

        // atomic still-a-plain-User claim sir, per 2026-11-27 audit — same race class already
        // fixed on Job.js's publishJob/Test.js's publishTest. The plain read-then-save this
        // replaced let two concurrent requests (double-click, or a second admin acting on the
        // same account) both read role:'User', both pass the check above, and both .save() — no
        // 409 to either admin, no warning that someone else already acted.
        const oldRole = user.role
        const claimed = await User.findOneAndUpdate(
            { _id: userId, role: 'User' },
            { $set: { role } },
            { returnDocument: 'after' }
        )
        if (!claimed) {
            return res.status(409).json({
                success: false,
                message: 'This account was already updated by another request',
            })
        }

        logAction(adminId, 'ROLE_CHANGE', claimed, { from: oldRole, to: role })
        await sendSupportPromotionEmailIfNeeded(claimed, oldRole, role)

        return res.status(200).json({
            success: true,
            message: `${claimed.email} is now a Support member`,
            user: claimed
        })
    } catch (error) {
        (req.log || logger).error('update user role failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while updating the role',
        })
    }
}

// PATCH /admin/users/bulk-role — promote several User accounts to Support at once sir, body:
// { userIds: [...], role: 'Support' }. Same one-transition-only rule as the single-user version
// above: this can ONLY move a plain User to Support, nothing else, ever.
exports.bulkUpdateUserRole = async (req, res) => {
    try {
        const adminId = req?.User.id
        const { userIds, role } = req.body

        if (!Array.isArray(userIds) || userIds.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'userIds must be a non-empty array',
            })
        }

        if (userIds.length > 200) {
            return res.status(400).json({
                success: false,
                message: 'Cannot act on more than 200 users at once',
            })
        }

        if (role !== 'Support') {
            return res.status(400).json({
                success: false,
                message: "This action can only promote a User to Support",
            })
        }

        const validIds = userIds.filter((id) => mongoose.isValidObjectId(id) && id !== adminId)
        const users = await User.find({ _id: { $in: validIds } }).select('firstName lastName email role')

        const updated = []
        const skipped = []

        // only a plain User can be promoted sir — anything else in the batch (an existing
        // Support/Recruiter/Admin id) is skipped, not a hard failure, same treatment as before.
        // atomic claim sir, per 2026-11-27 audit — same race bulkSetApplicationOutcome was
        // already fixed for: the old plain .save() let a concurrent single-update request on one
        // of these same rows win silently, with no 409 to either caller.
        for (const user of users) {
            if (user.role !== 'User') {
                skipped.push(user.email)
                continue
            }
            const claimed = await User.findOneAndUpdate(
                { _id: user._id, role: 'User' },
                { $set: { role } },
                { returnDocument: 'after' }
            )
            if (!claimed) {
                skipped.push(user.email)
                continue
            }
            logAction(adminId, 'ROLE_CHANGE', claimed, { from: 'User', to: role, bulk: true })
            await sendSupportPromotionEmailIfNeeded(claimed, 'User', role)
            updated.push(claimed.email)
        }

        return res.status(200).json({
            success: true,
            message: `${updated.length} account${updated.length === 1 ? '' : 's'} moved to Support${skipped.length ? `, ${skipped.length} skipped (only a plain User account can be promoted)` : ''}`,
            updated,
            skipped,
        })
    } catch (error) {
        (req.log || logger).error('bulk update user role failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while updating the roles',
        })
    }
}

// GET /admin/recruiter-applications — the approval queue sir, pending first
exports.getRecruiterApplications = async (req, res) => {
    try {
        const status = ['pending', 'approved', 'rejected'].includes(req.query.status) ? req.query.status : 'pending'

        const applicants = await User.find({ 'recruiterApplication.status': status })
            .select('firstName lastName email role recruiterApplication createdAt')
            .sort({ 'recruiterApplication.reviewedAt': -1, createdAt: -1 })

        return res.status(200).json({ success: true, applicants })
    } catch (error) {
        (req.log || logger).error('get recruiter applications failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while getting recruiter applications',
        })
    }
}

// GET /admin/recruiter-applications/export — complete Admin-only CSV data source.
exports.exportRecruiterApplications = async (req, res) => {
    try {
        const { startDate, endDate } = req.validatedQuery || {}
        const query = { 'recruiterApplication.status': { $in: ['pending', 'approved', 'rejected'] } }

        if (startDate && endDate) {
            const start = new Date(`${startDate}T00:00:00.000Z`)
            const endExclusive = new Date(Date.parse(`${endDate}T00:00:00.000Z`) + 24 * 60 * 60 * 1000)
            query.$or = [
                { 'recruiterApplication.submittedAt': { $gte: start, $lt: endExclusive } },
                {
                    'recruiterApplication.submittedAt': { $exists: false },
                    createdAt: { $gte: start, $lt: endExclusive },
                },
            ]
        }

        const applicants = await User.find(query)
            .select('firstName lastName email role recruiterApplication createdAt')
            .sort({ 'recruiterApplication.submittedAt': -1, createdAt: -1 })
            .lean()

        const legacyCount = applicants.filter((applicant) => !applicant.recruiterApplication?.submittedAt).length
        return res.status(200).json({ success: true, applicants, legacyCount })
    } catch (error) {
        (req.log || logger).error('export recruiter applications failed', { err: error })
        return res.status(500).json({ success: false, message: 'Something went wrong while exporting recruiter applications' })
    }
}

// POST /admin/recruiter-applications/:userId/approve sir — two paths land here:
//   1. post-hoc (/For-Recruiters): a 'User' applied, this flips role to 'Recruiter' for the
//      first time — same role-flip as updateUserRole above, triggered by approval instead of
//      a manual dropdown pick.
//   2. direct signup (createUser's accountType: 'Recruiter'): role is ALREADY 'Recruiter', this
//      just clears the lock (recruiterApplication.status -> 'approved') — `user.role =
//      'Recruiter'` below is a no-op reassignment in this case, deliberately not special-cased,
//      it's naturally idempotent either way.
exports.approveRecruiterApplication = async (req, res) => {
    try {
        const adminId = req?.User.id
        const { userId } = req.params

        if (!mongoose.isValidObjectId(userId)) {
            return res.status(400).json({ success: false, message: 'Invalid user id' })
        }

        const user = await User.findById(userId).select('firstName lastName email role recruiterApplication')
        if (!user) {
            return res.status(404).json({ success: false, message: 'User not found' })
        }

        if (user.recruiterApplication?.status !== 'pending') {
            return res.status(400).json({
                success: false,
                message: 'This user has no pending recruiter application',
            })
        }

        // atomic still-pending claim sir, per 2026-11-27 audit — same race as updateUserRole's
        // own fix above. The plain read-then-save this replaced let two admins (or one admin
        // double-clicking) both read status:'pending', both pass the check, and whichever
        // .save() landed last silently won, with no 409 to either admin.
        const oldRole = user.role
        const claimed = await User.findOneAndUpdate(
            { _id: userId, 'recruiterApplication.status': 'pending' },
            {
                $set: {
                    role: 'Recruiter',
                    'recruiterApplication.status': 'approved',
                    'recruiterApplication.reviewedBy': adminId,
                    'recruiterApplication.reviewedAt': new Date(),
                },
                $unset: { 'recruiterApplication.rejectionReason': '' },
            },
            { returnDocument: 'after' }
        )
        if (!claimed) {
            return res.status(409).json({
                success: false,
                message: 'This application was already reviewed by another request',
            })
        }

        logAction(adminId, 'RECRUITER_APPLICATION_REVIEW', claimed, {
            decision: 'approved',
            companyName: claimed.recruiterApplication.companyName,
            roleChange: { from: oldRole, to: 'Recruiter' },
        })

        return res.status(200).json({
            success: true,
            message: `${claimed.email} is now a Recruiter`,
            user: claimed,
        })
    } catch (error) {
        (req.log || logger).error('approve recruiter application failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while approving the application',
        })
    }
}

// POST /admin/recruiter-applications/:userId/reject sir — body: { reason? }. This function
// never touches `role`, which is intentional and correct for BOTH signup paths: a post-hoc
// applicant stays 'User' (unchanged, always was), a direct-signup Recruiter stays 'Recruiter'
// but permanently locked (isApprovedRecruiter keeps blocking every action) — rejection does not
// demote them, since the role was never the thing being granted here. The applicant can see the
// rejection reason on their own account; applyForRecruiter (the post-hoc form) only blocks
// resubmission while status is 'pending', so a 'User' can re-apply later. A rejected
// direct-signup Recruiter has no re-apply UI today — they'd need a human to intervene.
exports.rejectRecruiterApplication = async (req, res) => {
    try {
        const adminId = req?.User.id
        const { userId } = req.params
        const { reason } = req.body

        if (!mongoose.isValidObjectId(userId)) {
            return res.status(400).json({ success: false, message: 'Invalid user id' })
        }

        const user = await User.findById(userId).select('firstName lastName email role recruiterApplication')
        if (!user) {
            return res.status(404).json({ success: false, message: 'User not found' })
        }

        if (user.recruiterApplication?.status !== 'pending') {
            return res.status(400).json({
                success: false,
                message: 'This user has no pending recruiter application',
            })
        }

        // atomic still-pending claim sir, per 2026-11-27 audit — same race as
        // approveRecruiterApplication's own fix above.
        const claimed = await User.findOneAndUpdate(
            { _id: userId, 'recruiterApplication.status': 'pending' },
            {
                $set: {
                    'recruiterApplication.status': 'rejected',
                    'recruiterApplication.reviewedBy': adminId,
                    'recruiterApplication.reviewedAt': new Date(),
                    'recruiterApplication.rejectionReason': reason || '',
                },
            },
            { returnDocument: 'after' }
        )
        if (!claimed) {
            return res.status(409).json({
                success: false,
                message: 'This application was already reviewed by another request',
            })
        }

        logAction(adminId, 'RECRUITER_APPLICATION_REVIEW', claimed, {
            decision: 'rejected',
            companyName: claimed.recruiterApplication.companyName,
            reason: reason || '',
        })

        return res.status(200).json({
            success: true,
            message: `${claimed.email}'s recruiter application was rejected`,
            user: claimed,
        })
    } catch (error) {
        (req.log || logger).error('reject recruiter application failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while rejecting the application',
        })
    }
}

// PATCH /admin/users/:userId/plan — gift/fix a plan by hand sir, body: { plan: 'Basic' | 'Pro' | 'ProMax' }
// useful for support cases: refunds, failed webhooks, giveaways. Admin-only, and deliberately
// a confirm-dialog action in the UI rather than a casual dropdown, since it's revenue-adjacent.
exports.updateUserPlan = async (req, res) => {
    try {
        const adminId = req?.User.id
        const { userId } = req.params
        const { plan, billingCycle } = req.body

        if (!mongoose.isValidObjectId(userId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid user id',
            })
        }

        if (!PLANS[plan]) {
            return res.status(400).json({
                success: false,
                message: "Plan must be 'Basic', 'Pro' or 'ProMax'",
            })
        }

        // billingCycle sir, per 2026-11-10 audit — optional, defaults to monthly (unchanged
        // behavior for every existing caller that doesn't send it). Lets Support/Admin grant a
        // yearly-equivalent window for a goodwill/refund-compensation case, which this endpoint
        // previously had no way to express at all — every manual grant was silently capped to
        // the monthly validity window regardless of intent.
        const grantCycle = billingCycle === 'yearly' ? 'yearly' : 'monthly'
        if (plan !== 'Basic' && !PLANS[plan].billingCycles[grantCycle]) {
            return res.status(400).json({
                success: false,
                message: `${plan} has no '${grantCycle}' billing cycle`,
            })
        }

        // plans/credits are a User-only concept sir — Support/Recruiter/Admin accounts don't
        // consume AI credits or hold a subscription (see Backend/utils/Plans.js), so there's
        // nothing here to actually change for them. Read the role BEFORE touching anything.
        const targetForRoleCheck = await User.findById(userId).select('role')
        if (!targetForRoleCheck) {
            return res.status(404).json({
                success: false,
                message: 'User not found',
            })
        }
        if (targetForRoleCheck.role !== 'User') {
            return res.status(400).json({
                success: false,
                message: 'Plans can only be changed for a User account',
            })
        }

        // Basic means clearing the subscription sir; paid plans get a fresh credit count and a
        // full validity window. Defaults to the MONTHLY cycle's validityDays sir — an Admin
        // giveaway/refund-goodwill grant isn't a real purchase, so monthly stays the sane default
        // — but grantCycle above now lets a caller explicitly ask for 'yearly' instead, per
        // 2026-11-10 audit.
        const update = plan === 'Basic'
            ? { Subscription: false, SubType: 'Basic', SubscriptionExpires: null }
            : {
                Subscription: true,
                SubType: plan,
                SubscriptionExpires: new Date(Date.now() + PLANS[plan].billingCycles[grantCycle].validityDays * 24 * 60 * 60 * 1000),
                count: 0,
            }

        const user = await User.findByIdAndUpdate(userId, update, { returnDocument: 'after' })
            .select('firstName lastName email SubType Subscription SubscriptionExpires count')

        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User not found',
            })
        }

        logAction(adminId, 'PLAN_CHANGE', user, { to: plan, billingCycle: plan === 'Basic' ? undefined : grantCycle })

        return res.status(200).json({
            success: true,
            message: `${user.email} is now on the ${PLANS[plan].name} plan`,
            user
        })
    } catch (error) {
        (req.log || logger).error('update user plan failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while updating the plan',
        })
    }
}

// DELETE /admin/users/:userId — remove a user and ALL their data sir
exports.deleteUser = async (req, res) => {
    try {
        const adminId = req?.User.id
        const { userId } = req.params

        if (!mongoose.isValidObjectId(userId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid user id',
            })
        }

        // an admin deleting themselves from the dashboard is always a mistake sir
        if (userId === adminId) {
            return res.status(400).json({
                success: false,
                message: 'You cannot delete your own account from the admin dashboard',
            })
        }

        const user = await User.findByIdAndDelete(userId)

        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User not found',
            })
        }

        // clean up everything they owned sir — payments stay as the financial record
        await Promise.all([
            Chat.deleteMany({ user: userId }),
            Review.deleteMany({ user: userId }),
        ])

        // role-specific cascade sir, per 2026-11-14 audit — this used to only clean up
        // Chat/Review, leaving a deleted Recruiter's Job documents permanently orphaned (still
        // live, accepting applications, unclosable by anyone since every Job route requires an
        // ownership match against a now-nonexistent user), and a deleted candidate User's
        // JobApplication rows dangling with a null candidate. Job.js's own deleteJob already
        // cascades JobApplication.deleteMany when a JOB is deleted — this applies the same
        // pattern for when the USER is deleted instead.
        if (user.role === 'Recruiter') {
            const jobs = await Job.find({ recruiter: userId }).select('_id title companyName')
            if (jobs.length > 0) {
                const jobIds = jobs.map((j) => j._id)
                const applications = await JobApplication.find({ job: { $in: jobIds } }).populate('candidate', 'firstName lastName email')

                // JobInvite cascade added sir, per 2026-11-15 audit — same gap as deleteJob's own
                // fix (Job.js): this recruiter's invite-only links were left orphaned, pointing at
                // jobs that no longer exist
                await Promise.all([
                    Job.deleteMany({ recruiter: userId }),
                    JobApplication.deleteMany({ job: { $in: jobIds } }),
                    JobInvite.deleteMany({ job: { $in: jobIds } }),
                ])

                const frontendUrl = process.env.FRONTEND_URL
                    ? process.env.FRONTEND_URL.split(',')[0].trim().replace(/\/+$/, '')
                    : 'http://localhost:5173'
                const jobById = new Map(jobs.map((j) => [String(j._id), j]))

                // allSettled sir, same reasoning as Job.js's deleteJob — one bad/dead candidate
                // email must not stop the rest from being notified
                await Promise.allSettled(applications.map((application) => {
                    if (!application.candidate?.email) return Promise.resolve()
                    const job = jobById.get(String(application.job))
                    if (!job) return Promise.resolve()
                    return mailSender(
                        application.candidate.email,
                        'A Job You Applied To Was Withdrawn',
                        jobWithdrawnTemplate(
                            application.candidate.firstName,
                            job.title,
                            job.companyName,
                            `${frontendUrl}/Jobs`
                        )
                    ).catch((mailError) => {
                        (req.log || logger).error('job withdrawn mail failed on recruiter delete', { err: mailError, userId, candidateId: application.candidate._id })
                    })
                }))
            }
        } else if (user.role === 'User') {
            // JobAlert cascade added sir, per 2026-11-15 audit — this candidate's saved job
            // alerts (Models/JobAlert.js) were left orphaned, still matched against and emailed
            // out by the alert cron (see JobAlertCron.js) for an account that no longer exists
            await Promise.all([
                JobApplication.deleteMany({ candidate: userId }),
                JobAlert.deleteMany({ user: userId }),
            ])
        }

        logAction(adminId, 'USER_DELETE', user, {})

        return res.status(200).json({
            success: true,
            message: `${user.email} and all their data were deleted`,
        })
    } catch (error) {
        (req.log || logger).error('delete user failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while deleting the user',
        })
    }
}

// DELETE /admin/users/bulk-delete sir, per direct request — same cascade as the single-user
// deleteUser above, just looped per row. Can't touch yourself; an Admin row is skipped rather
// than failing the whole batch, same discipline as bulkBanUsers below.
exports.bulkDeleteUsers = async (req, res) => {
    try {
        const adminId = req?.User.id
        const { userIds } = req.body

        if (!Array.isArray(userIds) || userIds.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'userIds must be a non-empty array',
            })
        }

        if (userIds.length > 200) {
            return res.status(400).json({
                success: false,
                message: 'Cannot act on more than 200 users at once',
            })
        }

        const validIds = userIds.filter((id) => mongoose.isValidObjectId(id) && id !== adminId)
        // select only what's needed sir, per 2026-12-13 audit — this previously loaded full
        // documents (bcrypt hash included) into memory, unlike bulkBanUsers' safe projection
        const users = await User.find({ _id: { $in: validIds } }).select('_id email role')

        const deleted = []
        const skipped = []
        const frontendUrl = process.env.FRONTEND_URL
            ? process.env.FRONTEND_URL.split(',')[0].trim().replace(/\/+$/, '')
            : 'http://localhost:5173'

        for (const user of users) {
            if (user.role === 'Admin') {
                skipped.push(user.email)
                continue
            }

            await User.deleteOne({ _id: user._id })

            // same cascade as the single-user deleteUser above sir — payments stay as the
            // financial record, everything else owned by this account goes with it
            await Promise.all([
                Chat.deleteMany({ user: user._id }),
                Review.deleteMany({ user: user._id }),
            ])

            if (user.role === 'Recruiter') {
                const jobs = await Job.find({ recruiter: user._id }).select('_id title companyName')
                if (jobs.length > 0) {
                    const jobIds = jobs.map((j) => j._id)
                    const applications = await JobApplication.find({ job: { $in: jobIds } }).populate('candidate', 'firstName lastName email')

                    await Promise.all([
                        Job.deleteMany({ recruiter: user._id }),
                        JobApplication.deleteMany({ job: { $in: jobIds } }),
                        JobInvite.deleteMany({ job: { $in: jobIds } }),
                    ])

                    const jobById = new Map(jobs.map((j) => [String(j._id), j]))
                    await Promise.allSettled(applications.map((application) => {
                        if (!application.candidate?.email) return Promise.resolve()
                        const job = jobById.get(String(application.job))
                        if (!job) return Promise.resolve()
                        return mailSender(
                            application.candidate.email,
                            'A Job You Applied To Was Withdrawn',
                            jobWithdrawnTemplate(
                                application.candidate.firstName,
                                job.title,
                                job.companyName,
                                `${frontendUrl}/Jobs`
                            )
                        ).catch((mailError) => {
                            (req.log || logger).error('job withdrawn mail failed on bulk recruiter delete', { err: mailError, userId: user._id, candidateId: application.candidate._id })
                        })
                    }))
                }
            } else if (user.role === 'User') {
                await Promise.all([
                    JobApplication.deleteMany({ candidate: user._id }),
                    JobAlert.deleteMany({ user: user._id }),
                ])
            }

            logAction(adminId, 'USER_DELETE', user, { bulk: true })
            deleted.push(user.email)
        }

        return res.status(200).json({
            success: true,
            message: `${deleted.length} account${deleted.length === 1 ? '' : 's'} deleted${skipped.length ? `, ${skipped.length} skipped (admins can't be deleted)` : ''}`,
            deleted,
            skipped,
        })
    } catch (error) {
        (req.log || logger).error('bulk delete users failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while deleting these accounts',
        })
    }
}

// PATCH /admin/users/bulk-ban — suspend or restore several accounts at once sir,
// body: { userIds: [...], banned: true/false, reason }. Same rules as the single-user ban:
// can't touch yourself, can't ban an Admin — those ids are just skipped, not a hard failure,
// so one bad row doesn't block the rest of a legitimate batch.
exports.bulkBanUsers = async (req, res) => {
    try {
        const adminId = req?.User.id
        const { userIds, banned, reason } = req.body

        if (!Array.isArray(userIds) || userIds.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'userIds must be a non-empty array',
            })
        }

        if (userIds.length > 200) {
            return res.status(400).json({
                success: false,
                message: 'Cannot act on more than 200 users at once',
            })
        }

        if (typeof banned !== 'boolean') {
            return res.status(400).json({
                success: false,
                message: "'banned' must be true or false",
            })
        }

        const validIds = userIds.filter((id) => mongoose.isValidObjectId(id) && id !== adminId)
        const users = await User.find({ _id: { $in: validIds } }).select('firstName lastName email role isBanned banReason suspensionAppeal supportAppealUsed')

        const updated = []
        const skipped = []
        const trimmedReason = banned ? (reason || '').trim() : undefined

        // same rule as the single-user banUser sir — a reason is required whenever the batch
        // includes a Support account being suspended, since suspension is their only path off
        // Support (no demotion, see updateUserRole) and that reason is what they see in their
        // one and only appeal
        if (banned && !trimmedReason && users.some((u) => u.role === 'Support')) {
            return res.status(400).json({
                success: false,
                message: 'A reason is required when suspending a Support account',
            })
        }

        for (const user of users) {
            if (banned && user.role === 'Admin') {
                skipped.push(user.email)
                continue
            }

            // atomic still-at-the-same-isBanned claim sir, per 2026-12-07 audit — same race class
            // already fixed on the single-user banUser above, applied per-row here since a bulk
            // action is just N concurrent single-user ones from the DB's point of view. A row
            // that loses the race is simply skipped rather than failing the whole batch.
            const claimed = await User.findOneAndUpdate(
                { _id: user._id, isBanned: user.isBanned },
                {
                    $set: {
                        isBanned: banned,
                        banReason: trimmedReason,
                        // same reset as the single-user banUser sir — a stale appeal/one-shot
                        // flag from a PAST suspension must not linger into whatever comes next
                        suspensionAppeal: undefined,
                        supportAppealUsed: false,
                    },
                },
                { returnDocument: 'after' }
            )
            if (!claimed) {
                skipped.push(user.email)
                continue
            }
            user.isBanned = claimed.isBanned
            user.banReason = claimed.banReason
            logAction(adminId, banned ? 'USER_BAN' : 'USER_UNBAN', user, { reason: trimmedReason, bulk: true })
            updated.push(user.email)

            // same Support-only notification as the single-user banUser sir
            if (user.role === 'Support') {
                const template = banned
                    ? supportSuspendedTemplate(`${user.firstName} ${user.lastName}`, user.banReason)
                    : supportRestoredTemplate(`${user.firstName} ${user.lastName}`)
                mailSender(
                    user.email,
                    banned ? 'Your Support Account Has Been Suspended' : 'Your Support Account Has Been Restored',
                    template
                ).catch((err) => logger.error('support suspend/restore email failed', { err, userId: user._id, banned, bulk: true }))
            }
        }

        return res.status(200).json({
            success: true,
            message: `${updated.length} account${updated.length === 1 ? '' : 's'} ${banned ? 'suspended' : 'restored'}${skipped.length ? `, ${skipped.length} skipped (admins can't be banned)` : ''}`,
            updated,
            skipped,
        })
    } catch (error) {
        (req.log || logger).error('bulk ban users failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while updating the accounts',
        })
    }
}

// POST /admin/users/bulk-resend-nudge sir, per direct request ("bulk-resend welcome emails").
// There's no separate "welcome email" to resend in this app — signup verification is OTP-based
// and single-use (controllers/user.js's SendOtp refuses to even run once a User document
// exists), so there's no "incomplete signup" email state to nudge back into. The real
// equivalent that exists and is genuinely useful here: manually trigger the SAME win-back
// nudge utils/StreakCron.js's sendWinBackNudges already sends automatically after 14 days of
// inactivity, but on-demand for whatever subset of users the admin selects right now, instead
// of waiting for the cron's own 14-day window. Reuses that file's exact email content
// (winBackEmailHtml, exported for this) rather than duplicating the HTML in a second place.
exports.bulkSendWinBackEmail = async (req, res) => {
    try {
        const { userIds } = req.body

        if (!Array.isArray(userIds) || userIds.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'userIds must be a non-empty array',
            })
        }
        if (userIds.length > 200) {
            return res.status(400).json({
                success: false,
                message: 'Cannot act on more than 200 users at once',
            })
        }

        const validIds = userIds.filter((id) => mongoose.isValidObjectId(id))
        const users = await User.find({ _id: { $in: validIds } }).select('email firstName')

        // best-effort, per-recipient sir — one failed send must never stop the rest of the
        // batch, same discipline as every other bulk-mail path in this app
        const results = await Promise.allSettled(
            users.map((user) =>
                mailSender(user.email, 'We miss you at AI Resume Enhancer', winBackEmailHtml(user.firstName))
                    .then(() => {
                        notify({
                            user: user._id,
                            type: 'win-back',
                            title: 'We miss you!',
                            message: 'It\'s been a while since your last resume review. Come back and see how your score has room to grow.',
                            link: '/Dashboard/New-Review',
                        })
                    })
            )
        )

        const sent = results.filter((r) => r.status === 'fulfilled').length
        const failed = results.length - sent

        return res.status(200).json({
            success: true,
            message: `Sent to ${sent} user${sent === 1 ? '' : 's'}${failed ? `, ${failed} failed` : ''}`,
            sent,
            failed,
        })
    } catch (error) {
        (req.log || logger).error('bulk send win-back email failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while sending these emails',
        })
    }
}

// PATCH /admin/users/:userId/ban — suspend or restore an account sir, body: { banned: true/false, reason }
exports.banUser = async (req, res) => {
    try {
        const adminId = req?.User.id
        const { userId } = req.params
        const { banned, reason } = req.body

        if (!mongoose.isValidObjectId(userId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid user id',
            })
        }

        if (typeof banned !== 'boolean') {
            return res.status(400).json({
                success: false,
                message: "'banned' must be true or false",
            })
        }

        if (userId === adminId) {
            return res.status(400).json({
                success: false,
                message: 'You cannot ban yourself',
            })
        }

        const user = await User.findById(userId).select('firstName lastName email role isBanned banReason suspensionAppeal supportAppealUsed')

        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User not found',
            })
        }

        // admins cannot be banned sir — demote them to User first, on purpose, then ban
        if (banned && user.role === 'Admin') {
            return res.status(400).json({
                success: false,
                message: 'Administrators cannot be banned — demote them first',
            })
        }

        // Support is one-way (see updateUserRole below — a Support account can never be moved
        // back to User/Recruiter), so suspension is the ONLY way to remove a Support account's
        // access. A reason is required here specifically so that action always comes with an
        // explanation the account holder can actually see and respond to in their one appeal.
        if (banned && user.role === 'Support' && !(reason || '').trim()) {
            return res.status(400).json({
                success: false,
                message: 'A reason is required when suspending a Support account',
            })
        }

        const banReason = banned ? (reason || '').trim() : undefined

        // atomic still-at-the-same-isBanned claim sir, per 2026-12-07 audit — same race class
        // already fixed on updateUserRole/approveRecruiterApplication. The plain read-then-save
        // this replaced let two concurrent requests (double-click, or a second admin acting on
        // the same account) both read the old isBanned, both pass the checks above, and both
        // .save() — no 409 to either admin, no warning that someone else already acted.
        const claimed = await User.findOneAndUpdate(
            { _id: userId, isBanned: user.isBanned },
            {
                $set: {
                    isBanned: banned,
                    banReason,
                    // a fresh ban starts with no appeal sir, and un-banning clears any appeal
                    // entirely — otherwise a stale appeal from THIS suspension would linger and
                    // confuse a future, unrelated one. supportAppealUsed resets alongside it for
                    // the same reason: a Support account gets one appeal PER suspension, not one
                    // ever — un-banning ends this suspension, so the next one (if any) starts its
                    // own fresh allowance.
                    suspensionAppeal: undefined,
                    supportAppealUsed: false,
                },
            },
            { returnDocument: 'after' }
        )
        if (!claimed) {
            return res.status(409).json({
                success: false,
                message: 'This account was already updated by another request',
            })
        }
        user.isBanned = claimed.isBanned
        user.banReason = claimed.banReason

        logAction(adminId, banned ? 'USER_BAN' : 'USER_UNBAN', user, { reason: user.banReason })

        // Support-only sir — a regular User's suspension has no email today (this is a new,
        // deliberately scoped notification, not a general ban-email feature). Fire-and-forget,
        // same as every other email in this file — a mail hiccup must never fail the real action.
        if (user.role === 'Support') {
            const template = banned
                ? supportSuspendedTemplate(`${user.firstName} ${user.lastName}`, user.banReason)
                : supportRestoredTemplate(`${user.firstName} ${user.lastName}`)
            mailSender(
                user.email,
                banned ? 'Your Support Account Has Been Suspended' : 'Your Support Account Has Been Restored',
                template
            ).catch((err) => logger.error('support suspend/restore email failed', { err, userId: user._id, banned }))
        }

        return res.status(200).json({
            success: true,
            message: banned
                ? `${user.email} has been suspended`
                : `${user.email} has been restored`,
            user
        })
    } catch (error) {
        (req.log || logger).error('ban user failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while updating the ban status',
        })
    }
}

// PATCH /admin/users/:userId/reject-appeal — Admin-only sir, no body needed.
// The explicit "this appeal was reviewed and rejected" action Support's one-shot appeal policy
// always implied but never actually had a button for — an Admin previously only had "restore"
// (banUser, banned:false) or silently doing nothing, neither of which ever marked the appeal
// reviewed or told the account holder their one shot was used up. The account STAYS suspended;
// this only closes out the appeal and fires the "this is final" email.
exports.rejectSupportAppeal = async (req, res) => {
    try {
        const adminId = req?.User.id
        const { userId } = req.params

        if (!mongoose.isValidObjectId(userId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid user id',
            })
        }

        const user = await User.findById(userId).select('firstName lastName email role isBanned banReason suspensionAppeal')

        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User not found',
            })
        }

        if (user.role !== 'Support') {
            return res.status(400).json({
                success: false,
                message: 'This action only applies to a Support account',
            })
        }

        if (!user.isBanned) {
            return res.status(400).json({
                success: false,
                message: 'This account is not currently suspended',
            })
        }

        if (user.suspensionAppeal?.status !== 'pending') {
            return res.status(400).json({
                success: false,
                message: 'There is no pending appeal to reject for this account',
            })
        }

        // atomic still-pending claim sir, per 2026-12-07 audit — same race class already fixed
        // on updateUserRole/banUser above. Without this, two concurrent requests (double-click,
        // or a second admin) could both pass the pending check above and both save.
        const claimed = await User.findOneAndUpdate(
            { _id: userId, 'suspensionAppeal.status': 'pending' },
            {
                $set: {
                    'suspensionAppeal.status': 'reviewed',
                    'suspensionAppeal.reviewedBy': adminId,
                    'suspensionAppeal.reviewedAt': new Date(),
                    // rejecting the one and only appeal IS the permanent-suspension outcome sir
                    // — there is nothing left to appeal after this, so the account moves into
                    // the same locked-out-everywhere state permanentlySuspendSupport sets directly
                    permanentlySuspended: true,
                    permanentSuspensionReason: user.banReason,
                },
            },
            { returnDocument: 'after' }
        )
        if (!claimed) {
            return res.status(409).json({
                success: false,
                message: 'This appeal was already reviewed by another request',
            })
        }
        user.suspensionAppeal = claimed.suspensionAppeal
        user.permanentlySuspended = claimed.permanentlySuspended

        logAction(adminId, 'SUPPORT_APPEAL_REJECTED', user, {})

        mailSender(
            user.email,
            'Your Appeal Has Been Reviewed',
            supportAppealFinalTemplate(`${user.firstName} ${user.lastName}`)
        ).catch((err) => logger.error('support appeal final email failed', { err, userId: user._id }))

        return res.status(200).json({
            success: true,
            message: `${user.email}'s appeal has been marked reviewed — the suspension is now permanent`,
            user
        })
    } catch (error) {
        (req.log || logger).error('reject support appeal failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while rejecting the appeal',
        })
    }
}

// PATCH /admin/users/:userId/permanent-suspend — Admin-only sir, body: { reason }.
// STANDALONE action, no pending appeal required first — the other way into the same permanent
// state is rejectSupportAppeal above, which reaches it via an appeal that was already submitted.
// This one is for when an Admin wants to permanently suspend a Support account directly (severe
// misconduct, no appeal warranted) rather than waiting for/requiring them to appeal first.
exports.permanentlySuspendSupport = async (req, res) => {
    try {
        const adminId = req?.User.id
        const { userId } = req.params
        const reason = (req.body.reason || '').trim()

        if (!mongoose.isValidObjectId(userId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid user id',
            })
        }

        if (!reason) {
            return res.status(400).json({
                success: false,
                message: 'A reason is required to permanently suspend a Support account',
            })
        }

        if (userId === adminId) {
            return res.status(400).json({
                success: false,
                message: 'You cannot suspend yourself',
            })
        }

        const user = await User.findById(userId).select('firstName lastName email role isBanned permanentlySuspended suspensionAppeal')

        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User not found',
            })
        }

        if (user.role !== 'Support') {
            return res.status(400).json({
                success: false,
                message: 'This action only applies to a Support account',
            })
        }

        if (user.permanentlySuspended) {
            return res.status(400).json({
                success: false,
                message: 'This account is already permanently suspended',
            })
        }

        // atomic still-not-permanently-suspended claim sir, per 2026-12-07 audit — same race
        // class already fixed on updateUserRole/banUser/rejectSupportAppeal above. Without this,
        // two concurrent requests (double-click, or a second admin) could both pass the check
        // above and both save.
        const claimed = await User.findOneAndUpdate(
            { _id: userId, permanentlySuspended: { $ne: true } },
            {
                $set: {
                    isBanned: true,
                    banReason: reason,
                    permanentlySuspended: true,
                    permanentSuspensionReason: reason,
                    // no appeal is possible once permanently suspended sir (Auth.js's ban-exempt
                    // path explicitly excludes this state) — clear anything left over from a
                    // prior, separate suspension so the drawer never shows a stale appeal against
                    // this new, final one
                    suspensionAppeal: undefined,
                    supportAppealUsed: false,
                },
            },
            { returnDocument: 'after' }
        )
        if (!claimed) {
            return res.status(409).json({
                success: false,
                message: 'This account was already permanently suspended by another request',
            })
        }

        logAction(adminId, 'SUPPORT_PERMANENTLY_SUSPENDED', user, { reason })

        mailSender(
            user.email,
            'Your Support Account Has Been Permanently Suspended',
            supportSuspendedTemplate(`${user.firstName} ${user.lastName}`, reason, true)
        ).catch((err) => logger.error('permanent suspension email failed', { err, userId: user._id }))

        return res.status(200).json({
            success: true,
            message: `${user.email} has been permanently suspended`,
            user
        })
    } catch (error) {
        (req.log || logger).error('permanently suspend support failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while permanently suspending the account',
        })
    }
}

// PATCH /admin/users/:userId/credits — support tool sir, body: { credits, reason? }
// Bonus-only: `credits` is a positive amount that's always GRANTED to the user, same direction
// as grantCreditsToAll below. It's ADDED to bonusCredits (a pool that stacks on top of the
// user's plan allowance, drawn from by consumeCredit in utils/Plans.js only once the plan
// allowance is used up) rather than decrementing the used count — decrementing `count` floored
// at zero silently wasted any grant that pushed a user past their plan's normal cap (e.g.
// granting a Basic user, 5-credit cap, 400 bonus credits did nothing once `count` hit 0). Always
// emails the user — there's no charge/silent path here anymore.
exports.adjustCredits = async (req, res) => {
    try {
        const actorId = req?.User.id
        const { userId } = req.params
        const credits = Number(req.body.credits)
        const reason = (req.body.reason || '').trim()

        if (!mongoose.isValidObjectId(userId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid user id',
            })
        }

        if (!Number.isInteger(credits) || credits <= 0) {
            return res.status(400).json({
                success: false,
                message: "'credits' must be a positive integer",
            })
        }

        // credits are a User-only concept sir — Admin/Support/Recruiter accounts don't spend AI
        // review credits (Backend/utils/Plans.js), same reasoning grantCreditsToAll below already
        // uses for its broadcast version. Read the role first so a Support/Admin/Recruiter target
        // gets a clear rejection instead of a silent no-op bonusCredits bump plus a pointless
        // "You've received bonus credits" email.
        const targetForRoleCheck = await User.findById(userId).select('role')
        if (!targetForRoleCheck) {
            return res.status(404).json({
                success: false,
                message: 'User not found',
            })
        }
        if (targetForRoleCheck.role !== 'User') {
            return res.status(400).json({
                success: false,
                message: 'Bonus credits can only be granted to a User account',
            })
        }

        const user = await User.findByIdAndUpdate(
            userId,
            { $inc: { bonusCredits: credits } },
            { returnDocument: 'after' }
        ).select('firstName lastName email count bonusCredits')

        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User not found',
            })
        }

        logAction(actorId, 'CREDIT_ADJUST', user, { credits, newBonusBalance: user.bonusCredits, reason })

        mailSender(
            user.email,
            "You've Received Bonus Credits",
            creditBonusTemplate(user.firstName, credits, reason)
        ).catch((err) => logger.error('credit bonus email failed', { err, userId: user._id }))

        return res.status(200).json({
            success: true,
            message: `${user.email}: granted ${credits} bonus credit${credits === 1 ? '' : 's'} (bonus balance now ${user.bonusCredits})`,
            user
        })
    } catch (error) {
        (req.log || logger).error('adjust credits failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while granting the bonus credits',
        })
    }
}

// POST /admin/users/grant-credits-all — broadcast bonus credits to every User account sir,
// body: { credits, reason? }. Admin-only (not isSupport, unlike the single-user adjustCredits
// above) — same reasoning as bulk-ban/bulk-role: a mistake here touches every account at once,
// not one, so it gets the stricter gate every other bulk action in this file already uses.
//
// Scoped to role:'User' only sir — Admin/Support/Recruiter accounts don't spend AI review
// credits (same reasoning as the referral program's Recruiter skip in controllers/user.js), so
// broadcasting a credit bonus to them would be a silent no-op that still spams them an email.
exports.grantCreditsToAll = async (req, res) => {
    try {
        const actorId = req?.User.id
        const credits = Number(req.body.credits)
        const reason = (req.body.reason || '').trim()

        if (!Number.isInteger(credits) || credits <= 0) {
            return res.status(400).json({
                success: false,
                message: "'credits' must be a positive integer",
            })
        }

        // ADDED to bonusCredits sir, not subtracted from count — same reasoning as the single-
        // user adjustCredits above, so a broadcast bonus isn't silently wasted for anyone
        // already at/near their plan cap
        const result = await User.updateMany(
            { role: 'User' },
            { $inc: { bonusCredits: credits } }
        )

        logAction(actorId, 'CREDIT_BONUS_BROADCAST', {}, { credits, reason, matched: result.matchedCount })

        // fire-and-forget per-user emails sir, same pattern as the cron digest/streak/win-back
        // mailers in utils/StreakCron.js — this can be thousands of sends, so the response below
        // doesn't wait on any of them.
        //
        // Batched via a cursor + small concurrency window, per 2026-11-08 audit — the old
        // `User.find(...)` loaded every single User into memory at once, then fired every
        // mailSender call in the same tick with nothing throttling them. At 50k+ users that's a
        // large in-memory array plus an SMTP hammer with no batching, risking the relay rate-
        // limiting this box on a broadcast this size. A cursor streams users one at a time
        // instead, and BATCH_SIZE caps how many sends are in flight together.
        const BATCH_SIZE = 25
        const cursor = User.find({ role: 'User' }).select('firstName email').lean().cursor()
        let batch = []
        const flushBatch = async () => {
            await Promise.allSettled(
                batch.map((user) =>
                    mailSender(
                        user.email,
                        "You've Received Bonus Credits",
                        creditBonusTemplate(user.firstName, credits, reason)
                    ).catch((err) => logger.error('credit bonus broadcast email failed', { err, userId: user._id }))
                )
            )
            batch = []
        }
        ;(async () => {
            for await (const user of cursor) {
                batch.push(user)
                if (batch.length >= BATCH_SIZE) await flushBatch()
            }
            if (batch.length) await flushBatch()
        })().catch((err) => logger.error('credit bonus broadcast loop failed', { err }))

        return res.status(200).json({
            success: true,
            message: `${result.matchedCount} user${result.matchedCount === 1 ? '' : 's'} granted ${credits} bonus credit${credits === 1 ? '' : 's'} each`,
        })
    } catch (error) {
        (req.log || logger).error('grant credits to all failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while granting the bonus credits',
        })
    }
}

// POST /admin/users/:userId/impersonate — a 15-minute token to see the app as this user sir
// for debugging support tickets; every use is audit-logged with who did it
exports.impersonateUser = async (req, res) => {
    try {
        const adminId = req?.User.id
        const { userId } = req.params

        if (!mongoose.isValidObjectId(userId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid user id',
            })
        }

        const user = await User.findById(userId).select('firstName lastName email role tokenVersion')

        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User not found',
            })
        }

        // staff accounts cannot be impersonated sir — this only ever checked that the CALLER is
        // an Admin, never who the TARGET is, so one Admin (or a Support account that somehow got
        // here) could mint a login token for another Admin or Support account with nothing in
        // this route, Auth.js, or anywhere else stopping it. Closed per 2026-11-07 audit finding.
        if (user.role === 'Admin' || user.role === 'Support') {
            return res.status(403).json({
                success: false,
                message: 'Staff accounts cannot be impersonated',
            })
        }

        // same payload shape as the login token sir (see utils/session.js's signSessionToken),
        // plus the impersonatedBy marker — expires in 15 minutes.
        //
        // tv (tokenVersion) MUST be included sir — Auth.js rejects any token whose tv doesn't
        // match the live user record, and defaults a missing tv to 0. Omitting it here meant
        // impersonation instantly failed with "Your session has ended" for any user who had
        // EVER logged out, changed their password, or been through account recovery (all of
        // which bump tokenVersion past 0) — i.e. almost anyone a support ticket would be about.
        const token = jwt.sign(
            {
                id: user._id,
                firstName: user.firstName,
                lastName: user.lastName,
                tv: user.tokenVersion || 0,
                impersonatedBy: adminId,
            },
            process.env.JWT_PRIVATE_KEY,
            { expiresIn: '15m' }
        )

        logAction(adminId, 'IMPERSONATE', user, { expiresIn: '15m' })

        return res.status(200).json({
            success: true,
            message: `Impersonation token for ${user.email}, valid for 15 minutes`,
            token
        })
    } catch (error) {
        (req.log || logger).error('impersonate user failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while creating the impersonation token',
        })
    }
}

// ---------- INSPECTOR sir — read-only look into a user's content for abuse reports ----------

// GET /admin/users/:userId/reviews — a user's review history sir (light fields)
exports.getUserReviews = async (req, res) => {
    try {
        const { userId } = req.params

        if (!mongoose.isValidObjectId(userId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid user id',
            })
        }

        // staff accounts excluded sir, per 2026-11-14 audit — same IDOR gap as getUserDetail,
        // this is isSupport (admits both Admin and Support) with no role check on the target
        const targetForRoleCheck = await User.findById(userId).select('role')
        if (!targetForRoleCheck) {
            return res.status(404).json({ success: false, message: 'User not found' })
        }
        if (targetForRoleCheck.role === 'Admin') {
            return res.status(403).json({ success: false, message: 'Admin accounts cannot be targeted this way' })
        }

        const reviews = await Review.find({ user: userId })
            .select('jdTitle atsScore verdict plan createdAt')
            .sort({ createdAt: -1 })

        return res.status(200).json({
            success: true,
            reviews
        })
    } catch (error) {
        (req.log || logger).error('get user reviews failed', { err: error })
        return res.status(500).json({
            success: false,
            message: "Something went wrong while getting the user's reviews",
        })
    }
}

// GET /admin/users/:userId/chats — a user's chat list sir
exports.getUserChats = async (req, res) => {
    try {
        const { userId } = req.params

        if (!mongoose.isValidObjectId(userId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid user id',
            })
        }

        // staff accounts excluded sir, per 2026-11-14 audit — same IDOR gap as getUserDetail,
        // this is isSupport (admits both Admin and Support) with no role check on the target
        const targetForRoleCheck = await User.findById(userId).select('role')
        if (!targetForRoleCheck) {
            return res.status(404).json({ success: false, message: 'User not found' })
        }
        if (targetForRoleCheck.role === 'Admin') {
            return res.status(403).json({ success: false, message: 'Admin accounts cannot be targeted this way' })
        }

        const chats = await Chat.find({ user: userId })
            .select('title createdAt updatedAt')
            .sort({ updatedAt: -1 })

        return res.status(200).json({
            success: true,
            chats
        })
    } catch (error) {
        (req.log || logger).error('get user chats failed', { err: error })
        return res.status(500).json({
            success: false,
            message: "Something went wrong while getting the user's chats",
        })
    }
}

// GET /admin/chats/:chatId — one full chat with messages sir, no user filter because this IS the admin view
exports.getChatDetail = async (req, res) => {
    try {
        const { chatId } = req.params

        if (!mongoose.isValidObjectId(chatId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid chat id',
            })
        }

        const chat = await Chat.findById(chatId)
            .select('user title jd messages createdAt updatedAt')
            .populate('user', 'firstName lastName email role')

        if (!chat) {
            return res.status(404).json({
                success: false,
                message: 'Chat not found',
            })
        }

        // staff accounts excluded sir, per 2026-11-14 audit — same IDOR gap as getUserDetail,
        // this is isSupport (admits both Admin and Support) with no role check on the chat's
        // owner, letting a Support agent read the full message contents of an Admin's own chat
        if (chat.user?.role === 'Admin') {
            return res.status(403).json({ success: false, message: 'Admin accounts cannot be targeted this way' })
        }

        return res.status(200).json({
            success: true,
            chat
        })
    } catch (error) {
        (req.log || logger).error('get chat detail failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while getting the chat',
        })
    }
}

// GET /admin/recruiter-data-health sir — surfaces exactly the kind of thing this session's own
// debugging kept turning up by hand: a published job whose attached test is still a draft (so
// "Invite to test" silently can't work for it), and applications stuck at invited_to_test whose
// 5-hour window has already passed but TestInviteExpiryCron.js hasn't run yet (a same-hour gap,
// or the cron itself failing) — instead of an Admin having to SSH in and write a Mongo query
// each time to spot these. Read-only, no writes, cheap enough to run on every page load.
exports.getRecruiterDataHealth = async (req, res) => {
    try {
        const [publishedJobsWithTest, staleInvites, overdueJobs] = await Promise.all([
            // published jobs with a test attached sir, need the test's own status/inviteCode to
            // know if it's actually usable — same distinction as getJobApplicants' testPublished
            Job.find({ status: 'published', test: { $ne: null } })
                .select('title companyName test recruiter')
                .populate('test', 'status inviteCode')
                .populate('recruiter', 'firstName lastName email')
                .lean(),
            // invited_to_test rows whose window has already passed sir — these SHOULD have been
            // flipped to invite_expired by the hourly cron already; still showing up here past a
            // reasonable grace window (30 min) means the cron missed a run, not just "about to expire"
            JobApplication.find({
                status: 'invited_to_test',
                testInviteExpiresAt: { $ne: null, $lt: new Date(Date.now() - 30 * 60 * 1000) },
            })
                .select('job candidate testInviteExpiresAt')
                .populate('job', 'title companyName')
                .populate('candidate', 'firstName lastName email')
                .lean(),
            // same idea as staleInvites above sir, for JobExpiryCron.js instead of
            // TestInviteExpiryCron.js — a published job still showing here 30+ min past its own
            // expiresAt means that hourly cron missed a run too. force-expire (below) is the
            // manual override so an admin isn't stuck waiting on the next run.
            Job.find({
                status: 'published',
                expiresAt: { $ne: null, $lt: new Date(Date.now() - 30 * 60 * 1000) },
            })
                .select('title companyName expiresAt recruiter')
                .populate('recruiter', 'firstName lastName email')
                .lean(),
        ])

        const unpublishedTests = publishedJobsWithTest
            .filter((job) => job.test && job.test.status !== 'published')
            .map((job) => ({
                jobId: job._id,
                jobTitle: job.title,
                companyName: job.companyName,
                recruiterEmail: job.recruiter?.email || null,
            }))

        return res.status(200).json({
            success: true,
            health: {
                unpublishedTests,
                staleInvites: staleInvites.map((app) => ({
                    applicationId: app._id,
                    jobTitle: app.job?.title || 'Deleted job',
                    companyName: app.job?.companyName,
                    candidateEmail: app.candidate?.email || 'Deleted candidate',
                    expiredAt: app.testInviteExpiresAt,
                })),
                overdueJobs: overdueJobs.map((job) => ({
                    jobId: job._id,
                    jobTitle: job.title,
                    companyName: job.companyName,
                    recruiterEmail: job.recruiter?.email || null,
                    expiredAt: job.expiresAt,
                })),
            },
        })
    } catch (error) {
        (req.log || logger).error('get recruiter data health failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while checking recruiter data health',
        })
    }
}

// POST /admin/jobs/:jobId/force-expire sir — the manual override for a job the hourly
// JobExpiryCron.js should have already closed (see overdueJobs above). Same effect as
// controllers/Job.js's closeJob, but Admin-scoped (any recruiter's job, not gated by ownership)
// and NOT gated on expiresAt having actually passed — an admin might reasonably want to force-
// close something for another reason too (reported job, recruiter account issue mid-review).
exports.forceExpireJob = async (req, res) => {
    try {
        const adminId = req?.User.id
        const { jobId } = req.params

        if (!mongoose.isValidObjectId(jobId)) {
            return res.status(400).json({ success: false, message: 'Invalid job id' })
        }

        const job = await Job.findOneAndUpdate(
            { _id: jobId, status: 'published' },
            { status: 'closed' },
            { returnDocument: 'after' }
        )
        if (!job) {
            return res.status(404).json({ success: false, message: 'Published job not found' })
        }

        // target is the JOB here sir, not a user — logAction's targetUser/targetEmail fields
        // are named for the common case but are really just a generic reference; job._id lands
        // in targetUser, targetEmail stays undefined (harmless), and the job's own identifying
        // info goes in details instead so the log entry is still meaningful on its own
        logAction(adminId, 'JOB_FORCE_CLOSED', { _id: job._id }, { jobTitle: job.title, companyName: job.companyName })

        return res.status(200).json({ success: true, message: 'Job closed', job })
    } catch (error) {
        (req.log || logger).error('force expire job failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while closing this job',
        })
    }
}
