const  cookie = require("cookie");
const bcrypt = require('bcrypt')
const  jwt = require('jsonwebtoken');
const otpGenerator = require('otp-generator')
const crypto = require('crypto')

const User = require('../Models/User');
const OTP = require('../Models/OTP.js')
const LoginLog = require('../Models/LoginLog.js')
const ReferralLog = require('../Models/ReferralLog.js')
const AuditLog = require('../Models/AuditLog.js')
const mailSender = require('../utils/Nodemailer.js')
const { logSystemAction } = require('../utils/AdminLog.js')

const { deleteAccountEmail } = require('../Templates/DeleteAccount.js')
const { emailChangedTemplate } = require('../Templates/EmailChanged.js')
const {passwordResetTemplate} = require('../Templates/passwordResetTemplate.js')
const { otpEmail } = require('../Templates/OTP.js')
const { welcomeEmail } = require('../Templates/Welcome.js')
const { referralSuccessTemplate } = require('../Templates/ReferralSuccess.js')
const { supportAppealSubmittedTemplate } = require('../Templates/SupportAppealSubmitted.js')
const { issueSession, publicUser, buildClearAuthCookie } = require('../utils/session.js')
const { checkAndAlertNewDevice, resolveDeviceAlert } = require('../services/deviceAlertService.js')
const logger = require('../utils/logger.js')
// ============================================================
// CREATE USER (Register)
// ============================================================
exports.createUser = async (req, res) => {
    try {

        const { firstName, lastName, email, password, number ,Code,otp} = req.body ;
        // recruiter fast-track signup sir — see Validation/schemas.js's createUserSchema for the
        // conditional-required rules on these five when accountType is 'Recruiter'
        const { accountType, companyName, companyWebsite, companySize, location, hiringNeeds } = req.body
        const { referralCode } = req.body

        // not case sir
        if (!firstName || !lastName || !email || !password || !number || !Code || !otp) {
            return res.status(400).json({
                success: false,
                message: 'All fields are required',
            });
        }

        // duplication checks sir — separate so the UI can show a field-specific error.
        // firstName is NOT checked for uniqueness sir — it was never a username, just a display
        // name, and two people sharing one is completely normal. That check used to live here and
        // reject signup with "This username is already taken" at OTP-VERIFY time — after the user
        // had already filled the whole form and waited for the email — even though SendOtp (below)
        // already does the one duplicate check that actually matters (email) up front, before the
        // OTP is ever sent. Removed entirely rather than moved earlier, since it was never a real
        // rule to begin with (no unique index on firstName in Models/User.js either).

        // email already taken
        const existingEmail = await User.findOne({ email: email });
        if (existingEmail) {
            return res.status(409).json({
                success: false,
                field: 'email',
                message: 'A user with this email already exists',
            });
        }

        // number already taken
        const existingNumber = await User.findOne({ number: number });
        if (existingNumber) {
            return res.status(409).json({
                success: false,
                field: 'number',
                message: 'This number is already registered',
            });
        }

        // Otp Verification — grab the most recent otp for this email sir
        const recentOtp = await OTP.findOne({ email: email }).sort({ createdAt: -1 });

        // not case sir — no otp was ever generated for this email
        if (!recentOtp) {
            return res.status(400).json({
                success: false,
                field: 'otp',
                message: 'OTP not found, please request a new one',
            });
        }

        // not case sir — the otp the user sent does not match the latest one. Constant-time
        // comparison, not a plain !== sir (found in the 2026-11-07 audit, flagged as nice-to-have
        // since this route's own authLimiter caps attempts at 20 per 15 min against 1,000,000
        // possibilities — timing leaks essentially nothing at that volume today, but cheap to
        // close outright rather than lean on the rate limit alone. utils/safeSignatureEqual.js's
        // existing helper is hex-specific (webhook signatures); this compares plain OTP digit
        // strings, so it needs its own utf8-based buffers, same length-mismatch-first short
        // circuit for garbage input that crypto.timingSafeEqual itself would otherwise throw on.
        const expectedOtpBuf = Buffer.from(String(recentOtp.otp), 'utf8')
        const receivedOtpBuf = Buffer.from(String(otp), 'utf8')
        const otpMatches = expectedOtpBuf.length === receivedOtpBuf.length
            && crypto.timingSafeEqual(expectedOtpBuf, receivedOtpBuf)
        if (!otpMatches) {
            return res.status(400).json({
                success: false,
                field: 'otp',
                message: 'Invalid OTP, please try again',
            });
        }

        const saltRounds = 10
        const hashing = await bcrypt.hash(password, saltRounds)

        // not case sir — hashing failed for some reason
        if (!hashing) {
            return res.status(500).json({
                success: false,
                message: 'Something went wrong while securing the password',
            });
        }

        // recruiter fast-track sir — role is set to 'Recruiter' right here at signup, no
        // separate promotion step. The account is NOT trusted yet though: recruiterApplication
        // starts 'pending', and isApprovedRecruiter (Middlewares/Auth.js) blocks every
        // recruiter write action until an Admin approves it via Admin/RecruiterApplications.jsx
        // — same review queue the post-hoc /For-Recruiters flow already uses.
        const isRecruiterSignup = accountType === 'Recruiter'

        // referral link resolution sir — a code that doesn't match anyone (stale link, typo,
        // tampered) is silently ignored rather than blocking the signup; referredBy just stays
        // unset and no bonus is ever paid out for it. The actual bonus is granted later, on this
        // new account's first real login (see loginUser below) — not here — so a fake account
        // that's created but never logged into can't be farmed for free credits.
        const referredBy = await resolveReferralCode(referralCode)

        const Creation = await User.create({
            firstName: firstName,
            lastName: lastName,
            email: email,
            password: hashing,
            number: number,
            CountryCode: Code,
            Verified: false,
            ...(referredBy ? { referredBy } : {}),
            ...(isRecruiterSignup ? {
                role: 'Recruiter',
                recruiterApplication: {
                    companyName,
                    companyWebsite,
                    companySize,
                    location,
                    hiringNeeds,
                    status: 'pending',
                    submittedAt: new Date(),
                },
            } : {}),
        })

        // welcome email sir — fire-and-forget, same pattern as the referral-success/support-
        // appeal-alert emails above: a nice-to-have, never something the signup response should
        // wait on or fail over. Same frontendUrl-from-FRONTEND_URL pattern as the reset-password
        // link further down this file.
        const frontendUrl = process.env.FRONTEND_URL
            ? process.env.FRONTEND_URL.split(',')[0].trim().replace(/\/+$/, '')
            : "http://localhost:5173"
        mailSender(
            Creation.email,
            'Welcome to Resumify',
            welcomeEmail(Creation.firstName, `${frontendUrl}/Login`)
        ).catch((err) => logger.error('welcome email failed', { err, userId: Creation._id }))

        return res.status(201).json({
            success: true,
            message: 'User created successfully',
            // never the raw doc sir — Creation carries the bcrypt password/confirmpassword hash,
            // and the frontend only needs to know it worked before redirecting to /Login
            user: {
                _id: Creation._id,
                firstName: Creation.firstName,
                role: Creation.role,
                lastName: Creation.lastName,
                email: Creation.email,
            },
        });
    } catch (error) {
        // duplicate-key race sir — the pre-checks above (existingEmail/existingNumber) can't
        // catch two signups landing on User.create() near-simultaneously; the unique index is
        // the real guard. Same 409 + field shape as those pre-checks, instead of a scary 500 —
        // see 2026-11-07 audit (email) and 2026-11-08 (number, after adding its unique index).
        if (error.code === 11000 && error.keyPattern?.email) {
            return res.status(409).json({
                success: false,
                field: 'email',
                message: 'A user with this email already exists',
            });
        }
        if (error.code === 11000 && error.keyPattern?.number) {
            return res.status(409).json({
                success: false,
                field: 'number',
                message: 'This number is already registered',
            });
        }
        (req.log || logger).error('create user failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Failed to create user',
        });
    }
};

// account lockout policy sir — tune ONLY here
const MAX_FAILED_ATTEMPTS = 5
const LOCK_DURATION_MS = 15 * 60 * 1000 // 15 minutes

