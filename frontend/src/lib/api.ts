export interface RouterItem {
  id: number;
  session_name: string;
  host: string;
  port: number;
  use_ssl: boolean;
  api_user: string;
  hotspot_name: string;
  dns_name: string;
  currency: string;
  auto_reload_sec: number;
  traffic_iface: number;
  idle_timeout_min: number;
  live_report: boolean;
  info_landing: string;
  logo_filename: string | null;
  sync_interval_sec: number;
  last_synced_at: string | null;
  last_sync_status: string;
  last_sync_error: string | null;
  device_role?: 'core' | 'distribution' | 'pop' | 'cpe' | string;
  parent_router_id?: number | null;
  location_name?: string;
  lat?: number | null;
  lng?: number | null;
  health_status?: 'online' | 'degraded' | 'down' | 'unknown' | string;
  last_health_checked_at?: string | null;
  last_latency_ms?: number | null;
  consecutive_failures?: number;
  last_cpu_load?: number | null;
  last_memory_used_pct?: number | null;
  last_temperature_c?: number | null;
  last_voltage_v?: number | null;
  last_uptime?: string;
  last_board_name?: string;
  last_ros_version?: string;
  last_health_error?: string | null;
  hotspot_enabled?: boolean;
}

export interface SyncStatusInfo {
  last_synced_at: string | null;
  last_sync_status: string;
  last_sync_error: string | null;
  sync_interval_sec: number;
}

export interface SyncReport {
  router_id: number;
  ok: boolean;
  pushed_pending: number;
  deleted_pending: number;
  hotspot_profiles: number;
  hotspot_vouchers: number;
  ppp_profiles: number;
  ppp_secrets: number;
  sales_synced: number;
  error: string | null;
  last_synced_at: string | null;
}

export interface HotspotProfile {
  id: string;
  mikrotik_id: string;
  name: string;
  address_pool: string;
  shared_users: string;
  rate_limit: string;
  parent_queue: string;
  expmode: string;
  validity: string;
  price: number;
  selling_price: number;
  lock_user: string;
  monitor_active: boolean;
  sync_status: string;
}

export interface HotspotUser {
  id: string;
  mikrotik_id: string;
  server: string;
  name: string;
  password: string;
  profile: string;
  mac_address: string;
  uptime: string;
  bytes_in: string;
  bytes_out: string;
  limit_uptime: string;
  limit_bytes_total: number;
  limit_bytes_fmt: string;
  comment: string;
  disabled: boolean;
  sync_status: string;
}

export interface PppProfile {
  id: string;
  mikrotik_id: string;
  name: string;
  local_address: string;
  remote_address: string;
  rate_limit: string;
  monthly_price: number | null;
  sync_status: string;
}

export interface FinancePackageRow {
  id: number;
  name: string;
  rate_limit: string;
  monthly_price: number | null;
  subscriber_count: number;
}

export type PppBillingStatus =
  | 'active'
  | 'grace_period'
  | 'overdue_isolate'
  | 'isolated'
  | 'exempt'
  | 'unconfigured';

export interface PppSecret {
  id: string;
  mikrotik_id: string;
  name: string;
  password: string;
  service: string;
  profile: string;
  remote_address: string;
  comment: string;
  disabled: boolean;
  nama_pengguna: string | null;
  alamat: string | null;
  no_hp: string | null;
  telegram_chat_id: string | null;
  lat: number | null;
  lang: number | null;
  monthly_price: number | null;
  billing_cycle_day: number | null;
  paid_until: string | null;
  is_isolated: boolean;
  isolated_at: string | null;
  original_profile: string | null;
  auto_isolir_exempt: boolean;
  is_free: boolean;
  credit_balance?: number;
  billing_status: PppBillingStatus;
  sync_status: string;
}

export interface PppIsolirSettings {
  id: number;
  router_id: number;
  enabled: boolean;
  billing_cycle_type: 'fixed_date' | 'fixed_day' | 'per_user';
  default_due_day: number;
  grace_days: number;
  billing_period_days: number;
  isolir_action: 'change_profile' | 'disable_secret';
  isolir_profile: string;
  isolir_comment_prefix: string;
  auto_kick_active: boolean;
  check_interval_min: number;
  cutoff_at: string | null;
  isolate_unpaid_without_date: boolean;
  last_run_at: string | null;
  last_run_summary: string | null;
  updated_at: string;
}

export interface IsolirRunReport {
  router_id: number;
  dry_run: boolean;
  enabled: boolean;
  evaluated: number;
  overdue_count: number;
  isolated_count: number;
  already_isolated: number;
  exempt_count: number;
  unconfigured_count: number;
  mikrotik_online: boolean;
  affected_names: string[];
  message: string;
}

export interface PppIsolirLog {
  id: number;
  router_id: number;
  ppp_secret_id: number | null;
  secret_name: string;
  action: string;
  reason: string;
  previous_profile: string | null;
  new_profile: string | null;
  created_at: string;
}

export interface QuickPrintPreset {
  id: number;
  router_id: number;
  package_name: string;
  server_name: string;
  user_mode: string;
  user_length: number;
  prefix: string;
  char_set: string;
  profile_name: string;
  time_limit: string;
  data_limit_bytes: number;
  comment: string;
  validity: string;
  price: number;
  selling_price: number;
  lock_user: boolean;
}

