import toast from "react-hot-toast";
import { apiConnector } from '../apiConnector.js'
import { logApiError } from '../logApiError.js'
import {
    setStats, setCharts, setUsers, setUsersPagination, setUserDetail, setUserDetailLoading, setPayments,
    setAuditLogs, setAuditLogsPagination, setAnnouncements, setAiStats, setAiUsageByUser, setHealth, setDeletions, setReconciliation, setSecurity, setAtRisk, setReferralAbuse, setTraffic, setSettings, setTestimonials, setReports, setRecruiterApplications, setRecruiterDataHealth, setLoading, setFetchError
} from '../../Slices/adminSlice.js'
import { AdminStats, AdminUsers, AdminPayments, AdminAnnouncements, AdminSettings, AdminTestimonials, AdminReports, AdminRecruiterApplications, AdminRecruiterDataHealth, AdminCannedResponses } from '../Apis/AdminApi.js'
import { Announcement } from '../Apis/PaymentApi.js'

const { activeannouncement: announcementActiveUrl } = Announcement

const { dashboardstats, aistats, aiUsageByUser: aiUsageByUserUrl, health, auditlogs, creditgrants, traffic, deletions, reconciliation, security, atrisk, referralabuse, search: searchUrl, myactivity } = AdminStats
const { allusers, userdetail, updaterole, bulkupdaterole, updateplan, banuser, bulkbanusers, bulkresendnudge, bulkdeleteusers, adjustcredits, grantcreditsall, deleteuser, updatenote, resendreset } = AdminUsers
const { allpayments, refundpayment } = AdminPayments
const { createannouncement, allannouncements, toggleannouncement, deleteannouncement } = AdminAnnouncements
const { getsettings, updatesetting } = AdminSettings
const { alltestimonials, moderatetestimonial, deletetestimonial } = AdminTestimonials
const { allreports, updatereport, deletereport } = AdminReports
const { list: recruiterApplicationsUrl, exportApplications: exportRecruiterApplicationsUrl, approve: approveRecruiterUrl, reject: rejectRecruiterUrl } = AdminRecruiterApplications
const { get: recruiterDataHealthUrl, forceExpireJob: forceExpireJobUrl } = AdminRecruiterDataHealth

// ---------- overview sir ----------

export function GetDashboardStats(token) {
    return async (dispatch) => {
        dispatch(setLoading(true))
        try {
            const response = await apiConnector("GET", dashboardstats, null, {
                Authorization: `Bearer ${token}`
            })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            dispatch(setStats(response.data.stats))
            dispatch(setCharts(response.data.charts))
        } catch (error) {
            logApiError("Error fetching the admin stats", error)
        } finally {
            dispatch(setLoading(false))
        }
    }
}

export function GetAiStats(token) {
    return async (dispatch) => {
        try {
            const response = await apiConnector("GET", aistats, null, {
                Authorization: `Bearer ${token}`
            })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            dispatch(setAiStats(response.data))
            dispatch(setFetchError({ key: 'aiStats', failed: false }))
        } catch (error) {
            logApiError("Error fetching the AI stats", error)
            dispatch(setFetchError({ key: 'aiStats', failed: true }))
        }
    }
}

// per-user token consumption, 30-day window sir — deliberately TOKEN volume, not a dollar
// figure, since this app runs on Groq's free tier right now (see AiModel.js/AdminSystem.js)
export function GetAiUsageByUser(token) {
    return async (dispatch) => {
        try {
            const response = await apiConnector("GET", aiUsageByUserUrl, null, {
                Authorization: `Bearer ${token}`
            })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            dispatch(setAiUsageByUser(response.data.usage))
            dispatch(setFetchError({ key: 'aiUsageByUser', failed: false }))
        } catch (error) {
            logApiError("Error fetching per-user AI usage", error)
            dispatch(setFetchError({ key: 'aiUsageByUser', failed: true }))
        }
    }
}

export function GetHealth(token) {
    return async (dispatch) => {
        try {
            const response = await apiConnector("GET", health, null, {
                Authorization: `Bearer ${token}`
            })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            dispatch(setHealth(response.data.health))
            dispatch(setFetchError({ key: 'health', failed: false }))
        } catch (error) {
            logApiError("Error fetching the health", error)
            dispatch(setFetchError({ key: 'health', failed: true }))
        }
    }
}

