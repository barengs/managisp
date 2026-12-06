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
  sync_status: string;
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
  lat: number | null;
  lang: number | null;
  monthly_price: number | null;
  billing_cycle_day: number | null;
  paid_until: string | null;
  is_isolated: boolean;
  isolated_at: string | null;
  original_profile: string | null;
  auto_isolir_exempt: boolean;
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

export function getToken(): string | null {
  return localStorage.getItem('managisp_token');
}

export function setToken(token: string) {
  localStorage.setItem('managisp_token', token);
}

export function clearToken() {
  localStorage.removeItem('managisp_token');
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
      msg = parsed.description || parsed.error || parsed.message || text;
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

export function formatCurrency(val: number, currency = 'Rp'): string {
  const isIndo = ['rp', 'rp.', 'idr', 'idr.'].includes(currency.toLowerCase());
  if (isIndo) {
    return `${currency} ${Math.round(val).toLocaleString('id-ID')}`;
  }
  return `${currency} ${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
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
