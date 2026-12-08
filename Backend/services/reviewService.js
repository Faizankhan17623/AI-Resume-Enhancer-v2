// The resume review SERVICE sir — the business logic, with no knowledge of HTTP.
//
// WHY THIS EXISTS: `runReview` lived in controllers/AI.js and took `(req, res)`. Two problems
// followed from that signature:
//
//   1. controllers/BuiltResume.js had to `require` a CONTROLLER and hand it its own req/res, so
//      one controller wrote another controller's HTTP response. Ownership of the response was
//      genuinely ambiguous — reviewBuiltResume could not add a field, change a status code, or
//      handle a failure differently without editing AI.js.
//   2. None of this logic could be tested below the HTTP layer. Testing "does a failed Groq call
//      refund the credit" meant standing up supertest, a route, auth and a session.
//
// This module takes plain data and returns a plain result: { ok, status, ... }. The caller decides
// what to do with it. That makes the credit/refund rules — the part with real money attached —
// directly testable, and it lets two different endpoints present the same outcome differently.

const Grok = require('groq-sdk')

const Review = require('../Models/Review')
const CreditSpend = require('../Models/CreditSpend')
const { consumeCredit, refundCredit } = require('../utils/Plans')
const { buildReviewSystemPrompt, inertBlock } = require('../utils/Prompts')
const { logAi } = require('../utils/AdminLog')
const { syncKeywordBankFromReview } = require('../utils/KeywordBank')
const { updateStreak } = require('../utils/Streak')
const { recordFeatureUse } = require('../utils/FeatureUsage')
const { getModelForPlan } = require('../utils/AiModel')
const { isFeatureEnabled, getFeatureFlagDetails } = require('../utils/FeatureFlags')
const { moderateText, moderationBlockedResponse } = require('../utils/Moderation')
const logger = require('../utils/logger')

// timeout + maxRetries pinned explicitly sir — the SDK default retries 429/5xx with backoff and a
// long default timeout, so a rate-limited or stalled call could silently eat minutes before ever
// reaching our own error handling. Fail fast instead: one retry, 30s cap.
//
// Lazily constructed sir: the SDK throws at construction when GROK_API_KEY is unset, which would
// make merely REQUIRING this module fatal (and it is required, transitively, by the route table).
let grokClient = null
const grok = () => {
    if (!grokClient) {
        grokClient = new Grok({ apiKey: process.env.GROK_API_KEY, timeout: 30 * 1000, maxRetries: 1 })
    }
    return grokClient
}

// test seam sir — lets a test drive the credit/refund rules without a real Groq account
const _setGroqClient = (client) => { grokClient = client }

// Occasionally the model emits malformed JSON on the larger prompts. Groq's own response_format
// validator rejects that outright with a 400 json_validate_failed, BEFORE we ever see content to
// parse. One silent retry resolves it most of the time since it's model non-determinism, not a
// real error — cheaper than making the user click "try again" by hand.
const isJsonValidationFailure = (err) => err?.error?.error?.code === 'json_validate_failed'

/**
 * Runs an ATS review.
 *
 * Returns a RESULT rather than writing a response sir:
 *   { ok: true,  status: 200, reviewId, review, formattingCheck }
 *   { ok: false, status, message, note?, disabledUntil? }
 *
 * The credit is spent before the AI call and refunded on every path where the user gets nothing
 * back, which is the invariant worth protecting here: nobody is billed for a review they never
 * received.
 *
 * formattingCheck may be a plain value (CallingFromSavedResume, reading it straight off a saved
 * Review) OR a Promise (Calling, which is still mid-pdfjs-parse when this is called) sir — `await`
 * on a non-Promise just resolves immediately, so both callers work unchanged. It's deliberately
 * NOT awaited until after the Groq call below: that's what lets the pdfjs structural scan and the
 * Groq call genuinely overlap instead of running back to back.
 */