export function GetDeletions(token) {
    return async (dispatch) => {
        try {
            const response = await apiConnector("GET", deletions, null, {
                Authorization: `Bearer ${token}`
            })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            dispatch(setDeletions(response.data.deletions))
            dispatch(setFetchError({ key: 'deletions', failed: false }))
        } catch (error) {
            logApiError("Error fetching the deletion stats", error)
            dispatch(setFetchError({ key: 'deletions', failed: true }))
        }
    }
}

export function GetReconciliation(token) {
    return async (dispatch) => {
        try {
            const response = await apiConnector("GET", reconciliation, null, {
                Authorization: `Bearer ${token}`
            })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            dispatch(setReconciliation(response.data.reconciliation))
            dispatch(setFetchError({ key: 'reconciliation', failed: false }))
        } catch (error) {
            logApiError("Error fetching the reconciliation stats", error)
            dispatch(setFetchError({ key: 'reconciliation', failed: true }))
        }
    }
}

export function GetSecurity(token) {
    return async (dispatch) => {
        try {
            const response = await apiConnector("GET", security, null, {
                Authorization: `Bearer ${token}`
            })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            dispatch(setSecurity(response.data.security))
            dispatch(setFetchError({ key: 'security', failed: false }))
        } catch (error) {
            logApiError("Error fetching the security stats", error)
            dispatch(setFetchError({ key: 'security', failed: true }))
        }
    }
}

// paying subscribers gone quiet 7+ days sir — same inactivity signal StreakCron.js's
// sendWinBackNudges already emails on, just finally visible to an admin
export function GetAtRisk(token) {
    return async (dispatch) => {
        try {
            const response = await apiConnector("GET", atrisk, null, {
                Authorization: `Bearer ${token}`
            })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            dispatch(setAtRisk(response.data.atRisk))
            dispatch(setFetchError({ key: 'atRisk', failed: false }))
        } catch (error) {
            logApiError("Error fetching at-risk users", error)
            dispatch(setFetchError({ key: 'atRisk', failed: true }))
        }
    }
}

// referrers near the payout cap, whose invitees got banned afterward, or paying out unusually
// fast sir — see controllers/AdminSystem.js's getReferralAbuseSignals for what each list means
export function GetReferralAbuse(token) {
    return async (dispatch) => {
        try {
            const response = await apiConnector("GET", referralabuse, null, {
                Authorization: `Bearer ${token}`
            })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            dispatch(setReferralAbuse(response.data.referralAbuse))
            dispatch(setFetchError({ key: 'referralAbuse', failed: false }))
        } catch (error) {
            logApiError("Error fetching referral abuse signals", error)
            dispatch(setFetchError({ key: 'referralAbuse', failed: true }))
        }
    }
}

export function GetTraffic(token, range = 'week') {
    return async (dispatch) => {
        try {
            const response = await apiConnector("GET", traffic, null, {
                Authorization: `Bearer ${token}`
            }, { range })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            dispatch(setTraffic(response.data))
            dispatch(setFetchError({ key: 'traffic', failed: false }))
        } catch (error) {
            logApiError("Error fetching the traffic stats", error)
            // per 2026-11-15 audit — this was the only one of GetTraffic's ~9 sibling fetchers
            // with no setFetchError dispatch, so a failed fetch left stale data on screen with
            // no error indicator, even while the Day/Week/Month range toggle itself still
            // visually updated as if the new range had loaded successfully
            dispatch(setFetchError({ key: 'traffic', failed: true }))
        }
    }
}

// ---------- user management sir ----------

export function GetUsers(token, page = 1, search = "", role = "") {
    return async (dispatch) => {
        dispatch(setLoading(true))
        try {
            const response = await apiConnector("GET", allusers, null, {
                Authorization: `Bearer ${token}`
            }, { page, limit: 20, search, role })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            dispatch(setUsers(response.data.users))
            dispatch(setUsersPagination(response.data.pagination))
            dispatch(setFetchError({ key: 'users', failed: false }))
        } catch (error) {
            logApiError("Error fetching the users", error)
            toast.error(error?.response?.data?.message || "Could not load the users")
            dispatch(setFetchError({ key: 'users', failed: true }))
        } finally {
            dispatch(setLoading(false))
        }
    }
}