// referral program policy sir — tune ONLY here. Credits are granted by moving `count` (credits
// USED, see utils/Plans.js's consumeCredit) backwards, same direction as refundCredit — giving a
// bonus means letting the user use N more before hitting their plan's cap.
const REFERRAL_BONUS_CREDITS = 5
// caps how many times ONE referrer can be paid out sir — without this, two colluding accounts
// (or one person's two emails) could loop signup+login indefinitely for free credits
const MAX_REFERRALS_PER_USER = 10

// shared by createUser here AND services/oauth.js's createOAuthUser sir — one place that turns a
// ?ref= code into the referrer's _id, so a stale/typo'd/unknown code is silently ignored the same
// way on both signup paths instead of each reimplementing the lookup
const resolveReferralCode = async (referralCode) => {
    if (!referralCode) return undefined
    const referrer = await User.findOne({ referralCode: referralCode.trim() }).select('_id')
    return referrer?._id
}

// pays out the referral bonus sir, called from loginUser on the referred user's first login.
// The findOneAndUpdate below is the actual race guard: it flips referralBonusGranted from
// false->true and only proceeds if THIS call is the one that flipped it, so two concurrent
// logins for the same account (double-click, retry) can never pay out twice. The referrer's cap
// check happens first and simply skips the CREDIT part (not an error, and the invite still gets
// logged) once MAX_REFERRALS_PER_USER is reached.
//
// Credits only ever move for a User referrer AND a User referee sir — a Recruiter can refer or
// be referred (the link/card is visible to them too, per the Account page), but Recruiters don't
// spend AI review credits so there is nothing meaningful to bonus. Every successful referral
// still gets a ReferralLog row regardless of role, with bonusCredits: 0 in the no-credit case, so
// the invite DASHBOARD (who you invited, when) is accurate for every role even when no money/
// credits changed hands.
const grantReferralBonus = async (referredUser, referrerId) => {
    const referrer = await User.findById(referrerId).select('firstName lastName email role referralCount count')
    if (!referrer) return

    const claimed = await User.findOneAndUpdate(
        { _id: referredUser._id, referralBonusGranted: false },
        { referralBonusGranted: true },
        { returnDocument: 'after' }
    ).select('count')
    if (!claimed) return // sir — another concurrent call already paid this account out

    const bothAreUsers = referrer.role === 'User' && referredUser.role === 'User'
    const underCap = referrer.referralCount < MAX_REFERRALS_PER_USER
    const grantCredits = bothAreUsers && underCap

    if (grantCredits) {
        // ADDED to bonusCredits sir, not subtracted from count — decrementing count floored at
        // zero silently wasted the referral bonus for anyone already at/near their plan cap (the
        // same bug Admin.js's adjustCredits had, found via the same user report). bonusCredits
        // stacks on top of the plan allowance and is drawn down by consumeCredit in utils/
        // Plans.js only once that allowance is used up, so the bonus is never lost.
        await User.updateOne(
            { _id: referredUser._id },
            { $inc: { bonusCredits: REFERRAL_BONUS_CREDITS } }
        )
    }

    // referralCount (the dashboard's "X of 10 used" cap display) only climbs for the credit-
    // earning case sir — a Recruiter referral doesn't consume any of the cap since it never
    // costs anything to grant
    if (grantCredits) {
        // sir — found live via security review: this used to read referrer.count once, compute
        // count - REFERRAL_BONUS_CREDITS in application code, then overwrite it with a plain
        // findByIdAndUpdate. Two people referred by the same User logging in within milliseconds
        // of each other could both read the same starting count and each write back the SAME
        // decremented value, silently dropping one of the two bonus credits. The fix does the
        // cap check, the referralCount bump, AND the bonusCredits increment in ONE atomic
        // aggregation-pipeline update — no separate read of the pre-update value at all.
        //
        // `updatePipeline: true` is REQUIRED here sir — this app's Mongoose version (9.x) throws
        // "Cannot pass an array to query updates unless the `updatePipeline` option is set" on a
        // bare pipeline-style update array without it (found live: this was silently breaking
        // EVERY referral — the referrer's bonusCredits/referralCount from the two updateOnes
        // above already landed, but this call threw before ReferralLog.create() below ever ran,
        // so the dashboard's invite list stayed empty and referralCount never advanced even
        // though the referred user's own signup bonus went through fine).
        await User.updateOne(
            { _id: referrerId, referralCount: { $lt: MAX_REFERRALS_PER_USER } },
            [{
                $set: {
                    referralCount: { $add: ['$referralCount', 1] },
                    bonusCredits: { $add: ['$bonusCredits', REFERRAL_BONUS_CREDITS] },
                },
            }],
            { updatePipeline: true }
        )
    }

    const grantedAt = new Date()
    const bonusCredits = grantCredits ? REFERRAL_BONUS_CREDITS : 0

    // fire-and-forget sir — a logging/email failure must never undo a real credit grant that
    // already landed above
    ReferralLog.create({
        referrer: referrerId,
        referredUser: referredUser._id,
        referredUserName: `${referredUser.firstName} ${referredUser.lastName}`,
        referredUserEmail: referredUser.email,
        bonusCredits,
    }).catch((err) => logger.error('referral log failed', { err, referrerId, referredUserId: referredUser._id }))

    mailSender(
        referrer.email,
        'Your Invite Was Successful',
        referralSuccessTemplate(referrer.firstName, `${referredUser.firstName} ${referredUser.lastName}`, bonusCredits, grantedAt)
    ).catch((err) => logger.error('referral success email failed', { err, referrerId }))
}

