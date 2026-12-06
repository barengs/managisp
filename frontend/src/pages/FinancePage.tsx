import React, { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  ArrowLeftRight,
  BookOpen,
  CheckCircle2,
  CreditCard,
  Download,
  Edit3,
  FileText,
  Lock,
  Paperclip,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Ticket,
  Trash2,
  Unlock,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  AccountingPeriod,
  api,
  BalanceSheetReport,
  CashSummaryReport,
  CustomerFinanceRow,
  CustomerInvoice,
  CustomerPayment,
  FinanceAccount,
  formatCurrency,
  JournalEntryDto,
  LedgerLineRow,
  ProfitAndLossReport,
  RouterItem,
  TransactionTypeDto,
} from '../lib/api';
import { Modal } from '../components/Modal';
import { RupiahInput } from '../components/RupiahInput';

type FinanceTab = 'customers' | 'invoices' | 'journal' | 'reports' | 'master';
type ReportView = 'pnl' | 'balance' | 'ledger' | 'closing';

function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function monthStartStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

function currentPeriodKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function paymentStatusBadge(status: CustomerFinanceRow['payment_status']) {
  switch (status) {
    case 'lunas':
      return <span className="px-2 py-0.5 rounded-xs text-[11px] font-medium bg-emerald-950 text-emerald-300 border border-emerald-800/60">Lunas</span>;
    case 'menunggak':
      return <span className="px-2 py-0.5 rounded-xs text-[11px] font-semibold bg-rose-950 text-rose-300 border border-rose-800/70">Menunggak</span>;
    case 'cicil':
      return <span className="px-2 py-0.5 rounded-xs text-[11px] font-medium bg-amber-950 text-amber-300 border border-amber-800/60">Cicil / Sebagian</span>;
    case 'belum_lunas':
      return <span className="px-2 py-0.5 rounded-xs text-[11px] font-medium bg-sky-950 text-sky-300 border border-sky-800/60">Belum Lunas</span>;
    default:
      return <span className="px-2 py-0.5 rounded-xs text-[11px] bg-slate-800 text-slate-400">Belum Ada Tagihan</span>;
  }
}