// one user's full profile + activity summary sir — powers the detail drawer on the Users page
export function GetUserDetail(userId, token) {
    return async (dispatch) => {
        dispatch(setUserDetailLoading(true))
        dispatch(setUserDetail(null))
        try {
            const response = await apiConnector("GET", `${userdetail}/${userId}`, null, {
                Authorization: `Bearer ${token}`
            })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            dispatch(setUserDetail({ user: response.data.user, activity: response.data.activity }))
        } catch (error) {
            logApiError("Error fetching the user detail", error)
            toast.error(error?.response?.data?.message || "Could not load this user's detail")
        } finally {
            dispatch(setUserDetailLoading(false))
        }
    }
}

// internal Admin/Support-only sticky note sir, per direct request — overwrites the note
// (a sticky note, not a log of entries) and refetches the detail drawer so the saved value
// reflects what's actually stored
export function UpdateUserAdminNote(userId, note, token, onLoadingChange) {
    return async (dispatch) => {
        onLoadingChange?.(true)
        try {
            const response = await apiConnector("PATCH", `${updatenote}/${userId}/note`, { note }, {
                Authorization: `Bearer ${token}`
            })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            toast.success("Note saved")
            dispatch(GetUserDetail(userId, token))
        } catch (error) {
            logApiError("Error saving the note", error)
            toast.error(error?.response?.data?.message || "Could not save this note")
        } finally {
            onLoadingChange?.(false)
        }
    }
}

// one-click trigger of the exact same reset-token + email flow forgotPassword uses sir, per
// direct request — for when a user calls in locked out and can't reach the forgot-password
// page themselves. No list refresh needed here (nothing about the user list itself changes).
export function ResendPasswordReset(userId, token, onLoadingChange) {
    return async () => {
        onLoadingChange?.(true)
        try {
            const response = await apiConnector("POST", `${resendreset}/${userId}/resend-reset`, null, {
                Authorization: `Bearer ${token}`
            })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            toast.success(response.data.message)
        } catch (error) {
            logApiError("Error resending the password reset", error)
            toast.error(error?.response?.data?.message || "Could not send the reset link")
        } finally {
            onLoadingChange?.(false)
        }
    }
}

// one shared helper sir — every user action follows the same call → refresh pattern.
// `onLoadingChange` shows the caller's real centered spinner instead of a toast.loading.
const userAction = (method, url, body, token, page, search, roleFilter = "", onLoadingChange) => {
    return async (dispatch) => {
        onLoadingChange?.(true)
        try {
            const response = await apiConnector(method, url, body, {
                Authorization: `Bearer ${token}`
            })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            toast.success(response.data.message)
            dispatch(GetUsers(token, page, search, roleFilter))
        } catch (error) {
            logApiError("Admin user action failed", error)
            toast.error(error?.response?.data?.message || "The action failed")
        } finally {
            onLoadingChange?.(false)
        }
    }
}

export const UpdateUserRole = (userId, role, token, page, search, roleFilter, onLoadingChange) =>
    userAction("PATCH", `${updaterole}/${userId}/role`, { role }, token, page, search, roleFilter, onLoadingChange)

export const UpdateUserPlan = (userId, plan, token, page, search, roleFilter, onLoadingChange) =>
    userAction("PATCH", `${updateplan}/${userId}/plan`, { plan }, token, page, search, roleFilter, onLoadingChange)

export const AdjustCredits = (userId, credits, reason, token, page, search, roleFilter, onLoadingChange) =>
    userAction("PATCH", `${adjustcredits}/${userId}/credits`, { credits, ...(reason ? { reason } : {}) }, token, page, search, roleFilter, onLoadingChange)

// broadcast bonus sir — not a userAction() call like the others: it doesn't target a single row,
// so there's no page/search/roleFilter to refetch against automatically. Caller (Users.jsx)
// dispatches this directly, shows its own full-screen loader while this is in flight, and
// refetches its own list afterward — no toast.loading here, the caller's loader already covers it.
export const GrantCreditsToAll = (credits, reason, token) => async (dispatch) => {
    try {
        const response = await apiConnector("POST", grantcreditsall, { credits, ...(reason ? { reason } : {}) }, {
            Authorization: `Bearer ${token}`
        })

        if (!response.data.success) {
            throw new Error(response.data.message)
        }

        dispatch(GetUsers(token, 1, '', ''))
        return response.data.message
    } catch (error) {
        logApiError("Grant credits to all failed", error)
        toast.error(error?.response?.data?.message || "The bulk grant failed")
        return null
    }
}

