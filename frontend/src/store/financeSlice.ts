import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import {
  AccountingPeriod,
  api,
  BalanceSheetReport,
  CashSummaryReport,
  CustomerFinanceRow,
  CustomerInvoice,
  CustomerPayment,
  FinanceAccount,
  FinancePackageRow,
  JournalEntryDto,
  ProfitAndLossReport,
  TransactionTypeDto,
} from '../lib/api';

interface FinanceState {
  accounts: FinanceAccount[];
  transactionTypes: TransactionTypeDto[];
  periods: AccountingPeriod[];
  journals: JournalEntryDto[];
  cashSummary: CashSummaryReport | null;
  pnlReport: ProfitAndLossReport | null;
  balanceReport: BalanceSheetReport | null;
  customers: CustomerFinanceRow[];
  packages: FinancePackageRow[];
  invoices: CustomerInvoice[];
  payments: CustomerPayment[];
  loadingMaster: boolean;
  loadingOverview: boolean;
  error: string | null;
}

const initialState: FinanceState = {
  accounts: [],
  transactionTypes: [],
  periods: [],
  journals: [],
  cashSummary: null,
  pnlReport: null,
  balanceReport: null,
  customers: [],
  packages: [],
  invoices: [],
  payments: [],
  loadingMaster: false,
  loadingOverview: false,
  error: null,
};

export const fetchFinanceMaster = createAsyncThunk<
  { accounts: FinanceAccount[]; transactionTypes: TransactionTypeDto[] },
  void,
  { rejectValue: string }
>('finance/fetchMaster', async (_, { rejectWithValue }) => {
  try {
    const [accounts, transactionTypes] = await Promise.all([
      api<FinanceAccount[]>('/api/finance/accounts'),
      api<TransactionTypeDto[]>('/api/finance/transaction-types'),
    ]);
    return { accounts, transactionTypes };
  } catch (err: unknown) {
    return rejectWithValue(err instanceof Error ? err.message : 'Gagal memuat master data keuangan');
  }
});

export interface FetchOverviewParams {
  routerId: number;
  startDate: string;
  endDate: string;
}

export const fetchFinanceOverview = createAsyncThunk<
  {
    accounts: FinanceAccount[];
    transactionTypes: TransactionTypeDto[];
    cashSummary: CashSummaryReport;
    journals: JournalEntryDto[];
    periods: AccountingPeriod[];
    pnlReport: ProfitAndLossReport;
    balanceReport: BalanceSheetReport;
    customers: CustomerFinanceRow[];
    packages: FinancePackageRow[];
    invoices: CustomerInvoice[];
    payments: CustomerPayment[];
  },
  FetchOverviewParams,
  { rejectValue: string }
>('finance/fetchOverview', async ({ routerId, startDate, endDate }, { rejectWithValue }) => {
  try {
    const [accounts, transactionTypes, cashSummary, journals, periods, pnlReport, balanceReport] =
      await Promise.all([
        api<FinanceAccount[]>('/api/finance/accounts'),
        api<TransactionTypeDto[]>('/api/finance/transaction-types'),
        api<CashSummaryReport>(`/api/finance/reports/cashflow?start_date=${startDate}&end_date=${endDate}`),
        api<JournalEntryDto[]>(`/api/finance/journals?start_date=${startDate}&end_date=${endDate}`),
        api<AccountingPeriod[]>('/api/finance/periods'),
        api<ProfitAndLossReport>(`/api/finance/reports/pnl?start_date=${startDate}&end_date=${endDate}`),
        api<BalanceSheetReport>(`/api/finance/reports/balance-sheet?as_of_date=${endDate}`),
      ]);

    let customers: CustomerFinanceRow[] = [];
    let packages: FinancePackageRow[] = [];
    let invoices: CustomerInvoice[] = [];
    let payments: CustomerPayment[] = [];
    if (routerId) {
      [customers, packages, invoices, payments] = await Promise.all([
        api<CustomerFinanceRow[]>(`/api/routers/${routerId}/finance/customers`),
        api<FinancePackageRow[]>(`/api/routers/${routerId}/finance/packages`),
        api<CustomerInvoice[]>(`/api/routers/${routerId}/finance/invoices`),
        api<CustomerPayment[]>(`/api/routers/${routerId}/finance/payments`),
      ]);
    }

    return {
      accounts,
      transactionTypes,
      cashSummary,
      journals,
      periods,
      pnlReport,
      balanceReport,
      customers,
      packages,
      invoices,
      payments,
    };
  } catch (err: unknown) {
    return rejectWithValue(err instanceof Error ? err.message : 'Gagal memuat data keuangan');
  }
});

const financeSlice = createSlice({
  name: 'finance',
  initialState,
  reducers: {
    clearFinanceError(state) {
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchFinanceMaster.pending, (state) => {
        state.loadingMaster = true;
        state.error = null;
      })
      .addCase(fetchFinanceMaster.fulfilled, (state, action) => {
        state.loadingMaster = false;
        state.accounts = action.payload.accounts;
        state.transactionTypes = action.payload.transactionTypes;
      })
      .addCase(fetchFinanceMaster.rejected, (state, action) => {
        state.loadingMaster = false;
        state.error = action.payload || 'Gagal memuat master data keuangan';
      })
      .addCase(fetchFinanceOverview.pending, (state) => {
        state.loadingOverview = true;
        state.error = null;
      })
      .addCase(fetchFinanceOverview.fulfilled, (state, action) => {
        state.loadingOverview = false;
        state.accounts = action.payload.accounts;
        state.transactionTypes = action.payload.transactionTypes;
        state.cashSummary = action.payload.cashSummary;
        state.journals = action.payload.journals;
        state.periods = action.payload.periods;
        state.pnlReport = action.payload.pnlReport;
        state.balanceReport = action.payload.balanceReport;
        state.customers = action.payload.customers;
        state.packages = action.payload.packages;
        state.invoices = action.payload.invoices;
        state.payments = action.payload.payments;
      })
      .addCase(fetchFinanceOverview.rejected, (state, action) => {
        state.loadingOverview = false;
        state.error = action.payload || 'Gagal memuat data keuangan';
      });
  },
});

export const { clearFinanceError } = financeSlice.actions;
export default financeSlice.reducer;
