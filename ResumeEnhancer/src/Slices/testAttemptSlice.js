import { createSlice } from "@reduxjs/toolkit";

// candidate-side live attempt state sir — the test definition (sanitized, no correctAnswer),
// the attempt document, and the running violation count used by ProctoredTestRunner to decide
// when to show a warning vs. end the test
const initialState = {
    test: null,           // { title, description, questions, maxViolations }
    attempt: null,         // { _id, status, endsAt, violationCount, ... }
    answers: {},           // questionId -> answer, kept locally until submit
    cameraConsent: false,
    loading: false,
    // set when StartAttempt fails with a real, expected outcome sir (NOT_INVITED /
    // ALREADY_COMPLETED / INVITE_EXPIRED) — TestConsent.jsx renders a dedicated full-screen
    // message per code instead of the old toast + silent redirect to /Dashboard
    attemptError: null,   // { code, message }
};

const testAttemptSlice = createSlice({
    name: "testAttempt",
    initialState: initialState,
    reducers: {
        setTestAndAttempt(state, value) {
            state.test = value.payload.test
            state.attempt = value.payload.attempt
            state.attemptError = null
        },
        // PreviewTest sir — same as setTestAndAttempt but leaves `attempt` untouched, since
        // previewTest (controllers/Test.js) deliberately never creates one
        setPreviewTest(state, value) {
            state.test = value.payload
            state.attemptError = null
        },
        setAnswer(state, value) {
            state.answers[value.payload.questionId] = value.payload.answer
        },
        // hydrates the answers map from the server on resume sir, per 2026-12-13 audit fix —
        // payload is the backend's array shape [{questionId, answer}], converted to the map
        // shape this slice keeps locally
        setAnswers(state, value) {
            state.answers = Object.fromEntries((value.payload || []).map((a) => [a.questionId, a.answer]))
        },
        setAttemptError(state, value) {
            state.attemptError = value.payload
        },
        setCameraConsent(state, value) {
            state.cameraConsent = value.payload
        },
        setViolationState(state, value) {
            // merges { violationCount, status } from a logViolation response sir
            if (!state.attempt) return
            state.attempt.violationCount = value.payload.violationCount
            state.attempt.status = value.payload.status
        },
        setAttemptStatus(state, value) {
            if (!state.attempt) return
            state.attempt.status = value.payload
        },
        setLoading(state, value) {
            state.loading = value.payload
        },
        resetTestAttempt() {
            return initialState
        },
    }
})

export const {
    setTestAndAttempt,
    setPreviewTest,
    setAnswer,
    setAnswers,
    setAttemptError,
    setCameraConsent,
    setViolationState,
    setAttemptStatus,
    setLoading,
    resetTestAttempt,
} = testAttemptSlice.actions
export default testAttemptSlice.reducer
