import { createSlice } from "@reduxjs/toolkit";

const initialState = {
    // whichever ONE subscription applies to the logged-in account sir (User or Recruiter scope,
    // decided server-side) — null means no auto-renewing subscription exists
    mySubscription: null,
    loading: false,
};

const subscriptionSlice = createSlice({
    name: "subscription",
    initialState: initialState,
    reducers: {
        setMySubscription(state, value) {
            state.mySubscription = value.payload
        },
        setLoading(state, value) {
            state.loading = value.payload
        }
    }
})

export const { setMySubscription, setLoading } = subscriptionSlice.actions
export default subscriptionSlice.reducer