// ============================================================
// LOGIN USER
// ============================================================
exports.loginUser = async (req, res) => {
    try {
        const { email, password } = req.body;

        // not case sir
        if (!email || !password) {
            return res.status(400).json({
                success: false,
                message: 'Email and password are required',
            });
        }

        // find the user by email from the db sir
        const existingUser = await User.findOne({ email: email });

        // not case sir — no account is registered with this email. Deliberately the SAME
        // status/message as a wrong password below (see that branch's own comment) — found in
        // the 2026-11-07 audit: returning a distinct 404 "No account found" here let anyone
        // build a list of which emails have Resumify accounts just by trying them, since a wrong
        // password on a real account returned a different 401 "Incorrect password" instead.
        if (!existingUser) {
            return res.status(401).json({
                success: false,
                field: 'password',
                message: 'Incorrect email or password',
            });
        }

        // locked sir — per-ACCOUNT lockout, on top of the IP rate limiter, so a distributed
        // brute-force (many IPs, one target account) still gets stopped
        if (existingUser.lockUntil && existingUser.lockUntil > Date.now()) {
            const minutesLeft = Math.ceil((existingUser.lockUntil - Date.now()) / 60000)
            return res.status(423).json({
                success: false,
                message: `Too many failed login attempts, please try again in ${minutesLeft} minute${minutesLeft === 1 ? '' : 's'}`,
            });
        }

        // an OAuth account (Google/Facebook/GitHub/LinkedIn) sir — it carries a placeholder
        // password hash it can never actually be logged into with, point them at the right
        // sign-in method instead. Also covers older OAuth accounts with no password at all.
        if (existingUser.provider !== 'local' || !existingUser.password) {
            return res.status(400).json({
                success: false,
                field: 'password',
                message: `This account signs in with ${existingUser.provider === 'local' ? 'a provider' : existingUser.provider.charAt(0).toUpperCase() + existingUser.provider.slice(1)} — use the matching "Continue with..." button instead`,
            });
        }

        // compare the entered password with the stored hash sir
        const Comparing = await bcrypt.compare(password, existingUser.password)

        // not case sir — the password does not match the stored one
        if (!Comparing) {
            // atomic $inc sir, per 2026-11-26 audit — this used to read failedLoginAttempts into
            // JS, add 1, and write that back, so two near-simultaneous wrong-password requests for
            // the same account could both read the same starting count and both write back the
            // same incremented value, letting the account take an extra guess or two before the
            // lock kicks in. $inc with returnDocument:'after' makes the count (and the lock
            // decision based on it) correct under concurrent guesses, same discipline every other
            // counter in this codebase (credits, referral bonuses, the rate-limit store) already uses.
            const updated = await User.findOneAndUpdate(
                { _id: existingUser._id },
                { $inc: { failedLoginAttempts: 1 } },
                { returnDocument: 'after' }
            )
            // lock only once the threshold is crossed sir — a past lock has already expired by now
            if (updated.failedLoginAttempts >= MAX_FAILED_ATTEMPTS) {
                // one entry per lockout, not per failed attempt, sir — keeps the audit log
                // signal-heavy instead of drowning it in every bad password guess
                const lockUntil = new Date(Date.now() + LOCK_DURATION_MS)
                await User.findByIdAndUpdate(existingUser._id, { failedLoginAttempts: 0, lockUntil })
                logSystemAction('ACCOUNT_LOCKOUT', { email: existingUser.email }, { lockedUntil: lockUntil })
            }

            // same status/message as the "no account" branch above sir — see its comment
            return res.status(401).json({
                success: false,
                field: 'password',
                message: 'Incorrect email or password',
            });
        }

        // a successful login clears any prior strikes sir
        if (existingUser.failedLoginAttempts > 0 || existingUser.lockUntil) {
            await User.findByIdAndUpdate(existingUser._id, { failedLoginAttempts: 0, lockUntil: null })
        }

        // account scheduled for deletion sir — logging back in within the 2-day buffer recovers
        // it (same window check as recoverAccount below), matching what the deletion email
        // promises; past the window the account is gone for good so login is refused
        let accountRecovered = false
        if (existingUser.Buffer) {
            const [dd, mm, yy] = existingUser.BufferTiming.split('/')
            const deletionDate = new Date(2000 + Number(yy), Number(mm) - 1, Number(dd))

            if (Date.now() > deletionDate.getTime()) {
                return res.status(410).json({
                    success: false,
                    message: 'This account was permanently deleted, please sign up again',
                })
            }

            await User.findByIdAndUpdate(existingUser._id, { Buffer: false, BufferTiming: null })
            existingUser.Buffer = false
            accountRecovered = true
        }

        const {_id,firstName,lastName} = existingUser

        // `User.id = existingUser._id` used to be assigned here sir — that set a property on the
        // mongoose MODEL itself (process-global, shared by every concurrent request) and then read
        // it back for the update. Under any concurrency two simultaneous logins could clobber each
        // other's id and write one user's token onto another user's record. Removed entirely; the
        // local _id is used directly.
        //
        // Token minting and the cookie now come from utils/session.js sir — one definition shared
        // with the four OAuth flows, and it sets the cross-site cookie attributes that actually
        // let the cookie reach a browser on a different origin.
        const JwtCreation = issueSession(res, existingUser)

        // referral bonus sir — paid out on this account's FIRST successful login, not at signup.
        // existingUser.Verified is still the pre-login value here (the flip happens in the update
        // right below), so `!Verified` is exactly "never logged in before" — the strongest signal
        // this codebase has that the account is real, not a fake farmed purely for the bonus.
        // Fire-and-forget: a referral-bonus failure must never block the login itself.
        if (!existingUser.Verified && existingUser.referredBy && !existingUser.referralBonusGranted) {
            grantReferralBonus(existingUser, existingUser.referredBy).catch((err) =>
                logger.error('referral bonus grant failed', { err, userId: existingUser._id })
            )
        }

        await User.findByIdAndUpdate(_id, { token: JwtCreation, Verified: true })

        // fire-and-forget sir — same pattern as logAi/logAction, a logging failure must never block a real login
        LoginLog.create({
            user: _id,
            ip: req.ip,
            userAgent: req.headers['user-agent'],
        }).catch((err) => logger.error('login log failed', { err: err }))

        // fire-and-forget sir — see services/deviceAlertService.js's own header comment for why
        // this must never be awaited into the response: an alert-check hiccup must not delay or
        // block a real login. Uses `existingUser` (has the role/email this needs) rather than
        // re-fetching.
        checkAndAlertNewDevice(existingUser, req).catch((err) =>
            logger.error('new-device alert failed', { err, userId: existingUser._id })
        )

        return res.status(200).json({
            success: true,
            message: 'Logged in successfully',
            // the httpOnly cookie set above is the REAL credential sir. The token is still
            // returned in the body as an Authorization-header fallback for browsers that block
            // third-party cookies outright — but the frontend no longer persists it to
            // localStorage, so it lives only in memory for the tab's lifetime.
            token: JwtCreation,
            accountRecovered,
            user: publicUser(existingUser)
        });

    } catch (error) {
        logger.error('login failed', { err: error });
        return res.status(500).json({
            success: false,
            message: 'Failed to login',
        });
    }
};

// ============================================================
// LOGOUT
// ============================================================
// There was previously NO logout endpoint at all sir — the frontend simply dropped its local
// copy of the token, while the token itself stayed valid server-side for its remaining 7 days.
// Anyone who had captured it (shared machine, proxy log, XSS) kept full access after the user
// believed they had signed out.
//
// This bumps tokenVersion, which invalidates every token ever issued to this account, and
// clears the cookie with attributes matching how it was set so the browser actually drops it.
exports.logoutUser = async (req, res) => {
    try {
        const userId = req.User.id

        await User.findByIdAndUpdate(userId, { $inc: { tokenVersion: 1 }, token: null })

        res.setHeader('Set-Cookie', buildClearAuthCookie())

        return res.status(200).json({
            success: true,
            message: 'Logged out successfully',
        })
    } catch (error) {
        logger.error('logout failed', { err: error, userId: req?.User?.id })
        return res.status(500).json({
            success: false,
            message: 'Failed to log out',
        })
    }
}

// Send Otp 
exports.SendOtp = async(req,res)=>{
    try {

        const {email} = req.body


         const checkUserPresent = await User.findOne({ email:email })
        if (checkUserPresent) {
            return res.status(200).json({
                success: true,
                message: 'If this email can receive a verification code, one will be sent shortly',
            })
    }
        let OtpCreate = otpGenerator.generate(6, {
            upperCaseAlphabets:false,
            specialChars:false,
            digits :true,
            lowerCaseAlphabets :false
        })

        let result = await OTP.findOne({ otp: OtpCreate })

        while(result){
            OtpCreate = otpGenerator.generate(6, {
            upperCaseAlphabets:false,
            specialChars:false,
            digits :true,
            lowerCaseAlphabets :false
        })

            result = await OTP.findOne({ otp: OtpCreate })

        }

        const otpPayload = { email, otp: OtpCreate }
        await OTP.create(otpPayload)

        // never echo the OTP back in the response sir — it must only reach the user via
        // email; returning it here would let anyone who can call this endpoint read the
        // code straight from the Network tab and skip email verification entirely

        // OTP is already persisted at this point sir — the email send is a separate,
        // best-effort step now (see Models/OTP.js for why this moved out of a pre-save
        // hook). A relay hiccup must not fail the signup request when the OTP itself
        // saved fine, so this gets its own try/catch instead of falling into the outer one.
        try {
            await mailSender(email, "Verification Email", otpEmail(OtpCreate))
        } catch (mailError) {
            (req.log || logger).error('OTP email delivery failed', { err: mailError, email })
            return res.status(200).json({
                success: true,
                message: 'If this email can receive a verification code, one will be sent shortly',
            })
        }

        res.status(200).json({
            success: true,
            message: 'If this email can receive a verification code, one will be sent shortly',
        })

    } catch (error) {
        (req.log || logger).error('send otp failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Failed to Send Otp',
        });
    }
}

// ============================================================
// UPDATE FIRST NAME
// ============================================================
exports.updateFirstName = async (req, res) => {
    try {
        const { firstName } = req.body;

        // not case sir
        if (!firstName) {
            return res.status(400).json({
                success: false,
                message: 'First name is required',
            });
        }

        // no uniqueness check sir — names were never meant to be unique (see createUser's own
        // comment, no unique index on firstName either), but this endpoint kept one anyway:
        // global-uniqueness meant any second "John" who ever signs up permanently blocks the
        // first "John" from re-saving their own existing name. Removed per 2026-11-08 audit.

        // logged-in user id from the auth middleware sir
        const userId = req.User.id;

        const updatedUser = await User.findByIdAndUpdate(
            userId,
            { firstName: firstName },
            { returnDocument: 'after' }
        ).select('-password');

        if (!updatedUser) {
            return res.status(404).json({
                success: false,
                message: 'User not found',
            });
        }

        return res.status(200).json({
            success: true,
            message: 'First name updated successfully',
            user: updatedUser,
        });
    } catch (error) {
        (req.log || logger).error('update first name failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Failed to update first name',
        });
    }
};