export const BanUser = (userId, banned, reason, token, page, search, roleFilter, onLoadingChange) =>
    userAction("PATCH", `${banuser}/${userId}/ban`, { banned, reason }, token, page, search, roleFilter, onLoadingChange)

// marks a Support account's one appeal reviewed/rejected sir — the account STAYS suspended,
// this just closes out the appeal (see Backend/controllers/Admin.js's rejectSupportAppeal) and
// fires the "this is final" email to the account holder
export const RejectSupportAppeal = (userId, token, page, search, roleFilter, onLoadingChange) =>
    userAction("PATCH", `${banuser}/${userId}/reject-appeal`, {}, token, page, search, roleFilter, onLoadingChange)

// standalone permanent suspension sir — no pending appeal required first, unlike
// RejectSupportAppeal above (the OTHER way into the same permanent state, for when an appeal
// was already filed). Same locked-out-everywhere, no-appeal-possible outcome either way.
export const PermanentlySuspendSupport = (userId, reason, token, page, search, roleFilter, onLoadingChange) =>
    userAction("PATCH", `${banuser}/${userId}/permanent-suspend`, { reason }, token, page, search, roleFilter, onLoadingChange)

export const BulkBanUsers = (userIds, banned, reason, token, page, search, roleFilter, onLoadingChange) =>
    userAction("PATCH", bulkbanusers, { userIds, banned, reason }, token, page, search, roleFilter, onLoadingChange)

export const BulkUpdateUserRole = (userIds, role, token, page, search, roleFilter, onLoadingChange) =>
    userAction("PATCH", bulkupdaterole, { userIds, role }, token, page, search, roleFilter, onLoadingChange)

export const DeleteUser = (userId, token, page, search, roleFilter, onLoadingChange) =>
    userAction("DELETE", `${deleteuser}/${userId}`, null, token, page, search, roleFilter, onLoadingChange)

export const BulkDeleteUsers = (userIds, token, page, search, roleFilter, onLoadingChange) =>
    userAction("POST", bulkdeleteusers, { userIds }, token, page, search, roleFilter, onLoadingChange)

// manual on-demand trigger of the same win-back nudge the 14-day-inactivity cron already sends
// automatically sir, per direct request ("bulk-resend welcome emails" — see
// Backend/controllers/Admin.js's bulkSendWinBackEmail for why THIS is the real equivalent)
export const BulkSendWinBackEmail = (userIds, token, page, search, roleFilter, onLoadingChange) =>
    userAction("POST", bulkresendnudge, { userIds }, token, page, search, roleFilter, onLoadingChange)

// plain async call sir, not a thunk — the search bar owns its own result/loading state
// locally rather than parking transient dropdown results in the shared admin slice
export async function GlobalSearch(q, token) {
    const response = await apiConnector("GET", searchUrl, null, {
        Authorization: `Bearer ${token}`
    }, { q })

    if (!response.data.success) {
        throw new Error(response.data.message)
    }

    return { users: response.data.users, payments: response.data.payments }
}

// where every bonus credit came from sir — two independently-paginated sections (admin grants,
// referral rewards), not a Redux thunk like GetAuditLogs since the page owns both page numbers
// itself and refetches directly, same pattern as GlobalSearch above
export async function GetCreditGrants(token, { adminPage = 1, referralPage = 1, search = "" } = {}) {
    const response = await apiConnector("GET", creditgrants, null, {
        Authorization: `Bearer ${token}`
    }, { adminPage, referralPage, search })

    if (!response.data.success) {
        throw new Error(response.data.message)
    }

    return { admin: response.data.admin, referral: response.data.referral }
}

// "what have I personally done today" sir, per 2026-11-16 audit — MyActivity.jsx used to call
// apiConnector directly with a hand-built URL (BASE_URL + "/admin/my-activity") instead of a
// named AdminStats entry + this operations file, same lightweight pattern as GlobalSearch/
// GetCreditGrants above
export async function GetMyActivity(token) {
    const response = await apiConnector("GET", myactivity, null, {
        Authorization: `Bearer ${token}`
    })

    if (!response.data.success) {
        throw new Error(response.data.message)
    }

    return response.data.logs
}