export interface VoucherBatch {
  id: number;
  router_id: number;
  batch_code: string;
  user_mode: string;
  qty: number;
  profile_name: string;
  server_name: string;
  validity: string;
  price: number;
  selling_price: number;
  time_limit: string;
  data_limit_bytes: number;
  lock_user: boolean;
  comment: string;
  created_at: string;
}

export interface VoucherTemplate {
  id: number;
  slug: string;
  name: string;
  html_body: string;
  css_body: string;
  is_default: boolean;
}

export interface SalesRecord {
  id: number;
  router_id: number;
  sale_date: string;
  sale_time: string;
  month_key: string;
  username: string;
  price: number;
  ip_address: string;
  mac_address: string;
  validity: string;
  profile_name: string;
  comment: string;
}

export interface FinanceAccount {
  id: number;
  parent_id: number | null;
  level: number;
  code: string;
  name: string;
  account_type: 'asset' | 'liability' | 'equity' | 'revenue' | 'expense';
  normal_balance: 'debit' | 'credit';
  is_header: boolean;
  is_cash_bank: boolean;
  is_system: boolean;
  active: boolean;
}

export interface JournalLineDto {
  id: number;
  account_id: number;
  account_code: string;
  account_name: string;
  debit: number;
  credit: number;
  memo: string;
}

export interface JournalEntryDto {
  id: number;
  entry_number: string;
  router_id: number | null;
  entry_date: string;
  period_key: string;
  description: string;
  source_type: string;
  source_id: number | null;
  transaction_type_code: string | null;
  status: 'posted' | 'voided';
  reversed_entry_id: number | null;
  attachment_filename: string | null;
  created_by: string;
  voided_by: string | null;
  void_reason: string | null;
  voided_at: string | null;
  created_at: string;
  total_amount: number;
  lines: JournalLineDto[];
}

export interface CustomerFinanceRow {
  secret_id: number;
  secret_name: string;
  nama_pengguna: string | null;
  no_hp: string | null;
  alamat: string | null;
  profile: string;
  monthly_price: number | null;
  package_price?: number | null;
  custom_monthly_price?: number | null;
  paid_until: string | null;
  is_isolated: boolean;
  auto_isolir_exempt: boolean;
  is_free: boolean;
  credit_balance: number;
  billing_status: PppBillingStatus;
  total_billed: number;
  total_paid: number;
  total_arrears: number;
  unpaid_invoices_count: number;
  overdue_invoices_count: number;
  payment_status: 'menunggak' | 'belum_lunas' | 'cicil' | 'lunas' | 'belum_ada_tagihan' | 'bebas_biaya';
  active_discount?: ActiveDiscountSummaryDto | null;
}

export interface CustomerInvoice {
  id: number;
  router_id: number;
  ppp_secret_id: number;
  secret_name: string;
  profile?: string;
  invoice_number: string;
  period_key: string;
  due_date: string;
  gross_amount?: number;
  discount_amount?: number;
  amount: number;
  paid_amount: number;
  status: 'unpaid' | 'partial' | 'paid' | 'overdue' | 'void';
  notes: string;
  customer_discount_id?: number | null;
  journal_entry_id: number | null;
  created_at: string;
}

export interface ActiveDiscountSummaryDto {
  id: number;
  name: string;
  discount_type: 'fixed' | 'percent';
  discount_value: number;
  max_discount_amount: number | null;
  start_period: string;
  end_period: string | null;
  max_cycles: number | null;
  used_cycles: number;
}

export interface CustomerDiscountDto {
  id: number;
  ppp_secret_id: number;
  secret_name: string;
  customer_name: string | null;
  router_id: number;
  router_name: string;
  profile: string;
  base_price: number;
  name: string;
  discount_type: 'fixed' | 'percent';
  discount_value: number;
  max_discount_amount: number | null;
  start_period: string;
  end_period: string | null;
  max_cycles: number | null;
  used_cycles: number;
  is_active: boolean;
  notes: string;
  created_by: string;
  status_label: 'aktif' | 'terjadwal' | 'kedaluwarsa' | 'kuota_habis' | 'nonaktif';
  estimated_amount: number;
}

export interface CustomerDiscountSummaryDto {
  period_key: string;
  total_rules: number;
  active_rules: number;
  active_customers: number;
  expired_rules: number;
  estimated_monthly_discount: number;
}

export interface CustomerDiscountListResponse {
  period_key: string;
  summary: CustomerDiscountSummaryDto;
  items: CustomerDiscountDto[];
}

export interface ResolvedDiscountPreview {
  discount_id: number;
  name: string;
  discount_type: 'fixed' | 'percent';
  discount_value: number;
  max_discount_amount: number | null;
  discount_amount: number;
  start_period: string;
  end_period: string | null;
  max_cycles: number | null;
  used_cycles: number;
}

export interface CustomerPayment {
  id: number;
  router_id: number;
  ppp_secret_id: number;
  secret_name: string;
  invoice_id: number | null;
  payment_number: string;
  amount: number;
  gross_amount?: number;
  discount_amount?: number;
  credit_added?: number;
  credit_used?: number;
  payment_method: string;
  cash_account_id: number;
  paid_at: string;
  received_by: string;
  notes: string;
  attachment_filename: string | null;
  journal_entry_id: number | null;
  status: string;
}