// ============================================================
// UPDATE LAST NAME
// ============================================================
exports.updateLastName = async (req, res) => {
    try {
        const { lastName } = req.body;

        // not case sir
        if (!lastName) {
            return res.status(400).json({
                success: false,
                message: 'Last name is required',
            });
        }

        // no uniqueness check sir — same reasoning as updateFirstName above, removed per
        // 2026-11-08 audit.

        // logged-in user id from the auth middleware sir
        const userId = req.User.id;

        const updatedUser = await User.findByIdAndUpdate(
            userId,
            { lastName: lastName },
            { returnDocument: 'after' }
        ).select('-password');

        if (!updatedUser) {
            return res.status(404).json({
                success: false,
                message: 'User not found',
            });
        }

        return res.status(200).json({
            success: true,
            message: 'Last name updated successfully',
            user: updatedUser,
        });
    } catch (error) {
        (req.log || logger).error('update last name failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Failed to update last name',
        });
    }
};

// ============================================================
// UPDATE PASSWORD
// ============================================================
exports.updatePassword = async (req, res) => {
    try {
        const { oldPassword, newPassword, confirmNewPassword } = req.body;

        // not case sir
        if (!oldPassword || !newPassword || !confirmNewPassword) {
            return res.status(400).json({
                success: false,
                message: 'All password fields are required',
            });
        }

        // new password and confirm new password must match sir
        if (newPassword !== confirmNewPassword) {
            return res.status(400).json({
                success: false,
                field: 'confirmNewPassword',
                message: 'New password and confirm password do not match',
            });
        }

        // logged-in user id from the auth middleware sir
        const userId = req.User.id;

        // find the user from the db sir
        const existingUser = await User.findById(userId);

        // not case sir — user not found
        if (!existingUser) {
            return res.status(404).json({
                success: false,
                message: 'User not found',
            });
        }

        // compare the old password with the stored hash sir — OAuth accounts go through this
        // exact same check too, their stored hash is just the shared "Oauth123" placeholder
        // (see GoogleAuth.js etc) until they set a real one here for the first time
        const Comparing = await bcrypt.compare(oldPassword, existingUser.password);

        // not case sir — the old password does not match the stored one
        if (!Comparing) {
            return res.status(401).json({
                success: false,
                field: 'oldPassword',
                message: 'Password not matched',
            });
        }

        // not case sir — new password can't be the same as the current one
        const SameAsOld = await bcrypt.compare(newPassword, existingUser.password);
        if (SameAsOld) {
            return res.status(400).json({
                success: false,
                field: 'newPassword',
                message: 'New password cannot be the same as your current password',
            });
        }

        // hash the new password before saving sir
        const saltRounds = 10;
        const hashing = await bcrypt.hash(newPassword, saltRounds);

        // save the new hashed password and revoke every existing session sir — changing a
        // password must log out every OTHER device, which is the whole point of changing it
        // when you suspect it's compromised
        const updated = await User.findByIdAndUpdate(
            userId,
            {
                password: hashing,
                $inc: { tokenVersion: 1 },
            },
            { returnDocument: 'after' }
        );

        // ...but keep THIS device signed in sir — the user is right here and just proved they
        // know the old password. Re-issue a token carrying the new version so their current
        // session survives while all the others die.
        const token = issueSession(res, updated)
        await User.findByIdAndUpdate(userId, { token })

        return res.status(200).json({
            success: true,
            message: 'Password updated successfully',
            token,
        });
    } catch (error) {
        logger.error('password update failed', { err: error, userId: req?.User?.id });
        return res.status(500).json({
            success: false,
            message: 'Failed to update password',
        });
    }
};

// ============================================================
// UPDATE EMAIL
// ============================================================
exports.updateEmail = async (req, res) => {
    try {

          const userId = req.User.id;
        const { email, currentPassword } = req.body;

        // not case sir
        if (!email) {
            return res.status(400).json({
                success: false,
                message: 'Email is required',
            });
        }
        if (!currentPassword) {
            return res.status(400).json({
                success: false,
                field: 'currentPassword',
                message: 'Please confirm your current password to change your email',
            });
        }

        // logged-in user id from the auth middleware sir — re-fetched WITH the password hash
        // (findByIdAndUpdate below selects it out) so we can re-authenticate before touching
        // anything. Per 2026-11-15 audit: this endpoint used to accept the new email on session
        // auth alone, no password re-entry, no tokenVersion bump, no notice to the old address —
        // unlike every sibling sensitive action in this file (password change, account deletion,
        // logout). A stolen/XSS'd session token could silently take over an account permanently
        // by changing the email then using forgot-password on the new one.
        const existingUser = await User.findById(userId);
        if (!existingUser) {
            return res.status(404).json({
                success: false,
                message: 'User not found',
            });
        }
        const passwordMatches = await bcrypt.compare(currentPassword, existingUser.password);
        if (!passwordMatches) {
            return res.status(401).json({
                success: false,
                field: 'currentPassword',
                message: 'Password not matched',
            });
        }

        // findOne checker sir — is this email already taken by someone else
        const existingEmail = await User.findOne({ email: email });
        if (existingEmail) {
            return res.status(409).json({
                success: false,
                field: 'email',
                message: 'This email is already in use',
            });
        }

        const oldEmail = existingUser.email;

        // bump tokenVersion sir, same as updatePassword/resetPassword/deleteAccount — revokes
        // every existing session on every device, since a token issued under the old email
        // must not keep validating after the account identity changes
        const updatedUser = await User.findByIdAndUpdate(
            userId,
            { email: email, $inc: { tokenVersion: 1 } },
            { returnDocument: 'after' }
        ).select('-password');

        if (!updatedUser) {
            return res.status(404).json({
                success: false,
                message: 'User not found',
            });
        }

        // re-issue a token carrying the new version sir, same pattern as updatePassword — this
        // device is already proven (just gave the correct current password) so it stays signed in
        const token = issueSession(res, updatedUser)
        await User.findByIdAndUpdate(userId, { token })

        // best-effort notice to the OLD address sir — the only way the real owner finds out if
        // this wasn't them. Never blocks the response.
        if (oldEmail) {
            mailSender(
                oldEmail,
                'Your Email Was Changed — Resumify',
                emailChangedTemplate(existingUser.firstName, email)
            ).catch((mailError) => {
                (req.log || logger).error('email-changed notice failed', { err: mailError, userId })
            })
        }

        return res.status(200).json({
            success: true,
            message: 'Email updated successfully',
            user: updatedUser,
            token,
        });
    } catch (error) {
        // duplicate-key race sir — same gap as createUser's/updateNumber's, see 2026-11-08: the
        // existingEmail pre-check above can't catch two requests landing on findByIdAndUpdate
        // near-simultaneously.
        if (error.code === 11000 && error.keyPattern?.email) {
            return res.status(409).json({
                success: false,
                field: 'email',
                message: 'This email is already in use',
            });
        }
        (req.log || logger).error('update email failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Failed to update email',
        });
    }
};

