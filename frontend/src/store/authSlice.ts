import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { api, AuthProfile } from '../lib/api';

interface AuthState {
  profile: AuthProfile | null;
  loading: boolean;
}

const initialState: AuthState = {
  profile: null,
  loading: false,
};

export const fetchMyAuth = createAsyncThunk('auth/fetchMe', async () => {
  return api<AuthProfile>('/api/auth/me');
});

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    clearAuthProfile(state) {
      state.profile = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchMyAuth.pending, (state) => {
        state.loading = true;
      })
      .addCase(fetchMyAuth.fulfilled, (state, action) => {
        state.loading = false;
        state.profile = action.payload;
      })
      .addCase(fetchMyAuth.rejected, (state) => {
        state.loading = false;
      });
  },
});

export const { clearAuthProfile } = authSlice.actions;
export default authSlice.reducer;