// ---------- canned responses sir ----------
// moved out of CannedResponses.jsx per 2026-11-16 audit — that component's own comment
// defended calling apiConnector directly as "simpler than threading one more slice through,"
// but the house rule is that apiConnector calls live in Services/operations regardless of
// whether a slice backs them; same plain-async-function pattern as GlobalSearch/GetCreditGrants
// above already proves a slice isn't required to follow that rule

export async function GetCannedResponses(token) {
    const response = await apiConnector("GET", AdminCannedResponses.list, null, {
        Authorization: `Bearer ${token}`
    })

    if (!response.data.success) {
        throw new Error(response.data.message)
    }

    return response.data.responses
}

export async function CreateCannedResponse(title, body, token) {
    const response = await apiConnector("POST", AdminCannedResponses.create, { title, body }, {
        Authorization: `Bearer ${token}`
    })

    if (!response.data.success) {
        throw new Error(response.data.message)
    }
}

export async function DeleteCannedResponse(responseId, token) {
    const response = await apiConnector("DELETE", `${AdminCannedResponses.remove}/${responseId}`, null, {
        Authorization: `Bearer ${token}`
    })

    if (!response.data.success) {
        throw new Error(response.data.message)
    }
}

// the live admin broadcast banner sir, per 2026-11-16 audit — AnnouncementBanner.jsx used to
// call apiConnector directly against PaymentApi.js's Announcement.activeannouncement (an
// unauthenticated, public GET — unrelated to payments, just filed there historically). No
// operations file touched this at all.
export async function GetActiveAnnouncement() {
    try {
        const response = await apiConnector("GET", announcementActiveUrl)
        if (!response.data.success) {
            throw new Error(response.data.message)
        }
        return response.data.announcement
    } catch (error) {
        // no banner is fine sir, same as the caller's own prior behavior — never block the app
        logApiError("Error fetching the announcement", error)
        return null
    }
}

// ---------- money sir ----------

export function GetPayments(token, page = 1, status = "") {
    return async (dispatch) => {
        dispatch(setLoading(true))
        try {
            const response = await apiConnector("GET", allpayments, null, {
                Authorization: `Bearer ${token}`
            }, { page, limit: 20, ...(status && { status }) })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            dispatch(setPayments(response.data))
            dispatch(setFetchError({ key: 'payments', failed: false }))
        } catch (error) {
            logApiError("Error fetching the payments", error)
            dispatch(setFetchError({ key: 'payments', failed: true }))
        } finally {
            dispatch(setLoading(false))
        }
    }
}

// real Razorpay refund sir, per direct request — Admin-only server-side (see Routes/Admin.js).
// Refetches the current page/status filter on success rather than patching one row in place,
// since a refund also shifts the stats cards (MRR, byStatus counts) shown alongside the list —
// cheaper to just reload than to recompute those client-side.
export function RefundPayment(paymentId, amount, reason, token, page, status, onLoadingChange) {
    return async (dispatch) => {
        onLoadingChange?.(true)
        try {
            const response = await apiConnector("POST", `${refundpayment}/${paymentId}/refund`, {
                ...(amount && { amount }),
                ...(reason && { reason }),
            }, {
                Authorization: `Bearer ${token}`
            })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            toast.success(response.data.message)
            dispatch(GetPayments(token, page, status))
            return true
        } catch (error) {
            logApiError("Error processing the refund", error)
            toast.error(error?.response?.data?.message || "Could not process this refund")
            return false
        } finally {
            onLoadingChange?.(false)
        }
    }
}

// ---------- audit trail sir ----------

export function GetAuditLogs(token, page = 1, action = "", search = "") {
    return async (dispatch) => {
        dispatch(setLoading(true))
        try {
            const response = await apiConnector("GET", auditlogs, null, {
                Authorization: `Bearer ${token}`
            }, { page, limit: 20, action, search })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            dispatch(setAuditLogs(response.data.logs))
            dispatch(setAuditLogsPagination(response.data.pagination))
            dispatch(setFetchError({ key: 'auditLogs', failed: false }))
        } catch (error) {
            logApiError("Error fetching the audit logs", error)
            dispatch(setFetchError({ key: 'auditLogs', failed: true }))
        } finally {
            dispatch(setLoading(false))
        }
    }
}

