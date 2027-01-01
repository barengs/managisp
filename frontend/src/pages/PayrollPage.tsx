import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Banknote,
  CheckCircle2,
  FileText,
  Pencil,
  Plus,
  Power,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import {
  api,
  ApiError,
  EmployeeDto,
  FinanceAccount,
  formatCurrency,
  LinkableUserDto,
  PayrollOverviewResponse,
  PayrollRecordDto,
} from '../lib/api';
import { AlertBanner, Modal, PageHeader, RupiahInput, StatCard } from '../components';
import { useAppSelector } from '../store';

type PayrollTab = 'monthly' | 'employees' | 'my_slips';

function isForbiddenOrModuleError(err: unknown): boolean {
  if (err instanceof ApiError && err.status === 403) return true;
  if (err instanceof Error) {
    return /\b(403|forbidden|akses ditolak|permission|tidak termasuk dalam paket)\b/i.test(err.message);
  }
  return false;
}

function roleToPosition(role: string): string {
  switch (role.trim().toLowerCase()) {
    case 'admin':
      return 'Admin';
    case 'kasir':
      return 'Kasir / Billing';
    case 'noc':
      return 'NOC';
    case 'teknisi':
      return 'Teknisi';
    default:
      return 'Staf';
  }
}

const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

function previousPeriodYm(): string {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function formatPeriodLabel(ym: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(ym.trim());
  if (!m) return ym;
  const idx = Number(m[2]) - 1;
  return `${MONTH_NAMES_ID[idx] || m[2]} ${m[1]}`;
}

function lastDayOfPeriodYm(ym: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(ym.trim());
  if (!m) return ym;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const last = new Date(year, month, 0);
  return `${last.getFullYear()}-${String(last.getMonth() + 1).padStart(2, '0')}-${String(last.getDate()).padStart(2, '0')}`;
}

function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const emptyEmpForm = {
  user_id: '',
  employee_code: '',
  full_name: '',
  position: 'Teknisi',
  department: '',
  phone: '',
  bank_name: '',
  bank_account_number: '',
  bank_account_holder: '',
  employment_status: 'active' as 'active' | 'inactive',
  join_date: todayStr(),
  base_salary: '',
  transport_allowance: '',
  meal_allowance: '',
  position_allowance: '',
  default_deduction: '',
  payment_account_id: '',
  notes: '',
};

export const PayrollPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const authProfile = useAppSelector((s) => s.auth.profile);
  const companyName = authProfile?.tenant?.company_name || 'SabaLink';
  const currency = 'Rp';

  const hasAdminPayrollPermission = useMemo(() => {
    if (!authProfile) return false;
    if (authProfile.is_platform_admin) return true;
    const role = (authProfile.role || '').toLowerCase();
    if (role === 'admin' || role === 'kasir') return true;
    const perms = authProfile.permissions || [];
    return perms.some(
      (p) =>
        (p.code === 'finance' && (p.can_view || p.can_create || p.can_edit)) ||
        (p.code === 'payroll' && (p.can_create || p.can_edit || p.can_delete)),
    );
  }, [authProfile]);

  const requestedTab = searchParams.get('tab');
  const [adminAccessDenied, setAdminAccessDenied] = useState(false);
  const canShowAdmin = hasAdminPayrollPermission && !adminAccessDenied;

  const [tab, setTab] = useState<PayrollTab>(() =>
    requestedTab === 'my_slips' ? 'my_slips' : 'monthly',
  );
  const [periodYm, setPeriodYm] = useState(previousPeriodYm());
  const [accounts, setAccounts] = useState<FinanceAccount[]>([]);
  const [overview, setOverview] = useState<PayrollOverviewResponse | null>(null);
  const [employees, setEmployees] = useState<EmployeeDto[]>([]);
  const [linkableUsers, setLinkableUsers] = useState<LinkableUserDto[]>([]);
  const [mySlips, setMySlips] = useState<PayrollRecordDto[]>([]);
  const [showImportModal, setShowImportModal] = useState(false);
  const [selectedImportIds, setSelectedImportIds] = useState<number[]>([]);
  const [importBaseSalary, setImportBaseSalary] = useState('');
  const [empSearch, setEmpSearch] = useState('');
  const [empStatusFilter, setEmpStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Employee modal
  const [showEmpModal, setShowEmpModal] = useState(false);
  const [editingEmp, setEditingEmp] = useState<EmployeeDto | null>(null);
  const [empForm, setEmpForm] = useState(emptyEmpForm);
  const [deleteEmpTarget, setDeleteEmpTarget] = useState<EmployeeDto | null>(null);

  // Edit draft payroll modal
  const [editingRec, setEditingRec] = useState<PayrollRecordDto | null>(null);
  const [draftForm, setDraftForm] = useState({ overtime_bonus: '', deductions_total: '', notes: '' });

  // Pay single / batch modal
  const [payTarget, setPayTarget] = useState<PayrollRecordDto | 'batch' | null>(null);
  const [payForm, setPayForm] = useState({ payment_account_id: '', payment_date: todayStr() });

  // Void modal
  const [voidTarget, setVoidTarget] = useState<PayrollRecordDto | null>(null);
  const [voidReason, setVoidReason] = useState('');

  // Print slip gaji modal
  const [slipTarget, setSlipTarget] = useState<PayrollRecordDto | null>(null);

  const cashAccounts = useMemo(
    () => accounts.filter((a) => a.active && !a.is_header && a.is_cash_bank),
    [accounts],
  );

  useEffect(() => {
    if (requestedTab === 'my_slips' || (authProfile && !canShowAdmin)) {
      setTab('my_slips');
    }
  }, [requestedTab, authProfile, canShowAdmin]);

  const loadAll = async () => {
    setLoading(true);
    setErrMsg(null);
    try {
      // Always load own paid slips independently (available to every active logged-in user)
      const mySlipsPromise = api<PayrollRecordDto[]>('/api/payroll/my-slips');

      if (!hasAdminPayrollPermission) {
        try {
          const sl = await mySlipsPromise;
          setMySlips(sl || []);
        } catch (err: unknown) {
          setMySlips([]);
          setErrMsg(err instanceof Error ? err.message : 'Gagal memuat slip gaji');
        }
        if (authProfile) {
          setTab('my_slips');
        }
        return;
      }

      const sq = empSearch.trim() ? `&search=${encodeURIComponent(empSearch.trim())}` : '';
      const [slRes, accsRes, ovRes, empsRes, usersRes] = await Promise.allSettled([
        mySlipsPromise,
        api<FinanceAccount[]>('/api/finance/accounts'),
        api<PayrollOverviewResponse>(`/api/payroll/records?period_ym=${encodeURIComponent(periodYm)}`),
        api<EmployeeDto[]>(`/api/payroll/employees?status=${empStatusFilter}${sq}`),
        api<LinkableUserDto[]>('/api/payroll/linkable-users'),
      ]);

      let mySlipsOk = false;
      if (slRes.status === 'fulfilled') {
        mySlipsOk = true;
        setMySlips(slRes.value || []);
      } else {
        setMySlips([]);
      }

      const adminResults = [accsRes, ovRes, empsRes, usersRes];
      const hasForbiddenAdmin = adminResults.some(
        (r) => r.status === 'rejected' && isForbiddenOrModuleError(r.reason),
      );
      const nonForbiddenErrors = adminResults
        .filter((r): r is PromiseRejectedResult => r.status === 'rejected' && !isForbiddenOrModuleError(r.reason))
        .map((r) => (r.reason instanceof Error ? r.reason.message : 'Gagal memuat data penggajian'));

      if (hasForbiddenAdmin) {
        setAdminAccessDenied(true);
        setAccounts([]);
        setOverview(null);
        setEmployees([]);
        setLinkableUsers([]);
        setTab('my_slips');
        if (!mySlipsOk && slRes.status === 'rejected') {
          setErrMsg(slRes.reason instanceof Error ? slRes.reason.message : 'Gagal memuat slip gaji');
        } else if (nonForbiddenErrors.length > 0) {
          setErrMsg(nonForbiddenErrors[0]);
        }
        return;
      }

      setAdminAccessDenied(false);
      if (accsRes.status === 'fulfilled') {
        const accs = accsRes.value;
        setAccounts(accs);
        if (!payForm.payment_account_id) {
          const bank =
            accs.find((a) => a.active && !a.is_header && a.code === '1103') ||
            accs.find((a) => a.active && !a.is_header && a.is_cash_bank);
          if (bank) setPayForm((p) => ({ ...p, payment_account_id: String(bank.id) }));
        }
      }
      if (ovRes.status === 'fulfilled') setOverview(ovRes.value);
      if (empsRes.status === 'fulfilled') setEmployees(empsRes.value);
      if (usersRes.status === 'fulfilled') setLinkableUsers(usersRes.value);

      if (nonForbiddenErrors.length > 0) {
        setErrMsg(nonForbiddenErrors[0]);
      } else if (!mySlipsOk && slRes.status === 'rejected') {
        setErrMsg(slRes.reason instanceof Error ? slRes.reason.message : 'Gagal memuat slip gaji');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periodYm, empStatusFilter, hasAdminPayrollPermission]);

  const summary = overview?.summary;

  const openCreateEmp = () => {
    setEditingEmp(null);
    setEmpForm({
      ...emptyEmpForm,
      payment_account_id: cashAccounts[0] ? String(cashAccounts[0].id) : '',
    });
    setShowEmpModal(true);
  };

  const openEditEmp = (e: EmployeeDto) => {
    setEditingEmp(e);
    setEmpForm({
      user_id: e.user_id ? String(e.user_id) : '',
      employee_code: e.employee_code,
      full_name: e.full_name,
      position: e.position,
      department: e.department || '',
      phone: e.phone,
      bank_name: e.bank_name,
      bank_account_number: e.bank_account_number,
      bank_account_holder: e.bank_account_holder,
      employment_status: e.employment_status,
      join_date: e.join_date || '',
      base_salary: e.base_salary ? String(e.base_salary) : '',
      transport_allowance: e.transport_allowance ? String(e.transport_allowance) : '',
      meal_allowance: e.meal_allowance ? String(e.meal_allowance) : '',
      position_allowance: e.position_allowance ? String(e.position_allowance) : '',
      default_deduction: e.default_deduction ? String(e.default_deduction) : '',
      payment_account_id: e.payment_account_id ? String(e.payment_account_id) : '',
      notes: e.notes,
    });
    setShowEmpModal(true);
  };

  const statusBadge = (status: PayrollRecordDto['status']) => {
    if (status === 'paid') {
      return <span className="px-2 py-0.5 rounded-xs text-[10px] font-semibold bg-emerald-950 text-emerald-300 border border-emerald-800/70">Lunas</span>;
    }
    if (status === 'approved') {
      return <span className="px-2 py-0.5 rounded-xs text-[10px] font-semibold bg-sky-950 text-sky-300 border border-sky-800/70">Diakui (Utang Gaji)</span>;
    }
    if (status === 'void') {
      return <span className="px-2 py-0.5 rounded-xs text-[10px] bg-rose-950 text-rose-300 border border-rose-800/70">Void</span>;
    }
    return <span className="px-2 py-0.5 rounded-xs text-[10px] font-semibold bg-amber-950 text-amber-300 border border-amber-800/70">Draft</span>;
  };

  return (
    <div className="space-y-5">
      <div className="no-print">
        <PageHeader
          title={canShowAdmin ? 'Penggajian Karyawan (Payroll)' : 'Slip Gaji Saya'}
          subtitle={
            canShowAdmin
              ? 'Kelola data karyawan, generate gaji bulanan anti-dobel, bayar otomatis ke COA 5104 Beban Gaji & cetak slip gaji.'
              : 'Lihat dan cetak riwayat slip gaji Anda yang sudah dibayarkan.'
          }
          icon={<Users className="w-6 h-6 text-sky-400" />}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {canShowAdmin && (
                <div className="flex gap-1 bg-slate-900 p-1 rounded-xs border border-slate-800 text-xs">
                  <button
                    onClick={() => setTab('monthly')}
                    className={`px-3 py-1.5 rounded-xs font-medium cursor-pointer ${
                      tab === 'monthly' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Penggajian Bulanan
                  </button>
                  <button
                    onClick={() => setTab('employees')}
                    className={`px-3 py-1.5 rounded-xs font-medium cursor-pointer ${
                      tab === 'employees' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Data Karyawan &amp; Gaji
                  </button>
                  <button
                    onClick={() => setTab('my_slips')}
                    className={`px-3 py-1.5 rounded-xs font-medium cursor-pointer ${
                      tab === 'my_slips' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Slip Gaji Saya
                  </button>
                </div>
              )}
              <button
                onClick={() => loadAll()}
                disabled={loading}
                className="flex items-center gap-1 px-3 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 text-xs cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
              </button>
            </div>
          }
        />
      </div>

      {errMsg && <AlertBanner variant="error" message={errMsg} onDismiss={() => setErrMsg(null)} />}
      {msg && <AlertBanner variant="info" message={msg} onDismiss={() => setMsg(null)} />}

      {/* KPI Ringkas (khusus admin/keuangan) */}
      {canShowAdmin && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 no-print">
          <StatCard
            label="Karyawan Aktif"
            value={`${summary?.active_employees || 0} orang`}
            tone="sky"
          />
          <StatCard
            label={`Draft (${summary?.draft_count || 0})`}
            value={formatCurrency(summary?.draft_total || 0, currency)}
            tone="amber"
          />
          <StatCard
            label={`Diakui / Utang Gaji (${summary?.approved_count || 0})`}
            value={formatCurrency(summary?.approved_total || 0, currency)}
            tone="sky"
          />
          <StatCard
            label={`Lunas (${summary?.paid_count || 0})`}
            value={formatCurrency(summary?.paid_total || 0, currency)}
            tone="emerald"
          />
          <StatCard
            label={`Total Beban (${periodYm})`}
            value={formatCurrency(summary?.total_expense_month || 0, currency)}
            tone="sky"
          />
        </div>
      )}

      {/* TAB 1: PENGGAJIAN BULANAN */}
      {canShowAdmin && tab === 'monthly' && (
        <div className="space-y-4 no-print">
          <div className="bg-slate-900 border border-slate-800 rounded-xs p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-slate-400">Periode Gaji:</span>
                <input
                  type="month"
                  value={periodYm}
                  onChange={(e) => setPeriodYm(e.target.value)}
                  className="px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
                />
              </div>
              <div className="text-[11px] text-slate-400">
                Periode kerja: <strong className="text-slate-200">{formatPeriodLabel(periodYm)}</strong> (umumnya dibayar di awal bulan berikutnya)
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={async () => {
                  setErrMsg(null);
                  try {
                    const res = await api<{ created_count: number; skipped_count: number }>(
                      '/api/payroll/generate',
                      { method: 'POST', body: JSON.stringify({ period_ym: periodYm }) },
                    );
                    setMsg(
                      `Payroll ${periodYm}: ${res.created_count} draft dibuat, ${res.skipped_count} dilewati (sudah ada).`,
                    );
                    await loadAll();
                  } catch (err: unknown) {
                    setErrMsg(err instanceof Error ? err.message : 'Gagal generate payroll');
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 text-white font-semibold cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" /> Generate Payroll
              </button>
              <button
                disabled={(summary?.draft_count || 0) === 0}
                onClick={async () => {
                  setErrMsg(null);
                  try {
                    const res = await api<{ approved_count: number; total_approved: number; skipped_count: number }>(
                      '/api/payroll/approve-batch',
                      { method: 'POST', body: JSON.stringify({ period_ym: periodYm }) },
                    );
                    setMsg(
                      `Disetujui ${res.approved_count} draft (${formatCurrency(res.total_approved, currency)}) — jurnal akrual Dr 5104 / Cr 2103 bertanggal ${lastDayOfPeriodYm(periodYm)}.`,
                    );
                    await loadAll();
                  } catch (err: unknown) {
                    setErrMsg(err instanceof Error ? err.message : 'Gagal menyetujui draft payroll');
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xs bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-semibold cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" /> Setujui Semua Draft ({summary?.draft_count || 0})
              </button>
              <button
                disabled={(summary?.draft_count || 0) + (summary?.approved_count || 0) === 0}
                onClick={() => {
                  setPayTarget('batch');
                  setPayForm((p) => ({ ...p, payment_date: todayStr() }));
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xs bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-semibold cursor-pointer"
              >
                <Banknote className="w-3.5 h-3.5" /> Bayar Semua ({(summary?.draft_count || 0) + (summary?.approved_count || 0)})
              </button>
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="p-3">Karyawan</th>
                    <th className="p-3 text-right">Pokok &amp; Tunjangan</th>
                    <th className="p-3 text-right">Lembur / Bonus</th>
                    <th className="p-3 text-right">Potongan</th>
                    <th className="p-3 text-right">Gaji Bersih</th>
                    <th className="p-3">Status &amp; Jurnal</th>
                    <th className="p-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {(overview?.records || []).map((r) => {
                    const allowSum = r.transport_allowance + r.meal_allowance + r.position_allowance;
                    return (
                      <tr key={r.id} className={r.status === 'void' ? 'opacity-50' : ''}>
                        <td className="p-3">
                          <div className="font-semibold text-white">{r.full_name}</div>
                          <div className="text-[11px] text-slate-400 font-mono">
                            {r.employee_code} • {r.position}
                          </div>
                          {r.bank_account_number && (
                            <div className="text-[10px] text-slate-500">
                              {r.bank_name} {r.bank_account_number}
                            </div>
                          )}
                        </td>
                        <td className="p-3 text-right font-mono">
                          <div className="text-slate-100">{formatCurrency(r.base_salary, currency)}</div>
                          {allowSum > 0 && (
                            <div className="text-[10px] text-slate-400">
                              +{formatCurrency(allowSum, currency)} tunj.
                            </div>
                          )}
                        </td>
                        <td className="p-3 text-right font-mono text-emerald-300">
                          {r.overtime_bonus > 0 ? `+${formatCurrency(r.overtime_bonus, currency)}` : '—'}
                        </td>
                        <td className="p-3 text-right font-mono text-rose-300">
                          {r.deductions_total > 0 ? `-${formatCurrency(r.deductions_total, currency)}` : '—'}
                        </td>
                        <td className="p-3 text-right font-mono font-bold text-white">
                          {formatCurrency(r.net_salary, currency)}
                        </td>
                        <td className="p-3 space-y-1">
                          <div>{statusBadge(r.status)}</div>
                          {r.accrual_journal_entry_number && (
                            <div className="font-mono text-[10px] text-indigo-300">
                              Akrual: {r.accrual_journal_entry_number}
                            </div>
                          )}
                          {r.journal_entry_number && (
                            <div className="font-mono text-[10px] text-emerald-400">
                              Bayar: {r.journal_entry_number}
                            </div>
                          )}
                          {r.payment_date && (
                            <div className="text-[10px] text-slate-400">
                              Tgl bayar: <span className="font-mono">{r.payment_date}</span>
                            </div>
                          )}
                        </td>
                        <td className="p-3 text-right whitespace-nowrap">
                          <div className="inline-flex flex-col items-end gap-1">
                            {r.status === 'draft' && (
                              <div className="flex flex-wrap items-center justify-end gap-1.5">
                                <button
                                  onClick={() => {
                                    setEditingRec(r);
                                    setDraftForm({
                                      overtime_bonus: r.overtime_bonus ? String(r.overtime_bonus) : '',
                                      deductions_total: r.deductions_total ? String(r.deductions_total) : '',
                                      notes: r.notes,
                                    });
                                  }}
                                  className="text-sky-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Pencil className="w-3 h-3" /> Edit
                                </button>
                                <button
                                  onClick={async () => {
                                    setErrMsg(null);
                                    try {
                                      const res = await api<{ accrual_journal_entry_number?: string }>(
                                        `/api/payroll/records/${r.id}/approve`,
                                        { method: 'POST' },
                                      );
                                      setMsg(
                                        `Payroll ${r.full_name} disetujui & diakui sebagai hutang gaji (${res.accrual_journal_entry_number || 'OK'}).`,
                                      );
                                      await loadAll();
                                    } catch (err: unknown) {
                                      setErrMsg(err instanceof Error ? err.message : 'Gagal menyetujui payroll');
                                    }
                                  }}
                                  className="px-2 py-0.5 rounded-xs bg-indigo-600 hover:bg-indigo-500 text-white font-semibold cursor-pointer inline-flex items-center gap-1"
                                >
                                  <CheckCircle2 className="w-3 h-3" /> Setujui &amp; Akui Beban
                                </button>
                                <button
                                  onClick={() => {
                                    setPayTarget(r);
                                    setPayForm({
                                      payment_account_id: r.payment_account_id
                                        ? String(r.payment_account_id)
                                        : cashAccounts[0]
                                        ? String(cashAccounts[0].id)
                                        : '',
                                      payment_date: todayStr(),
                                    });
                                  }}
                                  className="px-2 py-0.5 rounded-xs bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer inline-flex items-center gap-1"
                                >
                                  <Banknote className="w-3 h-3" /> Bayar
                                </button>
                              </div>
                            )}
                            {r.status === 'approved' && (
                              <button
                                onClick={() => {
                                  setPayTarget(r);
                                  setPayForm({
                                    payment_account_id: r.payment_account_id
                                      ? String(r.payment_account_id)
                                      : cashAccounts[0]
                                      ? String(cashAccounts[0].id)
                                      : '',
                                    payment_date: todayStr(),
                                  });
                                }}
                                className="px-2 py-0.5 rounded-xs bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer inline-flex items-center gap-1"
                              >
                                <Banknote className="w-3 h-3" /> Bayar (Lunasi Hutang)
                              </button>
                            )}
                            <div className="flex items-center gap-2">
                              <button
                                onClick={() => setSlipTarget(r)}
                                className="text-slate-300 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Printer className="w-3 h-3" /> Slip
                              </button>
                              {r.status !== 'void' && (
                                <button
                                  onClick={() => {
                                    setVoidTarget(r);
                                    setVoidReason('');
                                  }}
                                  className="text-rose-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <RotateCcw className="w-3 h-3" /> Void
                                </button>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {(overview?.records.length || 0) === 0 && (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-slate-500">
                        Belum ada data payroll periode {periodYm}. Klik &ldquo;Generate Payroll Bulan Ini&rdquo; setelah menambahkan data karyawan aktif.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: DATA KARYAWAN & GAJI */}
      {canShowAdmin && tab === 'employees' && (
        <div className="space-y-4 no-print">
          <div className="bg-slate-900 border border-slate-800 rounded-xs p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2" />
                <input
                  type="text"
                  placeholder="Cari nama, NIK, jabatan..."
                  value={empSearch}
                  onChange={(e) => setEmpSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') loadAll();
                  }}
                  className="pl-8 pr-3 py-1.5 w-56 rounded-xs bg-slate-950 border border-slate-700"
                />
              </div>
              <select
                value={empStatusFilter}
                onChange={(e) => setEmpStatusFilter(e.target.value as typeof empStatusFilter)}
                className="px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
              >
                <option value="all">Semua Status</option>
                <option value="active">Aktif</option>
                <option value="inactive">Nonaktif</option>
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => {
                  const unlinked = linkableUsers.filter((u) => !u.linked_employee_id).map((u) => u.id);
                  setSelectedImportIds(unlinked);
                  setImportBaseSalary('');
                  setShowImportModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sky-300 font-medium cursor-pointer"
              >
                <UserPlus className="w-4 h-4" /> Tarik dari Daftar User
              </button>
              <button
                onClick={openCreateEmp}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 text-white font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Tambah Karyawan
              </button>
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="p-3">Kode &amp; Nama</th>
                    <th className="p-3">Jabatan &amp; Kontak</th>
                    <th className="p-3">Rekening Bank</th>
                    <th className="p-3 text-right">Gaji Pokok</th>
                    <th className="p-3 text-right">Estimasi Bersih</th>
                    <th className="p-3">Status</th>
                    <th className="p-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {employees.map((e) => {
                    const estNet = Math.max(
                      0,
                      e.base_salary + e.transport_allowance + e.meal_allowance + e.position_allowance - e.default_deduction,
                    );
                    return (
                      <tr key={e.id} className={e.employment_status === 'inactive' ? 'opacity-60' : ''}>
                        <td className="p-3">
                          <div className="font-semibold text-white">{e.full_name}</div>
                          <div className="font-mono text-[11px] text-slate-400">{e.employee_code}</div>
                          {e.linked_user_username && (
                            <div className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs text-[10px] bg-sky-950/80 border border-sky-800/60 text-sky-300 font-mono">
                              @{e.linked_user_username}
                              {e.linked_user_role ? ` · ${e.linked_user_role}` : ''}
                            </div>
                          )}
                        </td>
                        <td className="p-3">
                          <div>{e.position}{e.department ? ` • ${e.department}` : ''}</div>
                          {e.phone && <div className="text-[11px] text-slate-400">{e.phone}</div>}
                        </td>
                        <td className="p-3 text-[11px]">
                          {e.bank_account_number ? (
                            <>
                              <div className="text-slate-200">{e.bank_name} — <span className="font-mono">{e.bank_account_number}</span></div>
                              <div className="text-slate-400">a.n. {e.bank_account_holder || e.full_name}</div>
                            </>
                          ) : (
                            <span className="text-slate-500">—</span>
                          )}
                        </td>
                        <td className="p-3 text-right font-mono">{formatCurrency(e.base_salary, currency)}</td>
                        <td className="p-3 text-right font-mono font-bold text-emerald-300">
                          {formatCurrency(estNet, currency)}
                        </td>
                        <td className="p-3">
                          <span
                            className={`px-2 py-0.5 rounded-xs text-[10px] font-medium ${
                              e.employment_status === 'active'
                                ? 'bg-emerald-950 text-emerald-300 border border-emerald-800/60'
                                : 'bg-slate-800 text-slate-400'
                            }`}
                          >
                            {e.employment_status === 'active' ? 'Aktif' : 'Nonaktif'}
                          </span>
                        </td>
                        <td className="p-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button onClick={() => openEditEmp(e)} className="text-sky-400 hover:underline inline-flex items-center gap-1 cursor-pointer">
                              <Pencil className="w-3 h-3" /> Edit
                            </button>
                            <button
                              onClick={async () => {
                                await api(`/api/payroll/employees/${e.id}/toggle`, { method: 'POST' });
                                await loadAll();
                              }}
                              className="text-amber-300 hover:underline inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Power className="w-3 h-3" /> {e.employment_status === 'active' ? 'Nonaktif' : 'Aktifkan'}
                            </button>
                            <button
                              onClick={() => setDeleteEmpTarget(e)}
                              className="text-rose-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" /> Hapus
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {employees.length === 0 && (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-slate-500">
                        Belum ada data karyawan.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: SLIP GAJI SAYA */}
      {(!canShowAdmin || tab === 'my_slips') && (
        <div className="bg-slate-900 border border-slate-800 rounded-xs overflow-hidden no-print">
          <div className="p-4 border-b border-slate-800 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <FileText className="w-4 h-4 text-emerald-400" /> Slip Gaji Saya (Sudah Dibayar)
              </h3>
              <p className="text-[11px] text-slate-400">
                Menampilkan riwayat slip gaji berstatus Dibayar milik akun yang sedang login.
              </p>
            </div>
            <span className="text-xs text-slate-400">{mySlips.length} slip</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="p-3">Periode</th>
                  <th className="p-3">Karyawan</th>
                  <th className="p-3 text-right">Gaji Bruto</th>
                  <th className="p-3 text-right">Potongan</th>
                  <th className="p-3 text-right">Gaji Bersih</th>
                  <th className="p-3">Ref. Jurnal</th>
                  <th className="p-3 text-right">Cetak</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {mySlips.map((s) => (
                  <tr key={s.id}>
                    <td className="p-3 font-mono font-semibold text-white">{s.period_ym}</td>
                    <td className="p-3">
                      <div className="text-slate-100">{s.full_name}</div>
                      <div className="text-[10px] text-slate-400">{s.employee_code} • {s.position}</div>
                    </td>
                    <td className="p-3 text-right font-mono">{formatCurrency(s.gross_salary, currency)}</td>
                    <td className="p-3 text-right font-mono text-rose-300">
                      {s.deductions_total > 0 ? `-${formatCurrency(s.deductions_total, currency)}` : '—'}
                    </td>
                    <td className="p-3 text-right font-mono font-bold text-emerald-300">
                      {formatCurrency(s.net_salary, currency)}
                    </td>
                    <td className="p-3 font-mono text-[11px] space-y-0.5">
                      {s.accrual_journal_entry_number && (
                        <div className="text-indigo-300">Akrual: {s.accrual_journal_entry_number}</div>
                      )}
                      {s.journal_entry_number && (
                        <div className="text-emerald-400">Bayar: {s.journal_entry_number}</div>
                      )}
                      {s.payment_date && (
                        <div className="text-[10px] text-slate-400">Tgl bayar: {s.payment_date}</div>
                      )}
                      {!s.accrual_journal_entry_number && !s.journal_entry_number && '—'}
                    </td>
                    <td className="p-3 text-right">
                      <button
                        onClick={() => setSlipTarget(s)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xs bg-sky-600 hover:bg-sky-500 text-white font-medium cursor-pointer"
                      >
                        <Printer className="w-3 h-3" /> Cetak Slip
                      </button>
                    </td>
                  </tr>
                ))}
                {mySlips.length === 0 && (
                  <tr>
                    <td colSpan={7} className="p-6 text-center text-slate-500">
                      Belum ada slip gaji yang dibayarkan untuk akun Anda (pastikan akun login sudah tertaut ke profil karyawan).
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MODAL TARIK DARI DAFTAR USER */}
      <Modal
        open={showImportModal}
        onClose={() => setShowImportModal(false)}
        title="Tarik Karyawan dari Daftar User"
        subtitle="Pilih akun user yang belum memiliki profil karyawan untuk diimpor otomatis (idempoten)."
        maxWidthClass="max-w-lg"
      >
        <div className="space-y-4 text-xs">
          {(() => {
            const unlinked = linkableUsers.filter((u) => !u.linked_employee_id);
            if (unlinked.length === 0) {
              return (
                <div className="p-4 rounded-xs bg-slate-950 border border-slate-800 text-center text-slate-400">
                  Semua akun user di perusahaan ini sudah tertaut ke profil karyawan.
                </div>
              );
            }
            return (
              <div className="space-y-2 max-h-60 overflow-y-auto border border-slate-800 rounded-xs divide-y divide-slate-800">
                {unlinked.map((u) => {
                  const checked = selectedImportIds.includes(u.id);
                  return (
                    <label key={u.id} className="flex items-center gap-3 p-2.5 hover:bg-slate-800/40 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedImportIds((prev) =>
                            checked ? prev.filter((id) => id !== u.id) : [...prev, u.id],
                          )
                        }
                      />
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-white">{u.full_name || u.username}</div>
                        <div className="font-mono text-[11px] text-slate-400">@{u.username} • {u.role}</div>
                      </div>
                    </label>
                  );
                })}
              </div>
            );
          })()}

          <div>
            <label className="block text-xs text-slate-400 mb-1">Gaji Pokok Default (opsional, {currency})</label>
            <RupiahInput
              value={importBaseSalary}
              onChange={setImportBaseSalary}
              placeholder="0 (dapat diedit per karyawan)"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
            <button onClick={() => setShowImportModal(false)} className="px-4 py-2 rounded-xs bg-slate-800 cursor-pointer">
              Batal
            </button>
            <button
              disabled={selectedImportIds.length === 0}
              onClick={async () => {
                setErrMsg(null);
                try {
                  const res = await api<{ created_count: number; skipped_count: number; created_codes: string[] }>(
                    '/api/payroll/employees/import-users',
                    {
                      method: 'POST',
                      body: JSON.stringify({
                        user_ids: selectedImportIds,
                        default_base_salary: importBaseSalary ? Number(importBaseSalary) : 0,
                      }),
                    },
                  );
                  setMsg(
                    `Berhasil mengimpor ${res.created_count} karyawan${res.created_codes.length ? ` (${res.created_codes.join(', ')})` : ''}, ${res.skipped_count} dilewati.`,
                  );
                  setShowImportModal(false);
                  await loadAll();
                } catch (err: unknown) {
                  setErrMsg(err instanceof Error ? err.message : 'Gagal mengimpor user');
                }
              }}
              className="px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white font-semibold cursor-pointer"
            >
              Import {selectedImportIds.length} User
            </button>
          </div>
        </div>
      </Modal>

      {/* MODAL TAMBAH / EDIT KARYAWAN */}
      <Modal
        open={showEmpModal}
        onClose={() => setShowEmpModal(false)}
        title={editingEmp ? `Edit Karyawan: ${editingEmp.full_name}` : 'Tambah Karyawan Baru'}
        maxWidthClass="max-w-2xl"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setErrMsg(null);
            try {
              const body = {
                user_id: empForm.user_id ? Number(empForm.user_id) : null,
                employee_code: empForm.employee_code,
                full_name: empForm.full_name,
                position: empForm.position,
                department: empForm.department || null,
                phone: empForm.phone,
                bank_name: empForm.bank_name,
                bank_account_number: empForm.bank_account_number,
                bank_account_holder: empForm.bank_account_holder,
                employment_status: empForm.employment_status,
                join_date: empForm.join_date,
                base_salary: Number(empForm.base_salary) || 0,
                transport_allowance: Number(empForm.transport_allowance) || 0,
                meal_allowance: Number(empForm.meal_allowance) || 0,
                position_allowance: Number(empForm.position_allowance) || 0,
                default_deduction: Number(empForm.default_deduction) || 0,
                payment_account_id: empForm.payment_account_id ? Number(empForm.payment_account_id) : null,
                notes: empForm.notes,
              };
              if (editingEmp) {
                await api(`/api/payroll/employees/${editingEmp.id}`, {
                  method: 'PUT',
                  body: JSON.stringify(body),
                });
                setMsg(`Data karyawan "${empForm.full_name}" diperbarui.`);
              } else {
                await api('/api/payroll/employees', {
                  method: 'POST',
                  body: JSON.stringify(body),
                });
                setMsg(`Karyawan "${empForm.full_name}" berhasil ditambahkan.`);
              }
              setShowEmpModal(false);
              await loadAll();
            } catch (err: unknown) {
              setErrMsg(err instanceof Error ? err.message : 'Gagal menyimpan karyawan');
            }
          }}
          className="grid grid-cols-1 md:grid-cols-2 gap-3.5 text-sm"
        >
          <div className="md:col-span-2">
            <label className="block text-xs text-slate-400 mb-1">Akun User Login (Opsional — untuk Slip Gaji Mandiri &amp; Delegasi PSB)</label>
            <select
              value={empForm.user_id}
              onChange={(e) => {
                const val = e.target.value;
                const matched = linkableUsers.find((u) => String(u.id) === val);
                setEmpForm((prev) => ({
                  ...prev,
                  user_id: val,
                  full_name: prev.full_name.trim() ? prev.full_name : matched?.full_name || matched?.username || '',
                  position:
                    prev.position.trim() && prev.position !== 'Teknisi'
                      ? prev.position
                      : matched
                      ? roleToPosition(matched.role)
                      : prev.position,
                }));
              }}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            >
              <option value="">— Tanpa Tautan Akun Login —</option>
              {linkableUsers
                .filter((u) => !u.linked_employee_id || (editingEmp && u.linked_employee_id === editingEmp.id))
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    @{u.username} — {u.full_name || u.username} ({u.role})
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Kode / NIK *</label>
            <input required value={empForm.employee_code} onChange={(e) => setEmpForm({ ...empForm, employee_code: e.target.value })} placeholder="EMP-001" className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono uppercase" />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Nama Lengkap *</label>
            <input required value={empForm.full_name} onChange={(e) => setEmpForm({ ...empForm, full_name: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Jabatan *</label>
            <input required value={empForm.position} onChange={(e) => setEmpForm({ ...empForm, position: e.target.value })} placeholder="Teknisi / NOC / Admin / CS" className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Departemen (opsional)</label>
            <input value={empForm.department} onChange={(e) => setEmpForm({ ...empForm, department: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">No. HP</label>
            <input value={empForm.phone} onChange={(e) => setEmpForm({ ...empForm, phone: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Tanggal Masuk</label>
            <input type="date" value={empForm.join_date} onChange={(e) => setEmpForm({ ...empForm, join_date: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Gaji Pokok ({currency}) *</label>
            <RupiahInput required value={empForm.base_salary} onChange={(d) => setEmpForm({ ...empForm, base_salary: d })} />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Tunjangan Transport ({currency})</label>
            <RupiahInput value={empForm.transport_allowance} onChange={(d) => setEmpForm({ ...empForm, transport_allowance: d })} />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Tunjangan Makan ({currency})</label>
            <RupiahInput value={empForm.meal_allowance} onChange={(d) => setEmpForm({ ...empForm, meal_allowance: d })} />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Tunjangan Jabatan ({currency})</label>
            <RupiahInput value={empForm.position_allowance} onChange={(d) => setEmpForm({ ...empForm, position_allowance: d })} />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Potongan Default ({currency})</label>
            <RupiahInput value={empForm.default_deduction} onChange={(d) => setEmpForm({ ...empForm, default_deduction: d })} />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Akun Kas/Bank Default</label>
            <select value={empForm.payment_account_id} onChange={(e) => setEmpForm({ ...empForm, payment_account_id: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700">
              <option value="">Default (1103 Rekening Bank)</option>
              {cashAccounts.map((a) => (
                <option key={a.id} value={a.id}>{a.code} — {a.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Nama Bank</label>
            <input value={empForm.bank_name} onChange={(e) => setEmpForm({ ...empForm, bank_name: e.target.value })} placeholder="BRI / BCA / Mandiri" className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Nomor Rekening</label>
            <input value={empForm.bank_account_number} onChange={(e) => setEmpForm({ ...empForm, bank_account_number: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono" />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs text-slate-400 mb-1">Nama Pemilik Rekening</label>
            <input value={empForm.bank_account_holder} onChange={(e) => setEmpForm({ ...empForm, bank_account_holder: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
          </div>
          <div className="md:col-span-2 flex justify-end gap-2 pt-3 border-t border-slate-800">
            <button type="button" onClick={() => setShowEmpModal(false)} className="px-4 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 cursor-pointer">Batal</button>
            <button type="submit" className="px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 text-white font-semibold cursor-pointer">Simpan</button>
          </div>
        </form>
      </Modal>

      {/* MODAL EDIT DRAFT */}
      <Modal
        open={Boolean(editingRec)}
        onClose={() => setEditingRec(null)}
        title={editingRec ? `Edit Draft Gaji: ${editingRec.full_name}` : ''}
        subtitle={editingRec ? `Periode ${editingRec.period_ym}` : ''}
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!editingRec) return;
            try {
              await api(`/api/payroll/records/${editingRec.id}`, {
                method: 'PUT',
                body: JSON.stringify({
                  overtime_bonus: Number(draftForm.overtime_bonus) || 0,
                  deductions_total: Number(draftForm.deductions_total) || 0,
                  notes: draftForm.notes,
                }),
              });
              setMsg(`Draft gaji ${editingRec.full_name} berhasil diperbarui.`);
              setEditingRec(null);
              await loadAll();
            } catch (err: unknown) {
              setErrMsg(err instanceof Error ? err.message : 'Gagal memperbarui draft');
            }
          }}
          className="space-y-4 text-sm"
        >
          <div>
            <label className="block text-xs text-slate-400 mb-1">Lembur / Bonus ({currency})</label>
            <RupiahInput value={draftForm.overtime_bonus} onChange={(d) => setDraftForm({ ...draftForm, overtime_bonus: d })} />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Total Potongan ({currency})</label>
            <RupiahInput value={draftForm.deductions_total} onChange={(d) => setDraftForm({ ...draftForm, deductions_total: d })} />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Catatan</label>
            <input value={draftForm.notes} onChange={(e) => setDraftForm({ ...draftForm, notes: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
            <button type="button" onClick={() => setEditingRec(null)} className="px-4 py-2 rounded-xs bg-slate-800 cursor-pointer">Batal</button>
            <button type="submit" className="px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 text-white font-semibold cursor-pointer">Simpan</button>
          </div>
        </form>
      </Modal>

      {/* MODAL BAYAR GAJI (SATUAN / BATCH) */}
      <Modal
        open={Boolean(payTarget)}
        onClose={() => setPayTarget(null)}
        title={payTarget === 'batch' ? `Bayar Semua Draft / Diakui (${periodYm})` : payTarget ? `Bayar Gaji: ${payTarget.full_name}` : ''}
        subtitle="Sistem otomatis menyesuaikan jurnal akrual (2103 Hutang Gaji) dan pelunasan sesuai status serta tanggal bayar."
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setErrMsg(null);
            try {
              if (payTarget === 'batch') {
                const res = await api<{ paid_count: number; total_paid: number }>('/api/payroll/pay-batch', {
                  method: 'POST',
                  body: JSON.stringify({
                    period_ym: periodYm,
                    payment_account_id: payForm.payment_account_id ? Number(payForm.payment_account_id) : null,
                    payment_date: payForm.payment_date,
                  }),
                });
                setMsg(`${res.paid_count} gaji berhasil dibayar (${formatCurrency(res.total_paid, currency)}).`);
              } else if (payTarget) {
                const res = await api<{ journal_entry_number?: string; accrual_journal_entry_number?: string }>(
                  `/api/payroll/records/${payTarget.id}/pay`,
                  {
                    method: 'POST',
                    body: JSON.stringify({
                      payment_account_id: payForm.payment_account_id ? Number(payForm.payment_account_id) : null,
                      payment_date: payForm.payment_date,
                    }),
                  },
                );
                const info = [
                  res.accrual_journal_entry_number ? `Akrual: ${res.accrual_journal_entry_number}` : null,
                  res.journal_entry_number ? `Bayar: ${res.journal_entry_number}` : null,
                ]
                  .filter(Boolean)
                  .join(' • ');
                setMsg(`Gaji ${payTarget.full_name} berhasil dibayar${info ? ` (${info})` : ''}.`);
              }
              setPayTarget(null);
              await loadAll();
            } catch (err: unknown) {
              setErrMsg(err instanceof Error ? err.message : 'Gagal membayar gaji');
            }
          }}
          className="space-y-4 text-sm"
        >
          {payTarget && payTarget !== 'batch' && (
            <div className="p-3 rounded-xs bg-slate-950 border border-slate-800 flex items-center justify-between text-xs">
              <span className="text-slate-400">Nominal Dibayar (Net)</span>
              <span className="font-mono font-bold text-emerald-400 text-base">
                {formatCurrency(payTarget.net_salary, currency)}
              </span>
            </div>
          )}
          <div>
            <label className="block text-xs text-slate-400 mb-1 flex items-center gap-1">
              <Wallet className="w-3.5 h-3.5" /> Sumber Dana Kas / Bank *
            </label>
            <select required value={payForm.payment_account_id} onChange={(e) => setPayForm({ ...payForm, payment_account_id: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700">
              {cashAccounts.map((a) => (
                <option key={a.id} value={a.id}>{a.code} — {a.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Tanggal Pembayaran *</label>
            <input type="date" required value={payForm.payment_date} onChange={(e) => setPayForm({ ...payForm, payment_date: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
          </div>
          {(() => {
            const payDate = payForm.payment_date || todayStr();
            const payYm = payDate.slice(0, 7);
            const selAcc = cashAccounts.find((a) => String(a.id) === payForm.payment_account_id);
            const cashLabel = selAcc ? `${selAcc.code} ${selAcc.name}` : 'Kas/Bank';
            let preview = '';
            if (payTarget === 'batch') {
              preview =
                payYm !== periodYm
                  ? `Untuk item Diakui: melunasi 2103 Hutang Gaji → ${cashLabel} pada ${payDate}. Untuk item Draft lintas bulan: otomatis buat 2 jurnal atomik (Akrual ${lastDayOfPeriodYm(periodYm)}: Dr 5104 / Cr 2103, lalu Pelunasan ${payDate}: Dr 2103 / Cr ${cashLabel}).`
                  : `Untuk item Diakui: Dr 2103 / Cr ${cashLabel} pada ${payDate}. Untuk item Draft bulan sama: Dr 5104 / Cr ${cashLabel} pada ${payDate}.`;
            } else if (payTarget?.status === 'approved') {
              preview = `Melunasi 2103 Hutang Gaji Karyawan → ${cashLabel} pada ${payDate} (beban gaji tetap tercatat di ${payTarget.period_ym}, tidak dobel).`;
            } else if (payTarget && payYm !== payTarget.period_ym) {
              preview = `2 jurnal atomik lintas bulan: (1) Akrual ${lastDayOfPeriodYm(payTarget.period_ym)} Dr 5104 / Cr 2103, lalu (2) Pelunasan ${payDate} Dr 2103 / Cr ${cashLabel}.`;
            } else {
              preview = `1 jurnal langsung pada ${payDate}: Dr 5104 Beban Gaji / Cr ${cashLabel}.`;
            }
            return (
              <div className="p-2.5 rounded-xs bg-sky-950/50 border border-sky-800/60 text-[11px] text-sky-200">
                <span className="font-semibold text-sky-300">Preview Jurnal:</span> {preview}
              </div>
            );
          })()}
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
            <button type="button" onClick={() => setPayTarget(null)} className="px-4 py-2 rounded-xs bg-slate-800 cursor-pointer">Batal</button>
            <button type="submit" className="px-4 py-2 rounded-xs bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer">Konfirmasi Bayar</button>
          </div>
        </form>
      </Modal>

      {/* MODAL VOID */}
      <Modal
        open={Boolean(voidTarget)}
        onClose={() => setVoidTarget(null)}
        title={voidTarget ? `Void Payroll ${voidTarget.full_name}` : ''}
        subtitle="Jika status sudah Dibayar, jurnal pembalik akan dibuat otomatis agar laporan keuangan tetap akurat."
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!voidTarget) return;
            try {
              await api(`/api/payroll/records/${voidTarget.id}/void`, {
                method: 'POST',
                body: JSON.stringify({ reason: voidReason || 'Koreksi admin' }),
              });
              setMsg(`Payroll ${voidTarget.full_name} berhasil di-void.`);
              setVoidTarget(null);
              await loadAll();
            } catch (err: unknown) {
              setErrMsg(err instanceof Error ? err.message : 'Gagal void payroll');
            }
          }}
          className="space-y-4 text-sm"
        >
          <div>
            <label className="block text-xs text-slate-400 mb-1">Alasan Pembatalan *</label>
            <input required value={voidReason} onChange={(e) => setVoidReason(e.target.value)} placeholder="mis. Revisi lembur / salah input" className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
            <button type="button" onClick={() => setVoidTarget(null)} className="px-4 py-2 rounded-xs bg-slate-800 cursor-pointer">Batal</button>
            <button type="submit" className="px-4 py-2 rounded-xs bg-rose-600 hover:bg-rose-500 text-white font-semibold cursor-pointer">Konfirmasi Void</button>
          </div>
        </form>
      </Modal>

      {/* MODAL HAPUS KARYAWAN */}
      <Modal
        open={Boolean(deleteEmpTarget)}
        onClose={() => setDeleteEmpTarget(null)}
        title={deleteEmpTarget ? `Hapus Karyawan "${deleteEmpTarget.full_name}"?` : ''}
        subtitle="Karyawan dengan riwayat gaji dibayar tidak dapat dihapus (gunakan Nonaktif)."
        maxWidthClass="max-w-md"
      >
        <div className="flex justify-end gap-2 pt-3 border-t border-slate-800 text-sm">
          <button onClick={() => setDeleteEmpTarget(null)} className="px-4 py-2 rounded-xs bg-slate-800 cursor-pointer">Batal</button>
          <button
            onClick={async () => {
              if (!deleteEmpTarget) return;
              try {
                await api(`/api/payroll/employees/${deleteEmpTarget.id}`, { method: 'DELETE' });
                setMsg(`Karyawan "${deleteEmpTarget.full_name}" dihapus.`);
                setDeleteEmpTarget(null);
                await loadAll();
              } catch (err: unknown) {
                setErrMsg(err instanceof Error ? err.message : 'Gagal menghapus karyawan');
              }
            }}
            className="px-4 py-2 rounded-xs bg-rose-600 hover:bg-rose-500 text-white font-semibold cursor-pointer"
          >
            Hapus
          </button>
        </div>
      </Modal>

      {/* MODAL SLIP GAJI SIAP CETAK / PDF */}
      {slipTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" onClick={() => setSlipTarget(null)}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white text-slate-900 rounded-xs shadow-2xl p-6 space-y-4 text-xs"
          >
            <div className="border-b border-slate-300 pb-3 flex items-start justify-between">
              <div>
                <div className="text-lg font-bold text-slate-900">{companyName}</div>
                <div className="text-xs font-semibold text-sky-700 uppercase">SLIP GAJI KARYAWAN</div>
              </div>
              <div className="text-right">
                <div className="font-mono font-bold">Periode {slipTarget.period_ym}</div>
                <div className="text-[11px] uppercase font-semibold text-slate-500">
                  {slipTarget.status === 'paid'
                    ? 'LUNAS'
                    : slipTarget.status === 'approved'
                    ? 'DIAKUI (UTANG GAJI)'
                    : slipTarget.status.toUpperCase()}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div><span className="text-slate-500">Nama:</span> <strong>{slipTarget.full_name}</strong></div>
              <div><span className="text-slate-500">NIK:</span> <strong className="font-mono">{slipTarget.employee_code}</strong></div>
              <div><span className="text-slate-500">Jabatan:</span> {slipTarget.position}</div>
              <div><span className="text-slate-500">Bank:</span> {slipTarget.bank_name ? `${slipTarget.bank_name} ${slipTarget.bank_account_number}` : '—'}</div>
            </div>

            <div className="border border-slate-200 rounded-xs divide-y divide-slate-200">
              <div className="flex justify-between p-2"><span>Gaji Pokok</span><span className="font-mono">{formatCurrency(slipTarget.base_salary, currency)}</span></div>
              <div className="flex justify-between p-2"><span>Tunjangan Transport</span><span className="font-mono">{formatCurrency(slipTarget.transport_allowance, currency)}</span></div>
              <div className="flex justify-between p-2"><span>Tunjangan Makan</span><span className="font-mono">{formatCurrency(slipTarget.meal_allowance, currency)}</span></div>
              <div className="flex justify-between p-2"><span>Tunjangan Jabatan</span><span className="font-mono">{formatCurrency(slipTarget.position_allowance, currency)}</span></div>
              <div className="flex justify-between p-2"><span>Lembur / Bonus</span><span className="font-mono">{formatCurrency(slipTarget.overtime_bonus, currency)}</span></div>
              <div className="flex justify-between p-2 bg-slate-50 font-semibold"><span>Total Bruto</span><span className="font-mono">{formatCurrency(slipTarget.gross_salary, currency)}</span></div>
              <div className="flex justify-between p-2 text-rose-700"><span>Potongan</span><span className="font-mono">-{formatCurrency(slipTarget.deductions_total, currency)}</span></div>
              <div className="flex justify-between p-2.5 bg-slate-100 text-sm font-bold">
                <span>GAJI BERSIH (DITERIMA)</span>
                <span className="font-mono text-emerald-700">{formatCurrency(slipTarget.net_salary, currency)}</span>
              </div>
            </div>

            {(slipTarget.accrual_journal_entry_number || slipTarget.journal_entry_number || slipTarget.payment_date) && (
              <div className="text-[11px] text-slate-500 space-y-0.5">
                {slipTarget.accrual_journal_entry_number && (
                  <div>
                    Ref. Jurnal Akrual (2103): <span className="font-mono font-semibold">{slipTarget.accrual_journal_entry_number}</span>
                  </div>
                )}
                {slipTarget.journal_entry_number && (
                  <div>
                    Ref. Jurnal Pelunasan: <span className="font-mono font-semibold">{slipTarget.journal_entry_number}</span>
                  </div>
                )}
                {slipTarget.payment_date && (
                  <div>
                    Tanggal Pembayaran: <span className="font-mono font-semibold">{slipTarget.payment_date}</span>
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 no-print">
              <button onClick={() => setSlipTarget(null)} className="px-3 py-1.5 rounded-xs bg-slate-200 cursor-pointer">Tutup</button>
              <button onClick={() => window.print()} className="px-3 py-1.5 rounded-xs bg-sky-600 text-white font-semibold cursor-pointer inline-flex items-center gap-1">
                <Printer className="w-3.5 h-3.5" /> Cetak Slip / PDF
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