export interface AccountBalanceRow {
  account_id: number;
  code: string;
  name: string;
  account_type: string;
  normal_balance: string;
  is_cash_bank: boolean;
  debit_total: number;
  credit_total: number;
  balance: number;
}

export interface ProfitAndLossReport {
  start_date: string;
  end_date: string;
  revenues: AccountBalanceRow[];
  expenses: AccountBalanceRow[];
  total_revenue: number;
  total_expense: number;
  net_profit: number;
}

export interface BalanceSheetReport {
  as_of_date: string;
  assets: AccountBalanceRow[];
  liabilities: AccountBalanceRow[];
  equities: AccountBalanceRow[];
  total_assets: number;
  total_liabilities: number;
  total_equity_base: number;
  current_net_profit: number;
  total_liabilities_and_equity: number;
  is_balanced: boolean;
}

export interface CashSummaryReport {
  wallets: AccountBalanceRow[];
  total_cash_balance: number;
  period_inflow: number;
  period_outflow: number;
}

export interface LedgerLineRow {
  entry_id: number;
  entry_number: string;
  entry_date: string;
  source_type?: string;
  source_id?: number | null;
  description: string;
  status: string;
  memo: string;
  debit: number;
  credit: number;
  running_balance: number;
}

export interface AccountSummaryDto {
  account_id: number;
  code: string;
  name: string;
  account_type: string;
  normal_balance: string;
}

export interface GeneralLedgerReport {
  account: AccountSummaryDto;
  start_date: string;
  end_date: string;
  opening_balance: number;
  total_debit: number;
  total_credit: number;
  closing_balance: number;
  rows: LedgerLineRow[];
}

export interface TrialBalanceRow {
  account_id: number;
  code: string;
  name: string;
  account_type: string;
  normal_balance: string;
  opening_debit: number;
  opening_credit: number;
  mutation_debit: number;
  mutation_credit: number;
  ending_debit: number;
  ending_credit: number;
}

export interface TrialBalanceReport {
  start_date: string;
  end_date: string;
  rows: TrialBalanceRow[];
  total_opening_debit: number;
  total_opening_credit: number;
  total_mutation_debit: number;
  total_mutation_credit: number;
  total_ending_debit: number;
  total_ending_credit: number;
  is_balanced: boolean;
}

export interface CashFlowAccountRow {
  account_id: number;
  code: string;
  name: string;
  account_type: string;
  inflow: number;
  outflow: number;
  net: number;
}

export interface CashFlowWalletRow {
  account_id: number;
  code: string;
  name: string;
  opening_balance: number;
  period_inflow: number;
  period_outflow: number;
  closing_balance: number;
}

export interface CashFlowTransferRow {
  entry_id: number;
  entry_number: string;
  entry_date: string;
  description: string;
  amount: number;
}

export interface CashFlowStatementReport {
  start_date: string;
  end_date: string;
  opening_cash_balance: number;
  operating: CashFlowAccountRow[];
  operating_inflow: number;
  operating_outflow: number;
  net_operating: number;
  investing: CashFlowAccountRow[];
  investing_inflow: number;
  investing_outflow: number;
  net_investing: number;
  financing: CashFlowAccountRow[];
  financing_inflow: number;
  financing_outflow: number;
  net_financing: number;
  net_change: number;
  closing_cash_balance: number;
  is_reconciled: boolean;
  internal_transfers: CashFlowTransferRow[];
  wallets: CashFlowWalletRow[];
}

export interface RecurringExpenseItemDto {
  id: number;
  router_id: number | null;
  name: string;
  pattern: 'fixed' | 'variable' | 'prepaid';
  expense_account_id: number;
  expense_account_code: string;
  expense_account_name: string;
  payment_account_id: number;
  payment_account_code: string;
  payment_account_name: string;
  prepaid_account_id: number | null;
  prepaid_account_code: string | null;
  prepaid_account_name: string | null;
  default_amount: number;
  total_amount: number | null;
  total_months: number | null;
  initial_journal_entry_id: number | null;
  due_day: number;
  start_period: string;
  end_period: string | null;
  execution_mode: 'manual' | 'auto';
  notes: string;
  active: boolean;
  created_by: string;
  is_due_in_period: boolean;
  due_date_in_period: string;
  suggested_amount: number;
  period_status: 'not_due' | 'pending' | 'posted' | 'skipped';
  period_log_id: number | null;
  period_actual_amount: number | null;
  period_entry_date: string | null;
  period_journal_entry_id: number | null;
  period_journal_number: string | null;
  period_notes: string | null;
  period_executed_by: string | null;
  amortized_months: number;
  amortized_amount: number;
  remaining_prepaid_amount: number;
}

export interface RecurringExpenseSummaryDto {
  period_key: string;
  total_templates: number;
  active_templates: number;
  due_count: number;
  posted_count: number;
  pending_count: number;
  skipped_count: number;
  scheduled_monthly_total: number;
  posted_total: number;
  pending_total: number;
}

export interface RecurringOverviewResponse {
  period_key: string;
  summary: RecurringExpenseSummaryDto;
  items: RecurringExpenseItemDto[];
}

export interface FinancialKpisDto {
  total_revenue: number;
  prev_revenue: number;
  revenue_change_pct: number | null;
  total_expense: number;
  prev_expense: number;
  expense_change_pct: number | null;
  net_profit: number;
  prev_net_profit: number;
  profit_change_pct: number | null;
  profit_margin_pct: number | null;
  expense_ratio_pct: number | null;
  total_cash_balance: number;
  total_receivables: number;
  prepaid_balance: number;
  scheduled_monthly_recurring: number;
}