// fetches every log matching the current filter sir (capped server-side), not just the
// visible page — used only by the CSV export button, doesn't touch the paginated Redux state
export async function FetchAllAuditLogsForExport(token, action = "", search = "") {
    const response = await apiConnector("GET", auditlogs, null, {
        Authorization: `Bearer ${token}`
    }, { export: true, action, search })

    if (!response.data.success) {
        throw new Error(response.data.message)
    }

    return response.data
}

// ---------- announcements sir ----------

export function GetAnnouncements(token) {
    return async (dispatch) => {
        try {
            const response = await apiConnector("GET", allannouncements, null, {
                Authorization: `Bearer ${token}`
            })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            dispatch(setAnnouncements(response.data.announcements))
            dispatch(setFetchError({ key: 'announcements', failed: false }))
        } catch (error) {
            logApiError("Error fetching the announcements", error)
            dispatch(setFetchError({ key: 'announcements', failed: true }))
        }
    }
}

// `onLoadingChange` sir — replaces the old toast.loading("Publishing...") with the real spinner
// (Components/extra/Loading.jsx), same as every other Admin page. Success/error still toast,
// same as the rest of Admin — this only changes the IN-FLIGHT indicator.
export function CreateAnnouncement(title, message, token, options = {}, onLoadingChange) {
    const { active, startsAt, expiresAt } = options
    return async (dispatch) => {
        onLoadingChange?.(true)
        try {
            const response = await apiConnector("POST", createannouncement, { title, message, active, startsAt, expiresAt }, {
                Authorization: `Bearer ${token}`
            })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            toast.success(response.data.message || "Announcement published")
            dispatch(GetAnnouncements(token))
            return true
        } catch (error) {
            logApiError("Error creating the announcement", error)
            toast.error(error?.response?.data?.message || "Could not publish")
            return false
        } finally {
            onLoadingChange?.(false)
        }
    }
}

export function UpdateAnnouncement(announcementId, payload, token, onLoadingChange) {
    return async (dispatch) => {
        onLoadingChange?.(true)
        try {
            const response = await apiConnector("PATCH", `${toggleannouncement}/${announcementId}`, payload, {
                Authorization: `Bearer ${token}`
            })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            toast.success(response.data.message || "Announcement updated")
            dispatch(GetAnnouncements(token))
            return true
        } catch (error) {
            logApiError("Error updating the announcement", error)
            toast.error(error?.response?.data?.message || "Could not update")
            return false
        } finally {
            onLoadingChange?.(false)
        }
    }
}

export function ToggleAnnouncement(announcementId, active, token) {
    return async (dispatch) => {
        try {
            const response = await apiConnector("PATCH", `${toggleannouncement}/${announcementId}`, { active }, {
                Authorization: `Bearer ${token}`
            })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            toast.success(response.data.message)
            dispatch(GetAnnouncements(token))
        } catch (error) {
            logApiError("Error toggling the announcement", error)
            toast.error(error?.response?.data?.message || "Could not update")
        }
    }
}

export function DeleteAnnouncement(announcementId, token) {
    return async (dispatch) => {
        try {
            const response = await apiConnector("DELETE", `${deleteannouncement}/${announcementId}`, null, {
                Authorization: `Bearer ${token}`
            })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            toast.success("Announcement deleted")
            dispatch(GetAnnouncements(token))
        } catch (error) {
            logApiError("Error deleting the announcement", error)
            toast.error(error?.response?.data?.message || "Could not delete")
        }
    }
}

// ---------- feature flags sir ----------

export function GetSettings(token) {
    return async (dispatch) => {
        dispatch(setLoading(true))
        try {
            const response = await apiConnector("GET", getsettings, null, {
                Authorization: `Bearer ${token}`
            })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            dispatch(setSettings(response.data.settings))
            dispatch(setFetchError({ key: 'settings', failed: false }))
        } catch (error) {
            logApiError("Error fetching the settings", error)
            dispatch(setFetchError({ key: 'settings', failed: true }))
        } finally {
            dispatch(setLoading(false))
        }
    }
}

