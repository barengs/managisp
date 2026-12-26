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
  journal_entry_id: number | null;
  created_at: string;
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
  description: string;
  status: string;
  memo: string;
  debit: number;
  credit: number;
  running_balance: number;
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
    throw new Error(msg || `HTTP ${res.status}`);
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

export interface EffectiveMenuPermission {
  menu_id: number;
  parent_id: number | null;
  code: string;
  name: string;
  group_name: string;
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