export interface MonthlyTrendPoint {
  period_key: string;
  label: string;
  revenue: number;
  expense: number;
  net_profit: number;
  cash_inflow: number;
  cash_outflow: number;
}

export interface CategoryBreakdownRow {
  account_id: number;
  code: string;
  name: string;
  amount: number;
  share_pct: number;
}

export interface CashHealthDto {
  period_inflow: number;
  period_outflow: number;
  net_cash_flow: number;
  operating_cash_flow: number;
  avg_monthly_expense: number;
  runway_months: number | null;
  status: 'sehat' | 'waspada' | 'kritis';
}

export interface FinancialStatisticsReport {
  start_date: string;
  end_date: string;
  prev_start_date: string;
  prev_end_date: string;
  months_count: number;
  kpis: FinancialKpisDto;
  monthly_trend: MonthlyTrendPoint[];
  revenue_breakdown: CategoryBreakdownRow[];
  expense_breakdown: CategoryBreakdownRow[];
  cash_wallets: AccountBalanceRow[];
  cash_health: CashHealthDto;
  recurring_status: RecurringExpenseSummaryDto;
}

export interface RegistrationFeeSettingsDto {
  id: number;
  tenant_id: number;
  is_enabled: boolean;
  default_fee: number;
  discount_type: 'none' | 'fixed' | 'percent';
  discount_value: number;
  max_discount_amount: number | null;
  promo_name: string | null;
  promo_start_date: string | null;
  promo_end_date: string | null;
  revenue_account_code: string;
  default_payment_account_id: number | null;
  pppoe_auto_username_enabled: boolean;
  pppoe_username_seq_digits: number;
  pppoe_username_next_seq: number;
  pppoe_username_name_space_mode: 'underscore' | 'compact';
  notes: string;
}

export interface SuggestedPppoeUsernameDto {
  suggested_username: string;
  sequence: number;
  date_part: string;
  sanitized_name: string;
  auto_enabled: boolean;
  pattern: string;
}

export interface EmployeeDto {
  id: number;
  tenant_id: number;
  user_id: number | null;
  employee_code: string;
  full_name: string;
  position: string;
  department: string | null;
  phone: string;
  bank_name: string;
  bank_account_number: string;
  bank_account_holder: string;
  employment_status: 'active' | 'inactive';
  join_date: string;
  base_salary: number;
  transport_allowance: number;
  meal_allowance: number;
  position_allowance: number;
  default_deduction: number;
  payment_account_id: number | null;
  notes: string;
  linked_user_username?: string | null;
  linked_user_name?: string | null;
  linked_user_role?: string | null;
  linked_user_active?: boolean | null;
}

export interface LinkableUserDto {
  id: number;
  username: string;
  full_name: string;
  role: string;
  phone: string;
  active: boolean;
  linked_employee_id: number | null;
  linked_employee_code: string | null;
}

export interface TechnicianOptionDto {
  employee_id: number;
  employee_code: string;
  full_name: string;
  position: string;
  user_id: number | null;
  username: string | null;
}