// ============================================================
// UPDATE NUMBER
// ============================================================
exports.updateNumber = async (req, res) => {
    try {
          const userId = req.User.id;
        const { number, currentPassword } = req.body;

        // not case sir
        if (!number) {
            return res.status(400).json({
                success: false,
                message: 'Number is required',
            });
        }
        if (!currentPassword) {
            return res.status(400).json({
                success: false,
                field: 'currentPassword',
                message: 'Please confirm your current password to change your number',
            });
        }

        // re-auth check sir, per 2026-11-15 audit — same currentPassword requirement updateEmail
        // got hardened with. Phone isn't a login/password-reset identifier anywhere in this
        // codebase (unlike email), so this skips updateEmail's extra tokenVersion bump/old-value
        // notice — those exist specifically because taking over the EMAIL is how an attacker
        // would pivot to a full account takeover via forgot-password; changing the phone alone
        // doesn't open that path. This still closes the plainer gap: a stolen/XSS'd session
        // token silently changing an account-identity field with zero friction.
        const existingUser = await User.findById(userId);
        if (!existingUser) {
            return res.status(404).json({
                success: false,
                message: 'User not found',
            });
        }
        const passwordMatches = await bcrypt.compare(currentPassword, existingUser.password);
        if (!passwordMatches) {
            return res.status(401).json({
                success: false,
                field: 'currentPassword',
                message: 'Password not matched',
            });
        }

        // findOne checker sir — is this number already taken
        const existingNumber = await User.findOne({ number: number });
        if (existingNumber) {
            return res.status(409).json({
                success: false,
                field: 'number',
                message: 'This number is already registered',
            });
        }

        // logged-in user id from the auth middleware si

        const updatedUser = await User.findByIdAndUpdate(
            userId,
            { number: number },
            { returnDocument: 'after' }
        ).select('-password');

        if (!updatedUser) {
            return res.status(404).json({
                success: false,
                message: 'User not found',
            });
        }

        return res.status(200).json({
            success: true,
            message: 'Number updated successfully',
            user: updatedUser,
        });
    } catch (error) {
        // duplicate-key race sir — same gap as createUser's, see 2026-11-08: the existingNumber
        // pre-check above can't catch two requests landing on findByIdAndUpdate near-simultaneously.
        if (error.code === 11000 && error.keyPattern?.number) {
            return res.status(409).json({
                success: false,
                field: 'number',
                message: 'This number is already registered',
            });
        }
        (req.log || logger).error('update number failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Failed to update number',
        });
    }
};

// ============================================================
// FORGOT PASSWORD (send reset link via email)
// ============================================================
exports.forgotPassword = async (req, res) => {
    const { email } = req.body;
    try {
        // const userid  = req.User.id

        // not case sir
        if (!email) {
            return res.status(400).json({
                success: false,
                message: 'Email is required',
            });
        }

        const token = crypto.randomBytes(20).toString("hex")

          const user = await User.findOneAndUpdate(
            { email: email },
            {
                // separate field from the session JWT sir (`token`) — sharing one field meant
                // logging in (password or OAuth) after requesting a reset silently clobbered
                // the emailed reset link, and requesting a reset clobbered the last-issued JWT
                resetPasswordToken: token,
                // 5 minutes sir, per direct request — a deliberately tight window
                resetPasswordExpires: Date.now() + 5 * 60 * 1000,
            },
            { returnDocument: 'after' }

            )

        // not case sir — no account is registered with this email
        if (!user) {
            return res.status(200).json({
                success: true,
                message: 'If that email is registered, a reset link is on its way — if it does not arrive shortly, please try again',
            });
        }


        // FRONTEND_URL can be a comma-separated list (same var CORS reads in index.js) sir —
        // an email link needs exactly ONE origin, so take the first and strip trailing slashes
        const frontendUrl = process.env.FRONTEND_URL
            ? process.env.FRONTEND_URL.split(',')[0].trim().replace(/\/+$/, '')
            : "http://localhost:5173"
        const url = `${frontendUrl}/reset-password/${token}`

        // token is already persisted at this point sir — the send itself gets its own
        // try/catch so a relay hiccup doesn't surface as a generic 500 (which, unlike other
        // failure modes here, would also leak nothing new — same "sent" wording either way
        // keeps us from revealing whether the email is registered)
        try {
            await mailSender(
                email,
                "Reset Your  Password",
                passwordResetTemplate(`${user.firstName} ${user.lastName}`, url)
            )
        } catch (mailError) {
            (req.log || logger).error('password reset email delivery failed', { err: mailError, email })
            return res.status(200).json({
                success: true,
                message: 'If that email is registered, a reset link is on its way — if it does not arrive shortly, please try again',
            })
        }

        return res.status(200).json({
            success: true,
            message: 'If that email is registered, a reset link is on its way — if it does not arrive shortly, please try again',
        });
    } catch (error) {
        // email is the useful correlator here sir — it's the thing being reset
        ;(req.log || logger).error('forgot password failed', { err: error, email })
        return res.status(500).json({
            success: false,
            message: 'Failed to send reset email',
        });
    }
};

// ============================================================
// RESET PASSWORD (via token from email)
// ============================================================
exports.resetPassword = async (req, res) => {
    try {
        const { token, newPassword, confirmNewPassword } = req.body;

        // not case sir
        if (!token || !newPassword || !confirmNewPassword) {
            return res.status(400).json({
                success: false,
                message: 'Token and new password fields are required',
            });
        }

         if (newPassword !== confirmNewPassword) {
      return res.status(400).json({
        success: false,
        message: "Password and Confirm Password Does not Match",
      })
    }
    const userDetails = await User.findOne({ resetPasswordToken: token })
    if (!userDetails) {
      return res.status(404).json({
        success: false,
        message: "Token is Invalid",
      })
    }
    if (!(userDetails.resetPasswordExpires > Date.now())) {
      return res.status(403).json({
        success: false,
        message: `Token is Expired, Please Regenerate Your Token`,
      })
    }

    // an OAuth account's stored hash is the shared internal placeholder sir (see
    // services/oauth.js's OAUTH_DEFAULT_PASSWORD), never something the user actually knows or
    // typed — comparing against it here would either false-positive-block a real password that
    // coincidentally isn't the placeholder's opposite, or just be meaningless noise either way.
    // Only a 'local' account (or one already converted by a prior reset) has a real password
    // worth diffing against.
    if (userDetails.provider === 'local') {
      const SameAsOld = await bcrypt.compare(newPassword, userDetails.password)
      if (SameAsOld) {
        return res.status(400).json({
          success: false,
          message: 'New password cannot be the same as your current password',
        })
      }
    }

      const encryptedPassword = await bcrypt.hash(newPassword, 10)
    // clear resetPasswordToken so this one-time link can't be replayed, and bump tokenVersion
    // sir — a password reset is the one action that MUST kill every existing session. The whole
    // reason someone resets a password is that it may be compromised; leaving already-issued
    // JWTs valid for their remaining 7 days meant an attacker who had a token kept full access
    // straight through the reset. Bumping the version invalidates all of them at once.
    //
    // provider -> 'local' sir: this is what actually unlocks email+password login for an account
    // that signed up via Google/GitHub/etc. Completing this reset (proving control of the inbox
    // behind the account's email) is the same proof-of-ownership loginUser normally gets from a
    // correct password, so it's the right moment to enable the second sign-in method. The OAuth
    // button keeps working too — services/oauth.js's account-linking logic (a 'local' account
    // matched by provider email) is exactly what makes both paths resolve to the same account
    // going forward, without needing providerId touched here at all.
    await User.findOneAndUpdate(
      { resetPasswordToken: token },
      {
        password: encryptedPassword,
        provider: 'local',
        resetPasswordToken: null,
        resetPasswordExpires: null,
        token: null,
        $inc: { tokenVersion: 1 },
      },
      { returnDocument: 'after' }
    )
        return res.status(200).json({
            success: true,
            message: 'Password reset successfully, please log in again',
        });
    } catch (error) {
        logger.error('password reset failed', { err: error });
        return res.status(500).json({
            success: false,
            message: 'Failed to reset password',
        });
    }
};

