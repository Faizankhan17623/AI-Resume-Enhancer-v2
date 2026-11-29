import { combineReducers } from "redux";
import authReducer from '../Slices/authSlice'
import reviewReducer from '../Slices/reviewSlice'
import chatReducer from '../Slices/chatSlice'
import paymentReducer from '../Slices/paymentSlice'
import profileReducer from '../Slices/profileSlice'
import adminReducer from '../Slices/adminSlice'
import coverLetterReducer from '../Slices/coverLetterSlice'
import outreachMessageReducer from '../Slices/outreachMessageSlice'
import resumeReducer from '../Slices/resumeSlice'
import builtResumeReducer from '../Slices/builtResumeSlice'
import jobSearchReducer from '../Slices/jobSearchSlice'
import notificationReducer from '../Slices/notificationSlice'
import applicationReducer from '../Slices/applicationSlice'
import keywordBankReducer from '../Slices/keywordBankSlice'
import mockInterviewReducer from '../Slices/mockInterviewSlice'
import testReducer from '../Slices/testSlice'
import testAttemptReducer from '../Slices/testAttemptSlice'
import jobReducer from '../Slices/jobSlice'
import subscriptionReducer from '../Slices/subscriptionSlice'

const rootReduers = combineReducers({
    auth: authReducer,
    review: reviewReducer,
    chat: chatReducer,
    payment: paymentReducer,
    profile: profileReducer,
    admin: adminReducer,
    coverLetter: coverLetterReducer,
    outreachMessage: outreachMessageReducer,
    resume: resumeReducer,
    builtResume: builtResumeReducer,
    jobSearch: jobSearchReducer,
    notification: notificationReducer,
    application: applicationReducer,
    keywordBank: keywordBankReducer,
    mockInterview: mockInterviewReducer,
    test: testReducer,
    testAttempt: testAttemptReducer,
    job: jobReducer,
    subscription: subscriptionReducer,
})


export default rootReduers
