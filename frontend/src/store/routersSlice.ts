import { createAsyncThunk, createSlice, PayloadAction } from '@reduxjs/toolkit';
import { api, RouterItem } from '../lib/api';

interface RoutersState {
  items: RouterItem[];
  selectedRouterId: number;
  loading: boolean;
  error: string | null;
}

const initialState: RoutersState = {
  items: [],
  selectedRouterId: 0,
  loading: false,
  error: null,
};

export const fetchRouters = createAsyncThunk<RouterItem[], void, { rejectValue: string }>(
  'routers/fetchAll',
  async (_, { rejectWithValue }) => {
    try {
      return await api<RouterItem[]>('/api/routers');
    } catch (err: unknown) {
      return rejectWithValue(err instanceof Error ? err.message : 'Gagal memuat daftar router');
    }
  },
);

const routersSlice = createSlice({
  name: 'routers',
  initialState,
  reducers: {
    setSelectedRouterId(state, action: PayloadAction<number>) {
      state.selectedRouterId = action.payload;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchRouters.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchRouters.fulfilled, (state, action) => {
        state.loading = false;
        state.items = action.payload;
        if (!state.selectedRouterId && action.payload.length > 0) {
          state.selectedRouterId = action.payload[0].id;
        }
      })
      .addCase(fetchRouters.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload || 'Gagal memuat daftar router';
      });
  },
});

export const { setSelectedRouterId } = routersSlice.actions;
export default routersSlice.reducer;