// ============================================================
// EXPORT MY DATA — GDPR-style self-service dump sir, distinct from delete-account
// ============================================================
exports.exportMyData = async (req, res) => {
    try {
        const userId = req.User.id

        const Review = require('../Models/Review')
        const Chat = require('../Models/Chat')
        const CoverLetter = require('../Models/CoverLetter')
        const Resume = require('../Models/Resume')
        const BuiltResume = require('../Models/BuiltResume')
        const Payment = require('../Models/Payment')
        const Job = require('../Models/Job')
        const JobApplication = require('../Models/JobApplication')

        const user = await User.findById(userId)
            .select('-password -token -resetPasswordToken -resetPasswordExpires')

        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User not found',
            })
        }

        // every model here is already scoped by `user` sir — same fields the account page
        // and history views already show the user, just all in one downloadable file
        const [reviews, chats, coverLetters, resumes, builtResumes, payments] = await Promise.all([
            Review.find({ user: userId }),
            Chat.find({ user: userId }),
            CoverLetter.find({ user: userId }),
            Resume.find({ user: userId }).select('-resumeText'),
            BuiltResume.find({ user: userId }),
            Payment.find({ user: userId }).select('-signature'),
        ])

        // Recruiter-only data sir — the arrays above are all candidate-side and come back empty
        // for a Recruiter account, so without this a Recruiter's export would be nearly nothing.
        // postedJobs is scoped by `recruiter`; receivedApplications is every application across
        // ALL of that recruiter's own jobs (not `candidate: userId`, which is the OTHER role's scope).
        let postedJobs = []
        let receivedApplications = []
        if (user.role === 'Recruiter') {
            postedJobs = await Job.find({ recruiter: userId })
            receivedApplications = await JobApplication.find({ job: { $in: postedJobs.map((j) => j._id) } })
        }

        return res.status(200).json({
            success: true,
            exportedAt: new Date().toISOString(),
            user,
            reviews,
            chats,
            coverLetters,
            resumes,
            builtResumes,
            payments,
            postedJobs,
            receivedApplications,
        })
    } catch (error) {
        (req.log || logger).error('export my data failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Failed to export your data',
        })
    }
}

// ============================================================
// DELETE ACCOUNT
// ============================================================
exports.deleteAccount = async (req, res) => {
    try {
        // logged-in user id from the auth middleware sir
        const userId = req.User.id;

        // find the user first so we have their email for the mail sir
        const existingUser = await User.findById(userId);

        // not case sir — user not found
        if (!existingUser) {
            return res.status(404).json({
                success: false,
                message: 'User not found',
            });
        }

        // don't re-schedule an account that is already suspended sir
        if (existingUser.Buffer) {
            return res.status(400).json({
                success: false,
                message: 'Account is already scheduled for deletion',
            });
        }

        // build the deletion date — 2 days from now sir
        const deletionDate = new Date();
        deletionDate.setDate(deletionDate.getDate() + 2);

        // store it as a dd/mm/yy string sir (padded so it always parses back cleanly)
        const dd = String(deletionDate.getDate()).padStart(2, '0');
        const mm = String(deletionDate.getMonth() + 1).padStart(2, '0');
        const yy = String(deletionDate.getFullYear()).slice(-2);
        const bufferTiming = `${dd}/${mm}/${yy}`;

        // suspend the account into the buffer instead of deleting it now sir. tokenVersion is
        // bumped here too — every OTHER state-changing auth event (logout, password change,
        // password reset) already revokes existing tokens the same way, and scheduling your own
        // account for deletion is exactly that kind of event. Without this, a token issued before
        // this call keeps validating for the rest of its 7-day life (Auth.js only rejects it via
        // the separate Buffer/isBanned checks, which a still-open second tab would hit, but if the
        // account is later recovered by logging back in, that old token would become fully valid
        // again with no re-authentication ever required).
        await User.findByIdAndUpdate(userId, {
            Buffer: true,
            BufferTiming: bufferTiming,
            $inc: { tokenVersion: 1 },
        });

        res.setHeader('Set-Cookie', buildClearAuthCookie())

        // email the user that the account is scheduled for deletion sir
        try {
            await mailSender(
                existingUser.email,
                'Your Account Is Scheduled for Deletion',
                deleteAccountEmail(
                    existingUser.email,
                    existingUser.firstName,
                    existingUser.lastName,
                    bufferTiming
                )
            );
        } catch (mailError) {
            // don't fail the whole request just because the mail didn't send sir
            (req.log || logger).error('Delete-account mail failed', { err: mailError });
        }

        return res.status(200).json({
            success: true,
            message: 'Account scheduled for deletion. You have 2 days to recover it by logging back in.',
            deletionDate: bufferTiming,
        });
    } catch (error) {
        (req.log || logger).error('delete account failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Failed to delete account',
        });
    }
};

// ============================================================
// RECOVER ACCOUNT (undo the scheduled deletion within the buffer window)
// ============================================================
exports.recoverAccount = async (req, res) => {
    try {
        // logged-in user id from the auth middleware sir
        const userId = req.User.id;

        // find the user from the db sir
        const existingUser = await User.findById(userId);

        // not case sir — user not found
        if (!existingUser) {
            return res.status(404).json({
                success: false,
                message: 'User not found',
            });
        }

        // not case sir — the account is not scheduled for deletion, nothing to recover
        if (!existingUser.Buffer) {
            return res.status(400).json({
                success: false,
                message: 'Account is not scheduled for deletion',
            });
        }

        // parse the stored dd/mm/yy string back into a real date sir
        const [dd, mm, yy] = existingUser.BufferTiming.split('/');
        const deletionDate = new Date(2000 + Number(yy), Number(mm) - 1, Number(dd));

        // not case sir — the 2 day buffer window has already passed
        if (Date.now() > deletionDate.getTime()) {
            return res.status(410).json({
                success: false,
                message: 'Recovery window has expired, the account can no longer be recovered',
            });
        }

        // lift the suspension — clear the buffer flags so the account is active again sir
        await User.findByIdAndUpdate(userId, {
            Buffer: false,
            BufferTiming: null,
        });

        return res.status(200).json({
            success: true,
            message: 'Account recovered successfully',
        });

    } catch (error) {
        (req.log || logger).error('recover account failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Failed to recover account',
        });
    }
};
// ============================================================
// GET PROFILE — everything the Account page needs in one call sir
// ============================================================
exports.getProfile = async (req, res) => {
    try {
        const id = req?.User.id

        const user = await User.findById(id)
            .select('firstName lastName email number CountryCode role Verified provider Subscription SubType SubscriptionExpires count bonusCredits createdAt notifyStreak notifyWinBack notifyDigest notifyHealthCheck notifyInterviewPrep notifyNewApplicant onboardingCompleted recruiterApplication recruiterPlan recruiterPlanExpiresAt recruiterJobPostingsUsed recruiterAiScoresUsed recruiterJdWritesUsed recruiterInterviewQGenUsed recruiterSummariesUsed')

        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User not found, please log in again',
            });
        }

        // the effective plan sir — an expired Pro is a Basic again
        const { getEffectivePlan } = require('../utils/Plans')
        const plan = getEffectivePlan(user)

        // activity counts for the account page + the dashboard onboarding checklist sir
        const Review = require('../Models/Review')
        const Chat = require('../Models/Chat')
        const Resume = require('../Models/Resume')
        const CoverLetter = require('../Models/CoverLetter')
        const [reviewCount, chatCount, resumeCount, coverLetterCount] = await Promise.all([
            Review.countDocuments({ user: id }),
            Chat.countDocuments({ user: id }),
            Resume.countDocuments({ user: id }),
            CoverLetter.countDocuments({ user: id }),
        ])

        // Recruiter plan usage sir — completely separate block from the User `plan` below, same
        // "effective plan, never trust the raw expired column" reasoning via getEffectiveRecruiterPlan
        const { getEffectiveRecruiterPlan } = require('../utils/RecruiterPlans')
        const recruiterPlan = user.role === 'Recruiter' ? getEffectiveRecruiterPlan(user) : null

        // Basic/Pro/ProMax is a User-only concept sir — an Admin/Support account never has
        // a real plan, so don't hand back a fake "Basic" here, null makes that explicit
        return res.status(200).json({
            success: true,
            // SubType overridden with the EFFECTIVE plan sir. The stored column stays 'Pro' until
            // the reconcile job demotes an expired subscriber (utils/SubscriptionReconcileCron.js),
            // and the frontend caches this object and renders user.SubType as the current plan —
            // so returning the raw column told lapsed users they were still on Pro.
            //
            // recruiterApprovalStatus added sir, per 2026-11-16 audit — same flat field
            // utils/session.js's publicUser() computes at login. Without it, the frontend's
            // setUser reducer does a full replacement (not a merge), so calling GetProfile mid-
            // session dropped this field entirely — useRecruiterLock's isLocked then read
            // undefined and silently UNLOCKED a still-pending or rejected recruiter's UI. The
            // backend's own isApprovedRecruiter middleware still 403s the real mutating call
            // either way, but the client misleadingly let them fill out a form that would fail.
            // Computing it the exact same way here also fixes the inverse staleness bug: an
            // Admin approving/rejecting mid-session now actually reaches the client on next
            // GetProfile instead of never updating at all.
            user: {
                ...user.toObject(),
                SubType: plan.key,
                recruiterApprovalStatus: user.role === 'Recruiter' ? (user.recruiterApplication?.status || 'approved') : undefined,
            },
            plan: user.role === 'User' ? {
                key: plan.key,
                name: plan.name,
                creditsUsed: user.count,
                creditsLimit: plan.credits,          // null means unlimited sir
                bonusCredits: user.bonusCredits,     // admin grants + referral rewards, on top of creditsLimit
                maxMessagesPerChat: plan.maxMessagesPerChat,
                expiresAt: plan.key === 'Basic' ? null : user.SubscriptionExpires,
            } : null,
            recruiterPlan: recruiterPlan ? {
                key: recruiterPlan.key,
                name: recruiterPlan.name,
                expiresAt: recruiterPlan.key === 'Basic' ? null : user.recruiterPlanExpiresAt,
                usage: {
                    jobPostings: { used: user.recruiterJobPostingsUsed, limit: recruiterPlan.jobPostings },
                    aiScores: { used: user.recruiterAiScoresUsed, limit: recruiterPlan.aiScores },
                    jdWrites: { used: user.recruiterJdWritesUsed, limit: recruiterPlan.jdWrites },
                    interviewQGen: { used: user.recruiterInterviewQGenUsed, limit: recruiterPlan.interviewQGen },
                    summaries: { used: user.recruiterSummariesUsed, limit: recruiterPlan.summaries },
                },
            } : null,
            activity: {
                reviewCount,
                chatCount,
                resumeCount,
                coverLetterCount,
            }
        });
    } catch (error) {
        (req.log || logger).error('get profile failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Failed to get the profile',
        });
    }
};