export const FinancePage: React.FC = () => {
  const { routerId } = useParams();
  const [routers, setRouters] = useState<RouterItem[]>([]);
  const [selectedRid, setSelectedRid] = useState<number>(routerId ? Number(routerId) : 0);

  const [tab, setTab] = useState<FinanceTab>('customers');
  const [reportView, setReportView] = useState<ReportView>('pnl');

  const [accounts, setAccounts] = useState<FinanceAccount[]>([]);
  const [transactionTypes, setTransactionTypes] = useState<TransactionTypeDto[]>([]);
  const [customers, setCustomers] = useState<CustomerFinanceRow[]>([]);
  const [invoices, setInvoices] = useState<CustomerInvoice[]>([]);
  const [payments, setPayments] = useState<CustomerPayment[]>([]);
  const [journals, setJournals] = useState<JournalEntryDto[]>([]);
  const [periods, setPeriods] = useState<AccountingPeriod[]>([]);
  const [cashSummary, setCashSummary] = useState<CashSummaryReport | null>(null);
  const [pnlReport, setPnlReport] = useState<ProfitAndLossReport | null>(null);
  const [balanceReport, setBalanceReport] = useState<BalanceSheetReport | null>(null);
  const [ledgerRows, setLedgerRows] = useState<LedgerLineRow[]>([]);

  const [startDate, setStartDate] = useState(monthStartStr());
  const [endDate, setEndDate] = useState(todayStr());
  const [ledgerAccountId, setLedgerAccountId] = useState<number>(0);

  const [searchText, setSearchText] = useState('');
  const [custFilter, setCustFilter] = useState<'all' | 'menunggak' | 'isolated' | 'lunas' | 'belum_lunas'>('all');

  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  // Payment modal
  const [payTarget, setPayTarget] = useState<CustomerFinanceRow | null>(null);
  const [payForm, setPayForm] = useState({
    amount: '',
    payment_method: 'cash',
    cash_account_id: '',
    months: 1,
    notes: '',
    attachment_filename: '',
  });

  // Generate invoice modal
  const [showGenModal, setShowGenModal] = useState(false);
  const [genForm, setGenForm] = useState({ period_key: currentPeriodKey(), default_amount: '' });

  // Receipt modal
  const [receiptPayment, setReceiptPayment] = useState<CustomerPayment | null>(null);

  // Tariff modal
  const [tariffTarget, setTariffTarget] = useState<CustomerFinanceRow | null>(null);
  const [tariffAmount, setTariffAmount] = useState('');

  // Journal form
  const [showJrnForm, setShowJrnForm] = useState(false);
  const [jrnForm, setJrnForm] = useState({
    mode: 'by_code' as 'by_code' | 'manual_income' | 'manual_expense' | 'cash_transfer',
    transaction_code: '',
    entry_date: todayStr(),
    cash_account_id: '',
    target_account_id: '',
    amount: '',
    description: '',
    attachment_filename: '',
  });

  // Master COA & Transaction Types modals
  const [showCoaModal, setShowCoaModal] = useState(false);
  const [editingCoaId, setEditingCoaId] = useState<number | null>(null);
  const [coaForm, setCoaForm] = useState({ code: '', name: '', account_type: 'expense', is_cash_bank: false, active: true });
  const [showTrxModal, setShowTrxModal] = useState(false);
  const [editingTrxId, setEditingTrxId] = useState<number | null>(null);
  const [trxForm, setTrxForm] = useState({
    code: '',
    name: '',
    category: 'expense' as 'income' | 'expense' | 'transfer' | 'adjustment',
    debit_account_id: '',
    credit_account_id: '',
    description_template: '',
    active: true,
  });
  const [closePeriodInput, setClosePeriodInput] = useState(currentPeriodKey());

  useEffect(() => {
    if (routerId) setSelectedRid(Number(routerId));
  }, [routerId]);

  const load = async () => {
    setErrMsg(null);
    const rList = await api<RouterItem[]>('/api/routers');
    setRouters(rList);
    const activeRid = selectedRid || (routerId ? Number(routerId) : rList[0]?.id || 0);
    if (!selectedRid && activeRid) setSelectedRid(activeRid);

    const [accs, trxList, cash, jrnList, periodList] = await Promise.all([
      api<FinanceAccount[]>('/api/finance/accounts'),
      api<TransactionTypeDto[]>('/api/finance/transaction-types'),
      api<CashSummaryReport>(`/api/finance/reports/cashflow?start_date=${startDate}&end_date=${endDate}`),
      api<JournalEntryDto[]>(`/api/finance/journals?start_date=${startDate}&end_date=${endDate}`),
      api<AccountingPeriod[]>('/api/finance/periods'),
    ]);
    setAccounts(accs);
    setTransactionTypes(trxList);
    setCashSummary(cash);
    setJournals(jrnList);
    setPeriods(periodList);

    if (!ledgerAccountId && accs.length > 0) {
      setLedgerAccountId(accs[0].id);
    }

    if (activeRid) {
      const [custs, invs, pays] = await Promise.all([
        api<CustomerFinanceRow[]>(`/api/routers/${activeRid}/finance/customers`),
        api<CustomerInvoice[]>(`/api/routers/${activeRid}/finance/invoices`),
        api<CustomerPayment[]>(`/api/routers/${activeRid}/finance/payments`),
      ]);
      setCustomers(custs);
      setInvoices(invs);
      setPayments(pays);
    }

    const [pnl, bs] = await Promise.all([
      api<ProfitAndLossReport>(`/api/finance/reports/pnl?start_date=${startDate}&end_date=${endDate}`),
      api<BalanceSheetReport>(`/api/finance/reports/balance-sheet?as_of_date=${endDate}`),
    ]);
    setPnlReport(pnl);
    setBalanceReport(bs);
  };

  useEffect(() => {
    load().catch((e) => setErrMsg(e instanceof Error ? e.message : 'Gagal memuat data keuangan'));
  }, [selectedRid, startDate, endDate]);

  useEffect(() => {
    if (tab === 'reports' && reportView === 'ledger' && ledgerAccountId) {
      api<LedgerLineRow[]>(
        `/api/finance/reports/ledger?account_id=${ledgerAccountId}&start_date=${startDate}&end_date=${endDate}`,
      )
        .then(setLedgerRows)
        .catch(() => {});
    }
  }, [tab, reportView, ledgerAccountId, startDate, endDate]);

  const activeRouter = routers.find((r) => r.id === selectedRid);
  const currency = 'Rp';

  const cashAccounts = useMemo(() => accounts.filter((a) => a.is_cash_bank && a.active), [accounts]);
  const revenueAccounts = useMemo(() => accounts.filter((a) => a.account_type === 'revenue' && a.active), [accounts]);
  const expenseAccounts = useMemo(() => accounts.filter((a) => a.account_type === 'expense' && a.active), [accounts]);
  const activeTransactionTypes = useMemo(() => transactionTypes.filter((t) => t.active), [transactionTypes]);
  const matchedTrxType = useMemo(() => {
    const q = jrnForm.transaction_code.trim().toUpperCase();
    return activeTransactionTypes.find((t) => t.code === q) || null;
  }, [activeTransactionTypes, jrnForm.transaction_code]);

  const customerKpis = useMemo(() => {
    let totalArrears = 0;
    let overdueCusts = 0;
    let isolatedCusts = 0;
    let paidCusts = 0;
    for (const c of customers) {
      totalArrears += c.total_arrears;
      if (c.payment_status === 'menunggak') overdueCusts++;
      if (c.is_isolated) isolatedCusts++;
      if (c.payment_status === 'lunas') paidCusts++;
    }
    return { totalArrears, overdueCusts, isolatedCusts, paidCusts };
  }, [customers]);

  const filteredCustomers = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return customers.filter((c) => {
      if (custFilter === 'isolated' && !c.is_isolated) return false;
      if (custFilter === 'menunggak' && c.payment_status !== 'menunggak') return false;
      if (custFilter === 'lunas' && c.payment_status !== 'lunas') return false;
      if (custFilter === 'belum_lunas' && c.payment_status !== 'belum_lunas' && c.payment_status !== 'cicil') {
        return false;
      }
      if (!q) return true;
      return (
        c.secret_name.toLowerCase().includes(q) ||
        (c.nama_pengguna || '').toLowerCase().includes(q) ||
        (c.no_hp || '').toLowerCase().includes(q) ||
        c.profile.toLowerCase().includes(q)
      );
    });
  }, [customers, searchText, custFilter]);

  const handleUploadAttachment = async (file: File): Promise<string | null> => {
    const fd = new FormData();
    fd.append('file', file);
    const res = await api<{ filename: string }>('/api/finance/attachments', { method: 'POST', body: fd });
    return res.filename;
  };

  const handleExportJournalCsv = () => {
    const rows = [
      ['No Jurnal', 'Tanggal', 'Periode', 'Sumber', 'Status', 'Deskripsi', 'Akun', 'Debit', 'Kredit', 'Petugas'].join(','),
      ...journals.flatMap((j) =>
        j.lines.map((l) =>
          [
            j.entry_number,
            j.entry_date,
            j.period_key,
            j.source_type,
            j.status,
            `"${j.description.replace(/"/g, '""')}"`,
            `"${l.account_code} ${l.account_name}"`,
            l.debit,
            l.credit,
            j.created_by,
          ].join(','),
        ),
      ),
    ];
    const blob = new Blob([rows.join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `jurnal-keuangan-${startDate}-${endDate}.csv`;
    a.click();
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Wallet className="w-6 h-6 text-emerald-400" />
            Keuangan &amp; Akuntansi ISP
          </h1>
          <p className="text-xs text-slate-400">
            Billing pelanggan PPPoE, pemantauan tunggakan/isolir, rekap voucher Hotspot, dan pembukuan double-entry akuntabel.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {routers.length > 0 && (
            <select
              value={selectedRid || ''}
              onChange={(e) => setSelectedRid(Number(e.target.value))}
              className="px-3 py-2 rounded-xs bg-slate-900 border border-slate-700 text-xs"
            >
              {routers.map((r) => (
                <option key={r.id} value={r.id}>
                  Router: {r.hotspot_name} ({r.session_name})
                </option>
              ))}
            </select>
          )}
          <div className="flex gap-1 bg-slate-900 p-1 rounded-xs border border-slate-800 text-xs">
            {(
              [
                ['customers', 'Pelanggan & Tunggakan'],
                ['invoices', 'Invoice & Bayar'],
                ['journal', 'Jurnal & Kas'],
                ['master', 'Master COA & Transaksi'],
                ['reports', 'Laporan Akuntansi'],
              ] as [FinanceTab, string][]
            ).map(([k, label]) => (
              <button
                key={k}
                onClick={() => setTab(k)}
                className={`px-3 py-1.5 rounded-xs font-medium cursor-pointer ${
                  tab === k ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            onClick={() => load().catch((e) => setErrMsg(e instanceof Error ? e.message : 'Gagal memuat'))}
            className="flex items-center gap-1 px-3 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 text-xs cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
      </div>

      {errMsg && (
        <div className="p-3 rounded-xs bg-rose-950/70 border border-rose-800 text-rose-200 text-sm no-print">
          {errMsg}
        </div>
      )}
      {msg && (
        <div className="p-3 rounded-xs bg-slate-900 border border-sky-800 text-sky-200 text-sm no-print">
          {msg}
        </div>
      )}

      {/* KPI Ringkas */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs no-print">
        <div className="bg-slate-900 border border-emerald-900/60 rounded-xs p-3.5">
          <div className="text-emerald-400">Total Saldo Kas &amp; Bank</div>
          <div className="text-lg font-bold text-white mt-0.5">
            {formatCurrency(cashSummary?.total_cash_balance || 0, currency)}
          </div>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xs p-3.5">
          <div className="text-slate-400">Laba Bersih Periode Ini</div>
          <div className={`text-lg font-bold mt-0.5 ${(pnlReport?.net_profit || 0) >= 0 ? 'text-sky-300' : 'text-rose-400'}`}>
            {formatCurrency(pnlReport?.net_profit || 0, currency)}
          </div>
        </div>
        <div className="bg-slate-900 border border-rose-900/60 rounded-xs p-3.5">
          <div className="text-rose-400">Total Tunggakan Piutang</div>
          <div className="text-lg font-bold text-rose-300 mt-0.5">
            {formatCurrency(customerKpis.totalArrears, currency)}
          </div>
        </div>
        <div className="bg-slate-900 border border-amber-900/60 rounded-xs p-3.5">
          <div className="text-amber-400">Pelanggan Menunggak</div>
          <div className="text-lg font-bold text-amber-300 mt-0.5">{customerKpis.overdueCusts} pelanggan</div>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xs p-3.5">
          <div className="text-slate-400">Status Isolir / Lunas</div>
          <div className="text-lg font-bold text-slate-200 mt-0.5">
            <span className="text-rose-400">{customerKpis.isolatedCusts}</span> /{' '}
            <span className="text-emerald-400">{customerKpis.paidCusts}</span>
          </div>
        </div>
      </div>

      {/* TAB 1: DAFTAR PELANGGAN, STATUS BAYAR, ISOLIR & TUNGGAKAN */}
      {tab === 'customers' && (
        <div className="space-y-4">
          <div className="bg-slate-900 border border-slate-800 rounded-xs p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="relative min-w-[220px] flex-1 max-w-sm">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                <input
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="Cari nama, username PPP, HP, paket..."
                  className="w-full pl-9 pr-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700 text-xs"
                />
              </div>
              <select
                value={custFilter}
                onChange={(e) => setCustFilter(e.target.value as typeof custFilter)}
                className="px-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700 text-xs"
              >
                <option value="all">Semua Pelanggan ({customers.length})</option>
                <option value="menunggak">Menunggak</option>
                <option value="belum_lunas">Belum Lunas / Cicil</option>
                <option value="isolated">Sedang Terisolir</option>
                <option value="lunas">Lunas</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                onClick={async () => {
                  if (!selectedRid) return;
                  setErrMsg(null);
                  try {
                    const res = await api<{ sales_count: number; total_amount: number; journal_entry_number: string | null }>(
                      `/api/routers/${selectedRid}/finance/sync-hotspot`,
                      { method: 'POST', body: JSON.stringify({}) },
                    );
                    setMsg(
                      res.sales_count > 0
                        ? `Berhasil membukukan ${res.sales_count} penjualan voucher Hotspot senilai ${formatCurrency(res.total_amount, currency)} (${res.journal_entry_number}).`
                        : 'Tidak ada penjualan voucher Hotspot baru yang belum dibukukan.',
                    );
                    await load();
                  } catch (err: unknown) {
                    setErrMsg(err instanceof Error ? err.message : 'Gagal rekap voucher');
                  }
                }}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 text-amber-300 font-medium cursor-pointer"
              >
                <Ticket className="w-4 h-4" /> Rekap Voucher ke Pembukuan
              </button>
              <button
                onClick={() => setShowGenModal(true)}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Generate Tagihan Bulanan
              </button>
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xs overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-950 text-slate-400 border-b border-slate-800 text-xs">
                <tr>
                  <th className="p-3">Aksi</th>
                  <th className="p-3">Pelanggan</th>
                  <th className="p-3">Paket &amp; Tarif</th>
                  <th className="p-3">Status Pembayaran</th>
                  <th className="p-3">Status Isolir</th>
                  <th className="p-3 text-right">Tunggakan</th>
                  <th className="p-3 text-right">Total Terbayar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {filteredCustomers.map((c) => (
                  <tr key={c.secret_id} className="hover:bg-slate-800/30">
                    <td className="p-3 flex items-center gap-2">
                      <button
                        title="Catat Pembayaran"
                        onClick={() => {
                          setPayTarget(c);
                          setPayForm({
                            amount: String(c.total_arrears > 0 ? c.total_arrears : c.monthly_price || ''),
                            payment_method: 'cash',
                            cash_account_id: cashAccounts[0] ? String(cashAccounts[0].id) : '',
                            months: 1,
                            notes: '',
                            attachment_filename: '',
                          });
                        }}
                        className="flex items-center gap-1 px-2.5 py-1 rounded-xs bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold cursor-pointer"
                      >
                        <CreditCard className="w-3.5 h-3.5" /> Bayar
                      </button>
                      <button
                        title={c.is_isolated ? 'Buka Isolir' : 'Isolir Pelanggan'}
                        onClick={async () => {
                          const act = c.is_isolated ? 'unisolir' : 'isolir';
                          await api(`/api/routers/${selectedRid}/ppp/secrets/${c.secret_id}/isolir?action=${act}`, {
                            method: 'POST',
                          });
                          setMsg(c.is_isolated ? `Isolir ${c.secret_name} dibuka.` : `${c.secret_name} diisolir.`);
                          await load();
                        }}
                        className={`p-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 cursor-pointer ${
                          c.is_isolated ? 'text-cyan-400' : 'text-orange-400'
                        }`}
                      >
                        {c.is_isolated ? <CheckCircle2 className="w-4 h-4" /> : <ShieldAlert className="w-4 h-4" />}
                      </button>
                    </td>
                    <td className="p-3">
                      <div className="font-medium text-white">{c.nama_pengguna || c.secret_name}</div>
                      <div className="text-xs text-slate-400">
                        PPP: {c.secret_name} {c.no_hp ? `• ${c.no_hp}` : ''}
                      </div>
                      {c.alamat && <div className="text-[11px] text-slate-500">{c.alamat}</div>}
                    </td>
                    <td className="p-3 text-xs">
                      <div className="text-slate-200">{c.profile}</div>
                      <button
                        type="button"
                        onClick={() => {
                          setTariffTarget(c);
                          setTariffAmount(c.monthly_price ? String(c.monthly_price) : '');
                        }}
                        className="text-sky-400 hover:underline cursor-pointer"
                      >
                        {c.monthly_price ? formatCurrency(c.monthly_price, currency) : 'Set tarif bulanan'}
                      </button>
                    </td>
                    <td className="p-3 text-xs space-y-1">
                      <div>{paymentStatusBadge(c.payment_status)}</div>
                      {c.paid_until && (
                        <div className="text-[11px] text-slate-400">s/d {c.paid_until.slice(0, 10)}</div>
                      )}
                    </td>
                    <td className="p-3 text-xs">
                      {c.is_isolated ? (
                        <span className="px-2 py-0.5 rounded-xs text-[11px] font-semibold bg-rose-950 text-rose-300 border border-rose-800/70">
                          TERISOLIR
                        </span>
                      ) : c.auto_isolir_exempt ? (
                        <span className="px-2 py-0.5 rounded-xs text-[11px] bg-sky-950 text-sky-300">VIP (Bebas Isolir)</span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-xs text-[11px] bg-emerald-950/60 text-emerald-300">Normal</span>
                      )}
                    </td>
                    <td className="p-3 text-right text-xs">
                      <div className={`font-semibold ${c.total_arrears > 0 ? 'text-rose-400' : 'text-slate-400'}`}>
                        {formatCurrency(c.total_arrears, currency)}
                      </div>
                      {c.unpaid_invoices_count > 0 && (
                        <div className="text-[11px] text-slate-400">
                          {c.unpaid_invoices_count} tagihan ({c.overdue_invoices_count} lewat tempo)
                        </div>
                      )}
                    </td>
                    <td className="p-3 text-right text-xs text-emerald-300 font-medium">
                      {formatCurrency(c.total_paid, currency)}
                    </td>
                  </tr>
                ))}
                {filteredCustomers.length === 0 && (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-slate-500 text-xs">
                      <Users className="w-7 h-7 mx-auto mb-2 opacity-40" />
                      Belum ada data pelanggan PPPoE pada router ini.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: INVOICES & RIWAYAT PEMBAYARAN */}
      {tab === 'invoices' && (
        <div className="space-y-6">
          <div className="bg-slate-900 border border-slate-800 rounded-xs overflow-hidden">
            <div className="p-4 border-b border-slate-800 flex items-center justify-between">
              <h2 className="font-semibold text-base">Daftar Tagihan / Invoice ({invoices.length})</h2>
              <button
                onClick={() => setShowGenModal(true)}
                className="flex items-center gap-1 px-3 py-1.5 rounded-xs bg-sky-600 hover:bg-sky-500 text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Generate Tagihan
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="p-3">No. Invoice</th>
                    <th className="p-3">Pelanggan</th>
                    <th className="p-3">Periode</th>
                    <th className="p-3">Jatuh Tempo</th>
                    <th className="p-3 text-right">Tagihan</th>
                    <th className="p-3 text-right">Terbayar</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {invoices.map((inv) => (
                    <tr key={inv.id} className={inv.status === 'void' ? 'opacity-50' : ''}>
                      <td className="p-3 font-mono">{inv.invoice_number}</td>
                      <td className="p-3 font-medium">{inv.secret_name}</td>
                      <td className="p-3">{inv.period_key}</td>
                      <td className="p-3">{inv.due_date}</td>
                      <td className="p-3 text-right">{formatCurrency(inv.amount, currency)}</td>
                      <td className="p-3 text-right text-emerald-300">{formatCurrency(inv.paid_amount, currency)}</td>
                      <td className="p-3">
                        <span
                          className={`px-1.5 py-0.5 rounded-xs font-medium ${
                            inv.status === 'paid'
                              ? 'bg-emerald-950 text-emerald-300'
                              : inv.status === 'overdue'
                              ? 'bg-rose-950 text-rose-300'
                              : inv.status === 'partial'
                              ? 'bg-amber-950 text-amber-300'
                              : inv.status === 'void'
                              ? 'bg-slate-800 text-slate-400 line-through'
                              : 'bg-sky-950 text-sky-300'
                          }`}
                        >
                          {inv.status}
                        </span>
                      </td>
                      <td className="p-3">
                        {inv.status !== 'void' && inv.paid_amount === 0 && (
                          <button
                            onClick={async () => {
                              const reason = prompt(`Alasan pembatalan (void) invoice ${inv.invoice_number}:`);
                              if (reason === null) return;
                              await api(`/api/routers/${selectedRid}/finance/invoices/${inv.id}/void`, {
                                method: 'POST',
                                body: JSON.stringify({ reason }),
                              });
                              setMsg(`Invoice ${inv.invoice_number} berhasil di-void dengan jurnal pembalik.`);
                              await load();
                            }}
                            className="text-rose-400 hover:underline cursor-pointer"
                          >
                            Void
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {invoices.length === 0 && (
                    <tr>
                      <td colSpan={8} className="p-6 text-center text-slate-500">
                        Belum ada tagihan. Klik <strong>Generate Tagihan</strong> untuk membuat invoice periode ini.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xs overflow-hidden">
            <div className="p-4 border-b border-slate-800">
              <h2 className="font-semibold text-base">Riwayat Pembayaran Pelanggan ({payments.length})</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="p-3">No. Pembayaran</th>
                    <th className="p-3">Tanggal</th>
                    <th className="p-3">Pelanggan</th>
                    <th className="p-3">Metode</th>
                    <th className="p-3 text-right">Nominal</th>
                    <th className="p-3">Petugas</th>
                    <th className="p-3">Bukti / Kwitansi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {payments.map((p) => (
                    <tr key={p.id}>
                      <td className="p-3 font-mono">{p.payment_number}</td>
                      <td className="p-3 text-slate-400">{new Date(p.paid_at).toLocaleString('id-ID')}</td>
                      <td className="p-3 font-medium">{p.secret_name}</td>
                      <td className="p-3 uppercase">{p.payment_method}</td>
                      <td className="p-3 text-right text-emerald-300 font-semibold">
                        {formatCurrency(p.amount, currency)}
                      </td>
                      <td className="p-3">{p.received_by}</td>
                      <td className="p-3 flex items-center gap-3">
                        <button
                          onClick={() => setReceiptPayment(p)}
                          className="flex items-center gap-1 text-sky-400 hover:underline cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" /> Kwitansi
                        </button>
                        {p.attachment_filename && (
                          <a
                            href={`/api/uploads/${p.attachment_filename}`}
                            target="_blank"
                            rel="noreferrer"
                            className="flex items-center gap-1 text-amber-300 hover:underline"
                          >
                            <Paperclip className="w-3.5 h-3.5" /> Lampiran
                          </a>
                        )}
                      </td>
                    </tr>
                  ))}
                  {payments.length === 0 && (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-slate-500">
                        Belum ada catatan pembayaran pelanggan.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: JURNAL AKUNTANSI & BUKU KAS */}
      {tab === 'journal' && (
        <div className="space-y-5">
          {/* Saldo Dompet Kas & Bank */}
          {cashSummary && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              {cashSummary.wallets.map((w) => (
                <div key={w.account_id} className="bg-slate-900 border border-slate-800 rounded-xs p-3.5">
                  <div className="text-slate-400">{w.code} — {w.name}</div>
                  <div className="text-base font-bold text-white mt-1">
                    {formatCurrency(w.balance, currency)}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Filter & Action */}
          <div className="bg-slate-900 border border-slate-800 rounded-xs p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-slate-400">Periode:</span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
              />
              <span className="text-slate-500">s/d</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={handleExportJournalCsv}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Ekspor CSV
              </button>
              <button
                onClick={() => {
                  const defaultCash = cashAccounts[0] ? String(cashAccounts[0].id) : '';
                  const defaultExp = expenseAccounts[0] ? String(expenseAccounts[0].id) : '';
                  const defaultCode = activeTransactionTypes[0]?.code || '';
                  setJrnForm((f) => ({
                    ...f,
                    mode: 'by_code',
                    transaction_code: f.transaction_code || defaultCode,
                    cash_account_id: f.cash_account_id || defaultCash,
                    target_account_id: f.target_account_id || defaultExp,
                  }));
                  setShowJrnForm(true);
                }}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Catat Transaksi (Kode / Manual)
              </button>
            </div>
          </div>

          <Modal
            open={showJrnForm}
            onClose={() => setShowJrnForm(false)}
            title="Catat Transaksi Keuangan"
            subtitle="Pilih Kode Transaksi untuk otomatis mengisi mapping COA Debit & Kredit, atau gunakan mode manual."
            maxWidthClass="max-w-2xl"
          >
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setErrMsg(null);
                try {
                  const body =
                    jrnForm.mode === 'by_code'
                      ? {
                          router_id: selectedRid || null,
                          entry_date: jrnForm.entry_date,
                          mode: 'by_code',
                          transaction_code: jrnForm.transaction_code.trim().toUpperCase(),
                          amount: Number(jrnForm.amount),
                          description: jrnForm.description,
                          attachment_filename: jrnForm.attachment_filename || null,
                        }
                      : {
                          router_id: selectedRid || null,
                          entry_date: jrnForm.entry_date,
                          mode: jrnForm.mode,
                          cash_account_id: Number(jrnForm.cash_account_id),
                          target_account_id: Number(jrnForm.target_account_id),
                          amount: Number(jrnForm.amount),
                          description: jrnForm.description,
                          attachment_filename: jrnForm.attachment_filename || null,
                        };
                  await api('/api/finance/journals', {
                    method: 'POST',
                    body: JSON.stringify(body),
                  });
                  setShowJrnForm(false);
                  setJrnForm({ ...jrnForm, amount: '', description: '', attachment_filename: '' });
                  setMsg('Transaksi berhasil dibukukan dengan jurnal Debit = Kredit seimbang.');
                  await load();
                } catch (err: unknown) {
                  setErrMsg(err instanceof Error ? err.message : 'Gagal membukukan transaksi');
                }
              }}
              className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm"
            >
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Metode Pencatatan</label>
                <select
                  value={jrnForm.mode}
                  onChange={(e) => {
                    const mode = e.target.value as typeof jrnForm.mode;
                    const nextTarget =
                      mode === 'manual_income'
                        ? revenueAccounts[0]?.id
                        : mode === 'cash_transfer'
                        ? cashAccounts[1]?.id || cashAccounts[0]?.id
                        : expenseAccounts[0]?.id;
                    setJrnForm({
                      ...jrnForm,
                      mode,
                      target_account_id: nextTarget ? String(nextTarget) : jrnForm.target_account_id,
                    });
                  }}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                >
                  <option value="by_code">Kode Transaksi (Otomatis Mapping COA)</option>
                  <option value="manual_expense">Manual: Pengeluaran</option>
                  <option value="manual_income">Manual: Pemasukan</option>
                  <option value="cash_transfer">Manual: Transfer Antar Kas</option>
                </select>
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Tanggal Transaksi</label>
                <input
                  type="date"
                  required
                  value={jrnForm.entry_date}
                  onChange={(e) => setJrnForm({ ...jrnForm, entry_date: e.target.value })}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                />
              </div>

              {jrnForm.mode === 'by_code' ? (
                <>
                  <div className="md:col-span-2">
                    <label className="block text-xs text-slate-400 mb-1.5">
                      Kode &amp; Jenis Transaksi * (ketik kode mis. BW, PSB, LSTR atau pilih dari daftar)
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        required
                        list="trx-code-datalist"
                        placeholder="mis. BW"
                        value={jrnForm.transaction_code}
                        onChange={(e) => {
                          const val = e.target.value.toUpperCase();
                          const found = activeTransactionTypes.find((t) => t.code === val);
                          setJrnForm((prev) => ({
                            ...prev,
                            transaction_code: val,
                            description: prev.description || (found ? found.description_template : ''),
                          }));
                        }}
                        className="w-full sm:w-32 shrink-0 px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono uppercase"
                      />
                      <select
                        value={matchedTrxType ? matchedTrxType.code : ''}
                        onChange={(e) => {
                          const code = e.target.value;
                          const found = activeTransactionTypes.find((t) => t.code === code);
                          setJrnForm((prev) => ({
                            ...prev,
                            transaction_code: code,
                            description: found?.description_template || prev.description,
                          }));
                        }}
                        className="flex-1 min-w-0 px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                      >
                        <option value="">-- Pilih Jenis Transaksi --</option>
                        {activeTransactionTypes.map((t) => (
                          <option key={t.id} value={t.code}>
                            [{t.code}] {t.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <datalist id="trx-code-datalist">
                      {activeTransactionTypes.map((t) => (
                        <option key={t.id} value={t.code}>{t.name}</option>
                      ))}
                    </datalist>
                  </div>

                  <div className="md:col-span-2 rounded-xs bg-slate-950 border border-slate-800 p-3 text-xs">
                    {matchedTrxType ? (
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800/80">
                          <span className="font-semibold text-white">
                            [{matchedTrxType.code}] {matchedTrxType.name}
                          </span>
                          <span className="px-1.5 py-0.5 rounded-xs bg-slate-800 text-slate-300 uppercase text-[10px] tracking-wide">
                            {matchedTrxType.category}
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 font-mono">
                          <div className="rounded-xs bg-slate-900/90 border border-slate-800 px-2.5 py-2">
                            <div className="text-[10px] uppercase text-slate-400 font-sans mb-0.5">Akun Debit</div>
                            <div className="text-emerald-400">
                              {matchedTrxType.debit_account_code} — {matchedTrxType.debit_account_name}
                            </div>
                          </div>
                          <div className="rounded-xs bg-slate-900/90 border border-slate-800 px-2.5 py-2">
                            <div className="text-[10px] uppercase text-slate-400 font-sans mb-0.5">Akun Kredit</div>
                            <div className="text-sky-400">
                              {matchedTrxType.credit_account_code} — {matchedTrxType.credit_account_name}
                            </div>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <span className="text-amber-300">
                        Kode transaksi belum dipilih atau belum terdaftar di Master Jenis Transaksi.
                      </span>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1.5">
                      {jrnForm.mode === 'cash_transfer' ? 'Dari Akun Kas/Bank (Sumber)' : 'Akun Kas / Bank'}
                    </label>
                    <select
                      required
                      value={jrnForm.cash_account_id}
                      onChange={(e) => setJrnForm({ ...jrnForm, cash_account_id: e.target.value })}
                      className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                    >
                      {cashAccounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.code} — {a.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs text-slate-400 mb-1.5">
                      {jrnForm.mode === 'manual_income'
                        ? 'Kategori Pendapatan (COA)'
                        : jrnForm.mode === 'cash_transfer'
                        ? 'Ke Akun Kas/Bank (Tujuan)'
                        : 'Kategori Pengeluaran / Beban (COA)'}
                    </label>
                    <select
                      required
                      value={jrnForm.target_account_id}
                      onChange={(e) => setJrnForm({ ...jrnForm, target_account_id: e.target.value })}
                      className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                    >
                      {(jrnForm.mode === 'manual_income'
                        ? revenueAccounts
                        : jrnForm.mode === 'cash_transfer'
                        ? cashAccounts
                        : expenseAccounts
                      ).map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.code} — {a.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}

              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Nominal ({currency}) *</label>
                <RupiahInput
                  min={1}
                  required
                  placeholder="500.000"
                  value={jrnForm.amount}
                  onChange={(digits) => setJrnForm({ ...jrnForm, amount: digits })}
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Bukti Nota / Struk (PNG/JPG/PDF)</label>
                <div className="flex items-center w-full px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700 min-h-[38px]">
                  <input
                    type="file"
                    accept="image/png,image/jpeg,application/pdf"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      try {
                        const fn = await handleUploadAttachment(f);
                        if (fn) setJrnForm((prev) => ({ ...prev, attachment_filename: fn }));
                      } catch (err: unknown) {
                        setErrMsg(err instanceof Error ? err.message : 'Upload nota gagal');
                      }
                    }}
                    className="w-full min-w-0 text-xs text-slate-300 file:mr-2.5 file:px-2.5 file:py-1 file:rounded-xs file:border file:border-slate-700 file:bg-slate-800 file:text-slate-200 file:cursor-pointer hover:file:bg-slate-700"
                  />
                </div>
                {jrnForm.attachment_filename && (
                  <p className="mt-1 text-[11px] text-emerald-400 truncate">
                    Terunggah: {jrnForm.attachment_filename}
                  </p>
                )}
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs text-slate-400 mb-1.5">
                  Keterangan / Uraian Transaksi {jrnForm.mode === 'by_code' ? '(opsional, otomatis dari template jika kosong)' : '*'}
                </label>
                <input
                  required={jrnForm.mode !== 'by_code'}
                  placeholder={matchedTrxType?.description_template || 'mis. Bayar bandwidth upstream bulan Desember'}
                  value={jrnForm.description}
                  onChange={(e) => setJrnForm({ ...jrnForm, description: e.target.value })}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                />
              </div>

              <div className="md:col-span-2 flex justify-end gap-2 pt-3 border-t border-slate-800">
                <button type="button" onClick={() => setShowJrnForm(false)} className="px-4 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 cursor-pointer">
                  Batal
                </button>
                <button type="submit" className="px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 font-semibold cursor-pointer">
                  Posting ke Jurnal
                </button>
              </div>
            </form>
          </Modal>

          {/* Tabel Jurnal Umum */}
          <div className="bg-slate-900 border border-slate-800 rounded-xs overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="p-3">No. Jurnal &amp; Tanggal</th>
                  <th className="p-3">Keterangan &amp; Rincian Akun (Debit / Kredit)</th>
                  <th className="p-3 text-right">Nilai</th>
                  <th className="p-3">Status &amp; Audit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {journals.map((j) => (
                  <tr key={j.id} className={j.status === 'voided' ? 'opacity-60' : ''}>
                    <td className="p-3 align-top whitespace-nowrap">
                      <div className="font-mono font-semibold text-white">{j.entry_number}</div>
                      <div className="text-slate-400">{j.entry_date}</div>
                      <div className="flex flex-wrap gap-1 mt-1">
                        <span className="px-1.5 py-0.5 rounded-xs bg-slate-800 text-[10px] text-slate-300">
                          {j.source_type}
                        </span>
                        {j.transaction_type_code && (
                          <span className="px-1.5 py-0.5 rounded-xs bg-sky-950 text-sky-300 border border-sky-800/60 font-mono text-[10px]">
                            {j.transaction_type_code}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="p-3 align-top">
                      <div className="font-medium text-slate-100 mb-1.5">{j.description}</div>
                      <div className="space-y-0.5 bg-slate-950/60 border border-slate-800 rounded-xs p-2">
                        {j.lines.map((l) => (
                          <div key={l.id} className="flex justify-between gap-4">
                            <span className={l.credit > 0 ? 'pl-4 text-slate-400' : 'text-slate-200'}>
                              {l.account_code} {l.account_name}
                            </span>
                            <span className="font-mono">
                              {l.debit > 0 ? `D ${formatCurrency(l.debit, currency)}` : `K ${formatCurrency(l.credit, currency)}`}
                            </span>
                          </div>
                        ))}
                      </div>
                      {j.void_reason && (
                        <div className="text-rose-400 mt-1">Alasan Void: {j.void_reason} (oleh {j.voided_by})</div>
                      )}
                    </td>
                    <td className="p-3 align-top text-right font-semibold whitespace-nowrap">
                      {formatCurrency(j.total_amount, currency)}
                    </td>
                    <td className="p-3 align-top space-y-1.5">
                      <div>
                        <span
                          className={`px-1.5 py-0.5 rounded-xs font-medium ${
                            j.status === 'posted' ? 'bg-emerald-950 text-emerald-300' : 'bg-rose-950 text-rose-300'
                          }`}
                        >
                          {j.status}
                        </span>
                      </div>
                      <div className="text-slate-400">Oleh: {j.created_by}</div>
                      {j.attachment_filename && (
                        <a
                          href={`/api/uploads/${j.attachment_filename}`}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center gap-1 text-amber-300 hover:underline"
                        >
                          <Paperclip className="w-3 h-3" /> Nota
                        </a>
                      )}
                      {j.status === 'posted' && j.source_type !== 'reversal' && (
                        <button
                          onClick={async () => {
                            const reason = prompt(`Alasan koreksi / void jurnal ${j.entry_number}:`);
                            if (reason === null) return;
                            try {
                              await api(`/api/finance/journals/${j.id}/void`, {
                                method: 'POST',
                                body: JSON.stringify({ reason }),
                              });
                              setMsg(`Jurnal ${j.entry_number} dibatalkan via jurnal pembalik.`);
                              await load();
                            } catch (err: unknown) {
                              setErrMsg(err instanceof Error ? err.message : 'Gagal void jurnal');
                            }
                          }}
                          className="flex items-center gap-1 text-rose-400 hover:underline cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" /> Void / Balik
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {journals.length === 0 && (
                  <tr>
                    <td colSpan={4} className="p-6 text-center text-slate-500">
                      Belum ada entri jurnal pada rentang tanggal ini.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: LAPORAN AKUNTANSI, TUTUP BUKU & COA */}
      {tab === 'reports' && (
        <div className="space-y-5">
          <div className="bg-slate-900 border border-slate-800 rounded-xs p-4 flex flex-wrap items-center justify-between gap-3 text-xs no-print">
            <div className="flex gap-1 bg-slate-950 p-1 rounded-xs border border-slate-800">
              {(
                [
                  ['pnl', 'Laba Rugi'],
                  ['balance', 'Neraca (Balance Sheet)'],
                  ['ledger', 'Buku Besar (Ledger)'],
                  ['closing', 'Tutup Buku Periode'],
                ] as [ReportView, string][]
              ).map(([v, lbl]) => (
                <button
                  key={v}
                  onClick={() => setReportView(v)}
                  className={`px-3 py-1.5 rounded-xs cursor-pointer ${
                    reportView === v ? 'bg-sky-600 text-white font-medium' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
              />
              <span>s/d</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
              />
              <button
                onClick={() => window.print()}
                className="flex items-center gap-1 px-3 py-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" /> Cetak Laporan
              </button>
            </div>
          </div>

          {reportView === 'pnl' && pnlReport && (
            <div className="bg-slate-900 border border-slate-800 rounded-xs p-6 space-y-5 text-sm">
              <div className="border-b border-slate-800 pb-3">
                <h2 className="text-lg font-bold">Laporan Laba Rugi (Profit &amp; Loss)</h2>
                <p className="text-xs text-slate-400">Periode {pnlReport.start_date} s/d {pnlReport.end_date}</p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <h3 className="font-semibold text-emerald-400 mb-2">Pendapatan (Revenue)</h3>
                  <div className="divide-y divide-slate-800 border border-slate-800 rounded-xs">
                    {pnlReport.revenues.map((r) => (
                      <div key={r.account_id} className="flex justify-between p-2.5 text-xs">
                        <span>{r.code} — {r.name}</span>
                        <span className="font-mono">{formatCurrency(r.balance, currency)}</span>
                      </div>
                    ))}
                    <div className="flex justify-between p-2.5 text-xs font-bold bg-slate-950">
                      <span>Total Pendapatan</span>
                      <span className="text-emerald-300">{formatCurrency(pnlReport.total_revenue, currency)}</span>
                    </div>
                  </div>
                </div>
                <div>
                  <h3 className="font-semibold text-rose-400 mb-2">Beban &amp; Pengeluaran (Expense)</h3>
                  <div className="divide-y divide-slate-800 border border-slate-800 rounded-xs">
                    {pnlReport.expenses.map((r) => (
                      <div key={r.account_id} className="flex justify-between p-2.5 text-xs">
                        <span>{r.code} — {r.name}</span>
                        <span className="font-mono">{formatCurrency(r.balance, currency)}</span>
                      </div>
                    ))}
                    <div className="flex justify-between p-2.5 text-xs font-bold bg-slate-950">
                      <span>Total Beban</span>
                      <span className="text-rose-300">{formatCurrency(pnlReport.total_expense, currency)}</span>
                    </div>
                  </div>
                </div>
              </div>
              <div className="p-4 rounded-xs bg-slate-950 border border-slate-800 flex items-center justify-between">
                <span className="font-bold text-base">Laba / Rugi Bersih (Net Profit)</span>
                <span className={`text-xl font-bold ${pnlReport.net_profit >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {formatCurrency(pnlReport.net_profit, currency)}
                </span>
              </div>
            </div>
          )}

          {reportView === 'balance' && balanceReport && (
            <div className="bg-slate-900 border border-slate-800 rounded-xs p-6 space-y-5 text-sm">
              <div className="border-b border-slate-800 pb-3 flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-bold">Neraca Posisi Keuangan (Balance Sheet)</h2>
                  <p className="text-xs text-slate-400">Per tanggal {balanceReport.as_of_date}</p>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-xs text-xs font-semibold ${
                    balanceReport.is_balanced ? 'bg-emerald-950 text-emerald-300' : 'bg-rose-950 text-rose-300'
                  }`}
                >
                  {balanceReport.is_balanced ? 'SEIMBANG (Aset = Kewajiban + Ekuitas)' : 'TIDAK SEIMBANG'}
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <h3 className="font-semibold text-sky-400 mb-2">Aset (Assets)</h3>
                  <div className="divide-y divide-slate-800 border border-slate-800 rounded-xs">
                    {balanceReport.assets.map((r) => (
                      <div key={r.account_id} className="flex justify-between p-2.5 text-xs">
                        <span>{r.code} — {r.name}</span>
                        <span className="font-mono">{formatCurrency(r.balance, currency)}</span>
                      </div>
                    ))}
                    <div className="flex justify-between p-2.5 text-xs font-bold bg-slate-950">
                      <span>Total Aset</span>
                      <span className="text-sky-300">{formatCurrency(balanceReport.total_assets, currency)}</span>
                    </div>
                  </div>
                </div>
                <div className="space-y-4">
                  <div>
                    <h3 className="font-semibold text-amber-400 mb-2">Kewajiban (Liabilities)</h3>
                    <div className="divide-y divide-slate-800 border border-slate-800 rounded-xs">
                      {balanceReport.liabilities.map((r) => (
                        <div key={r.account_id} className="flex justify-between p-2.5 text-xs">
                          <span>{r.code} — {r.name}</span>
                          <span className="font-mono">{formatCurrency(r.balance, currency)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <h3 className="font-semibold text-emerald-400 mb-2">Ekuitas (Equity &amp; Laba Berjalan)</h3>
                    <div className="divide-y divide-slate-800 border border-slate-800 rounded-xs">
                      {balanceReport.equities.map((r) => (
                        <div key={r.account_id} className="flex justify-between p-2.5 text-xs">
                          <span>{r.code} — {r.name}</span>
                          <span className="font-mono">{formatCurrency(r.balance, currency)}</span>
                        </div>
                      ))}
                      <div className="flex justify-between p-2.5 text-xs text-emerald-300">
                        <span>Laba / Rugi Berjalan</span>
                        <span className="font-mono">{formatCurrency(balanceReport.current_net_profit, currency)}</span>
                      </div>
                      <div className="flex justify-between p-2.5 text-xs font-bold bg-slate-950">
                        <span>Total Kewajiban + Ekuitas</span>
                        <span>{formatCurrency(balanceReport.total_liabilities_and_equity, currency)}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {reportView === 'ledger' && (
            <div className="bg-slate-900 border border-slate-800 rounded-xs p-5 space-y-4">
              <div className="flex items-center gap-3 text-sm">
                <BookOpen className="w-4 h-4 text-sky-400" />
                <span className="font-semibold">Pilih Akun Buku Besar:</span>
                <select
                  value={ledgerAccountId}
                  onChange={(e) => setLedgerAccountId(Number(e.target.value))}
                  className="px-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700 text-xs"
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} — {a.name} ({a.account_type})
                    </option>
                  ))}
                </select>
              </div>
              <div className="overflow-x-auto border border-slate-800 rounded-xs">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="p-2.5">Tanggal</th>
                      <th className="p-2.5">No. Jurnal</th>
                      <th className="p-2.5">Uraian</th>
                      <th className="p-2.5 text-right">Debit</th>
                      <th className="p-2.5 text-right">Kredit</th>
                      <th className="p-2.5 text-right">Saldo Berjalan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {ledgerRows.map((l, idx) => (
                      <tr key={`${l.entry_id}-${idx}`}>
                        <td className="p-2.5">{l.entry_date}</td>
                        <td className="p-2.5 font-mono">{l.entry_number}</td>
                        <td className="p-2.5">{l.description}</td>
                        <td className="p-2.5 text-right font-mono">{l.debit > 0 ? formatCurrency(l.debit, currency) : '—'}</td>
                        <td className="p-2.5 text-right font-mono">{l.credit > 0 ? formatCurrency(l.credit, currency) : '—'}</td>
                        <td className="p-2.5 text-right font-mono font-semibold">
                          {formatCurrency(l.running_balance, currency)}
                        </td>
                      </tr>
                    ))}
                    {ledgerRows.length === 0 && (
                      <tr>
                        <td colSpan={6} className="p-6 text-center text-slate-500">
                          Belum ada mutasi pada akun ini di rentang tanggal terpilih.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {reportView === 'closing' && (
            <div className="bg-slate-900 border border-slate-800 rounded-xs p-5 space-y-4 max-w-2xl">
              <div>
                <h2 className="font-semibold text-base flex items-center gap-2">
                  <ArrowLeftRight className="w-4 h-4 text-amber-400" /> Tutup Buku Bulanan (Period Lock)
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Mengunci periode akuntansi bulan tertentu agar transaksi &amp; jurnal tidak dapat ditambah atau di-void setelah rekonsiliasi.
                </p>
              </div>
              <div className="flex gap-2 text-xs">
                <input
                  type="month"
                  value={closePeriodInput}
                  onChange={(e) => setClosePeriodInput(e.target.value)}
                  className="flex-1 px-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
                />
                <button
                  onClick={async () => {
                    await api(`/api/finance/periods/${closePeriodInput}/toggle-close`, { method: 'POST' });
                    await load();
                  }}
                  className="px-3 py-1.5 rounded-xs bg-amber-600 hover:bg-amber-500 font-semibold cursor-pointer"
                >
                  Kunci / Buka Periode
                </button>
              </div>
              <div className="divide-y divide-slate-800 border border-slate-800 rounded-xs text-xs">
                {periods.map((p) => (
                  <div key={p.id} className="flex items-center justify-between p-2.5">
                    <div>
                      <span className="font-mono font-semibold">{p.period_key}</span>
                      {p.closed_by && <span className="text-slate-400 ml-2">({p.closed_by})</span>}
                    </div>
                    <button
                      onClick={async () => {
                        await api(`/api/finance/periods/${p.period_key}/toggle-close`, { method: 'POST' });
                        await load();
                      }}
                      className={`flex items-center gap-1 px-2 py-0.5 rounded-xs cursor-pointer ${
                        p.is_closed ? 'bg-rose-950 text-rose-300' : 'bg-emerald-950 text-emerald-300'
                      }`}
                    >
                      {p.is_closed ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                      {p.is_closed ? 'Terkunci' : 'Terbuka'}
                    </button>
                  </div>
                ))}
                {periods.length === 0 && (
                  <div className="p-4 text-center text-slate-500">Belum ada periode yang ditutup buku.</div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 5: MASTER COA & JENIS TRANSAKSI (MAPPING COA) */}
      {tab === 'master' && (
        <div className="space-y-6">
          {/* Master Jenis Transaksi & Pengaturan Mapping COA */}
          <div className="bg-slate-900 border border-slate-800 rounded-xs p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-semibold text-base">Master Jenis Transaksi &amp; Pengaturan Mapping COA</h2>
                <p className="text-xs text-slate-400">
                  Hubungkan setiap Kode Transaksi ke pasangan Akun COA Debit dan Akun COA Kredit agar pencatatan transaksi cukup memakai kode.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingTrxId(null);
                  setTrxForm({
                    code: '',
                    name: '',
                    category: 'expense',
                    debit_account_id: expenseAccounts[0] ? String(expenseAccounts[0].id) : accounts[0] ? String(accounts[0].id) : '',
                    credit_account_id: cashAccounts[0] ? String(cashAccounts[0].id) : accounts[0] ? String(accounts[0].id) : '',
                    description_template: '',
                    active: true,
                  });
                  setShowTrxModal(true);
                }}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Tambah Jenis Transaksi
              </button>
            </div>

            <div className="border border-slate-800 rounded-xs overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="p-2.5">Aksi</th>
                    <th className="p-2.5">Kode</th>
                    <th className="p-2.5">Nama Jenis Transaksi</th>
                    <th className="p-2.5">Kategori</th>
                    <th className="p-2.5">Akun COA Debit</th>
                    <th className="p-2.5">Akun COA Kredit</th>
                    <th className="p-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {transactionTypes.map((t) => (
                    <tr key={t.id} className={!t.active ? 'opacity-50' : ''}>
                      <td className="p-2.5 flex items-center gap-2">
                        <button
                          title="Atur Mapping / Edit"
                          onClick={() => {
                            setEditingTrxId(t.id);
                            setTrxForm({
                              code: t.code,
                              name: t.name,
                              category: t.category,
                              debit_account_id: String(t.debit_account_id),
                              credit_account_id: String(t.credit_account_id),
                              description_template: t.description_template,
                              active: t.active,
                            });
                            setShowTrxModal(true);
                          }}
                          className="text-sky-400 hover:text-sky-300 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          title="Hapus Jenis Transaksi"
                          onClick={async () => {
                            if (!confirm(`Hapus jenis transaksi ${t.code}?`)) return;
                            await api(`/api/finance/transaction-types/${t.id}`, { method: 'DELETE' });
                            await load();
                          }}
                          className="text-rose-400 hover:text-rose-300 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                      <td className="p-2.5 font-mono font-semibold text-sky-300">{t.code}</td>
                      <td className="p-2.5">
                        <div className="font-medium text-white">{t.name}</div>
                        {t.description_template && (
                          <div className="text-[11px] text-slate-400">{t.description_template}</div>
                        )}
                      </td>
                      <td className="p-2.5 uppercase">{t.category}</td>
                      <td className="p-2.5 font-mono text-emerald-300">
                        {t.debit_account_code} — {t.debit_account_name}
                      </td>
                      <td className="p-2.5 font-mono text-amber-300">
                        {t.credit_account_code} — {t.credit_account_name}
                      </td>
                      <td className="p-2.5">
                        <span
                          className={`px-1.5 py-0.5 rounded-xs text-[10px] ${
                            t.active ? 'bg-emerald-950 text-emerald-300' : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {t.active ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Master COA */}
          <div className="bg-slate-900 border border-slate-800 rounded-xs p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-semibold text-base">Master Chart of Accounts / Bagan Akun ({accounts.length})</h2>
                <p className="text-xs text-slate-400">
                  Daftar akun akuntansi (Aset, Kewajiban, Ekuitas, Pendapatan, Beban) yang dipakai dalam jurnal dan mapping jenis transaksi.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingCoaId(null);
                  setCoaForm({ code: '', name: '', account_type: 'expense', is_cash_bank: false, active: true });
                  setShowCoaModal(true);
                }}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Tambah Akun COA
              </button>
            </div>

            <div className="border border-slate-800 rounded-xs overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="p-2.5">Aksi</th>
                    <th className="p-2.5">Kode</th>
                    <th className="p-2.5">Nama Akun</th>
                    <th className="p-2.5">Tipe</th>
                    <th className="p-2.5">Saldo Normal</th>
                    <th className="p-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {accounts.map((a) => (
                    <tr key={a.id} className={!a.active ? 'opacity-50' : ''}>
                      <td className="p-2.5 flex items-center gap-2">
                        <button
                          title="Edit COA"
                          onClick={() => {
                            setEditingCoaId(a.id);
                            setCoaForm({
                              code: a.code,
                              name: a.name,
                              account_type: a.account_type,
                              is_cash_bank: a.is_cash_bank,
                              active: a.active,
                            });
                            setShowCoaModal(true);
                          }}
                          className="text-sky-400 hover:text-sky-300 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        {!a.is_system && (
                          <button
                            title="Hapus COA"
                            onClick={async () => {
                              if (!confirm(`Hapus akun COA ${a.code} ${a.name}?`)) return;
                              setErrMsg(null);
                              try {
                                await api(`/api/finance/accounts/${a.id}`, { method: 'DELETE' });
                                await load();
                              } catch (err: unknown) {
                                setErrMsg(err instanceof Error ? err.message : 'Gagal menghapus COA');
                              }
                            }}
                            className="text-rose-400 hover:text-rose-300 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                      <td className="p-2.5 font-mono font-semibold">{a.code}</td>
                      <td className="p-2.5">
                        {a.name}{' '}
                        {a.is_cash_bank && <span className="text-[10px] text-emerald-400">(Kas/Bank)</span>}
                        {a.is_system && <span className="text-[10px] text-slate-500 ml-1">[Sistem]</span>}
                      </td>
                      <td className="p-2.5 uppercase">{a.account_type}</td>
                      <td className="p-2.5 uppercase">{a.normal_balance}</td>
                      <td className="p-2.5">
                        <span
                          className={`px-1.5 py-0.5 rounded-xs text-[10px] ${
                            a.active ? 'bg-emerald-950 text-emerald-300' : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {a.active ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MODAL TAMBAH / EDIT JENIS TRANSAKSI & MAPPING COA */}
      <Modal
        open={showTrxModal}
        onClose={() => setShowTrxModal(false)}
        title={editingTrxId ? 'Atur Mapping COA Jenis Transaksi' : 'Tambah Jenis Transaksi Baru'}
        subtitle="Tentukan Kode Transaksi serta pasangan Akun COA Debit dan Kredit otomatis."
        maxWidthClass="max-w-lg"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setErrMsg(null);
            try {
              const payload = {
                code: trxForm.code.trim().toUpperCase(),
                name: trxForm.name,
                category: trxForm.category,
                debit_account_id: Number(trxForm.debit_account_id),
                credit_account_id: Number(trxForm.credit_account_id),
                description_template: trxForm.description_template,
                active: trxForm.active,
              };
              if (editingTrxId) {
                await api(`/api/finance/transaction-types/${editingTrxId}`, {
                  method: 'PUT',
                  body: JSON.stringify(payload),
                });
              } else {
                await api('/api/finance/transaction-types', {
                  method: 'POST',
                  body: JSON.stringify(payload),
                });
              }
              setShowTrxModal(false);
              setMsg(`Mapping jenis transaksi ${payload.code} tersimpan.`);
              await load();
            } catch (err: unknown) {
              setErrMsg(err instanceof Error ? err.message : 'Gagal menyimpan jenis transaksi');
            }
          }}
          className="space-y-3 text-sm"
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Kode Transaksi *</label>
              <input
                required
                placeholder="mis. BW, PSB, OPS"
                value={trxForm.code}
                onChange={(e) => setTrxForm({ ...trxForm, code: e.target.value.toUpperCase() })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono uppercase"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Kategori</label>
              <select
                value={trxForm.category}
                onChange={(e) =>
                  setTrxForm({ ...trxForm, category: e.target.value as typeof trxForm.category })
                }
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              >
                <option value="expense">Pengeluaran (Expense)</option>
                <option value="income">Pemasukan (Income)</option>
                <option value="transfer">Transfer Antar Kas</option>
                <option value="adjustment">Penyesuaian / Modal</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Nama Jenis Transaksi *</label>
            <input
              required
              placeholder="mis. Pembayaran Bandwidth Upstream"
              value={trxForm.name}
              onChange={(e) => setTrxForm({ ...trxForm, name: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Akun COA Debit *</label>
            <select
              required
              value={trxForm.debit_account_id}
              onChange={(e) => setTrxForm({ ...trxForm, debit_account_id: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            >
              {accounts.filter((a) => a.active).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code} — {a.name} ({a.account_type})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Akun COA Kredit *</label>
            <select
              required
              value={trxForm.credit_account_id}
              onChange={(e) => setTrxForm({ ...trxForm, credit_account_id: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            >
              {accounts.filter((a) => a.active).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code} — {a.name} ({a.account_type})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Template Keterangan Default</label>
            <input
              placeholder="mis. Pembayaran tagihan bandwidth bulan ini"
              value={trxForm.description_template}
              onChange={(e) => setTrxForm({ ...trxForm, description_template: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={trxForm.active}
              onChange={(e) => setTrxForm({ ...trxForm, active: e.target.checked })}
            />
            <span>Jenis transaksi aktif (dapat digunakan saat pencatatan)</span>
          </label>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
            <button type="button" onClick={() => setShowTrxModal(false)} className="px-4 py-2 rounded-xs bg-slate-800 cursor-pointer">
              Batal
            </button>
            <button type="submit" className="px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 font-semibold cursor-pointer">
              Simpan Mapping COA
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL TAMBAH / EDIT MASTER COA */}
      <Modal
        open={showCoaModal}
        onClose={() => setShowCoaModal(false)}
        title={editingCoaId ? 'Edit Akun COA' : 'Tambah Akun Bagan Akun (COA)'}
        subtitle="Pengelolaan akun aset, kewajiban, modal, pendapatan, atau beban."
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setErrMsg(null);
            try {
              if (editingCoaId) {
                await api(`/api/finance/accounts/${editingCoaId}`, {
                  method: 'PUT',
                  body: JSON.stringify(coaForm),
                });
              } else {
                await api('/api/finance/accounts', {
                  method: 'POST',
                  body: JSON.stringify(coaForm),
                });
              }
              setShowCoaModal(false);
              setMsg(`Akun COA ${coaForm.code} tersimpan.`);
              await load();
            } catch (err: unknown) {
              setErrMsg(err instanceof Error ? err.message : 'Gagal menyimpan COA');
            }
          }}
          className="space-y-3 text-sm"
        >
          <div>
            <label className="block text-xs text-slate-400 mb-1">Kode Akun *</label>
            <input
              required
              placeholder="mis. 5106"
              value={coaForm.code}
              onChange={(e) => setCoaForm({ ...coaForm, code: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Nama Akun *</label>
            <input
              required
              placeholder="Nama Akun"
              value={coaForm.name}
              onChange={(e) => setCoaForm({ ...coaForm, name: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Tipe Akun</label>
            <select
              value={coaForm.account_type}
              onChange={(e) => setCoaForm({ ...coaForm, account_type: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            >
              <option value="asset">Asset (Aset)</option>
              <option value="liability">Liability (Kewajiban)</option>
              <option value="equity">Equity (Modal)</option>
              <option value="revenue">Revenue (Pendapatan)</option>
              <option value="expense">Expense (Beban)</option>
            </select>
          </div>
          {coaForm.account_type === 'asset' && (
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={coaForm.is_cash_bank}
                onChange={(e) => setCoaForm({ ...coaForm, is_cash_bank: e.target.checked })}
              />
              <span>Termasuk Dompet Kas / Rekening Bank</span>
            </label>
          )}
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={coaForm.active}
              onChange={(e) => setCoaForm({ ...coaForm, active: e.target.checked })}
            />
            <span>Akun Aktif</span>
          </label>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
            <button type="button" onClick={() => setShowCoaModal(false)} className="px-4 py-2 rounded-xs bg-slate-800 cursor-pointer">
              Batal
            </button>
            <button type="submit" className="px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 font-semibold cursor-pointer">
              Simpan Akun
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL CATAT PEMBAYARAN PELANGGAN */}
      {payTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" onClick={() => setPayTarget(null)}>
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              setErrMsg(null);
              try {
                const res = await api<{
                  journal_entry_number: string;
                  unisolated: boolean;
                  payment: CustomerPayment;
                }>(`/api/routers/${selectedRid}/finance/payments`, {
                  method: 'POST',
                  body: JSON.stringify({
                    ppp_secret_id: payTarget.secret_id,
                    amount: Number(payForm.amount),
                    payment_method: payForm.payment_method,
                    cash_account_id: payForm.cash_account_id ? Number(payForm.cash_account_id) : null,
                    months: Number(payForm.months),
                    notes: payForm.notes,
                    attachment_filename: payForm.attachment_filename || null,
                  }),
                });
                setMsg(
                  `Pembayaran ${res.payment.payment_number} (${res.journal_entry_number}) dicatat.${
                    res.unisolated ? ' Isolir pelanggan otomatis dibuka!' : ''
                  }`,
                );
                setPayTarget(null);
                await load();
              } catch (err: unknown) {
                setErrMsg(err instanceof Error ? err.message : 'Gagal mencatat pembayaran');
              }
            }}
            className="bg-slate-900 border border-slate-700 rounded-xs w-full max-w-lg p-6 space-y-4 text-sm shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-lg font-bold">Catat Pembayaran Pelanggan</h2>
                <p className="text-xs text-slate-400">
                  {payTarget.nama_pengguna || payTarget.secret_name} ({payTarget.secret_name}) • Tunggakan:{' '}
                  <strong className="text-rose-400">{formatCurrency(payTarget.total_arrears, currency)}</strong>
                </p>
              </div>
              <button type="button" onClick={() => setPayTarget(null)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Nominal Bayar ({currency}) *</label>
                <RupiahInput
                  min={1}
                  required
                  placeholder="150.000"
                  value={payForm.amount}
                  onChange={(digits) => setPayForm({ ...payForm, amount: digits })}
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Perpanjang (Bulan)</label>
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={payForm.months}
                  onChange={(e) => setPayForm({ ...payForm, months: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Metode Pembayaran</label>
                <select
                  value={payForm.payment_method}
                  onChange={(e) => setPayForm({ ...payForm, payment_method: e.target.value })}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                >
                  <option value="cash">Tunai (Cash)</option>
                  <option value="transfer">Transfer Bank</option>
                  <option value="qris">QRIS / E-Wallet</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Masuk ke Akun Kas/Bank</label>
                <select
                  value={payForm.cash_account_id}
                  onChange={(e) => setPayForm({ ...payForm, cash_account_id: e.target.value })}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                >
                  {cashAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} — {a.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-span-2">
                <label className="block text-xs text-slate-400 mb-1">Bukti Transfer / Nota (opsional)</label>
                <input
                  type="file"
                  accept="image/png,image/jpeg,application/pdf"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const fn = await handleUploadAttachment(f);
                    if (fn) setPayForm((p) => ({ ...p, attachment_filename: fn }));
                  }}
                  className="w-full text-xs text-slate-300"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-xs text-slate-400 mb-1">Catatan</label>
                <input
                  placeholder="mis. Bayar lewat kolektor"
                  value={payForm.notes}
                  onChange={(e) => setPayForm({ ...payForm, notes: e.target.value })}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPayTarget(null)} className="px-4 py-2 rounded-xs bg-slate-800 cursor-pointer">
                Batal
              </button>
              <button type="submit" className="px-4 py-2 rounded-xs bg-emerald-600 hover:bg-emerald-500 font-semibold cursor-pointer">
                Simpan Pembayaran
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL GENERATE TAGIHAN BULANAN */}
      {showGenModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" onClick={() => setShowGenModal(false)}>
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              setErrMsg(null);
              try {
                const res = await api<{
                  period_key: string;
                  generated_count: number;
                  skipped_existing: number;
                  skipped_no_price: number;
                  total_billed: number;
                }>(`/api/routers/${selectedRid}/finance/invoices/generate`, {
                  method: 'POST',
                  body: JSON.stringify({
                    period_key: genForm.period_key,
                    default_amount: genForm.default_amount ? Number(genForm.default_amount) : null,
                  }),
                });
                setMsg(
                  `Tagihan ${res.period_key}: ${res.generated_count} invoice dibuat (${formatCurrency(
                    res.total_billed,
                    currency,
                  )}), ${res.skipped_existing} sudah ada, ${res.skipped_no_price} belum punya tarif.`,
                );
                setShowGenModal(false);
                await load();
              } catch (err: unknown) {
                setErrMsg(err instanceof Error ? err.message : 'Gagal generate tagihan');
              }
            }}
            className="bg-slate-900 border border-slate-700 rounded-xs w-full max-w-md p-6 space-y-4 text-sm shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h2 className="text-lg font-bold">Generate Tagihan Bulanan (Invoice)</h2>
              <button type="button" onClick={() => setShowGenModal(false)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Periode Tagihan (YYYY-MM)</label>
              <input
                type="month"
                required
                value={genForm.period_key}
                onChange={(e) => setGenForm({ ...genForm, period_key: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Tarif Default Opsional (dipakai jika pelanggan belum punya tarif khusus)
              </label>
              <RupiahInput
                min={0}
                placeholder="150.000"
                value={genForm.default_amount}
                onChange={(digits) => setGenForm({ ...genForm, default_amount: digits })}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowGenModal(false)} className="px-4 py-2 rounded-xs bg-slate-800 cursor-pointer">
                Batal
              </button>
              <button type="submit" className="px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 font-semibold cursor-pointer">
                Generate Sekarang
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL ATUR TARIF BULANAN PELANGGAN */}
      <Modal
        open={Boolean(tariffTarget)}
        onClose={() => setTariffTarget(null)}
        title="Atur Tarif Bulanan Pelanggan"
        subtitle={
          tariffTarget
            ? `${tariffTarget.nama_pengguna || tariffTarget.secret_name} (${tariffTarget.secret_name})`
            : undefined
        }
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!tariffTarget) return;
            setErrMsg(null);
            try {
              const num = tariffAmount ? Number(tariffAmount) : 0;
              await api(`/api/routers/${selectedRid}/finance/customers/${tariffTarget.secret_id}/tariff`, {
                method: 'PUT',
                body: JSON.stringify({ monthly_price: Number.isFinite(num) && num > 0 ? num : null }),
              });
              setMsg(
                num > 0
                  ? `Tarif bulanan ${tariffTarget.secret_name} diatur ke ${formatCurrency(num)}.`
                  : `Tarif khusus ${tariffTarget.secret_name} dikosongkan.`,
              );
              setTariffTarget(null);
              await load();
            } catch (err: unknown) {
              setErrMsg(err instanceof Error ? err.message : 'Gagal menyimpan tarif pelanggan');
            }
          }}
          className="space-y-4 text-sm"
        >
          <div>
            <label className="block text-xs text-slate-400 mb-1.5">Tarif Bulanan ({currency})</label>
            <RupiahInput
              min={0}
              placeholder="150.000 (kosongkan untuk hapus tarif)"
              value={tariffAmount}
              onChange={(digits) => setTariffAmount(digits)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
            <button type="button" onClick={() => setTariffTarget(null)} className="px-4 py-2 rounded-xs bg-slate-800 cursor-pointer">
              Batal
            </button>
            <button type="submit" className="px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 font-semibold cursor-pointer">
              Simpan Tarif
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL KWITANSI PEMBAYARAN */}
      {receiptPayment && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4" onClick={() => setReceiptPayment(null)}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white text-slate-900 rounded-xs w-full max-w-md p-6 space-y-4 text-sm"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-lg font-bold flex items-center gap-1.5">
                  <FileText className="w-5 h-5 text-sky-600" /> Kwitansi Pembayaran
                </h2>
                <p className="text-xs text-slate-500">{activeRouter?.hotspot_name || 'ManagISP'}</p>
              </div>
              <span className="font-mono text-xs font-bold">{receiptPayment.payment_number}</span>
            </div>
            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between"><span className="text-slate-500">Pelanggan</span><strong>{receiptPayment.secret_name}</strong></div>
              <div className="flex justify-between"><span className="text-slate-500">Tanggal Bayar</span><span>{new Date(receiptPayment.paid_at).toLocaleString('id-ID')}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Metode</span><span className="uppercase">{receiptPayment.payment_method}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Diterima Oleh</span><span>{receiptPayment.received_by}</span></div>
              <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-bold">
                <span>Total Dibayar</span>
                <span className="text-emerald-700">{formatCurrency(receiptPayment.amount, currency)}</span>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 no-print">
              <button onClick={() => setReceiptPayment(null)} className="px-3 py-1.5 rounded-xs bg-slate-200 text-xs cursor-pointer">Tutup</button>
              <button onClick={() => window.print()} className="px-3 py-1.5 rounded-xs bg-sky-600 text-white text-xs font-semibold cursor-pointer">
                Cetak Kwitansi
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