const runReview = async ({ userId, resumeText, jd, formattingCheck = null }) => {
    if (!(await isFeatureEnabled('feature.review'))) {
        const details = await getFeatureFlagDetails('feature.review')
        return {
            ok: false,
            status: 503,
            message: 'This feature is temporarily disabled',
            note: details.note,
            disabledUntil: details.disabledUntil,
        }
    }

    if (!jd || typeof jd !== 'string' || !jd.trim()) {
        return { ok: false, status: 400, message: 'Job Description and Resume are required' }
    }
    // length cap sir, per 2026-11-08 audit — this is the single chokepoint both of
    // controllers/AI.js's endpoints go through (see this function's own docstring above), and
    // the highest-traffic AI call in the app, so it had the most to lose from an unbounded jd.
    // Same 20000-char bound as every other AI-feature endpoint this audit fixed.
    if (jd.length > 20000) {
        return { ok: false, status: 400, message: 'Job Description is too long, please keep it under 20000 characters' }
    }

    const spend = await consumeCredit(userId)
    if (!spend.ok) {
        return { ok: false, status: 403, message: spend.message, code: spend.code }
    }

    // moderation pass sir — AFTER consumeCredit above, not before: moderation makes a real call
    // to Groq (even though it's a different model), and running it before the credit check would
    // mean every zero-credit user's request still burns that call before ever hitting the 403 —
    // a cost leak in the opposite direction from the one this guards against. Immediately refunded
    // if flagged, same as every other failure path below, so the invariant from this function's
    // own docstring ("nobody is billed for a review they never received") still holds; this is
    // just one more reason a review can fail to materialize. This is the single chokepoint both of
    // controllers/AI.js's endpoints go through, and the highest-traffic AI call in the app, so
    // this is the one place this check matters most. resumeText is NOT moderated: it is the
    // user's own PDF, already constrained by what can even go in a resume, and running it through
    // too would burn the classifier's much tighter 2000 TPM budget (see utils/Moderation.js) on
    // every single review for no realistic safety gain. Fails open if the classifier itself errors.
    const modResult = await moderateText(jd, { feature: 'review' })
    if (modResult.flagged) {
        await refundCredit(userId)
        return { ok: false, status: 400, code: 'CONTENT_FLAGGED', message: moderationBlockedResponse(modResult).message }
    }

    // write-ahead marker sir — see Models/CreditSpend.js. Resolved (deleted) on every path below,
    // whether that's a refund or a successful save; CreditReconcileCron.js sweeps and refunds
    // anything still sitting here after a crash orphans it.
    const ledgerEntry = await CreditSpend.create({ user: userId, kind: 'review' })
    const resolveSpend = () => CreditSpend.deleteOne({ _id: ledgerEntry._id }).catch((err) =>
        logger.error('failed to resolve credit-spend ledger entry', { err, userId, ledgerEntryId: ledgerEntry._id })
    )

    // plan-aware system prompt sir — Basic gets the core review, Pro adds keyword/section
    // analysis, ProMax gets the full deep report
    const messages = [
        { role: 'system', content: buildReviewSystemPrompt(spend.plan) },
        {
            // inertBlock sir, per 2026-11-16 audit — same prompt-injection mitigation applied to
            // every other untrusted-text interpolation in Prompts.js, just inlined here since
            // this particular prompt is built in this file rather than a build*Prompt function.
            role: 'user',
            content: `Analyze the following.\n\n${inertBlock('JOB DESCRIPTION', jd)}\n\n${inertBlock('RESUME', resumeText)}\n\nReturn only the JSON review.`,
        },
    ]

    const model = getModelForPlan(spend.plan)

    // temperature sir — 0 on the first attempt (deterministic, consistent scoring). The retry
    // below only fires on a json_validate_failed, and at temperature 0 the model reliably
    // produces the exact same malformed output for the exact same input (confirmed live,
    // 2026-12-08: both the original call and its retry failed identically within the same
    // minute) — so the retry used 0.4 instead, enough to actually get a different generation
    // without materially changing the review itself.
    const callGroq = async (temperature) => {
        const t0 = Date.now()
        try {
            const result = await grok().chat.completions.create({
                messages,
                model,
                temperature,
                response_format: { type: 'json_object' },
            })
            logAi({ user: userId, type: 'review', plan: spend.plan, model, usage: result.usage, latencyMs: Date.now() - t0, success: true })
            return result
        } catch (aiErr) {
            logAi({ user: userId, type: 'review', plan: spend.plan, model, latencyMs: Date.now() - t0, success: false, error: aiErr.message })
            throw aiErr
        }
    }

    let completion
    try {
        completion = await callGroq(0)
    } catch (aiErr) {
        // the user paid a credit and got NOTHING sir — hand it back before surfacing the failure,
        // otherwise every upstream outage quietly bills users for reviews they never received
        if (!isJsonValidationFailure(aiErr)) {
            await refundCredit(userId)
            await resolveSpend()
            throw aiErr
        }
        try {
            completion = await callGroq(0.4) // one retry only sir, different temperature so it isn't a guaranteed repeat
        } catch (retryErr) {
            await refundCredit(userId)
            await resolveSpend()
            throw retryErr
        }
    }

    let raw = completion?.choices?.[0]?.message?.content
    if (!raw) {
        await refundCredit(userId)
        await resolveSpend()
        return { ok: false, status: 502, message: 'The AI returned an empty response, please try again' }
    }

    // NOW resolve formattingCheck sir — by this point the Groq call above has already finished,
    // so a Promise passed in here has had that entire duration to settle in the background. This
    // is the one spot in the whole function that actually needs the value (Review.create below
    // + the final return), so this is as late as it can be awaited.
    formattingCheck = await formattingCheck

    // strip the model's <think> reasoning block (qwen) and any stray ```json fences sir
    if (raw.includes('</think>')) raw = raw.split('</think>').pop()
    raw = raw.replace(/```json/gi, '').replace(/```/g, '').trim()

    let review
    try {
        review = JSON.parse(raw)
    } catch (parseErr) {
        // truncated sir — raw is derived from the user's resume/JD text (PII), so only the first
        // 200 chars go to the log: enough to spot a malformed-JSON pattern, not enough to dump
        // the resume itself
        logger.warn('AI review JSON parse failed', { err: parseErr, userId, rawPreview: raw?.slice(0, 200) })
        await refundCredit(userId)
        await resolveSpend()
        return { ok: false, status: 502, message: 'The AI response was not in the expected format, please try again' }
    }

    if (typeof review.atsScore !== 'number') {
        await refundCredit(userId)
        await resolveSpend()
        return { ok: false, status: 502, message: 'The AI response was incomplete, please try again' }
    }

    // the AI's own extracted title sir — see Models/Review.js for why this replaced a raw slice
    // of the pasted JD text. Still falls back to that slice if the model ever omits jobTitle or
    // returns something unusable (blank, not a string), so a saved review is never left titleless.
    const jobTitle = (typeof review.jobTitle === 'string' && review.jobTitle.trim())
        ? review.jobTitle.trim().slice(0, 60)
        : jd.trim().slice(0, 60)

    // save the review for history + the score-progress graph sir. A save failure must never eat a
    // review the user already paid a credit for, so it only logs.
    let reviewId = null
    try {
        const saved = await Review.create({
            user: userId,
            plan: spend.plan,
            jdTitle: jobTitle,
            atsScore: review.atsScore,
            verdict: review.verdict,
            scoreBreakdown: review.scoreBreakdown,
            review,
            formattingCheck,
        })
        reviewId = saved._id
    } catch (saveErr) {
        logger.error('review history save failed', { err: saveErr, userId })
    }

    // the review reached the user either way sir (it's in the response below) — the credit is
    // legitimately kept even if the history save above failed, so resolve, don't refund
    await resolveSpend()

    // fire-and-forget sir — a streak failure must never break the review response
    updateStreak(userId)
    recordFeatureUse(userId)
    if (reviewId) syncKeywordBankFromReview(userId, reviewId, review)

    return { ok: true, status: 200, reviewId, review, formattingCheck }
}

module.exports = { runReview, _setGroqClient }