// ============================================================
// UPDATE NOTIFICATION PREFERENCES — per-type email opt-out sir
// ============================================================
exports.updateNotificationPrefs = async (req, res) => {
    try {
        const userId = req.User.id;
        const { notifyStreak, notifyWinBack, notifyDigest, notifyHealthCheck, notifyInterviewPrep, notifyNewApplicant } = req.body;

        // only touch the fields the caller actually sent sir, so a partial update never resets the others
        const updates = {};
        if (typeof notifyStreak === 'boolean') updates.notifyStreak = notifyStreak;
        if (typeof notifyWinBack === 'boolean') updates.notifyWinBack = notifyWinBack;
        if (typeof notifyDigest === 'boolean') updates.notifyDigest = notifyDigest;
        if (typeof notifyHealthCheck === 'boolean') updates.notifyHealthCheck = notifyHealthCheck;
        if (typeof notifyInterviewPrep === 'boolean') updates.notifyInterviewPrep = notifyInterviewPrep;
        if (typeof notifyNewApplicant === 'boolean') updates.notifyNewApplicant = notifyNewApplicant;

        if (Object.keys(updates).length === 0) {
            return res.status(400).json({
                success: false,
                message: 'At least one notification preference is required',
            });
        }

        const updatedUser = await User.findByIdAndUpdate(userId, updates, { returnDocument: 'after' })
            .select('notifyStreak notifyWinBack notifyDigest notifyHealthCheck notifyInterviewPrep notifyNewApplicant');

        if (!updatedUser) {
            return res.status(404).json({
                success: false,
                message: 'User not found',
            });
        }

        return res.status(200).json({
            success: true,
            message: 'Notification preferences updated',
            notifyStreak: updatedUser.notifyStreak,
            notifyWinBack: updatedUser.notifyWinBack,
            notifyDigest: updatedUser.notifyDigest,
            notifyHealthCheck: updatedUser.notifyHealthCheck,
            notifyInterviewPrep: updatedUser.notifyInterviewPrep,
            notifyNewApplicant: updatedUser.notifyNewApplicant,
        });
    } catch (error) {
        (req.log || logger).error('update notification prefs failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Failed to update notification preferences',
        });
    }
};

// ============================================================
// COMPLETE ONBOARDING — dismiss the dashboard checklist for good sir
// ============================================================
exports.completeOnboarding = async (req, res) => {
    try {
        const userId = req.User.id;

        const updatedUser = await User.findByIdAndUpdate(userId, { onboardingCompleted: true }, { returnDocument: 'after' })
            .select('onboardingCompleted');

        if (!updatedUser) {
            return res.status(404).json({
                success: false,
                message: 'User not found',
            });
        }

        return res.status(200).json({
            success: true,
            message: 'Onboarding marked complete',
            onboardingCompleted: updatedUser.onboardingCompleted,
        });
    } catch (error) {
        (req.log || logger).error('complete onboarding failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Failed to update onboarding status',
        });
    }
};

// ============================================================
// APPLY FOR RECRUITER ACCESS — self-signup, pending Admin approval sir
// ============================================================
// POST /recruiter-applications — body: { companyName, companyWebsite, companySize, location,
// hiringNeeds }, all required. Only a plain 'User' can apply (isUser-gated route); role stays
// 'User' until an Admin approves it (see
// controllers/Admin.js's approveRecruiterApplication, which is what actually flips the role).
exports.applyForRecruiter = async (req, res) => {
    try {
        const userId = req.User.id
        const { companyName, companyWebsite, companySize, location, hiringNeeds } = req.body

        const user = await User.findById(userId).select('recruiterApplication role')
        if (!user) {
            return res.status(404).json({ success: false, message: 'User not found' })
        }

        // already a pending request sir — block resubmission rather than silently overwriting
        // it, so an Admin reviewing the queue isn't looking at stale details mid-edit
        if (user.recruiterApplication?.status === 'pending') {
            return res.status(400).json({
                success: false,
                message: 'You already have a recruiter application under review',
            })
        }

        user.recruiterApplication = {
            companyName,
            companyWebsite,
            companySize,
            location,
            hiringNeeds,
            status: 'pending',
            submittedAt: new Date(),
            reviewedBy: undefined,
            reviewedAt: undefined,
            rejectionReason: undefined,
        }
        await user.save()

        return res.status(200).json({
            success: true,
            message: 'Your recruiter application has been submitted for review',
            recruiterApplication: user.recruiterApplication,
        })
    } catch (error) {
        (req.log || logger).error('apply for recruiter failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while submitting your application',
        })
    }
}