// `onLoadingChange` sir — shows the real spinner (Components/extra/Loading.jsx) while a toggle
// or note save is in flight, same pattern as CreateAnnouncement/UpdateAnnouncement above.
// Success/error still toast.
export function UpdateSetting(key, enabled, note, token, disabledUntil, onLoadingChange) {
    return async (dispatch) => {
        onLoadingChange?.(true)
        try {
            const response = await apiConnector("PATCH", `${updatesetting}/${key}`, { enabled, note, disabledUntil }, {
                Authorization: `Bearer ${token}`
            })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            toast.success(response.data.message)
            dispatch(GetSettings(token))
        } catch (error) {
            logApiError("Error updating the setting", error)
            toast.error(error?.response?.data?.message || "Could not update the setting")
        } finally {
            onLoadingChange?.(false)
        }
    }
}

// ---------- testimonials sir ----------

export function GetTestimonials(token, status = "") {
    return async (dispatch) => {
        dispatch(setLoading(true))
        try {
            const response = await apiConnector("GET", alltestimonials, null, {
                Authorization: `Bearer ${token}`
            }, status ? { status } : {})

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            dispatch(setTestimonials(response.data.testimonials))
            dispatch(setFetchError({ key: 'testimonials', failed: false }))
        } catch (error) {
            logApiError("Error fetching the testimonials", error)
            dispatch(setFetchError({ key: 'testimonials', failed: true }))
        } finally {
            dispatch(setLoading(false))
        }
    }
}

export function ModerateTestimonial(testimonialId, status, token, onLoadingChange) {
    return async (dispatch) => {
        onLoadingChange?.(true)
        try {
            const response = await apiConnector("PATCH", `${moderatetestimonial}/${testimonialId}`, { status }, {
                Authorization: `Bearer ${token}`
            })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            toast.success(response.data.message)
            dispatch(GetTestimonials(token))
        } catch (error) {
            logApiError("Error moderating the testimonial", error)
            toast.error(error?.response?.data?.message || "Could not update")
        } finally {
            onLoadingChange?.(false)
        }
    }
}

export function DeleteTestimonial(testimonialId, token) {
    return async (dispatch) => {
        try {
            const response = await apiConnector("DELETE", `${deletetestimonial}/${testimonialId}`, null, {
                Authorization: `Bearer ${token}`
            })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            toast.success("Testimonial deleted")
            dispatch(GetTestimonials(token))
        } catch (error) {
            logApiError("Error deleting the testimonial", error)
            toast.error(error?.response?.data?.message || "Could not delete")
        }
    }
}

// ---------- bug reports & feature suggestions sir ----------

export function GetReports(token, type = "", status = "") {
    return async (dispatch) => {
        dispatch(setLoading(true))
        try {
            const params = {}
            if (type) params.type = type
            if (status) params.status = status

            const response = await apiConnector("GET", allreports, null, {
                Authorization: `Bearer ${token}`
            }, params)

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            dispatch(setReports(response.data.reports))
            dispatch(setFetchError({ key: 'reports', failed: false }))
        } catch (error) {
            logApiError("Error fetching the reports", error)
            dispatch(setFetchError({ key: 'reports', failed: true }))
        } finally {
            dispatch(setLoading(false))
        }
    }
}

export function UpdateReportStatus(reportId, status, token, type = "", statusFilter = "", onLoadingChange) {
    return async (dispatch) => {
        onLoadingChange?.(true)
        try {
            const response = await apiConnector("PATCH", `${updatereport}/${reportId}`, { status }, {
                Authorization: `Bearer ${token}`
            })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            toast.success(response.data.message)
            dispatch(GetReports(token, type, statusFilter))
        } catch (error) {
            logApiError("Error updating the report", error)
            toast.error(error?.response?.data?.message || "Could not update")
        } finally {
            onLoadingChange?.(false)
        }
    }
}

export function DeleteReport(reportId, token, type = "", statusFilter = "") {
    return async (dispatch) => {
        try {
            const response = await apiConnector("DELETE", `${deletereport}/${reportId}`, null, {
                Authorization: `Bearer ${token}`
            })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            toast.success("Report deleted")
            dispatch(GetReports(token, type, statusFilter))
        } catch (error) {
            logApiError("Error deleting the report", error)
            toast.error(error?.response?.data?.message || "Could not delete")
        }
    }
}

