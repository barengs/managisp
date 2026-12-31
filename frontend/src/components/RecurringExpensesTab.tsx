import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  Clock,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  SkipForward,
  Trash2,
} from 'lucide-react';
import {
  api,
  FinanceAccount,
  formatCurrency,
  RecurringExpenseItemDto,
  RecurringOverviewResponse,
} from '../lib/api';
import { Modal, RupiahInput } from './index';

interface Props {
  accounts: FinanceAccount[];
  routerId: number;
  currency?: string;
  onChanged: () => Promise<void> | void;
  onMessage: (msg: string) => void;
  onError: (msg: string) => void;
}

function currentPeriodKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function patternLabel(p: RecurringExpenseItemDto['pattern']): string {
  if (p === 'fixed') return 'Rutin Tetap';
  if (p === 'variable') return 'Nominal Berubah';
  return 'Dibayar di Muka';
}

function patternBadgeClass(p: RecurringExpenseItemDto['pattern']): string {
  if (p === 'fixed') return 'bg-sky-950 text-sky-300 border-sky-800/70';
  if (p === 'variable') return 'bg-amber-950 text-amber-300 border-amber-800/70';
  return 'bg-violet-950 text-violet-300 border-violet-800/70';
}

export const RecurringExpensesTab: React.FC<Props> = ({
  accounts,
  routerId,
  currency = 'Rp',
  onChanged,
  onMessage,
  onError,
}) => {
  const [periodKey, setPeriodKey] = useState(currentPeriodKey());
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'posted' | 'skipped'>('all');
  const [overview, setOverview] = useState<RecurringOverviewResponse | null>(null);
  const [loading, setLoading] = useState(false);

  // Per-row editable actual amount for quick posting (especially variable expenses)
  const [draftAmounts, setDraftAmounts] = useState<Record<number, string>>({});

  // Create / Edit Modal
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<RecurringExpenseItemDto | null>(null);
  const [form, setForm] = useState({
    name: '',
    pattern: 'fixed' as 'fixed' | 'variable' | 'prepaid',
    expense_account_id: '',
    payment_account_id: '',
    prepaid_account_id: '',
    default_amount: '',
    total_amount: '',
    total_months: '12',
    post_initial_payment: true,
    initial_entry_date: todayStr(),
    due_day: '1',
    start_period: currentPeriodKey(),
    end_period: '',
    execution_mode: 'manual' as 'manual' | 'auto',
    notes: '',
    scope_router: true,
  });

  // Skip Modal
  const [skipTarget, setSkipTarget] = useState<RecurringExpenseItemDto | null>(null);
  const [skipReason, setSkipReason] = useState('');

  // Quick Post Confirmation Modal (optional custom date/note)
  const [postTarget, setPostTarget] = useState<RecurringExpenseItemDto | null>(null);
  const [postForm, setPostForm] = useState({ amount: '', entry_date: todayStr(), notes: '' });

  // Delete Confirmation Modal
  const [deleteTarget, setDeleteTarget] = useState<RecurringExpenseItemDto | null>(null);

  const postingAccounts = useMemo(() => accounts.filter((a) => a.active && !a.is_header), [accounts]);
  const expenseAccounts = useMemo(
    () => postingAccounts.filter((a) => a.account_type === 'expense'),
    [postingAccounts],
  );
  const cashAccounts = useMemo(
    () => postingAccounts.filter((a) => a.is_cash_bank),
    [postingAccounts],
  );
  const prepaidAccount = useMemo(
    () => postingAccounts.find((a) => a.code === '1105') || null,
    [postingAccounts],
  );

  const loadOverview = async () => {
    setLoading(true);
    try {
      const rq = routerId ? `&router_id=${routerId}` : '';
      const res = await api<RecurringOverviewResponse>(
        `/api/finance/recurring?period_key=${encodeURIComponent(periodKey)}${rq}`,
      );
      setOverview(res);
      const drafts: Record<number, string> = {};
      for (const it of res.items) {
        drafts[it.id] = it.suggested_amount > 0 ? String(it.suggested_amount) : '';
      }
      setDraftAmounts(drafts);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Gagal memuat jadwal beban berulang');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOverview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periodKey, routerId]);

  const openCreateModal = (defaultPattern: 'fixed' | 'variable' | 'prepaid' = 'fixed') => {
    setEditing(null);
    setForm({
      name: '',
      pattern: defaultPattern,
      expense_account_id: expenseAccounts[0] ? String(expenseAccounts[0].id) : '',
      payment_account_id: cashAccounts[0] ? String(cashAccounts[0].id) : '',
      prepaid_account_id: prepaidAccount ? String(prepaidAccount.id) : '',
      default_amount: '',
      total_amount: '',
      total_months: '12',
      post_initial_payment: true,
      initial_entry_date: todayStr(),
      due_day: '1',
      start_period: periodKey,
      end_period: '',
      execution_mode: defaultPattern === 'variable' ? 'manual' : 'manual',
      notes: '',
      scope_router: Boolean(routerId),
    });
    setShowForm(true);
  };

  const openEditModal = (item: RecurringExpenseItemDto) => {
    setEditing(item);
    setForm({
      name: item.name,
      pattern: item.pattern,
      expense_account_id: String(item.expense_account_id),
      payment_account_id: String(item.payment_account_id),
      prepaid_account_id: item.prepaid_account_id ? String(item.prepaid_account_id) : '',
      default_amount: item.default_amount > 0 ? String(item.default_amount) : '',
      total_amount: item.total_amount ? String(item.total_amount) : '',
      total_months: item.total_months ? String(item.total_months) : '12',
      post_initial_payment: false,
      initial_entry_date: todayStr(),
      due_day: String(item.due_day),
      start_period: item.start_period,
      end_period: item.end_period || '',
      execution_mode: item.execution_mode,
      notes: item.notes,
      scope_router: Boolean(item.router_id),
    });
    setShowForm(true);
  };

  const handleQuickPost = async (item: RecurringExpenseItemDto) => {
    const raw = draftAmounts[item.id] ?? String(item.suggested_amount || '');
    const amt = Number(raw) || item.suggested_amount;
    if (amt <= 0) {
      setPostTarget(item);
      setPostForm({
        amount: '',
        entry_date: todayStr().startsWith(periodKey) ? todayStr() : item.due_date_in_period,
        notes: item.notes,
      });
      return;
    }
    try {
      const res = await api<{ journal_entry_number: string }>(
        `/api/finance/recurring/${item.id}/post`,
        {
          method: 'POST',
          body: JSON.stringify({
            period_key: periodKey,
            amount: amt,
            entry_date: todayStr().startsWith(periodKey) ? todayStr() : item.due_date_in_period,
            notes: item.notes,
          }),
        },
      );
      onMessage(
        `Beban "${item.name}" periode ${periodKey} berhasil dicatat (${res.journal_entry_number}).`,
      );
      await loadOverview();
      await onChanged();
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Gagal mencatat beban berulang');
    }
  };

  const dueItems = useMemo(() => {
    const list = (overview?.items || []).filter(
      (i) => i.is_due_in_period || i.period_status !== 'not_due',
    );
    if (statusFilter === 'all') return list;
    return list.filter((i) => i.period_status === statusFilter);
  }, [overview, statusFilter]);

  const prepaidMonthlyPreview = useMemo(() => {
    const total = Number(form.total_amount) || 0;
    const months = Number(form.total_months) || 0;
    if (total <= 0 || months <= 0) return null;
    const base = Math.floor(total / months);
    const last = total - base * (months - 1);
    return { base, last, hasRemainder: base !== last };
  }, [form.total_amount, form.total_months]);

  const summary = overview?.summary;

  return (
    <div className="space-y-5">
      {/* KPI Ringkas Bulan Terpilih */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
        <div className="bg-slate-900 border border-slate-800 rounded-xs p-3.5">
          <div className="text-slate-400">Jadwal Jatuh Tempo ({periodKey})</div>
          <div className="text-lg font-bold text-white mt-1">{summary?.due_count || 0} item</div>
          <div className="text-[11px] text-slate-500">
            Total {formatCurrency(summary?.scheduled_monthly_total || 0, currency)}
          </div>
        </div>
        <div className="bg-slate-900 border border-emerald-900/60 rounded-xs p-3.5">
          <div className="text-slate-400">Sudah Dicatat</div>
          <div className="text-lg font-bold text-emerald-400 mt-1">
            {summary?.posted_count || 0} item
          </div>
          <div className="text-[11px] text-emerald-300/80 font-mono">
            {formatCurrency(summary?.posted_total || 0, currency)}
          </div>
        </div>
        <div className="bg-slate-900 border border-amber-900/60 rounded-xs p-3.5">
          <div className="text-slate-400">Belum Dicatat</div>
          <div className="text-lg font-bold text-amber-400 mt-1">
            {summary?.pending_count || 0} item
          </div>
          <div className="text-[11px] text-amber-300/80 font-mono">
            {formatCurrency(summary?.pending_total || 0, currency)}
          </div>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xs p-3.5">
          <div className="text-slate-400">Dilewati Bulan Ini</div>
          <div className="text-lg font-bold text-slate-300 mt-1">
            {summary?.skipped_count || 0} item
          </div>
          <div className="text-[11px] text-slate-500">Tidak dibukukan</div>
        </div>
        <div className="bg-slate-900 border border-violet-900/60 rounded-xs p-3.5">
          <div className="text-slate-400">Template Aktif</div>
          <div className="text-lg font-bold text-violet-300 mt-1">
            {summary?.active_templates || 0} / {summary?.total_templates || 0}
          </div>
          <div className="text-[11px] text-slate-500">Rutin &amp; Amortisasi</div>
        </div>
      </div>

      {/* Toolbar */}
      <div className="bg-slate-900 border border-slate-800 rounded-xs p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-slate-400 flex items-center gap-1">
            <CalendarClock className="w-3.5 h-3.5 text-sky-400" /> Bulan:
          </span>
          <input
            type="month"
            value={periodKey}
            onChange={(e) => setPeriodKey(e.target.value)}
            className="px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            className="px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
          >
            <option value="all">Semua Status</option>
            <option value="pending">Belum Dicatat</option>
            <option value="posted">Sudah Dicatat</option>
            <option value="skipped">Dilewati</option>
          </select>
          <button
            onClick={() => loadOverview()}
            disabled={loading}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Muat Ulang
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => openCreateModal('prepaid')}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-violet-900/70 hover:bg-violet-800 border border-violet-700 text-violet-100 font-medium cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Tambah Biaya Dibayar di Muka
          </button>
          <button
            onClick={() => openCreateModal('fixed')}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 text-white font-semibold cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Tambah Beban Rutin
          </button>
        </div>
      </div>

      {/* Checklist Beban Jatuh Tempo Bulan Ini */}
      <div className="bg-slate-900 border border-slate-800 rounded-xs overflow-hidden">
        <div className="p-3.5 border-b border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-white">
              Checklist Beban Jatuh Tempo — {periodKey}
            </h3>
            <p className="text-[11px] text-slate-400">
              Anti-dobel aktif: setiap jadwal hanya dapat diposting 1 kali per bulan.
            </p>
          </div>
          <span className="text-xs text-slate-400">{dueItems.length} item</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="p-3">Jatuh Tempo &amp; Nama Beban</th>
                <th className="p-3">Pola &amp; Akun COA</th>
                <th className="p-3 text-right">Nominal ({currency})</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {dueItems.map((it) => {
                const pct =
                  it.pattern === 'prepaid' && it.total_months
                    ? Math.min(100, Math.round((it.amortized_months / it.total_months) * 100))
                    : 0;
                return (
                  <tr key={it.id} className="hover:bg-slate-800/30">
                    <td className="p-3 align-top">
                      <div className="font-semibold text-white">{it.name}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5 flex flex-wrap items-center gap-2">
                        <span className="font-mono">JT: {it.due_date_in_period}</span>
                        <span className="px-1.5 py-0.5 rounded-xs bg-slate-800 text-[10px] text-slate-300">
                          {it.execution_mode === 'auto' ? 'Auto-Post' : 'Konfirmasi Manual'}
                        </span>
                      </div>
                      {it.pattern === 'prepaid' && it.total_months && (
                        <div className="mt-2 max-w-xs space-y-1">
                          <div className="flex justify-between text-[10px] text-violet-300">
                            <span>
                              Amortisasi {it.amortized_months}/{it.total_months} bln
                            </span>
                            <span>Sisa {formatCurrency(it.remaining_prepaid_amount, currency)}</span>
                          </div>
                          <div className="h-1.5 bg-slate-800 rounded-xs overflow-hidden">
                            <div
                              className="h-full bg-violet-500"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      )}
                    </td>
                    <td className="p-3 align-top space-y-1">
                      <span
                        className={`inline-block px-1.5 py-0.5 rounded-xs border text-[10px] font-medium ${patternBadgeClass(it.pattern)}`}
                      >
                        {patternLabel(it.pattern)}
                      </span>
                      <div className="text-[11px] text-slate-300">
                        D: <span className="font-mono text-emerald-400">{it.expense_account_code}</span>{' '}
                        {it.expense_account_name}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        K:{' '}
                        <span className="font-mono text-sky-400">
                          {it.pattern === 'prepaid'
                            ? it.prepaid_account_code || '1105'
                            : it.payment_account_code}
                        </span>{' '}
                        {it.pattern === 'prepaid'
                          ? it.prepaid_account_name || 'Biaya Dibayar di Muka'
                          : it.payment_account_name}
                      </div>
                    </td>
                    <td className="p-3 align-top text-right whitespace-nowrap">
                      {it.period_status === 'pending' ? (
                        <div className="inline-block w-36">
                          <RupiahInput
                            value={draftAmounts[it.id] ?? ''}
                            onChange={(digits) =>
                              setDraftAmounts((prev) => ({ ...prev, [it.id]: digits }))
                            }
                            placeholder={String(it.suggested_amount || 0)}
                          />
                          {it.pattern === 'prepaid' && (
                            <div className="text-[10px] text-slate-500 mt-0.5">
                              Jadwal: {formatCurrency(it.suggested_amount, currency)}
                            </div>
                          )}
                        </div>
                      ) : it.period_status === 'posted' ? (
                        <div className="font-mono font-bold text-emerald-300">
                          {formatCurrency(it.period_actual_amount || 0, currency)}
                        </div>
                      ) : (
                        <span className="text-slate-500 font-mono">—</span>
                      )}
                    </td>
                    <td className="p-3 align-top whitespace-nowrap">
                      {it.period_status === 'posted' && (
                        <div className="space-y-1">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-emerald-950 text-emerald-300 border border-emerald-800/70 text-[11px] font-medium">
                            <CheckCircle2 className="w-3 h-3" /> Sudah Dicatat
                          </span>
                          {it.period_journal_number && (
                            <div className="font-mono text-[10px] text-slate-400">
                              {it.period_journal_number} ({it.period_entry_date})
                            </div>
                          )}
                        </div>
                      )}
                      {it.period_status === 'pending' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-amber-950 text-amber-300 border border-amber-800/70 text-[11px] font-medium">
                          <Clock className="w-3 h-3" /> Belum Dicatat
                        </span>
                      )}
                      {it.period_status === 'skipped' && (
                        <div className="space-y-1">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-slate-800 text-slate-300 border border-slate-700 text-[11px]">
                            <SkipForward className="w-3 h-3" /> Dilewati
                          </span>
                          {it.period_notes && (
                            <div className="text-[10px] text-slate-500">{it.period_notes}</div>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="p-3 align-top text-right whitespace-nowrap">
                      {it.period_status === 'pending' && (
                        <div className="flex flex-col items-end gap-1.5">
                          <button
                            onClick={() => handleQuickPost(it)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xs bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-[11px] cursor-pointer"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            {it.pattern === 'prepaid' ? 'Amortisasi' : 'Bayar & Catat'}
                          </button>
                          <button
                            onClick={() => {
                              setSkipTarget(it);
                              setSkipReason('');
                            }}
                            className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-amber-300 cursor-pointer"
                          >
                            <SkipForward className="w-3 h-3" /> Lewati Bulan Ini
                          </button>
                        </div>
                      )}
                      {it.period_status === 'skipped' && (
                        <button
                          onClick={async () => {
                            try {
                              await api(`/api/finance/recurring/${it.id}/skip/${periodKey}`, {
                                method: 'DELETE',
                              });
                              onMessage(`Status dilewati untuk "${it.name}" periode ${periodKey} dibatalkan.`);
                              await loadOverview();
                            } catch (err: unknown) {
                              onError(err instanceof Error ? err.message : 'Gagal membatalkan status lewati');
                            }
                          }}
                          className="inline-flex items-center gap-1 text-[11px] text-sky-400 hover:underline cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" /> Batal Lewati
                        </button>
                      )}
                      {it.period_status === 'posted' && (
                        <span className="text-[11px] text-slate-500">
                          oleh {it.period_executed_by}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {dueItems.length === 0 && (
                <tr>
                  <td colSpan={5} className="p-6 text-center text-slate-500">
                    Tidak ada beban berulang yang sesuai filter pada periode {periodKey}.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Daftar Master Template Beban Berulang */}
      <div className="bg-slate-900 border border-slate-800 rounded-xs overflow-hidden">
        <div className="p-3.5 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white">
            Daftar Master Jadwal Beban Berulang ({overview?.items.length || 0})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="p-3">Nama &amp; Periode</th>
                <th className="p-3">Pola &amp; Mode</th>
                <th className="p-3 text-right">Default / Total</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {(overview?.items || []).map((it) => (
                <tr key={it.id} className={!it.active ? 'opacity-60' : ''}>
                  <td className="p-3">
                    <div className="font-medium text-white">{it.name}</div>
                    <div className="text-[11px] text-slate-400 font-mono">
                      Mulai {it.start_period} {it.end_period ? `s/d ${it.end_period}` : '(tanpa batas)'} • Tgl {it.due_day}
                    </div>
                  </td>
                  <td className="p-3 space-y-1">
                    <span
                      className={`inline-block px-1.5 py-0.5 rounded-xs border text-[10px] font-medium ${patternBadgeClass(it.pattern)}`}
                    >
                      {patternLabel(it.pattern)}
                    </span>
                    <div className="text-[10px] text-slate-400">
                      Mode: {it.execution_mode === 'auto' ? 'Auto-Post' : 'Manual'}
                    </div>
                  </td>
                  <td className="p-3 text-right font-mono">
                    <div className="text-white">{formatCurrency(it.default_amount, currency)} / bln</div>
                    {it.pattern === 'prepaid' && it.total_amount && (
                      <div className="text-[10px] text-violet-300">
                        Total {formatCurrency(it.total_amount, currency)} ({it.total_months} bln)
                      </div>
                    )}
                  </td>
                  <td className="p-3">
                    <span
                      className={`px-2 py-0.5 rounded-xs text-[10px] font-medium ${
                        it.active
                          ? 'bg-emerald-950 text-emerald-300 border border-emerald-800/60'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {it.active ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </td>
                  <td className="p-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      <button
                        onClick={() => openEditModal(it)}
                        className="text-sky-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" /> Edit
                      </button>
                      <button
                        onClick={async () => {
                          try {
                            await api(`/api/finance/recurring/${it.id}`, {
                              method: 'PUT',
                              body: JSON.stringify({ active: !it.active }),
                            });
                            await loadOverview();
                          } catch (err: unknown) {
                            onError(err instanceof Error ? err.message : 'Gagal mengubah status');
                          }
                        }}
                        className="text-amber-300 hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        {it.active ? (
                          <>
                            <Pause className="w-3 h-3" /> Jeda
                          </>
                        ) : (
                          <>
                            <Play className="w-3 h-3" /> Aktifkan
                          </>
                        )}
                      </button>
                      <button
                        onClick={() => setDeleteTarget(it)}
                        className="text-rose-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" /> Hapus
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {(overview?.items.length || 0) === 0 && (
                <tr>
                  <td colSpan={5} className="p-6 text-center text-slate-500">
                    Belum ada jadwal beban berulang. Klik &ldquo;Tambah Beban Rutin&rdquo; atau &ldquo;Tambah Biaya Dibayar di Muka&rdquo; untuk memulai.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Tambah / Edit Template Beban Berulang */}
      <Modal
        open={showForm}
        onClose={() => {
          setShowForm(false);
          setEditing(null);
        }}
        title={
          editing
            ? `Edit Jadwal: ${editing.name}`
            : form.pattern === 'prepaid'
            ? 'Tambah Biaya Dibayar di Muka (Amortisasi)'
            : 'Tambah Jadwal Beban Berulang'
        }
        subtitle="Pilih pola beban bulanan (Tetap, Nominal Berubah, atau Dibayar di Muka / Prepaid 1105)."
        maxWidthClass="max-w-2xl"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              if (editing) {
                await api(`/api/finance/recurring/${editing.id}`, {
                  method: 'PUT',
                  body: JSON.stringify({
                    name: form.name,
                    expense_account_id: Number(form.expense_account_id),
                    payment_account_id: Number(form.payment_account_id),
                    default_amount:
                      form.pattern === 'prepaid' ? undefined : Number(form.default_amount) || 0,
                    due_day: Number(form.due_day) || 1,
                    end_period: form.pattern === 'prepaid' ? undefined : form.end_period || null,
                    execution_mode: form.pattern === 'variable' ? 'manual' : form.execution_mode,
                    notes: form.notes,
                  }),
                });
                onMessage(`Jadwal "${form.name}" berhasil diperbarui.`);
              } else {
                await api('/api/finance/recurring', {
                  method: 'POST',
                  body: JSON.stringify({
                    router_id: form.scope_router && routerId ? routerId : null,
                    name: form.name,
                    pattern: form.pattern,
                    expense_account_id: Number(form.expense_account_id),
                    payment_account_id: Number(form.payment_account_id),
                    prepaid_account_id: form.prepaid_account_id
                      ? Number(form.prepaid_account_id)
                      : null,
                    default_amount: Number(form.default_amount) || 0,
                    total_amount: form.pattern === 'prepaid' ? Number(form.total_amount) || 0 : null,
                    total_months: form.pattern === 'prepaid' ? Number(form.total_months) || 1 : null,
                    post_initial_payment: form.pattern === 'prepaid' ? form.post_initial_payment : false,
                    initial_entry_date: form.initial_entry_date,
                    due_day: Number(form.due_day) || 1,
                    start_period: form.start_period,
                    end_period: form.end_period || null,
                    execution_mode: form.pattern === 'variable' ? 'manual' : form.execution_mode,
                    notes: form.notes,
                  }),
                });
                onMessage(`Jadwal beban berulang "${form.name}" berhasil ditambahkan.`);
              }
              setShowForm(false);
              setEditing(null);
              await loadOverview();
              await onChanged();
            } catch (err: unknown) {
              onError(err instanceof Error ? err.message : 'Gagal menyimpan beban berulang');
            }
          }}
          className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm"
        >
          <div className="md:col-span-2">
            <label className="block text-xs text-slate-400 mb-1.5">Nama Beban *</label>
            <input
              required
              placeholder="mis. Bandwidth Astinet / Listrik Tower / Sewa BTS 1 Tahun"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>

          {!editing && (
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">Pola Beban Bulanan *</label>
              <select
                value={form.pattern}
                onChange={(e) => {
                  const p = e.target.value as typeof form.pattern;
                  setForm({
                    ...form,
                    pattern: p,
                    execution_mode: p === 'variable' ? 'manual' : form.execution_mode,
                  });
                }}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              >
                <option value="fixed">Rutin Tetap (Bandwidth, Gaji, Sewa)</option>
                <option value="variable">Rutin Nominal Berubah (Listrik, BBM)</option>
                <option value="prepaid">Biaya Dibayar di Muka / Amortisasi (1105)</option>
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs text-slate-400 mb-1.5">Tanggal Jatuh Tempo (1–31)</label>
            <input
              type="number"
              min={1}
              max={31}
              required
              value={form.due_day}
              onChange={(e) => setForm({ ...form, due_day: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1.5">COA Beban (Debit 510x) *</label>
            <select
              required
              value={form.expense_account_id}
              onChange={(e) => setForm({ ...form, expense_account_id: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            >
              {expenseAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code} — {a.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1.5">
              {form.pattern === 'prepaid'
                ? 'Akun Kas/Bank Pembayar Awal (110x) *'
                : 'Akun Kas/Bank Pembayar (Kredit 110x) *'}
            </label>
            <select
              required
              value={form.payment_account_id}
              onChange={(e) => setForm({ ...form, payment_account_id: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            >
              {cashAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code} — {a.name}
                </option>
              ))}
            </select>
          </div>

          {form.pattern === 'prepaid' && !editing ? (
            <>
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">
                  Total Dibayar di Muka ({currency}) *
                </label>
                <RupiahInput
                  required
                  min={1}
                  value={form.total_amount}
                  onChange={(digits) => setForm({ ...form, total_amount: digits })}
                  placeholder="12.000.000"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">
                  Durasi Amortisasi (Bulan) *
                </label>
                <input
                  type="number"
                  min={1}
                  max={120}
                  required
                  value={form.total_months}
                  onChange={(e) => setForm({ ...form, total_months: e.target.value })}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                />
              </div>
              {prepaidMonthlyPreview && (
                <div className="md:col-span-2 rounded-xs bg-violet-950/40 border border-violet-800/60 p-3 text-xs text-violet-200">
                  Jadwal amortisasi: <strong>{formatCurrency(prepaidMonthlyPreview.base, currency)} / bulan</strong>
                  {prepaidMonthlyPreview.hasRemainder && (
                    <span>
                      {' '}
                      (bulan terakhir otomatis menyesuaikan menjadi{' '}
                      <strong>{formatCurrency(prepaidMonthlyPreview.last, currency)}</strong> agar
                      saldo 1105 tepat Rp 0).
                    </span>
                  )}
                </div>
              )}
              <div className="md:col-span-2 flex flex-wrap items-center justify-between gap-3 bg-slate-950 border border-slate-800 rounded-xs p-3 text-xs">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.post_initial_payment}
                    onChange={(e) => setForm({ ...form, post_initial_payment: e.target.checked })}
                  />
                  <span>
                    Catat pembayaran awal di muka sekarang (Debit 1105 / Kredit Kas)
                  </span>
                </label>
                {form.post_initial_payment && (
                  <input
                    type="date"
                    value={form.initial_entry_date}
                    onChange={(e) => setForm({ ...form, initial_entry_date: e.target.value })}
                    className="px-2.5 py-1 rounded-xs bg-slate-900 border border-slate-700"
                  />
                )}
              </div>
            </>
          ) : form.pattern !== 'prepaid' ? (
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">
                Nominal Default ({currency}){form.pattern === 'fixed' ? ' *' : ' (opsional)'}
              </label>
              <RupiahInput
                required={form.pattern === 'fixed'}
                value={form.default_amount}
                onChange={(digits) => setForm({ ...form, default_amount: digits })}
                placeholder={form.pattern === 'variable' ? 'mis. 350.000 (estimasi)' : '1.500.000'}
              />
            </div>
          ) : null}

          {form.pattern !== 'variable' && (
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">Mode Eksekusi Bulanan</label>
              <select
                value={form.execution_mode}
                onChange={(e) =>
                  setForm({ ...form, execution_mode: e.target.value as 'manual' | 'auto' })
                }
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              >
                <option value="manual">Konfirmasi Manual (Pengingat)</option>
                <option value="auto">Auto-Post Otomatis saat Jatuh Tempo</option>
              </select>
            </div>
          )}

          {!editing && (
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">Periode Mulai *</label>
              <input
                type="month"
                required
                value={form.start_period}
                onChange={(e) => setForm({ ...form, start_period: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
          )}

          {form.pattern !== 'prepaid' && (
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">
                Periode Selesai (opsional)
              </label>
              <input
                type="month"
                value={form.end_period}
                onChange={(e) => setForm({ ...form, end_period: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
          )}

          <div className="md:col-span-2">
            <label className="block text-xs text-slate-400 mb-1.5">Catatan / Keterangan Jurnal</label>
            <input
              placeholder="mis. Tagihan rutin bulanan / kontrak nomor ..."
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>

          <div className="md:col-span-2 flex justify-end gap-2 pt-3 border-t border-slate-800">
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditing(null);
              }}
              className="px-4 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 text-white font-semibold cursor-pointer"
            >
              {editing ? 'Simpan Perubahan' : 'Simpan Jadwal'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Input Nominal saat Posting jika nominal 0 */}
      <Modal
        open={Boolean(postTarget)}
        onClose={() => setPostTarget(null)}
        title={postTarget ? `Catat Beban: ${postTarget.name}` : ''}
        subtitle={`Periode ${periodKey}`}
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!postTarget) return;
            try {
              const res = await api<{ journal_entry_number: string }>(
                `/api/finance/recurring/${postTarget.id}/post`,
                {
                  method: 'POST',
                  body: JSON.stringify({
                    period_key: periodKey,
                    amount: Number(postForm.amount),
                    entry_date: postForm.entry_date,
                    notes: postForm.notes,
                  }),
                },
              );
              onMessage(
                `Beban "${postTarget.name}" berhasil dicatat (${res.journal_entry_number}).`,
              );
              setPostTarget(null);
              await loadOverview();
              await onChanged();
            } catch (err: unknown) {
              onError(err instanceof Error ? err.message : 'Gagal mencatat beban');
            }
          }}
          className="space-y-4 text-sm"
        >
          <div>
            <label className="block text-xs text-slate-400 mb-1.5">Nominal Aktual ({currency}) *</label>
            <RupiahInput
              required
              min={1}
              value={postForm.amount}
              onChange={(digits) => setPostForm({ ...postForm, amount: digits })}
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1.5">Tanggal Jurnal *</label>
            <input
              type="date"
              required
              value={postForm.entry_date}
              onChange={(e) => setPostForm({ ...postForm, entry_date: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1.5">Catatan</label>
            <input
              value={postForm.notes}
              onChange={(e) => setPostForm({ ...postForm, notes: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={() => setPostTarget(null)}
              className="px-4 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xs bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
            >
              Bayar &amp; Catat
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Lewati Bulan Ini */}
      <Modal
        open={Boolean(skipTarget)}
        onClose={() => setSkipTarget(null)}
        title={skipTarget ? `Lewati "${skipTarget.name}" (${periodKey})` : ''}
        subtitle="Beban tidak akan dibuatkan jurnal untuk bulan ini dan tidak akan diposting otomatis."
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!skipTarget) return;
            try {
              await api(`/api/finance/recurring/${skipTarget.id}/skip`, {
                method: 'POST',
                body: JSON.stringify({ period_key: periodKey, notes: skipReason }),
              });
              onMessage(`Beban "${skipTarget.name}" periode ${periodKey} ditandai dilewati.`);
              setSkipTarget(null);
              await loadOverview();
            } catch (err: unknown) {
              onError(err instanceof Error ? err.message : 'Gagal melewati beban');
            }
          }}
          className="space-y-4 text-sm"
        >
          <div>
            <label className="block text-xs text-slate-400 mb-1.5">Alasan / Catatan (opsional)</label>
            <input
              placeholder="mis. Gratis bulan ini / sudah ditanggung pihak lain"
              value={skipReason}
              onChange={(e) => setSkipReason(e.target.value)}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={() => setSkipTarget(null)}
              className="px-4 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xs bg-amber-600 hover:bg-amber-500 text-white font-semibold cursor-pointer"
            >
              Konfirmasi Lewati
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Hapus Template */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title={deleteTarget ? `Hapus Jadwal "${deleteTarget.name}"?` : ''}
        subtitle="Jurnal akuntansi yang sudah terposting tetap aman dan tidak akan dihapus."
        maxWidthClass="max-w-md"
      >
        <div className="flex justify-end gap-2 pt-3 border-t border-slate-800 text-sm">
          <button
            onClick={() => setDeleteTarget(null)}
            className="px-4 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 cursor-pointer"
          >
            Batal
          </button>
          <button
            onClick={async () => {
              if (!deleteTarget) return;
              try {
                await api(`/api/finance/recurring/${deleteTarget.id}`, { method: 'DELETE' });
                onMessage(`Jadwal "${deleteTarget.name}" berhasil dihapus.`);
                setDeleteTarget(null);
                await loadOverview();
              } catch (err: unknown) {
                onError(err instanceof Error ? err.message : 'Gagal menghapus jadwal');
              }
            }}
            className="px-4 py-2 rounded-xs bg-rose-600 hover:bg-rose-500 text-white font-semibold cursor-pointer"
          >
            Hapus Jadwal
          </button>
        </div>
      </Modal>
    </div>
  );
};