// ============================================================
// APPEAL A SUSPENSION — the one thing a banned account can still do sir
// ============================================================
// POST /appeal-suspension — body: { message }. Auth-gated same as every other route, but
// Auth.js explicitly exempts this exact path from its ban block, so a banned user can still
// reach it (they still need a valid, non-revoked session — this isn't open to the public).
exports.submitSuspensionAppeal = async (req, res) => {
    try {
        const userId = req.User.id
        const { message } = req.body

        if (!message || !message.trim()) {
            return res.status(400).json({
                success: false,
                message: 'Please explain why your account should be un-suspended',
            })
        }

        const user = await User.findById(userId).select('firstName lastName email role isBanned banReason suspensionAppeal supportAppealUsed')
        if (!user) {
            return res.status(404).json({ success: false, message: 'User not found' })
        }

        // not case sir — nothing to appeal, this route only makes sense for a banned account
        if (!user.isBanned) {
            return res.status(400).json({
                success: false,
                message: 'Your account is not currently suspended',
            })
        }

        // Support gets exactly ONE appeal per suspension, ever sir — every other role keeps
        // unlimited resubmission (the pending-appeal check just below). This must be checked
        // BEFORE that one: a Support account whose one appeal was already reviewed and rejected
        // has status !== 'pending', so without this check they'd sail straight past the pending
        // guard and file a second appeal — exactly the loophole the one-shot rule exists to close.
        if (user.role === 'Support' && user.supportAppealUsed) {
            return res.status(400).json({
                success: false,
                message: 'Your one appeal for this suspension has already been reviewed — this suspension is final',
            })
        }

        // one open appeal at a time sir, same "block resubmission" rule as applyForRecruiter —
        // an Admin reviewing the queue shouldn't see the message change out from under them
        if (user.suspensionAppeal?.status === 'pending') {
            return res.status(400).json({
                success: false,
                message: 'Your appeal is already under review',
            })
        }

        user.suspensionAppeal = {
            message: message.trim(),
            status: 'pending',
            submittedAt: new Date(),
            reviewedBy: undefined,
            reviewedAt: undefined,
        }
        if (user.role === 'Support') user.supportAppealUsed = true
        await user.save()

        // Support-only alert to the admin team sir — this is their one and only shot, so it's
        // worth a proactive nudge rather than relying on someone noticing the APPEALED badge on
        // the Users list. Fire-and-forget, same as every other email — must never fail the
        // actual appeal submission.
        if (user.role === 'Support' && process.env.ADMIN_ALERT_EMAIL) {
            mailSender(
                process.env.ADMIN_ALERT_EMAIL,
                'Support Appeal Submitted — Review Needed',
                supportAppealSubmittedTemplate(`${user.firstName} ${user.lastName}`, user.email, message.trim())
            ).catch((err) => logger.error('support appeal submitted alert failed', { err, userId: user._id }))
        }

        return res.status(200).json({
            success: true,
            message: 'Your appeal has been sent to the admin team for review',
            suspensionAppeal: user.suspensionAppeal,
        })
    } catch (error) {
        (req.log || logger).error('appeal suspension failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while submitting your appeal',
        })
    }
}

// ============================================================
// REFERRAL STATS — the Account page's "Invite friends" card sir
// ============================================================
exports.getReferralStats = async (req, res) => {
    try {
        const id = req.User.id
        const user = await User.findById(id).select('referralCode referralCount')

        // backfill sir — the pre('save') hook in Models/User.js only mints a code for a BRAND
        // NEW document (isNew), so every account created before this feature shipped has no
        // referralCode and would otherwise show a broken /Signup?ref=undefined link forever.
        // Minting it here, on first-ever request, self-heals every existing account with no
        // migration script needed.
        if (!user.referralCode) {
            user.referralCode = crypto.randomBytes(4).toString('hex')
            await user.save()
        }

        return res.status(200).json({
            success: true,
            referralCode: user.referralCode,
            referralCount: user.referralCount,
            maxReferrals: MAX_REFERRALS_PER_USER,
            bonusCredits: REFERRAL_BONUS_CREDITS,
        })
    } catch (error) {
        (req.log || logger).error('get referral stats failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while getting your referral stats',
        })
    }
}

// ============================================================
// REFERRAL HISTORY — the Account page's referral dashboard sir:
// who was invited, when, how much, plus week/month/year/custom totals
// ============================================================
exports.getReferralHistory = async (req, res) => {
    try {
        const id = req.User.id

        // the full invite list sir — newest first, this codebase's referral volume per user is
        // small (capped at 10 credit-earning ones, uncapped but still small for the no-credit
        // Recruiter case) so no pagination needed here, unlike Admin's user list
        const entries = await ReferralLog.find({ referrer: id })
            .select('referredUserName referredUserEmail bonusCredits createdAt')
            .sort({ createdAt: -1 })

        const now = new Date()
        const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
        const startOfWeek = startOfDay(new Date(now.getTime() - now.getDay() * 24 * 60 * 60 * 1000))
        const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1)
        const startOfYear = new Date(now.getFullYear(), 0, 1)

        // custom range sir — ?from=YYYY-MM-DD&to=YYYY-MM-DD, both optional and independent
        const customFrom = req.query.from ? new Date(req.query.from) : null
        const customTo = req.query.to ? new Date(req.query.to) : null

        const sumSince = (since) =>
            entries
                .filter((e) => e.createdAt >= since)
                .reduce((acc, e) => ({ invites: acc.invites + 1, credits: acc.credits + e.bonusCredits }), { invites: 0, credits: 0 })

        const totals = {
            week: sumSince(startOfWeek),
            month: sumSince(startOfMonth),
            year: sumSince(startOfYear),
            allTime: entries.reduce((acc, e) => ({ invites: acc.invites + 1, credits: acc.credits + e.bonusCredits }), { invites: 0, credits: 0 }),
        }

        // custom range is a filter-then-sum sir, not a "since" — both bounds (or just one) can
        // be given, so it isn't reusable via the sumSince helper above
        if (customFrom || customTo) {
            const inRange = entries.filter((e) =>
                (!customFrom || e.createdAt >= customFrom) && (!customTo || e.createdAt <= customTo)
            )
            totals.custom = inRange.reduce((acc, e) => ({ invites: acc.invites + 1, credits: acc.credits + e.bonusCredits }), { invites: 0, credits: 0 })
        }

        return res.status(200).json({
            success: true,
            entries,
            totals,
        })
    } catch (error) {
        (req.log || logger).error('get referral history failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while getting your referral history',
        })
    }
}

// GET /credit-history — self-service sir, "who gave me how many bonus credits and why", merging
// the two sources bonusCredits can actually come from:
//   1. an Admin/Support grant (AuditLog, action: CREDIT_ADJUST, targetUser: me) — the specific
//      staff member is deliberately NOT named here, just "our team", per direct product
//      decision: internal staff identity stays out of user-facing UI.
//   2. a referral bonus for MY OWN signup (ReferralLog, referredUser: me) — this is the one
//      ReferralLog row created when I signed up via someone else's invite link and both of us
//      got credited (grantReferralBonus above). Referrals I MADE myself already have their own
//      dedicated dashboard (getReferralHistory above) and are deliberately excluded here — this
//      endpoint is specifically "credits I received", not "credits I caused others to receive".
exports.getCreditHistory = async (req, res) => {
    try {
        const id = req.User.id

        const [grants, referralBonus] = await Promise.all([
            AuditLog.find({ action: 'CREDIT_ADJUST', targetUser: id })
                .select('details createdAt')
                .sort({ createdAt: -1 }),
            ReferralLog.findOne({ referredUser: id, bonusCredits: { $gt: 0 } })
                .select('bonusCredits createdAt'),
        ])

        const entries = [
            ...grants.map((g) => ({
                source: 'admin_grant',
                credits: g.details?.credits || 0,
                reason: g.details?.reason || undefined,
                date: g.createdAt,
            })),
            ...(referralBonus ? [{
                source: 'referral_bonus',
                credits: referralBonus.bonusCredits,
                reason: 'Signed up using a referral link',
                date: referralBonus.createdAt,
            }] : []),
        ].sort((a, b) => new Date(b.date) - new Date(a.date))

        return res.status(200).json({
            success: true,
            entries,
            totalReceived: entries.reduce((sum, e) => sum + e.credits, 0),
        })
    } catch (error) {
        (req.log || logger).error('get credit history failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong while getting your credit history',
        })
    }
}

// reused by services/oauth.js sir — OAuth signup goes through the exact same referral-code
// resolution and first-login bonus payout as the local signup/login flow, instead of a second
// hand-rolled copy that can silently drift out of sync with this one
exports.resolveReferralCode = resolveReferralCode
exports.grantReferralBonus = grantReferralBonus

// ============================================================
// NEW-DEVICE ALERT — confirm / deny click from the email
// ============================================================
// Deliberately unauthenticated sir — the person clicking this link from their inbox does not
// necessarily have a live session (this is often exactly WHY they're clicking: a device they
// don't control is the one currently logged in). The single-use token in the link IS the proof
// of identity here, same trust model as resetPassword's token-in-URL flow.
exports.resolveDeviceAlert = async (req, res) => {
    try {
        const { token, action } = req.body
        const result = await resolveDeviceAlert(token, action)

        if (!result.ok) {
            return res.status(result.status).json({ success: false, message: result.message })
        }

        return res.status(200).json({ success: true, action: result.action, message: result.message, email: result.email })
    } catch (error) {
        (req.log || logger).error('resolve device alert failed', { err: error })
        return res.status(500).json({
            success: false,
            message: 'Something went wrong, please try again',
        })
    }
}