// ---------- recruiter self-signup approval queue sir ----------

export function GetRecruiterApplications(token, status = "pending") {
    return async (dispatch) => {
        dispatch(setLoading(true))
        try {
            const response = await apiConnector("GET", recruiterApplicationsUrl, null, {
                Authorization: `Bearer ${token}`
            }, { status })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            dispatch(setRecruiterApplications(response.data.applicants))
        } catch (error) {
            logApiError("Error fetching recruiter applications", error)
            toast.error(error?.response?.data?.message || "Could not load recruiter applications")
        } finally {
            dispatch(setLoading(false))
        }
    }
}

export async function FetchRecruiterApplicationsForExport(token, startDate, endDate) {
    try {
        const params = startDate && endDate ? { startDate, endDate } : undefined
        const response = await apiConnector("GET", exportRecruiterApplicationsUrl, null, {
            Authorization: `Bearer ${token}`
        }, params)

        if (!response.data.success) throw new Error(response.data.message || "Could not export recruiter applications")
        return response.data
    } catch (error) {
        logApiError("Error exporting recruiter applications", error)
        throw error
    }
}

// ---------- recruiter data health sir — surfaces exactly what this session's own debugging kept
// turning up by hand: published jobs with an unpublished test, and applications stuck past their
// invite window that TestInviteExpiryCron.js hasn't caught yet ----------

export function GetRecruiterDataHealth(token) {
    return async (dispatch) => {
        dispatch(setLoading(true))
        try {
            const response = await apiConnector("GET", recruiterDataHealthUrl, null, {
                Authorization: `Bearer ${token}`
            })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            dispatch(setRecruiterDataHealth(response.data.health))
            dispatch(setFetchError({ key: 'recruiterDataHealth', failed: false }))
        } catch (error) {
            logApiError("Error fetching recruiter data health", error)
            toast.error(error?.response?.data?.message || "Could not load recruiter data health")
            dispatch(setFetchError({ key: 'recruiterDataHealth', failed: true }))
        } finally {
            dispatch(setLoading(false))
        }
    }
}

// force-closes a published job that's overdue for the hourly JobExpiryCron.js to have caught
// sir — the manual override shown on the "overdue jobs" row in RecruiterDataHealth.jsx
export function ForceExpireJob(jobId, token, onLoadingChange) {
    return async (dispatch) => {
        onLoadingChange?.(true)
        try {
            const response = await apiConnector("POST", `${forceExpireJobUrl}/${jobId}/force-expire`, null, {
                Authorization: `Bearer ${token}`
            })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            toast.success("Job closed")
            dispatch(GetRecruiterDataHealth(token))
        } catch (error) {
            logApiError("Error force-closing the job", error)
            toast.error(error?.response?.data?.message || "Could not close this job")
        } finally {
            onLoadingChange?.(false)
        }
    }
}

export function ApproveRecruiterApplication(userId, token, statusFilter = "pending", onLoadingChange) {
    return async (dispatch) => {
        onLoadingChange?.(true)
        try {
            const response = await apiConnector("POST", `${approveRecruiterUrl}/${userId}/approve`, null, {
                Authorization: `Bearer ${token}`
            })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            toast.success(response.data.message)
            dispatch(GetRecruiterApplications(token, statusFilter))
        } catch (error) {
            logApiError("Error approving recruiter application", error)
            toast.error(error?.response?.data?.message || "Could not approve the application")
        } finally {
            onLoadingChange?.(false)
        }
    }
}

export function RejectRecruiterApplication(userId, reason, token, statusFilter = "pending", onLoadingChange) {
    return async (dispatch) => {
        onLoadingChange?.(true)
        try {
            const response = await apiConnector("POST", `${rejectRecruiterUrl}/${userId}/reject`, { reason }, {
                Authorization: `Bearer ${token}`
            })

            if (!response.data.success) {
                throw new Error(response.data.message)
            }

            toast.success(response.data.message)
            dispatch(GetRecruiterApplications(token, statusFilter))
        } catch (error) {
            logApiError("Error rejecting recruiter application", error)
            toast.error(error?.response?.data?.message || "Could not reject the application")
        } finally {
            onLoadingChange?.(false)
        }
    }
}