export interface CustomerRegistrationDto {
  id: number;
  tenant_id: number;
  registration_code: string;
  customer_name: string;
  phone: string;
  email: string | null;
  address: string;
  latitude: number | null;
  longitude: number | null;
  location_note: string | null;
  odp_info: string | null;
  router_id: number | null;
  router_name?: string | null;
  ppp_profile: string;
  desired_username: string | null;
  desired_password: string | null;
  service_type: string;
  registration_fee: number;
  discount_amount: number;
  discount_reason: string | null;
  net_registration_fee: number;
  payment_mode: 'paid_now' | 'invoice_unpaid' | 'free';
  assigned_employee_id: number | null;
  assigned_employee_name?: string | null;
  assigned_employee_code?: string | null;
  assigned_user_id: number | null;
  assigned_user_username?: string | null;
  scheduled_at: string | null;
  field_notes: string | null;
  ont_serial_number: string | null;
  cable_length_m: number | null;
  odp_port: string | null;
  status: 'registered' | 'survey' | 'assigned' | 'in_progress' | 'completed' | 'cancelled';
  cancel_reason: string | null;
  ppp_secret_id: number | null;
  invoice_id: number | null;
  journal_entry_id: number | null;
  created_by_user_id: number | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface RegistrationSummaryDto {
  total: number;
  registered: number;
  survey: number;
  assigned: number;
  in_progress: number;
  completed: number;
  cancelled: number;
}

export interface RegistrationLogDto {
  id: number;
  registration_id: number;
  from_status: string | null;
  to_status: string;
  actor_user_id: number | null;
  actor_name: string;
  note: string;
  created_at: string;
}

export interface RegistrationListResponse {
  summary: RegistrationSummaryDto;
  items: CustomerRegistrationDto[];
}

export interface RegistrationDetailResponse extends CustomerRegistrationDto {
  logs: RegistrationLogDto[];
}

export interface PayrollRecordDto {
  id: number;
  employee_id: number;
  employee_code: string;
  full_name: string;
  position: string;
  department: string | null;
  bank_name: string;
  bank_account_number: string;
  bank_account_holder: string;
  period_ym: string;
  base_salary: number;
  transport_allowance: number;
  meal_allowance: number;
  position_allowance: number;
  overtime_bonus: number;
  deductions_total: number;
  gross_salary: number;
  net_salary: number;
  status: 'draft' | 'approved' | 'paid' | 'void';
  approved_at: string | null;
  accrual_journal_entry_id: number | null;
  accrual_journal_entry_number: string | null;
  paid_at: string | null;
  payment_date: string | null;
  payment_account_id: number | null;
  payment_account_code: string | null;
  payment_account_name: string | null;
  journal_entry_id: number | null;
  journal_entry_number: string | null;
  notes: string;
}

export interface PayrollSummaryDto {
  period_ym: string;
  active_employees: number;
  draft_count: number;
  draft_total: number;
  approved_count: number;
  approved_total: number;
  paid_count: number;
  paid_total: number;
  void_count: number;
  total_expense_month: number;
}

export interface PayrollOverviewResponse {
  period_ym: string;
  summary: PayrollSummaryDto;
  records: PayrollRecordDto[];
}

export interface AccountingPeriod {
  id: number;
  period_key: string;
  is_closed: boolean;
  closed_by: string | null;
  closed_at: string | null;
}

export interface TransactionTypeDto {
  id: number;
  code: string;
  name: string;
  category: 'income' | 'expense' | 'transfer' | 'adjustment';
  debit_account_id: number;
  debit_account_code: string;
  debit_account_name: string;
  credit_account_id: number;
  credit_account_code: string;
  credit_account_name: string;
  description_template: string;
  active: boolean;
}

export function getToken(): string | null {
  return localStorage.getItem('managisp_token');
}

export function setToken(token: string) {
  localStorage.setItem('managisp_token', token);
}

export type AccountType = 'admin' | 'client';

export function getAccountType(): AccountType {
  return localStorage.getItem('managisp_account_type') === 'client' ? 'client' : 'admin';
}

export function setAccountType(type: AccountType) {
  localStorage.setItem('managisp_account_type', type);
}

export function clearToken() {
  localStorage.removeItem('managisp_token');
  localStorage.removeItem('managisp_account_type');
}

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export async function api<T = unknown>(path: string, init?: RequestInit): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  if (!(init?.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(path, { ...init, headers });
  if (res.status === 401 && !path.includes('/api/auth/login')) {
    clearToken();
    window.location.href = '/login';
    throw new Error('Unauthorized');
  }
  if (!res.ok) {
    const text = await res.text();
    let msg = text;
    try {
      const parsed = JSON.parse(text);
      msg = parsed.error || parsed.description || parsed.message || text;
      if (res.status === 401 && path.includes('/api/auth/login') && msg === 'You do not have permission to access this resource') {
        msg = 'Username atau password salah';
      }
    } catch {
      if (text.trimStart().startsWith('<')) {
        msg = `HTTP ${res.status}: Respons HTML dari server (pastikan backend ManagISP versi terbaru sudah di-build & restart).`;
      }
    }
    throw new ApiError(msg || `HTTP ${res.status}`, res.status);
  }
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    const bodyText = await res.text();
    if (bodyText.trimStart().startsWith('<')) {
      throw new Error(`Endpoint ${path} mengembalikan HTML (server backend perlu di-restart dengan build terbaru).`);
    }
    return JSON.parse(bodyText);
  }
  return res.json();
}

export function formatCurrency(val: number, _currency = 'Rp'): string {
  const num = Number.isFinite(val) ? Math.round(val) : 0;
  const sign = num < 0 ? '-' : '';
  return `${sign}Rp ${Math.abs(num).toLocaleString('id-ID')}`;
}

export interface NetworkIncidentItem {
  id: number;
  tenant_id: number;
  target_type: 'router' | 'vlan' | 'olt' | 'onu' | string;
  target_id: number;
  target_name: string;
  router_id: number | null;
  severity: 'critical' | 'warning' | 'info' | string;
  event_code: string;
  title: string;
  message: string;
  status: 'open' | 'acknowledged' | 'resolved' | string;
  opened_at: string;
  acknowledged_at: string | null;
  acknowledged_by: string | null;
  resolved_at: string | null;
}

export interface NocRouterRow {
  id: number;
  session_name: string;
  name: string;
  host: string;
  port: number;
  device_role: string;
  parent_router_id: number | null;
  parent_router_name: string | null;
  location_name: string;
  lat: number | null;
  lng: number | null;
  health_status: 'online' | 'degraded' | 'down' | 'unknown' | string;
  last_health_checked_at: string | null;
  last_latency_ms: number | null;
  consecutive_failures: number;
  last_cpu_load: number | null;
  last_memory_used_pct: number | null;
  last_temperature_c: number | null;
  last_voltage_v: number | null;
  last_uptime: string;
  last_board_name: string;
  last_ros_version: string;
  last_health_error: string | null;
  hotspot_enabled: boolean;
  ppp_active_count: number | null;
  hotspot_active_count: number | null;
  tx_bps: number | null;
  rx_bps: number | null;
}

export interface NocPonSummary {
  olt_id: number;
  olt_name: string;
  pon_port: string;
  total: number;
  online: number;
  los: number;
  dying_gasp: number;
  avg_rx_dbm: number | null;
  mass_los: boolean;
}

export interface NocCriticalOpticalOnu {
  onu_id: number;
  olt_id: number;
  olt_name: string;
  pon_port: string;
  onu_index: string;
  identifier: string;
  name: string;
  customer_name: string;
  secret_name: string;
  status: string;
  rx_power_dbm: number;
}

export interface NocOverviewResponse {
  summary: {
    routers_total: number;
    routers_online: number;
    routers_degraded: number;
    routers_down: number;
    vlans_total: number;
    vlans_up: number;
    vlans_down: number;
    olts_total: number;
    olts_online: number;
    olts_error: number;
    onus_total: number;
    onus_online: number;
    onus_offline: number;
    onus_los: number;
    onus_dying_gasp: number;
    onus_optical_warning: number;
    onus_optical_critical: number;
    incidents_open: number;
    incidents_critical: number;
  };
  routers: NocRouterRow[];
  vlans: Array<{
    id: number;
    router_id: number | null;
    router_name: string | null;
    vlan_id: number;
    name: string;
    role: string;
    parent_interface: string;
    monitor_target_ip: string;
    status: string;
    last_latency_ms: number | null;
    last_checked_at: string | null;
  }>;
  olts: Array<{
    id: number;
    router_id: number | null;
    router_name: string | null;
    name: string;
    vendor: string;
    pon_mode: string;
    host: string;
    last_status: string;
    last_polled_at: string | null;
    pon_port_count: number;
    onu_online_count: number;
    onu_offline_count: number;
  }>;
  pon_summaries: NocPonSummary[];
  critical_optical_onus: NocCriticalOpticalOnu[];
  incidents: NetworkIncidentItem[];
}

export interface RouterMetricSampleItem {
  id: number;
  router_id: number;
  status: string;
  latency_ms: number | null;
  cpu_load: number | null;
  memory_used_pct: number | null;
  temperature_c: number | null;
  voltage_v: number | null;
  tx_bps: number | null;
  rx_bps: number | null;
  iface_name: string;
  ppp_active_count: number | null;
  hotspot_active_count: number | null;
  recorded_at: string;
}

export interface RouterHistoryResponse {
  router_id: number;
  router_name: string;
  range: string;
  summary: {
    total_samples: number;
    uptime_pct: number | null;
    avg_latency_ms: number | null;
    peak_cpu: number | null;
    peak_temp_c: number | null;
  };
  samples: RouterMetricSampleItem[];
}

export interface OltOpticalSampleItem {
  id: number;
  olt_id: number;
  onu_id: number;
  pon_port: string;
  onu_index: string;
  status: string;
  rx_power_dbm: number | null;
  tx_power_dbm: number | null;
  distance_m: number | null;
  recorded_at: string;
}

export interface OltOpticalHistoryResponse {
  olt_id: number;
  olt_name: string;
  onu_id: number | null;
  range: string;
  summary: {
    first_rx_dbm: number | null;
    latest_rx_dbm: number | null;
    min_rx_dbm: number | null;
    max_rx_dbm: number | null;
    delta_dbm: number | null;
    degraded_alert: boolean;
  };
  samples: OltOpticalSampleItem[];
}

export interface TopologyRouterNode {
  id: number;
  name: string;
  session_name: string;
  host: string;
  device_role: string;
  parent_router_id: number | null;
  location_name: string;
  lat: number | null;
  lng: number | null;
  health_status: string;
  last_latency_ms: number | null;
  last_cpu_load: number | null;
  last_temperature_c: number | null;
  last_voltage_v: number | null;
  last_uptime: string;
}

export interface TopologyOltNode {
  id: number;
  router_id: number | null;
  name: string;
  vendor: string;
  pon_mode: string;
  host: string;
  lat: number | null;
  lng: number | null;
  last_status: string;
  pon_port_count: number;
  onu_online_count: number;
  onu_offline_count: number;
  onu_los_count: number;
  onu_dying_gasp_count: number;
}

export interface TopologyVlanNode {
  id: number;
  router_id: number | null;
  vlan_id: number;
  name: string;
  role: string;
  parent_interface: string;
  monitor_target_ip: string;
  status: string;
  last_latency_ms: number | null;
}

export interface TopologyCustomerNode {
  id: number;
  router_id: number;
  secret_name: string;
  nama_pengguna: string | null;
  alamat: string | null;
  no_hp: string | null;
  profile: string;
  lat: number | null;
  lng: number | null;
  is_isolated: boolean;
  disabled: boolean;
  olt_id: number | null;
  olt_name: string | null;
  pon_port: string | null;
  onu_id: number | null;
  onu_status: string;
  rx_power_dbm: number | null;
  health_color:
    | 'healthy'
    | 'optical_warning'
    | 'optical_critical'
    | 'critical'
    | 'dying_gasp'
    | 'offline'
    | 'isolated'
    | string;
}

export interface TopologyResponse {
  routers: TopologyRouterNode[];
  olts: TopologyOltNode[];
  vlans: TopologyVlanNode[];
  customers: TopologyCustomerNode[];
}

export function formatBps(bps: number): string {
  const units = ['bps', 'kbps', 'Mbps', 'Gbps', 'Tbps'];
  if (bps <= 0) return '0 bps';
  let i = 0;
  let val = bps;
  while (val >= 1000 && i < units.length - 1) {
    val /= 1000;
    i++;
  }
  return `${val.toFixed(2)} ${units[i]}`;
}

export interface OltCliPreset {
  label: string;
  command: string;
}

export interface OltVendorMeta {
  id: string;
  name: string;
  supported_modes: string[];
  default_snmp_port: number;
  default_cli_port: number;
  enterprise_oid: string;
  sample_models: string;
  cli_presets: OltCliPreset[];
}

export interface OltDevice {
  id: number;
  router_id: number | null;
  name: string;
  vendor: string;
  pon_mode: string;
  model: string;
  host: string;
  management_protocol: 'snmp_telnet' | 'telnet' | 'snmp';
  snmp_port: number;
  snmp_community: string;
  cli_port: number;
  cli_username: string;
  notes: string;
  lat?: number | null;
  lng?: number | null;
  last_polled_at: string | null;
  last_status: string;
  last_message: string | null;
  pon_port_count: number;
  onu_online_count: number;
  onu_offline_count: number;
}

export interface OltOnuRow {
  id: number;
  olt_id: number;
  router_id: number | null;
  ppp_secret_id: number | null;
  secret_name: string | null;
  nama_pengguna: string | null;
  no_hp: string | null;
  pon_port: string;
  onu_index: string;
  identifier: string;
  name: string;
  status: 'online' | 'offline' | 'los' | 'dying_gasp' | 'unknown';
  rx_power_dbm: number | null;
  tx_power_dbm: number | null;
  distance_m: number | null;
  last_reason: string | null;
  updated_at: string;
}

export interface OltConnectionTestResult {
  ok: boolean;
  vendor: string;
  host: string;
  snmp_ok: boolean;
  snmp_latency_ms: number | null;
  sys_name: string | null;
  sys_descr: string | null;
  sys_uptime: string | null;
  cli_tcp_ok: boolean;
  cli_login_ok: boolean;
  cli_latency_ms: number | null;
  cli_banner: string | null;
  pon_ports_detected: string[];
  message: string;
}

export type VlanRole = 'customer' | 'infrastructure' | 'management';

export interface NetworkVlanItem {
  id: number;
  router_id: number | null;
  router_name: string | null;
  vlan_id: number;
  name: string;
  role: VlanRole;
  parent_interface: string;
  switch_device: string;
  tagged_ports: string;
  untagged_ports: string;
  ip_subnet: string;
  monitor_target_ip: string;
  ppp_secret_id: number | null;
  secret_name: string | null;
  customer_name: string;
  bandwidth_label: string;
  status: 'up' | 'down' | 'disabled' | 'unknown';
  last_latency_ms: number | null;
  last_checked_at: string | null;
  notes: string;
  updated_at: string;
}

export interface LiveMikrotikVlan {
  mikrotik_id: string;
  name: string;
  vlan_id: number;
  parent_interface: string;
  mtu: string;
  running: boolean;
  disabled: boolean;
  rx_byte: number;
  tx_byte: number;
  link_downs: number;
  ip_addresses: string[];
  comment: string;
}

export interface LiveBridgeVlan {
  mikrotik_id: string;
  bridge: string;
  vlan_ids: string;
  current_tagged: string;
  current_untagged: string;
  tagged: string;
  untagged: string;
  dynamic: boolean;
  disabled: boolean;
  comment: string;
}

export interface LiveMikrotikInterface {
  name: string;
  iface_type: string;
  mac_address: string;
  mtu: string;
  running: boolean;
  disabled: boolean;
  rx_byte: number;
  tx_byte: number;
  link_downs: number;
  ip_addresses: string[];
  comment: string;
}

export interface LiveMikrotikNeighbor {
  identity: string;
  interface_name: string;
  address: string;
  mac_address: string;
  platform: string;
  board: string;
  version: string;
}

export interface LiveVlanSnapshot {
  router_id: number;
  router_name: string;
  router_online: boolean;
  identity: string;
  board_name: string;
  version: string;
  uptime: string;
  interfaces: LiveMikrotikVlan[];
  bridge_vlans: LiveBridgeVlan[];
  all_interfaces: LiveMikrotikInterface[];
  neighbors: LiveMikrotikNeighbor[];
}

export interface AppMenuGroupItem {
  id: number;
  code: string;
  name: string;
  scope: 'global' | 'router' | string;
  sort_order: number;
  is_collapsible: boolean;
  is_active: boolean;
  is_system: boolean;
  menu_count?: number;
}

export interface EffectiveMenuPermission {
  menu_id: number;
  parent_id: number | null;
  group_id?: number | null;
  group_code?: string;
  code: string;
  name: string;
  group_name: string;
  group_scope?: 'global' | 'router' | string;
  group_sort_order?: number;
  group_is_collapsible?: boolean;
  path_pattern: string;
  icon_name: string;
  sort_order: number;
  can_view: boolean;
  can_create: boolean;
  can_edit: boolean;
  can_delete: boolean;
}

export interface TenantInfo {
  id: number;
  company_code: string;
  company_name: string;
  subdomain: string | null;
  custom_domain: string | null;
  owner_name: string;
  email: string;
  phone: string;
  address: string;
  status: 'trial' | 'active' | 'grace' | 'suspended' | string;
  trial_ends_at: string | null;
  suspended_reason: string | null;
  created_at: string;
}

export interface TenantSubscriptionDto {
  id: number;
  tenant_id: number;
  plan_id: number;
  billing_cycle: string;
  status: string;
  started_at: string;
  current_period_start: string;
  current_period_end: string;
  grace_until: string | null;
  auto_renew: boolean;
}

export interface PlanModuleMeta {
  code: string;
  label: string;
  description: string;
}

export interface SubscriptionPlanDto {
  id: number;
  code: string;
  name: string;
  description: string;
  price_monthly: number;
  price_yearly: number;
  trial_days?: number;
  max_routers: number;
  max_ppp_secrets: number;
  max_olts: number;
  max_staff_users: number;
  enabled_modules: string[];
  is_active?: boolean;
  is_public?: boolean;
  sort_order?: number;
}

export interface TenantUsageDto {
  routers_count: number;
  ppp_secrets_count: number;
  olts_count: number;
  staff_users_count: number;
}

export interface AuthProfile {
  pid: string;
  username: string;
  full_name: string;
  phone: string;
  role: string;
  active: boolean;
  is_platform_admin?: boolean;
  is_suspended?: boolean;
  tenant?: TenantInfo;
  subscription?: TenantSubscriptionDto | null;
  plan?: SubscriptionPlanDto | null;
  enabled_modules?: string[];
  usage?: TenantUsageDto;
  permissions: EffectiveMenuPermission[];
}

export interface UserAccountItem {
  id: number;
  pid: string;
  username: string;
  role: string;
  full_name: string;
  phone: string;
  active: boolean;
  created_at: string;
  updated_at: string;
  linked_employee_id?: number | null;
  linked_employee_code?: string | null;
}

export interface AppRoleItem {
  id: number;
  slug: string;
  name: string;
  description: string;
  is_system: boolean;
  user_count?: number;
}

export interface AppMenuItem {
  id: number;
  parent_id: number | null;
  group_id?: number | null;
  code: string;
  name: string;
  group_name: string;
  path_pattern: string;
  icon_name: string;
  sort_order: number;
  is_active: boolean;
  is_system: boolean;
}

export interface RoleMenuPermissionCell {
  id?: number;
  role_id: number;
  menu_id: number;
  can_view: boolean;
  can_create: boolean;
  can_edit: boolean;
  can_delete: boolean;
}

export interface RoleMatrixResponse {
  roles: AppRoleItem[];
  groups?: AppMenuGroupItem[];
  menus: AppMenuItem[];
  permissions: RoleMenuPermissionCell[];
}

export interface NotificationSettingsDto {
  id: number;
  router_id: number | null;
  telegram_enabled: boolean;
  has_telegram_token: boolean;
  telegram_default_chat_id: string;
  telegram_parse_mode: string;
  wa_enabled: boolean;
  wa_provider: string;
  wa_base_url: string;
  wa_session_name: string;
  has_wa_api_key: boolean;
  wa_delay_sec: number;
  notify_on_invoice: boolean;
  notify_on_payment: boolean;
  notify_on_isolir: boolean;
  notify_on_olt_los: boolean;
  notify_on_router_down?: boolean;
  template_invoice: string;
  template_payment: string;
  template_isolir: string;
  updated_at: string;
}

export interface NotificationLogItem {
  id: number;
  router_id: number | null;
  ppp_secret_id: number | null;
  channel: string;
  event_type: string;
  recipient: string;
  message: string;
  status: string;
  error_message: string | null;
  sent_at: string;
}

export interface SubscriptionInvoiceDto {
  id: number;
  tenant_id: number;
  company_code?: string;
  company_name?: string;
  plan_id: number;
  plan_name: string;
  invoice_number: string;
  billing_cycle: string;
  amount: number;
  payment_method: 'transfer' | 'qris' | 'mix' | string;
  qris_payload: string | null;
  payment_reference: string | null;
  status: 'unpaid' | 'pending_verification' | 'paid' | 'void' | string;
  due_date: string;
  paid_at: string | null;
  proof_filename: string | null;
  payer_notes: string;
  admin_notes: string;
  verified_by: string | null;
  created_at: string;
}

export interface PlatformPaymentSettingsDto {
  id: number;
  bank_name: string;
  bank_account_no: string;
  bank_account_name: string;
  qris_merchant_name: string;
  qris_static_string: string;
  qris_image_filename: string | null;
  payment_instructions: string;
  grace_days: number;
  trial_days: number;
  base_domain: string;
  allow_self_register: boolean;
}

export interface MySubscriptionResponse {
  tenant: TenantInfo;
  subscription: TenantSubscriptionDto | null;
  plan: SubscriptionPlanDto | null;
  usage: TenantUsageDto;
  enabled_modules: string[];
  all_modules: PlanModuleMeta[];
  invoices: SubscriptionInvoiceDto[];
  payment_info: {
    bank_name: string;
    bank_account_no: string;
    bank_account_name: string;
    qris_merchant_name: string;
    has_dynamic_qris: boolean;
    qris_image_filename: string | null;
    payment_instructions: string;
    base_domain: string;
  };
}

export interface PlatformOverviewDto {
  total_tenants: number;
  active_tenants: number;
  trial_tenants: number;
  grace_tenants: number;
  suspended_tenants: number;
  pending_invoices: number;
  total_saas_revenue: number;
  plans_count: number;
}

export interface PlatformTenantRow {
  tenant: TenantInfo;
  subscription: TenantSubscriptionDto | null;
  plan_name: string;
  plan_id: number | null;
  usage: TenantUsageDto;
}
