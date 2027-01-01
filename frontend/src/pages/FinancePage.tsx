import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  BarChart3,
  CheckCircle2,
  CreditCard,
  Download,
  Eye,
  FileText,
  Gift,
  Paperclip,
  Pencil,
  Percent,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldAlert,
  Tag,
  Ticket,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  api,
  CustomerFinanceRow,
  CustomerPayment,
  formatCurrency,
  JournalEntryDto,
  ResolvedDiscountPreview,
} from '../lib/api';
import { downloadCsv } from '../lib/financeExport';
import {
  AlertBanner,
  Modal,
  PageHeader,
  RupiahInput,
  StatCard,
  TablePagination,
  usePagination,
} from '../components';
import { CustomerDiscountModal, formatDiscountBadgeText } from '../components/CustomerDiscountModal';
import { CustomerDiscountsTab } from '../components/CustomerDiscountsTab';
import { RecurringExpensesTab } from '../components/RecurringExpensesTab';
import { RegistrationFeeSettingsTab } from '../components/RegistrationFeeSettingsTab';
import { useAppDispatch, useAppSelector } from '../store';
import { fetchFinanceOverview } from '../store/financeSlice';
import { fetchRouters, setSelectedRouterId } from '../store/routersSlice';

type FinanceTab = 'customers' | 'invoices' | 'discounts' | 'registration' | 'journal' | 'recurring';

const MANUAL_JOURNAL_SOURCES = new Set([
  'manual_income',
  'manual_expense',
  'cash_transfer',
  'custom',
  'by_code',
  'trx_income',
  'trx_expense',
  'trx_transfer',
  'trx_adjustment',
]);

const JOURNAL_SOURCE_LABELS: Record<string, string> = {
  manual_income: 'Pemasukan Manual',
  manual_expense: 'Pengeluaran Manual',
  cash_transfer: 'Transfer Antar Kas',
  by_code: 'Transaksi Berkode',
  trx_income: 'Pemasukan',
  trx_expense: 'Pengeluaran',
  trx_transfer: 'Transfer',
  trx_adjustment: 'Penyesuaian',
  ppp_invoice: 'Invoice PPPoE',
  ppp_payment: 'Pembayaran PPPoE',
  saldo_auto_deduct: 'Auto Potong Saldo',
  hotspot_sale: 'Voucher Hotspot',
  recurring_expense: 'Beban Berulang',
  prepaid_initial: 'Bayar di Muka (1105)',
  prepaid_amortization: 'Amortisasi Prepaid',
  registration_fee: 'Biaya Pendaftaran',
  payroll: 'Penggajian (Payroll)',
  reversal: 'Jurnal Pembalik',
  custom: 'Jurnal Manual',
};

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
    case 'bebas_biaya':
      return <span className="px-2 py-0.5 rounded-xs text-[11px] font-semibold bg-purple-950 text-purple-300 border border-purple-800/70">Bebas Biaya</span>;
    default:
      return <span className="px-2 py-0.5 rounded-xs text-[11px] bg-slate-800 text-slate-400">Belum Ada Tagihan</span>;
  }
}

export const FinancePage: React.FC = () => {
  const { routerId } = useParams();
  const dispatch = useAppDispatch();
  const routers = useAppSelector((s) => s.routers.items);
  const storeSelectedRid = useAppSelector((s) => s.routers.selectedRouterId);
  const selectedRid = routerId ? Number(routerId) : storeSelectedRid || routers[0]?.id || 0;
  const setSelectedRid = (rid: number) => dispatch(setSelectedRouterId(rid));

  const [tab, setTab] = useState<FinanceTab>('customers');

  const {
    accounts,
    transactionTypes,
    customers,
    packages,
    invoices,
    payments,
    journals,
    cashSummary,
    pnlReport,
  } = useAppSelector((s) => s.finance);

  const [startDate, setStartDate] = useState(monthStartStr());
  const [endDate, setEndDate] = useState(todayStr());

  const [jrnSearch, setJrnSearch] = useState('');
  const [jrnSourceFilter, setJrnSourceFilter] = useState('all');
  const [jrnStatusFilter, setJrnStatusFilter] = useState<'all' | 'posted' | 'voided'>('all');
  const [detailJrn, setDetailJrn] = useState<JournalEntryDto | null>(null);
  const [voidTarget, setVoidTarget] = useState<JournalEntryDto | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [editingJrn, setEditingJrn] = useState<JournalEntryDto | null>(null);

  const [searchText, setSearchText] = useState('');
  const [custFilter, setCustFilter] = useState<
    'all' | 'menunggak' | 'isolated' | 'lunas' | 'belum_lunas' | 'bebas_biaya' | 'has_credit'
  >('all');

  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  // Payment modal
  const [payTarget, setPayTarget] = useState<CustomerFinanceRow | null>(null);
  const [payForm, setPayForm] = useState({
    billAmount: '',
    paidAmount: '',
    discountType: 'rp' as 'rp' | 'percent',
    discountValue: '',
    useCreditBalance: false,
    payment_method: 'cash',
    cash_account_id: '',
    months: 1,
    notes: '',
    attachment_filename: '',
  });

  // Generate / create invoice modal
  const [showGenModal, setShowGenModal] = useState(false);
  const [discountModalCustomer, setDiscountModalCustomer] = useState<{
    id: number;
    name: string;
    sub?: string;
  } | null>(null);
  const [autoDiscPreview, setAutoDiscPreview] = useState<ResolvedDiscountPreview | null>(null);
  const [manualDiscTouched, setManualDiscTouched] = useState(false);
  const [genForm, setGenForm] = useState({
    mode: 'bulk' as 'bulk' | 'single',
    period_key: currentPeriodKey(),
    default_amount: '',
    secret_id: '',
    amount: '',
    discountType: 'rp' as 'rp' | 'percent',
    discountValue: '',
    due_date: '',
    notes: '',
  });

  // Receipt modal
  const [receiptPayment, setReceiptPayment] = useState<CustomerPayment | null>(null);

  // Tariff modal
  const [tariffTarget, setTariffTarget] = useState<CustomerFinanceRow | null>(null);
  const [tariffAmount, setTariffAmount] = useState('');

  // Package price settings modal
  const [showPkgModal, setShowPkgModal] = useState(false);
  const [pkgDrafts, setPkgDrafts] = useState<Record<number, string>>({});
  const [savingPkg, setSavingPkg] = useState(false);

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

  useEffect(() => {
    if (routerId) dispatch(setSelectedRouterId(Number(routerId)));
  }, [routerId, dispatch]);

  const load = async () => {
    setErrMsg(null);
    let rList = routers;
    if (rList.length === 0) {
      rList = await dispatch(fetchRouters()).unwrap();
    }
    const activeRid = selectedRid || (routerId ? Number(routerId) : rList[0]?.id || 0);
    if (!selectedRid && activeRid) dispatch(setSelectedRouterId(activeRid));

    await dispatch(
      fetchFinanceOverview({ routerId: activeRid, startDate, endDate }),
    ).unwrap();
  };

  useEffect(() => {
    load().catch((e) => setErrMsg(typeof e === 'string' ? e : 'Gagal memuat data keuangan'));
  }, [selectedRid, startDate, endDate]);

  const activeRouter = routers.find((r) => r.id === selectedRid);
  const currency = 'Rp';

  const postingAccounts = useMemo(() => accounts.filter((a) => a.active && !a.is_header), [accounts]);
  const cashAccounts = useMemo(() => postingAccounts.filter((a) => a.is_cash_bank), [postingAccounts]);
  const revenueAccounts = useMemo(() => postingAccounts.filter((a) => a.account_type === 'revenue'), [postingAccounts]);
  const expenseAccounts = useMemo(() => postingAccounts.filter((a) => a.account_type === 'expense'), [postingAccounts]);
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

  const paySummary = useMemo(() => {
    const billNum = Math.max(0, Number(payForm.billAmount) || 0);
    const isTopUp = payTarget ? payTarget.total_arrears === 0 && payForm.months === 0 : false;
    const rawDisc = isTopUp ? 0 : Math.max(0, Number(payForm.discountValue) || 0);
    const computedDisc =
      payForm.discountType === 'percent'
        ? Math.round((billNum * Math.min(100, rawDisc)) / 100)
        : rawDisc;
    const discountNum = Math.min(billNum, computedDisc);
    const netAfterDisc = Math.max(0, billNum - discountNum);
    const availableCredit = payTarget?.credit_balance || 0;
    const creditUsedNow =
      !isTopUp && payForm.useCreditBalance && availableCredit > 0
        ? Math.min(availableCredit, netAfterDisc)
        : 0;
    const cashNeeded = Math.max(0, netAfterDisc - creditUsedNow);
    const paidCashNum = Math.max(0, Number(payForm.paidAmount) || 0);
    const creditAdded = isTopUp ? paidCashNum : Math.max(0, paidCashNum - cashNeeded);
    return {
      isTopUp,
      billNum,
      discountNum,
      netAfterDisc,
      creditUsedNow,
      cashNeeded,
      paidCashNum,
      creditAdded,
    };
  }, [payTarget, payForm.billAmount, payForm.paidAmount, payForm.discountType, payForm.discountValue, payForm.useCreditBalance, payForm.months]);

  const filteredCustomers = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return customers.filter((c) => {
      if (custFilter === 'isolated' && !c.is_isolated) return false;
      if (custFilter === 'bebas_biaya' && !c.is_free) return false;
      if (custFilter === 'has_credit' && (c.credit_balance || 0) <= 0) return false;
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

  const cashAccountIds = useMemo(() => new Set(cashAccounts.map((a) => a.id)), [cashAccounts]);

  const dailyCashSummary = useMemo(() => {
    const today = todayStr();
    let inflowToday = 0;
    let outflowToday = 0;
    let txCountToday = 0;
    for (const j of journals) {
      if (j.entry_date !== today) continue;
      let touchesCash = false;
      for (const l of j.lines) {
        if (cashAccountIds.has(l.account_id)) {
          touchesCash = true;
          inflowToday += l.debit;
          outflowToday += l.credit;
        }
      }
      if (touchesCash) txCountToday += 1;
    }
    return {
      today,
      inflowToday,
      outflowToday,
      netToday: inflowToday - outflowToday,
      txCountToday,
    };
  }, [journals, cashAccountIds]);

  const filteredJournals = useMemo(() => {
    const q = jrnSearch.trim().toLowerCase();
    return journals.filter((j) => {
      if (jrnSourceFilter !== 'all' && j.source_type !== jrnSourceFilter) return false;
      if (jrnStatusFilter !== 'all' && j.status !== jrnStatusFilter) return false;
      if (!q) return true;
      const accHit = j.lines.some(
        (l) =>
          l.account_code.toLowerCase().includes(q) ||
          l.account_name.toLowerCase().includes(q) ||
          (l.memo || '').toLowerCase().includes(q),
      );
      return (
        j.entry_number.toLowerCase().includes(q) ||
        j.description.toLowerCase().includes(q) ||
        j.created_by.toLowerCase().includes(q) ||
        (j.transaction_type_code || '').toLowerCase().includes(q) ||
        j.source_type.toLowerCase().includes(q) ||
        accHit
      );
    });
  }, [journals, jrnSearch, jrnSourceFilter, jrnStatusFilter]);

  const customersPagination = usePagination(filteredCustomers, 10);
  const invoicesPagination = usePagination(invoices, 10);
  const paymentsPagination = usePagination(payments, 10);
  const journalsPagination = usePagination(filteredJournals, 10);

  // Live billing breakdown grouped by PPPoE Secret package for the Generate Invoice modal
  const billingPackageSummary = useMemo(() => {
    const groups = new Map<
      string,
      { profile: string; count: number; totalAmount: number; pricedCount: number; noPriceCount: number }
    >();
    let readyCount = 0;
    let totalEstimated = 0;
    let totalNoPrice = 0;
    let exemptCount = 0;
    let freeCount = 0;

    for (const c of customers) {
      if (c.is_free) {
        freeCount++;
        continue;
      }
      if (c.auto_isolir_exempt) {
        exemptCount++;
        continue;
      }
      const key = c.profile || 'default';
      const entry = groups.get(key) || {
        profile: key,
        count: 0,
        totalAmount: 0,
        pricedCount: 0,
        noPriceCount: 0,
      };
      entry.count += 1;
      if (c.monthly_price && c.monthly_price > 0) {
        entry.pricedCount += 1;
        entry.totalAmount += c.monthly_price;
        readyCount += 1;
        totalEstimated += c.monthly_price;
      } else {
        entry.noPriceCount += 1;
        totalNoPrice += 1;
      }
      groups.set(key, entry);
    }
    return {
      rows: Array.from(groups.values()).sort((a, b) => a.profile.localeCompare(b.profile)),
      readyCount,
      totalEstimated,
      totalNoPrice,
      exemptCount,
      freeCount,
    };
  }, [customers]);

  const openGenerateModal = (singleCustomer?: CustomerFinanceRow) => {
    const target = singleCustomer || customers.find((c) => !c.is_free) || customers[0];
    setGenForm({
      mode: singleCustomer ? 'single' : 'bulk',
      period_key: currentPeriodKey(),
      default_amount: '',
      secret_id: target ? String(target.secret_id) : '',
      amount: target?.monthly_price ? String(target.monthly_price) : '',
      discountType: 'rp',
      discountValue: '',
      due_date: '',
      notes: '',
    });
    setManualDiscTouched(false);
    setAutoDiscPreview(null);
    setShowGenModal(true);
  };

  useEffect(() => {
    if (!showGenModal || genForm.mode !== 'single' || !genForm.secret_id || !genForm.period_key) {
      setAutoDiscPreview(null);
      return;
    }
    const gross = Math.max(0, Number(genForm.amount) || 0);
    api<{ discount: ResolvedDiscountPreview | null }>(
      `/api/finance/customer-discounts/resolve?ppp_secret_id=${genForm.secret_id}&period_key=${encodeURIComponent(genForm.period_key)}&gross_amount=${gross}`,
    )
      .then((res) => {
        setAutoDiscPreview(res.discount || null);
      })
      .catch(() => setAutoDiscPreview(null));
  }, [showGenModal, genForm.mode, genForm.secret_id, genForm.period_key, genForm.amount]);

  const handleUploadAttachment = async (file: File): Promise<string | null> => {
    const fd = new FormData();
    fd.append('file', file);
    const res = await api<{ filename: string }>('/api/finance/attachments', { method: 'POST', body: fd });
    return res.filename;
  };

  const handleExportJournalCsv = () => {
    downloadCsv(
      `transaksi-keuangan-${startDate}-${endDate}.csv`,
      ['No Jurnal', 'Tanggal', 'Periode', 'Sumber', 'Kode Trx', 'Status', 'Deskripsi', 'Kode Akun', 'Nama Akun', 'Debit', 'Kredit', 'Petugas'],
      filteredJournals.flatMap((j) =>
        j.lines.map((l) => [
          j.entry_number,
          j.entry_date,
          j.period_key,
          JOURNAL_SOURCE_LABELS[j.source_type] || j.source_type,
          j.transaction_type_code || '',
          j.status,
          j.description,
          l.account_code,
          l.account_name,
          l.debit,
          l.credit,
          j.created_by,
        ]),
      ),
    );
  };

  const openEditJournal = (j: JournalEntryDto) => {
    setEditingJrn(j);
    const firstDebit = j.lines.find((l) => l.debit > 0);
    const firstCredit = j.lines.find((l) => l.credit > 0);
    if (j.transaction_type_code) {
      setJrnForm({
        mode: 'by_code',
        transaction_code: j.transaction_type_code,
        entry_date: j.entry_date,
        cash_account_id: cashAccounts[0] ? String(cashAccounts[0].id) : '',
        target_account_id: expenseAccounts[0] ? String(expenseAccounts[0].id) : '',
        amount: String(j.total_amount),
        description: j.description,
        attachment_filename: j.attachment_filename || '',
      });
    } else if (j.source_type === 'manual_income') {
      setJrnForm({
        mode: 'manual_income',
        transaction_code: '',
        entry_date: j.entry_date,
        cash_account_id: firstDebit ? String(firstDebit.account_id) : '',
        target_account_id: firstCredit ? String(firstCredit.account_id) : '',
        amount: String(j.total_amount),
        description: j.description,
        attachment_filename: j.attachment_filename || '',
      });
    } else if (j.source_type === 'cash_transfer') {
      setJrnForm({
        mode: 'cash_transfer',
        transaction_code: '',
        entry_date: j.entry_date,
        cash_account_id: firstCredit ? String(firstCredit.account_id) : '',
        target_account_id: firstDebit ? String(firstDebit.account_id) : '',
        amount: String(j.total_amount),
        description: j.description,
        attachment_filename: j.attachment_filename || '',
      });
    } else {
      setJrnForm({
        mode: 'manual_expense',
        transaction_code: '',
        entry_date: j.entry_date,
        cash_account_id: firstCredit ? String(firstCredit.account_id) : '',
        target_account_id: firstDebit ? String(firstDebit.account_id) : '',
        amount: String(j.total_amount),
        description: j.description,
        attachment_filename: j.attachment_filename || '',
      });
    }
    setShowJrnForm(true);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Transaksi Keuangan & Billing ISP"
        subtitle="Billing pelanggan PPPoE, pemantauan tunggakan/isolir, rekap voucher Hotspot, dan pembukuan double-entry akuntabel."
        icon={<Wallet className="w-6 h-6 text-emerald-400" />}
        actions={
          <>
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
                  ['discounts', 'Diskon Pelanggan'],
                  ['registration', 'Biaya Pendaftaran'],
                  ['journal', 'Transaksi & Kas'],
                  ['recurring', 'Beban Berulang'],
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
            <Link
              to={routerId ? `/r/${routerId}/finance/reports` : '/finance/reports'}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-sky-950/70 hover:bg-sky-900/70 border border-sky-800/70 text-sky-300 text-xs font-medium"
            >
              <BarChart3 className="w-3.5 h-3.5" /> Laporan Keuangan
            </Link>
            <button
              onClick={() => load().catch((e) => setErrMsg(typeof e === 'string' ? e : 'Gagal memuat'))}
              className="flex items-center gap-1 px-3 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 text-xs cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
          </>
        }
      />

      {errMsg && <AlertBanner variant="error" message={errMsg} onDismiss={() => setErrMsg(null)} />}
      {msg && <AlertBanner variant="info" message={msg} onDismiss={() => setMsg(null)} />}

      {/* KPI Ringkas */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 no-print">
        <StatCard
          label="Total Saldo Kas & Bank"
          value={formatCurrency(cashSummary?.total_cash_balance || 0, currency)}
          tone="emerald"
        />
        <StatCard
          label="Laba Bersih Periode Ini"
          value={formatCurrency(pnlReport?.net_profit || 0, currency)}
          tone={(pnlReport?.net_profit || 0) >= 0 ? 'sky' : 'rose'}
        />
        <StatCard
          label="Total Tunggakan Piutang"
          value={formatCurrency(customerKpis.totalArrears, currency)}
          tone="rose"
        />
        <StatCard
          label="Pelanggan Menunggak"
          value={`${customerKpis.overdueCusts} pelanggan`}
          tone="amber"
        />
        <StatCard
          label="Status Isolir / Lunas"
          value={
            <>
              <span className="text-rose-400">{customerKpis.isolatedCusts}</span> /{' '}
              <span className="text-emerald-400">{customerKpis.paidCusts}</span>
            </>
          }
        />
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
                <option value="has_credit">Punya Saldo Deposit</option>
                <option value="bebas_biaya">Bebas Biaya / Gratis</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  const init: Record<number, string> = {};
                  for (const p of packages) {
                    init[p.id] = p.monthly_price ? String(p.monthly_price) : '';
                  }
                  setPkgDrafts(init);
                  setShowPkgModal(true);
                }}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 text-sky-300 font-medium cursor-pointer"
              >
                <Settings className="w-4 h-4" /> Harga Paket PPP ({packages.length})
              </button>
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
                onClick={() => openGenerateModal()}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Generate Tagihan Bulanan
              </button>
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
              <thead className="bg-slate-950 text-slate-400 border-b border-slate-800 text-xs">
                <tr>
                  <th className="p-3">Aksi</th>
                  <th className="p-3">Pelanggan</th>
                  <th className="p-3">Paket &amp; Tarif</th>
                  <th className="p-3">Status Pembayaran</th>
                  <th className="p-3">Status Isolir</th>
                  <th className="p-3 text-right">Saldo</th>
                  <th className="p-3 text-right">Tunggakan</th>
                  <th className="p-3 text-right">Total Terbayar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {customersPagination.paginatedItems.map((c) => (
                  <tr key={c.secret_id} className="hover:bg-slate-800/30">
                    <td className="p-3 flex items-center gap-1.5">
                      <button
                        title="Catat Pembayaran / Top Up Saldo"
                        onClick={() => {
                          const defaultBill =
                            c.total_arrears > 0 ? c.total_arrears : c.monthly_price || 0;
                          setPayTarget(c);
                          setPayForm({
                            billAmount: defaultBill > 0 ? String(defaultBill) : '',
                            paidAmount: defaultBill > 0 ? String(defaultBill) : '',
                            discountType: 'rp',
                            discountValue: '',
                            useCreditBalance: false,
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
                        title={
                          c.is_free
                            ? 'Pelanggan Bebas Biaya tidak dibuatkan tagihan'
                            : 'Buat Tagihan Periode Ini (sesuai paket PPPoE)'
                        }
                        disabled={c.is_free}
                        onClick={() => openGenerateModal(c)}
                        className="p-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed text-sky-300 cursor-pointer"
                      >
                        <FileText className="w-4 h-4" />
                      </button>
                      <button
                        title="Atur Diskon Pelanggan Berjangka"
                        onClick={() =>
                          setDiscountModalCustomer({
                            id: c.secret_id,
                            name: c.nama_pengguna || c.secret_name,
                            sub: `PPP: ${c.secret_name} • Paket: ${c.profile}`,
                          })
                        }
                        className={`p-1.5 rounded-xs border cursor-pointer ${
                          c.active_discount
                            ? 'bg-purple-950 border-purple-700 text-purple-300 hover:bg-purple-900'
                            : 'bg-slate-800 border-transparent text-slate-400 hover:text-purple-300 hover:bg-slate-700'
                        }`}
                      >
                        <Tag className="w-4 h-4" />
                      </button>
                      <button
                        title={c.is_free ? 'Matikan status Bebas Biaya' : 'Jadikan Pelanggan Bebas Biaya (Gratis)'}
                        onClick={async () => {
                          setErrMsg(null);
                          try {
                            await api(`/api/routers/${selectedRid}/finance/customers/${c.secret_id}/free`, {
                              method: 'PUT',
                              body: JSON.stringify({ is_free: !c.is_free }),
                            });
                            setMsg(
                              !c.is_free
                                ? `${c.secret_name} ditandai Bebas Biaya (tidak ditagih & bebas isolir).`
                                : `Status Bebas Biaya untuk ${c.secret_name} dimatikan.`,
                            );
                            await load();
                          } catch (err: unknown) {
                            setErrMsg(err instanceof Error ? err.message : 'Gagal mengubah status bebas biaya');
                          }
                        }}
                        className={`p-1.5 rounded-xs border cursor-pointer ${
                          c.is_free
                            ? 'bg-purple-950 border-purple-700 text-purple-300 hover:bg-purple-900'
                            : 'bg-slate-800 border-transparent text-slate-400 hover:text-purple-300 hover:bg-slate-700'
                        }`}
                      >
                        <Gift className="w-4 h-4" />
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
                      <div className="font-medium text-white flex flex-wrap items-center gap-1.5">
                        <span>{c.nama_pengguna || c.secret_name}</span>
                        {c.active_discount && (
                          <button
                            type="button"
                            onClick={() =>
                              setDiscountModalCustomer({
                                id: c.secret_id,
                                name: c.nama_pengguna || c.secret_name,
                                sub: `PPP: ${c.secret_name} • Paket: ${c.profile}`,
                              })
                            }
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs text-[10px] font-semibold bg-purple-950 text-purple-200 border border-purple-700/70 hover:bg-purple-900 cursor-pointer"
                            title={c.active_discount.name}
                          >
                            <Tag className="w-2.5 h-2.5" />
                            {formatDiscountBadgeText(c.active_discount)}
                          </button>
                        )}
                      </div>
                      <div className="text-xs text-slate-400">
                        PPP: {c.secret_name} {c.no_hp ? `• ${c.no_hp}` : ''}
                      </div>
                      {c.alamat && <div className="text-[11px] text-slate-500">{c.alamat}</div>}
                    </td>
                    <td className="p-3 text-xs">
                      <div className="text-slate-200 font-medium">{c.profile}</div>
                      {c.is_free ? (
                        <div className="inline-block mt-0.5 px-1.5 py-0.5 rounded-xs text-[10px] font-semibold bg-purple-950 text-purple-300 border border-purple-800/70">
                          Rp 0 (Bebas Biaya)
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setTariffTarget(c);
                              setTariffAmount(c.custom_monthly_price ? String(c.custom_monthly_price) : '');
                            }}
                            className="text-sky-400 hover:underline cursor-pointer text-left"
                          >
                            {c.monthly_price ? formatCurrency(c.monthly_price, currency) : 'Set tarif bulanan'}
                          </button>
                          {c.custom_monthly_price ? (
                            <div className="text-[10px] text-amber-300">Tarif khusus pelanggan</div>
                          ) : c.package_price ? (
                            <div className="text-[10px] text-slate-400">Sesuai harga paket</div>
                          ) : null}
                        </>
                      )}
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
                      ) : c.is_free ? (
                        <span className="px-2 py-0.5 rounded-xs text-[11px] bg-purple-950 text-purple-300 border border-purple-800/70">
                          Bebas Biaya &amp; Isolir
                        </span>
                      ) : c.auto_isolir_exempt ? (
                        <span className="px-2 py-0.5 rounded-xs text-[11px] bg-sky-950 text-sky-300">VIP (Bebas Isolir)</span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-xs text-[11px] bg-emerald-950/60 text-emerald-300">Normal</span>
                      )}
                    </td>
                    <td className="p-3 text-right text-xs">
                      <div className={`font-semibold ${(c.credit_balance || 0) > 0 ? 'text-cyan-300' : 'text-slate-500'}`}>
                        {formatCurrency(c.credit_balance || 0, currency)}
                      </div>
                      {(c.credit_balance || 0) > 0 && (
                        <div className="text-[10px] text-cyan-400/80">Potong otomatis</div>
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
                    <td colSpan={8} className="p-8 text-center text-slate-500 text-xs">
                      <Users className="w-7 h-7 mx-auto mb-2 opacity-40" />
                      Belum ada data pelanggan PPPoE pada router ini.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            </div>
            <TablePagination
              page={customersPagination.page}
              pageSize={customersPagination.pageSize}
              totalItems={customersPagination.totalItems}
              totalPages={customersPagination.totalPages}
              startItem={customersPagination.startItem}
              endItem={customersPagination.endItem}
              onPageChange={customersPagination.setPage}
              onPageSizeChange={customersPagination.setPageSize}
            />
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
                onClick={() => openGenerateModal()}
                className="flex items-center gap-1 px-3 py-1.5 rounded-xs bg-sky-600 hover:bg-sky-500 text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Buat / Generate Tagihan
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="p-3">No. Invoice</th>
                    <th className="p-3">Pelanggan</th>
                    <th className="p-3">Paket PPPoE</th>
                    <th className="p-3">Periode</th>
                    <th className="p-3">Jatuh Tempo</th>
                    <th className="p-3 text-right">Tagihan</th>
                    <th className="p-3 text-right">Terbayar</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {invoicesPagination.paginatedItems.map((inv) => (
                    <tr key={inv.id} className={inv.status === 'void' ? 'opacity-50' : ''}>
                      <td className="p-3 font-mono">{inv.invoice_number}</td>
                      <td className="p-3 font-medium">
                        <div>{inv.secret_name}</div>
                        {inv.notes && <div className="text-[10px] text-slate-400">{inv.notes}</div>}
                      </td>
                      <td className="p-3">
                        <span className="px-1.5 py-0.5 rounded-xs bg-slate-800 text-sky-300 font-mono text-[11px]">
                          {inv.profile || '—'}
                        </span>
                      </td>
                      <td className="p-3">{inv.period_key}</td>
                      <td className="p-3">{inv.due_date}</td>
                      <td className="p-3 text-right">
                        <div>{formatCurrency(inv.amount, currency)}</div>
                        {(inv.discount_amount || 0) > 0 && (
                          <div className="text-[10px] text-amber-300">
                            Kotor {formatCurrency(inv.gross_amount || inv.amount + (inv.discount_amount || 0), currency)} • Diskon {formatCurrency(inv.discount_amount || 0, currency)}
                            {inv.customer_discount_id && (
                              <span className="ml-1 px-1 py-0.5 rounded-xs bg-purple-950 border border-purple-800/70 text-purple-300 text-[9px]">
                                Auto #{inv.customer_discount_id}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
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
                      <td colSpan={9} className="p-6 text-center text-slate-500">
                        Belum ada tagihan. Klik <strong>Generate Tagihan</strong> untuk membuat invoice periode ini.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <TablePagination
              page={invoicesPagination.page}
              pageSize={invoicesPagination.pageSize}
              totalItems={invoicesPagination.totalItems}
              totalPages={invoicesPagination.totalPages}
              startItem={invoicesPagination.startItem}
              endItem={invoicesPagination.endItem}
              onPageChange={invoicesPagination.setPage}
              onPageSizeChange={invoicesPagination.setPageSize}
            />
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
                  {paymentsPagination.paginatedItems.map((p) => (
                    <tr key={p.id}>
                      <td className="p-3 font-mono">{p.payment_number}</td>
                      <td className="p-3 text-slate-400">{new Date(p.paid_at).toLocaleString('id-ID')}</td>
                      <td className="p-3 font-medium">{p.secret_name}</td>
                      <td className="p-3 uppercase">
                        {p.payment_method === 'saldo' ? (
                          <span className="px-1.5 py-0.5 rounded-xs text-[10px] font-semibold bg-cyan-950 text-cyan-300 border border-cyan-800/70">
                            SALDO OTOMATIS
                          </span>
                        ) : (
                          p.payment_method
                        )}
                      </td>
                      <td className="p-3 text-right">
                        <div className="text-emerald-300 font-semibold">
                          {formatCurrency(p.amount, currency)}
                        </div>
                        {(p.discount_amount || 0) > 0 && (
                          <div className="text-[10px] text-amber-300">
                            Tagihan {formatCurrency(p.gross_amount || p.amount + (p.discount_amount || 0), currency)} • Diskon{' '}
                            {formatCurrency(p.discount_amount || 0, currency)}
                          </div>
                        )}
                        {(p.credit_added || 0) > 0 && (
                          <div className="text-[10px] text-cyan-300">
                            +Masuk Saldo {formatCurrency(p.credit_added || 0, currency)}
                          </div>
                        )}
                        {(p.credit_used || 0) > 0 && (
                          <div className="text-[10px] text-cyan-300">
                            Pakai Saldo {formatCurrency(p.credit_used || 0, currency)}
                          </div>
                        )}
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
            <TablePagination
              page={paymentsPagination.page}
              pageSize={paymentsPagination.pageSize}
              totalItems={paymentsPagination.totalItems}
              totalPages={paymentsPagination.totalPages}
              startItem={paymentsPagination.startItem}
              endItem={paymentsPagination.endItem}
              onPageChange={paymentsPagination.setPage}
              onPageSizeChange={paymentsPagination.setPageSize}
            />
          </div>
        </div>
      )}

      {/* TAB 3: TRANSAKSI KEUANGAN & BUKU KAS */}
      {tab === 'journal' && (
        <div className="space-y-5">
          {/* Ringkasan Kas Harian */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="bg-slate-900 border border-emerald-900/60 rounded-xs p-3.5">
              <div className="text-slate-400">Kas Masuk Hari Ini ({dailyCashSummary.today})</div>
              <div className="text-base font-bold text-emerald-400 font-mono mt-1">
                {formatCurrency(dailyCashSummary.inflowToday, currency)}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {dailyCashSummary.txCountToday} transaksi kas tercatat
              </div>
            </div>
            <div className="bg-slate-900 border border-rose-900/60 rounded-xs p-3.5">
              <div className="text-slate-400">Kas Keluar Hari Ini ({dailyCashSummary.today})</div>
              <div className="text-base font-bold text-rose-400 font-mono mt-1">
                {formatCurrency(dailyCashSummary.outflowToday, currency)}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Pengeluaran &amp; transfer keluar
              </div>
            </div>
            <div className="bg-slate-900 border border-sky-900/60 rounded-xs p-3.5">
              <div className="text-slate-400">Arus Kas Bersih Hari Ini</div>
              <div className={`text-base font-bold font-mono mt-1 ${dailyCashSummary.netToday >= 0 ? 'text-sky-300' : 'text-rose-300'}`}>
                {dailyCashSummary.netToday >= 0 ? '+' : ''}
                {formatCurrency(dailyCashSummary.netToday, currency)}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">Masuk dikurangi keluar hari ini</div>
            </div>
            <div className="bg-slate-900 border border-slate-800 rounded-xs p-3.5">
              <div className="text-slate-400">Total Saldo Kas &amp; Bank</div>
              <div className="text-base font-bold text-white font-mono mt-1">
                {formatCurrency(cashSummary?.total_cash_balance || 0, currency)}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">Akumulasi seluruh dompet kas</div>
            </div>
          </div>

          {/* Saldo Dompet Kas & Bank */}
          {cashSummary && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              {cashSummary.wallets.map((w) => (
                <div key={w.account_id} className="bg-slate-900/70 border border-slate-800 rounded-xs p-3">
                  <div className="text-slate-400">{w.code} — {w.name}</div>
                  <div className="text-sm font-bold text-white font-mono mt-1">
                    {formatCurrency(w.balance, currency)}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Filter, Cari & Action */}
          <div className="bg-slate-900 border border-slate-800 rounded-xs p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2" />
                <input
                  type="text"
                  placeholder="Cari uraian, no jurnal, kode, akun..."
                  value={jrnSearch}
                  onChange={(e) => setJrnSearch(e.target.value)}
                  className="pl-8 pr-3 py-1.5 w-56 rounded-xs bg-slate-950 border border-slate-700"
                />
              </div>
              <select
                value={jrnSourceFilter}
                onChange={(e) => setJrnSourceFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
              >
                <option value="all">Semua Kategori</option>
                {Object.entries(JOURNAL_SOURCE_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
              <select
                value={jrnStatusFilter}
                onChange={(e) => setJrnStatusFilter(e.target.value as typeof jrnStatusFilter)}
                className="px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
              >
                <option value="all">Semua Status</option>
                <option value="posted">Posted</option>
                <option value="voided">Voided</option>
              </select>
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
                  setEditingJrn(null);
                  setJrnForm({
                    mode: 'by_code',
                    transaction_code: defaultCode,
                    entry_date: todayStr(),
                    cash_account_id: defaultCash,
                    target_account_id: defaultExp,
                    amount: '',
                    description: '',
                    attachment_filename: '',
                  });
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
            onClose={() => {
              setShowJrnForm(false);
              setEditingJrn(null);
            }}
            title={editingJrn ? `Edit Transaksi ${editingJrn.entry_number}` : 'Catat Transaksi Keuangan'}
            subtitle={
              editingJrn
                ? 'Jika nominal/tanggal/akun diubah, sistem otomatis membuat jurnal pembalik & posting ulang agar audit tetap akurat.'
                : 'Pilih Kode Transaksi untuk otomatis mengisi mapping COA Debit & Kredit, atau gunakan mode manual.'
            }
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
                  if (editingJrn) {
                    await api(`/api/finance/journals/${editingJrn.id}`, {
                      method: 'PUT',
                      body: JSON.stringify(body),
                    });
                    setMsg(`Transaksi ${editingJrn.entry_number} berhasil diperbarui.`);
                  } else {
                    await api('/api/finance/journals', {
                      method: 'POST',
                      body: JSON.stringify(body),
                    });
                    setMsg('Transaksi berhasil dibukukan dengan jurnal Debit = Kredit seimbang.');
                  }
                  setShowJrnForm(false);
                  setEditingJrn(null);
                  setJrnForm({ ...jrnForm, amount: '', description: '', attachment_filename: '' });
                  await load();
                } catch (err: unknown) {
                  setErrMsg(err instanceof Error ? err.message : 'Gagal menyimpan transaksi');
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
                <button
                  type="button"
                  onClick={() => {
                    setShowJrnForm(false);
                    setEditingJrn(null);
                  }}
                  className="px-4 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 cursor-pointer"
                >
                  Batal
                </button>
                <button type="submit" className="px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 font-semibold cursor-pointer">
                  {editingJrn ? 'Simpan Perubahan' : 'Posting ke Jurnal'}
                </button>
              </div>
            </form>
          </Modal>

          {/* Tabel Transaksi Keuangan */}
          <div className="bg-slate-900 border border-slate-800 rounded-xs overflow-hidden">
            <div className="p-3.5 border-b border-slate-800 flex items-center justify-between text-xs">
              <span className="font-semibold text-sm text-white">Daftar Transaksi Keuangan ({filteredJournals.length})</span>
              <span className="text-slate-400">
                Halaman {journalsPagination.page} / {journalsPagination.totalPages} ({journalsPagination.pageSize} baris/hal)
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
              <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="p-3">No. Jurnal &amp; Tanggal</th>
                  <th className="p-3">Keterangan &amp; Rincian Akun (Debit / Kredit)</th>
                  <th className="p-3 text-right">Nilai</th>
                  <th className="p-3">Status &amp; Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {journalsPagination.paginatedItems.map((j) => (
                  <tr key={j.id} className={j.status === 'voided' ? 'opacity-60' : ''}>
                    <td className="p-3 align-top whitespace-nowrap">
                      <div className="font-mono font-semibold text-white">{j.entry_number}</div>
                      <div className="text-slate-400">{j.entry_date}</div>
                      <div className="flex flex-wrap gap-1 mt-1">
                        <span className="px-1.5 py-0.5 rounded-xs bg-slate-800 text-[10px] text-slate-300">
                          {JOURNAL_SOURCE_LABELS[j.source_type] || j.source_type}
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
                    <td className="p-3 align-top text-right font-semibold whitespace-nowrap font-mono">
                      {formatCurrency(j.total_amount, currency)}
                    </td>
                    <td className="p-3 align-top space-y-1.5 whitespace-nowrap">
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
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <button
                          onClick={() => setDetailJrn(j)}
                          className="flex items-center gap-1 text-sky-400 hover:underline cursor-pointer"
                        >
                          <Eye className="w-3 h-3" /> Detail
                        </button>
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
                        {j.status === 'posted' && MANUAL_JOURNAL_SOURCES.has(j.source_type) && (
                          <button
                            onClick={() => openEditJournal(j)}
                            className="flex items-center gap-1 text-emerald-400 hover:underline cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" /> Edit
                          </button>
                        )}
                        {j.status === 'posted' && j.source_type !== 'reversal' && (
                          <button
                            onClick={() => {
                              setVoidTarget(j);
                              setVoidReason('');
                            }}
                            className="flex items-center gap-1 text-rose-400 hover:underline cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" /> Void
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredJournals.length === 0 && (
                  <tr>
                    <td colSpan={4} className="p-6 text-center text-slate-500">
                      Belum ada transaksi yang sesuai filter pada rentang tanggal ini.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            </div>
            <TablePagination
              page={journalsPagination.page}
              pageSize={journalsPagination.pageSize}
              totalItems={journalsPagination.totalItems}
              totalPages={journalsPagination.totalPages}
              startItem={journalsPagination.startItem}
              endItem={journalsPagination.endItem}
              onPageChange={journalsPagination.setPage}
              onPageSizeChange={journalsPagination.setPageSize}
            />
          </div>

          {/* Modal Detail Transaksi */}
          <Modal
            open={Boolean(detailJrn)}
            onClose={() => setDetailJrn(null)}
            title={detailJrn ? `Detail Transaksi ${detailJrn.entry_number}` : ''}
            subtitle={detailJrn ? `${detailJrn.entry_date} • ${JOURNAL_SOURCE_LABELS[detailJrn.source_type] || detailJrn.source_type}` : ''}
            maxWidthClass="max-w-xl"
          >
            {detailJrn && (
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-2 gap-3 bg-slate-950 border border-slate-800 rounded-xs p-3">
                  <div>
                    <div className="text-slate-400">Status</div>
                    <div className="font-semibold text-white uppercase mt-0.5">{detailJrn.status}</div>
                  </div>
                  <div>
                    <div className="text-slate-400">Petugas</div>
                    <div className="text-white mt-0.5">{detailJrn.created_by}</div>
                  </div>
                  <div className="col-span-2">
                    <div className="text-slate-400">Keterangan</div>
                    <div className="text-white mt-0.5">{detailJrn.description}</div>
                  </div>
                  {detailJrn.void_reason && (
                    <div className="col-span-2 text-rose-300">
                      Void oleh {detailJrn.voided_by}: {detailJrn.void_reason}
                    </div>
                  )}
                </div>
                <div className="border border-slate-800 rounded-xs overflow-hidden">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                      <tr>
                        <th className="p-2.5">Akun COA</th>
                        <th className="p-2.5 text-right">Debit</th>
                        <th className="p-2.5 text-right">Kredit</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      {detailJrn.lines.map((l) => (
                        <tr key={l.id}>
                          <td className="p-2.5">
                            <span className="font-mono text-slate-400 mr-1.5">{l.account_code}</span>
                            {l.account_name}
                          </td>
                          <td className="p-2.5 text-right font-mono text-emerald-300">
                            {l.debit > 0 ? formatCurrency(l.debit, currency) : '—'}
                          </td>
                          <td className="p-2.5 text-right font-mono text-sky-300">
                            {l.credit > 0 ? formatCurrency(l.credit, currency) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex items-center justify-between pt-2">
                  {detailJrn.attachment_filename ? (
                    <a
                      href={`/api/uploads/${detailJrn.attachment_filename}`}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-1.5 text-amber-300 hover:underline"
                    >
                      <Paperclip className="w-3.5 h-3.5" /> Lihat Lampiran Nota
                    </a>
                  ) : (
                    <span className="text-slate-500">Tanpa lampiran</span>
                  )}
                  <button
                    onClick={() => setDetailJrn(null)}
                    className="px-4 py-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 cursor-pointer"
                  >
                    Tutup
                  </button>
                </div>
              </div>
            )}
          </Modal>

          {/* Modal Void / Hapus Transaksi (Jurnal Pembalik) */}
          <Modal
            open={Boolean(voidTarget)}
            onClose={() => setVoidTarget(null)}
            title={voidTarget ? `Batalkan (Void) ${voidTarget.entry_number}` : ''}
            subtitle="Sesuai standar akuntansi, transaksi dibatalkan melalui jurnal pembalik otomatis agar jejak audit tetap terjaga."
            maxWidthClass="max-w-md"
          >
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!voidTarget) return;
                setErrMsg(null);
                try {
                  await api(`/api/finance/journals/${voidTarget.id}/void`, {
                    method: 'POST',
                    body: JSON.stringify({ reason: voidReason.trim() || 'Koreksi admin' }),
                  });
                  setMsg(`Transaksi ${voidTarget.entry_number} dibatalkan via jurnal pembalik.`);
                  setVoidTarget(null);
                  setVoidReason('');
                  await load();
                } catch (err: unknown) {
                  setErrMsg(err instanceof Error ? err.message : 'Gagal void transaksi');
                }
              }}
              className="space-y-4 text-sm"
            >
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Alasan Pembatalan / Koreksi *</label>
                <input
                  required
                  placeholder="mis. Salah input nominal / dobel catat"
                  value={voidReason}
                  onChange={(e) => setVoidReason(e.target.value)}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setVoidTarget(null)}
                  className="px-4 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xs bg-rose-600 hover:bg-rose-500 font-semibold text-white cursor-pointer"
                >
                  Konfirmasi Void
                </button>
              </div>
            </form>
          </Modal>
        </div>
      )}

      {/* TAB: DISKON PELANGGAN BERJANGKA */}
      {tab === 'discounts' && (
        <CustomerDiscountsTab
          routerId={selectedRid}
          customers={customers}
          currency={currency}
          onChanged={() => load()}
          onMessage={(m) => setMsg(m)}
          onError={(e) => setErrMsg(e)}
        />
      )}

      {/* TAB: PENGATURAN BIAYA PENDAFTARAN */}
      {tab === 'registration' && (
        <RegistrationFeeSettingsTab
          accounts={accounts}
          currency={currency}
          onMessage={(m) => setMsg(m)}
          onError={(e) => setErrMsg(e)}
        />
      )}

      {/* TAB 4: BEBAN BERULANG & AMORTISASI BIAYA DIBAYAR DI MUKA */}
      {tab === 'recurring' && (
        <RecurringExpensesTab
          accounts={accounts}
          routerId={selectedRid}
          currency={currency}
          onChanged={() => load()}
          onMessage={(m) => setMsg(m)}
          onError={(e) => setErrMsg(e)}
        />
      )}

      {/* MODAL CATAT PEMBAYARAN PELANGGAN */}
      {payTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" onClick={() => setPayTarget(null)}>
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              setErrMsg(null);
              if (paySummary.paidCashNum <= 0 && paySummary.discountNum <= 0 && paySummary.creditUsedNow <= 0) {
                setErrMsg('Nominal pembayaran harus lebih besar dari Rp 0');
                return;
              }
              try {
                const res = await api<{
                  journal_entry_number: string;
                  credit_added: number;
                  credit_used: number;
                  new_credit_balance: number;
                  unisolated: boolean;
                  payment: CustomerPayment;
                }>(`/api/routers/${selectedRid}/finance/payments`, {
                  method: 'POST',
                  body: JSON.stringify({
                    ppp_secret_id: payTarget.secret_id,
                    amount: paySummary.paidCashNum,
                    discount_amount: paySummary.discountNum,
                    use_credit_balance: payForm.useCreditBalance,
                    payment_method: payForm.payment_method,
                    cash_account_id: payForm.cash_account_id ? Number(payForm.cash_account_id) : null,
                    months: Number(payForm.months),
                    notes: payForm.notes,
                    attachment_filename: payForm.attachment_filename || null,
                  }),
                });
                const notesParts: string[] = [];
                if (paySummary.discountNum > 0) {
                  notesParts.push(`diskon ${formatCurrency(paySummary.discountNum, currency)}`);
                }
                if (res.credit_added > 0) {
                  notesParts.push(`kelebihan ${formatCurrency(res.credit_added, currency)} masuk saldo`);
                }
                if (res.credit_used > 0) {
                  notesParts.push(`pakai saldo ${formatCurrency(res.credit_used, currency)}`);
                }
                const extraNote = notesParts.length > 0 ? ` (${notesParts.join(', ')})` : '';
                setMsg(
                  `Pembayaran ${res.payment.payment_number} (${res.journal_entry_number}) dicatat${extraNote}.${
                    res.unisolated ? ' Isolir pelanggan otomatis dibuka!' : ''
                  }`,
                );
                setPayTarget(null);
                await load();
              } catch (err: unknown) {
                setErrMsg(err instanceof Error ? err.message : 'Gagal mencatat pembayaran');
              }
            }}
            className="bg-slate-900 border border-slate-700 rounded-xs w-full max-w-lg p-6 space-y-4 text-sm shadow-2xl max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-lg font-bold">Catat Pembayaran Pelanggan</h2>
                <p className="text-xs text-slate-400">
                  {payTarget.nama_pengguna || payTarget.secret_name} ({payTarget.secret_name}) • Paket:{' '}
                  <strong className="text-slate-200">{payTarget.profile}</strong>{' '}
                  ({payTarget.monthly_price ? `${formatCurrency(payTarget.monthly_price, currency)}/bln` : 'Tarif belum diatur'}) • Tunggakan:{' '}
                  <strong className="text-rose-400">{formatCurrency(payTarget.total_arrears, currency)}</strong> • Saldo:{' '}
                  <strong className="text-cyan-300">{formatCurrency(payTarget.credit_balance || 0, currency)}</strong>
                </p>
              </div>
              <button type="button" onClick={() => setPayTarget(null)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            {payTarget.total_arrears === 0 && (
              <div className="flex gap-1 bg-slate-950 p-1 rounded-xs border border-slate-800 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    const base = payTarget.monthly_price || 0;
                    setPayForm((p) => ({
                      ...p,
                      months: 1,
                      billAmount: base > 0 ? String(base) : '',
                      paidAmount: base > 0 ? String(base) : '',
                    }));
                  }}
                  className={`flex-1 py-1.5 rounded-xs font-medium cursor-pointer ${
                    payForm.months > 0 ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Bayar Paket (Kelebihan Masuk Saldo)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPayForm((p) => ({
                      ...p,
                      months: 0,
                      billAmount: '',
                      discountValue: '',
                      useCreditBalance: false,
                    }))
                  }
                  className={`flex-1 py-1.5 rounded-xs font-medium cursor-pointer ${
                    payForm.months === 0 ? 'bg-cyan-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Top Up Saldo Saja
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              {!paySummary.isTopUp && (
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    {payTarget.total_arrears > 0 ? 'Total Tagihan Aktif' : 'Biaya Paket Langganan'} ({currency})
                  </label>
                  <RupiahInput
                    min={0}
                    placeholder="100.000"
                    value={payForm.billAmount}
                    onChange={(digits) => setPayForm({ ...payForm, billAmount: digits })}
                  />
                </div>
              )}
              <div className={paySummary.isTopUp ? 'col-span-2' : ''}>
                <label className="block text-xs text-slate-400 mb-1">
                  {paySummary.isTopUp ? 'Nominal Top Up Saldo' : 'Nominal Uang Dibayar'} ({currency}) *
                </label>
                <RupiahInput
                  min={0}
                  required
                  placeholder="150.000"
                  value={payForm.paidAmount}
                  onChange={(digits) => setPayForm({ ...payForm, paidAmount: digits })}
                />
              </div>

              {!paySummary.isTopUp && (
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Perpanjang (Bulan)</label>
                  <input
                    type="number"
                    min={1}
                    max={24}
                    value={payForm.months}
                    onChange={(e) => {
                      const nextMonths = Math.max(1, Number(e.target.value) || 1);
                      setPayForm((prev) => {
                        const nextBill =
                          payTarget.total_arrears === 0 && payTarget.monthly_price
                            ? String(payTarget.monthly_price * nextMonths)
                            : prev.billAmount;
                        return {
                          ...prev,
                          months: nextMonths,
                          billAmount: nextBill,
                          paidAmount: nextBill,
                        };
                      });
                    }}
                    className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                  />
                </div>
              )}

              {!paySummary.isTopUp && (payTarget.credit_balance || 0) > 0 && (
                <div className="flex items-end pb-1">
                  <label className="flex items-center gap-2 p-2 rounded-xs bg-cyan-950/40 border border-cyan-800/60 text-xs text-cyan-200 cursor-pointer w-full">
                    <input
                      type="checkbox"
                      checked={payForm.useCreditBalance}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        const avail = payTarget.credit_balance || 0;
                        const nextUsed = checked ? Math.min(avail, paySummary.netAfterDisc) : 0;
                        const nextCash = Math.max(0, paySummary.netAfterDisc - nextUsed);
                        setPayForm((p) => ({
                          ...p,
                          useCreditBalance: checked,
                          paidAmount: String(nextCash),
                        }));
                      }}
                      className="rounded-xs accent-cyan-500"
                    />
                    <span>
                      Pakai Saldo ({formatCurrency(payTarget.credit_balance || 0, currency)})
                    </span>
                  </label>
                </div>
              )}

              {!paySummary.isTopUp && (
                <div className="col-span-2 rounded-xs bg-slate-950/70 border border-slate-800 p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-medium text-amber-300 flex items-center gap-1.5">
                      <Percent className="w-3.5 h-3.5" /> Diskon Pembayaran (Opsional)
                    </label>
                    <div className="flex bg-slate-900 border border-slate-800 rounded-xs p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setPayForm((p) => ({ ...p, discountType: 'rp', discountValue: '' }))}
                        className={`px-2.5 py-0.5 rounded-xs cursor-pointer ${
                          payForm.discountType === 'rp' ? 'bg-amber-600 text-white font-semibold' : 'text-slate-400'
                        }`}
                      >
                        Nominal (Rp)
                      </button>
                      <button
                        type="button"
                        onClick={() => setPayForm((p) => ({ ...p, discountType: 'percent', discountValue: '' }))}
                        className={`px-2.5 py-0.5 rounded-xs cursor-pointer ${
                          payForm.discountType === 'percent' ? 'bg-amber-600 text-white font-semibold' : 'text-slate-400'
                        }`}
                      >
                        Persen (%)
                      </button>
                    </div>
                  </div>
                  {payForm.discountType === 'rp' ? (
                    <RupiahInput
                      min={0}
                      placeholder="0 (kosongkan jika tanpa diskon)"
                      value={payForm.discountValue}
                      onChange={(digits) => setPayForm({ ...payForm, discountValue: digits })}
                    />
                  ) : (
                    <div className="relative">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step="1"
                        placeholder="0 - 100"
                        value={payForm.discountValue}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '' || (Number(val) >= 0 && Number(val) <= 100)) {
                            setPayForm({ ...payForm, discountValue: val });
                          }
                        }}
                        className="w-full px-3 py-2 pr-8 rounded-xs bg-slate-950 border border-slate-700"
                      />
                      <span className="absolute right-3 top-2 text-xs text-slate-400">%</span>
                    </div>
                  )}

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1.5 border-t border-slate-800/80 text-xs">
                    <div>
                      <div className="text-[10px] text-slate-500">Wajib Tagihan</div>
                      <div className="font-mono text-slate-200">{formatCurrency(paySummary.netAfterDisc, currency)}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500">Diskon (4104)</div>
                      <div className="font-mono text-amber-300">
                        -{formatCurrency(paySummary.discountNum, currency)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500">Dibayar Kas/Bank</div>
                      <div className="font-mono font-bold text-emerald-400">
                        {formatCurrency(paySummary.paidCashNum, currency)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[10px] text-cyan-400">Masuk ke Saldo (+)</div>
                      <div className="font-mono font-bold text-cyan-300">
                        +{formatCurrency(paySummary.creditAdded, currency)}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {paySummary.creditAdded > 0 && (
                <div className="col-span-2 p-2.5 rounded-xs bg-cyan-950/60 border border-cyan-700/70 text-xs text-cyan-200">
                  Kelebihan pembayaran <strong>{formatCurrency(paySummary.creditAdded, currency)}</strong> otomatis masuk ke{' '}
                  <strong>Saldo Pelanggan</strong> dan akan memotong tagihan bulan berikutnya.
                </div>
              )}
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

      {/* MODAL BUAT / GENERATE TAGIHAN BULANAN */}
      <Modal
        open={showGenModal}
        onClose={() => setShowGenModal(false)}
        title="Buat / Generate Tagihan (Invoice)"
        subtitle="Nominal tagihan otomatis mengikuti paket PPPoE pada data secret user (atau tarif khusus pelanggan jika diatur)."
        maxWidthClass="max-w-xl"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setErrMsg(null);
            try {
              if (genForm.mode === 'bulk') {
                const res = await api<{
                  period_key: string;
                  generated_count: number;
                  skipped_existing: number;
                  skipped_no_price: number;
                  skipped_free?: number;
                  total_billed: number;
                  auto_paid_from_credit_count?: number;
                  total_credit_applied?: number;
                }>(`/api/routers/${selectedRid}/finance/invoices/generate`, {
                  method: 'POST',
                  body: JSON.stringify({
                    period_key: genForm.period_key,
                    default_amount: genForm.default_amount ? Number(genForm.default_amount) : null,
                  }),
                });
                const freeSuffix = res.skipped_free ? `, ${res.skipped_free} bebas biaya` : '';
                const creditSuffix =
                  res.total_credit_applied && res.total_credit_applied > 0
                    ? ` • ${res.auto_paid_from_credit_count} invoice otomatis memotong saldo (${formatCurrency(
                        res.total_credit_applied,
                        currency,
                      )})`
                    : '';
                setMsg(
                  `Tagihan ${res.period_key}: ${res.generated_count} invoice dibuat (${formatCurrency(
                    res.total_billed,
                    currency,
                  )}), ${res.skipped_existing} sudah ada, ${res.skipped_no_price} belum punya harga paket${freeSuffix}${creditSuffix}.`,
                );
              } else {
                const inv = await api<{
                  invoice_number: string;
                  amount: number;
                  paid_amount: number;
                  secret_name: string;
                }>(
                  `/api/routers/${selectedRid}/finance/invoices`,
                  {
                    method: 'POST',
                    body: JSON.stringify({
                      ppp_secret_id: Number(genForm.secret_id),
                      period_key: genForm.period_key,
                      due_date: genForm.due_date || null,
                      amount: genForm.amount ? Number(genForm.amount) : null,
                      discount_amount: (() => {
                        if (!manualDiscTouched && autoDiscPreview && autoDiscPreview.discount_amount > 0) {
                          return null; // Let backend apply & track used_cycles atomically!
                        }
                        if (!manualDiscTouched) return null;
                        const gross = Math.max(0, Number(genForm.amount) || 0);
                        const raw = Math.max(0, Number(genForm.discountValue) || 0);
                        const disc = genForm.discountType === 'percent' ? Math.round((gross * Math.min(100, raw)) / 100) : Math.round(raw);
                        return disc;
                      })(),
                      notes: genForm.notes || null,
                    }),
                  },
                );
                const autoCreditMsg =
                  inv.paid_amount > 0
                    ? ` (${formatCurrency(inv.paid_amount, currency)} otomatis dipotong dari saldo pelanggan)`
                    : '';
                setMsg(
                  `Invoice ${inv.invoice_number} untuk ${inv.secret_name} senilai ${formatCurrency(
                    inv.amount,
                    currency,
                  )} berhasil dibuat${autoCreditMsg}.`,
                );
              }
              setShowGenModal(false);
              await load();
            } catch (err: unknown) {
              setErrMsg(err instanceof Error ? err.message : 'Gagal membuat tagihan');
            }
          }}
          className="space-y-4 text-sm"
        >
          <div className="flex gap-1 bg-slate-950 p-1 rounded-xs border border-slate-800 text-xs">
            <button
              type="button"
              onClick={() => setGenForm((f) => ({ ...f, mode: 'bulk' }))}
              className={`flex-1 py-1.5 rounded-xs font-medium cursor-pointer ${
                genForm.mode === 'bulk' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Massal (Semua Pelanggan per Paket PPPoE)
            </button>
            <button
              type="button"
              onClick={() => {
                const selectedCust =
                  customers.find((c) => String(c.secret_id) === genForm.secret_id) || customers[0];
                setGenForm((f) => ({
                  ...f,
                  mode: 'single',
                  secret_id: selectedCust ? String(selectedCust.secret_id) : '',
                  amount: selectedCust?.monthly_price ? String(selectedCust.monthly_price) : f.amount,
                }));
              }}
              className={`flex-1 py-1.5 rounded-xs font-medium cursor-pointer ${
                genForm.mode === 'single' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Per Pelanggan (1 Tagihan)
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Periode Tagihan (YYYY-MM) *</label>
              <input
                type="month"
                required
                value={genForm.period_key}
                onChange={(e) => setGenForm({ ...genForm, period_key: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>

            {genForm.mode === 'single' && (
              <div>
                <label className="block text-xs text-slate-400 mb-1">Jatuh Tempo Opsional</label>
                <input
                  type="date"
                  value={genForm.due_date}
                  onChange={(e) => setGenForm({ ...genForm, due_date: e.target.value })}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                />
              </div>
            )}
          </div>

          {genForm.mode === 'bulk' ? (
            <>
              <div className="rounded-xs border border-slate-800 bg-slate-950/70 p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-200">
                    Rincian Tagihan Otomatis dari Paket Secret PPPoE
                  </span>
                  <span className="text-emerald-300 font-semibold">
                    {billingPackageSummary.readyCount} siap ditagih • {formatCurrency(billingPackageSummary.totalEstimated)}
                  </span>
                </div>
                <div className="border border-slate-800 rounded-xs overflow-x-auto max-h-44 overflow-y-auto">
                  <table className="w-full text-[11px] text-left">
                    <thead className="bg-slate-900 text-slate-400 border-b border-slate-800">
                      <tr>
                        <th className="p-2">Paket Secret</th>
                        <th className="p-2 text-center">Jumlah User</th>
                        <th className="p-2 text-right">Status Harga</th>
                        <th className="p-2 text-right">Estimasi Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      {billingPackageSummary.rows.map((r) => (
                        <tr key={r.profile}>
                          <td className="p-2 font-mono font-semibold text-sky-300">{r.profile}</td>
                          <td className="p-2 text-center">{r.count}</td>
                          <td className="p-2 text-right">
                            {r.noPriceCount === 0 ? (
                              <span className="text-emerald-300">Sesuai paket / tarif</span>
                            ) : r.pricedCount > 0 ? (
                              <span className="text-amber-300">{r.noPriceCount} belum bertarif</span>
                            ) : (
                              <span className="text-amber-300">Belum ada harga paket</span>
                            )}
                          </td>
                          <td className="p-2 text-right font-mono">
                            {r.totalAmount > 0 ? formatCurrency(r.totalAmount) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {(billingPackageSummary.exemptCount > 0 || billingPackageSummary.freeCount > 0) && (
                  <p className="text-[11px] text-slate-400">
                    {billingPackageSummary.freeCount > 0 && (
                      <span className="text-purple-300 mr-2">
                        {billingPackageSummary.freeCount} pelanggan Bebas Biaya otomatis dilewati.
                      </span>
                    )}
                    {billingPackageSummary.exemptCount > 0 && (
                      <span>{billingPackageSummary.exemptCount} pelanggan VIP (bebas isolir) dilewati.</span>
                    )}
                  </p>
                )}
              </div>

              {billingPackageSummary.totalNoPrice > 0 && (
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Tarif Fallback Opsional (hanya untuk {billingPackageSummary.totalNoPrice} pelanggan yang paketnya belum punya harga)
                  </label>
                  <RupiahInput
                    min={0}
                    placeholder="Kosongkan untuk lewati yang belum bertarif"
                    value={genForm.default_amount}
                    onChange={(digits) => setGenForm({ ...genForm, default_amount: digits })}
                  />
                </div>
              )}
            </>
          ) : (
            (() => {
              const selectedCust = customers.find((c) => String(c.secret_id) === genForm.secret_id);
              return (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Pelanggan PPPoE *</label>
                    <select
                      required
                      value={genForm.secret_id}
                      onChange={(e) => {
                        const found = customers.find((c) => String(c.secret_id) === e.target.value);
                        setGenForm((f) => ({
                          ...f,
                          secret_id: e.target.value,
                          amount: found?.monthly_price ? String(found.monthly_price) : '',
                        }));
                      }}
                      className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                    >
                      <option value="">-- Pilih Pelanggan --</option>
                      {customers.map((c) => (
                        <option key={c.secret_id} value={c.secret_id} disabled={c.is_free}>
                          {c.nama_pengguna || c.secret_name} ({c.secret_name}) — Paket: {c.profile}
                          {c.is_free ? ' [Bebas Biaya]' : c.monthly_price ? ` (${formatCurrency(c.monthly_price)})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  {selectedCust && (
                    <div className="rounded-xs bg-slate-950 border border-slate-800 px-3 py-2 text-xs flex items-center justify-between">
                      <span>
                        Paket Secret PPPoE: <strong className="text-sky-300 font-mono">{selectedCust.profile}</strong>
                      </span>
                      <span>
                        Tarif Paket:{' '}
                        <strong className="text-emerald-300">
                          {selectedCust.monthly_price ? formatCurrency(selectedCust.monthly_price) : 'Belum diatur'}
                        </strong>
                      </span>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs text-slate-400 mb-1">
                      Nominal Tagihan ({currency}) — otomatis terisi dari paket PPPoE *
                    </label>
                    <RupiahInput
                      min={1}
                      required
                      placeholder="100.000"
                      value={genForm.amount}
                      onChange={(digits) => setGenForm({ ...genForm, amount: digits })}
                    />
                  </div>

                  {autoDiscPreview && autoDiscPreview.discount_amount > 0 && !manualDiscTouched && (
                    <div className="rounded-xs border border-purple-700/70 bg-purple-950/40 p-3 text-xs flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-purple-200 flex items-center gap-1.5">
                          <Tag className="w-3.5 h-3.5" /> Diskon Berjangka Aktif: {autoDiscPreview.name}
                        </div>
                        <div className="text-[11px] text-purple-300/80 mt-0.5 font-mono">
                          Otomatis memotong {formatCurrency(autoDiscPreview.discount_amount, currency)} (COA 4104) • Siklus{' '}
                          {autoDiscPreview.used_cycles + 1}
                          {autoDiscPreview.max_cycles ? `/${autoDiscPreview.max_cycles}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setManualDiscTouched(true)}
                        className="px-2 py-1 rounded-xs bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 cursor-pointer"
                      >
                        Override Manual
                      </button>
                    </div>
                  )}

                  {(() => {
                    const grossNum = Math.max(0, Number(genForm.amount) || 0);
                    const rawDisc = Math.max(0, Number(genForm.discountValue) || 0);
                    const computedDisc =
                      genForm.discountType === 'percent'
                        ? Math.round((grossNum * Math.min(100, rawDisc)) / 100)
                        : Math.round(rawDisc);
                    const discNum = Math.min(grossNum, computedDisc);
                    const netNum = Math.max(0, grossNum - discNum);
                    if (autoDiscPreview && autoDiscPreview.discount_amount > 0 && !manualDiscTouched) {
                      return null;
                    }
                    return (
                      <div className="rounded-xs border border-amber-800/40 bg-amber-950/10 p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <label className="flex items-center gap-1.5 text-xs font-medium text-amber-300">
                            <Percent className="w-3.5 h-3.5" /> Diskon Pra-Tagihan {manualDiscTouched ? '(Manual Override)' : '(Opsional)'}
                          </label>
                          <div className="flex items-center gap-1.5">
                            {autoDiscPreview && manualDiscTouched && (
                              <button
                                type="button"
                                onClick={() => {
                                  setManualDiscTouched(false);
                                  setGenForm((f) => ({ ...f, discountValue: '' }));
                                }}
                                className="text-[10px] text-purple-300 hover:underline cursor-pointer"
                              >
                                Pakai Diskon Aktif
                              </button>
                            )}
                            <div className="flex rounded-xs overflow-hidden border border-slate-700 text-[11px]">
                              <button
                                type="button"
                                onClick={() => {
                                  setManualDiscTouched(true);
                                  setGenForm((f) => ({ ...f, discountType: 'rp', discountValue: '' }));
                                }}
                                className={`px-2 py-0.5 cursor-pointer ${
                                  genForm.discountType === 'rp' ? 'bg-amber-600 text-white font-semibold' : 'text-slate-400 hover:text-white'
                                }`}
                              >
                                {currency}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setManualDiscTouched(true);
                                  setGenForm((f) => ({ ...f, discountType: 'percent', discountValue: '' }));
                                }}
                                className={`px-2 py-0.5 cursor-pointer ${
                                  genForm.discountType === 'percent' ? 'bg-amber-600 text-white font-semibold' : 'text-slate-400 hover:text-white'
                                }`}
                              >
                                %
                              </button>
                            </div>
                          </div>
                        </div>

                        {genForm.discountType === 'rp' ? (
                          <RupiahInput
                            min={0}
                            placeholder="0 (kosongkan jika tanpa diskon)"
                            value={genForm.discountValue}
                            onChange={(digits) => {
                              setManualDiscTouched(true);
                              setGenForm({ ...genForm, discountValue: digits });
                            }}
                          />
                        ) : (
                          <input
                            type="number"
                            min={0}
                            max={99}
                            step="any"
                            placeholder="0 - 99 (%)"
                            value={genForm.discountValue}
                            onChange={(e) => {
                              setManualDiscTouched(true);
                              setGenForm({ ...genForm, discountValue: e.target.value });
                            }}
                            className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                          />
                        )}

                        {discNum > 0 && (
                          <div className="pt-1 border-t border-amber-800/30 text-[11px] flex items-center justify-between">
                            <span className="text-slate-400">
                              Kotor {formatCurrency(grossNum, currency)} − Diskon{' '}
                              <span className="text-amber-300 font-semibold">{formatCurrency(discNum, currency)}</span>
                            </span>
                            <span className="text-emerald-300 font-semibold">
                              Tagihan Bersih: {formatCurrency(netNum, currency)}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Catatan (opsional)</label>
                    <input
                      placeholder="Otomatis terisi nama paket & periode jika kosong"
                      value={genForm.notes}
                      onChange={(e) => setGenForm({ ...genForm, notes: e.target.value })}
                      className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                    />
                  </div>
                </div>
              );
            })()
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
            <button type="button" onClick={() => setShowGenModal(false)} className="px-4 py-2 rounded-xs bg-slate-800 cursor-pointer">
              Batal
            </button>
            <button type="submit" className="px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 font-semibold cursor-pointer">
              {genForm.mode === 'bulk' ? 'Generate Tagihan Sekarang' : 'Buat Tagihan Pelanggan'}
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL PENGATURAN HARGA PAKET PPP */}
      <Modal
        open={showPkgModal}
        onClose={() => setShowPkgModal(false)}
        title="Pengaturan Harga Paket PPPoE"
        subtitle="Hubungkan harga bulanan tiap profile/paket MikroTik (mis. 5Mb = Rp 100.000) agar otomatis masuk ke tagihan & pembayaran."
        maxWidthClass="max-w-2xl"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setSavingPkg(true);
            setErrMsg(null);
            try {
              for (const p of packages) {
                const raw = pkgDrafts[p.id] ?? '';
                const nextVal = raw ? Number(raw) : null;
                const prevVal = p.monthly_price || null;
                if (nextVal !== prevVal) {
                  await api(`/api/routers/${selectedRid}/finance/packages/${p.id}/price`, {
                    method: 'PUT',
                    body: JSON.stringify({ monthly_price: nextVal }),
                  });
                }
              }
              setShowPkgModal(false);
              setMsg('Pengaturan harga paket PPPoE tersimpan dan terhubung ke billing pelanggan.');
              await load();
            } catch (err: unknown) {
              setErrMsg(err instanceof Error ? err.message : 'Gagal menyimpan harga paket');
            } finally {
              setSavingPkg(false);
            }
          }}
          className="space-y-4 text-sm"
        >
          <div className="border border-slate-800 rounded-xs overflow-x-auto max-h-96 overflow-y-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-950 text-slate-400 border-b border-slate-800 sticky top-0">
                <tr>
                  <th className="p-2.5">Nama Paket / Profile</th>
                  <th className="p-2.5">Rate Limit</th>
                  <th className="p-2.5 text-center">Pelanggan</th>
                  <th className="p-2.5 w-52">Harga Bulanan (Rp)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {packages.map((p) => (
                  <tr key={p.id}>
                    <td className="p-2.5 font-semibold text-white">{p.name}</td>
                    <td className="p-2.5 font-mono text-slate-400">{p.rate_limit || '—'}</td>
                    <td className="p-2.5 text-center">{p.subscriber_count}</td>
                    <td className="p-2.5">
                      <RupiahInput
                        min={0}
                        placeholder="100.000"
                        value={pkgDrafts[p.id] ?? ''}
                        onChange={(digits) => setPkgDrafts((prev) => ({ ...prev, [p.id]: digits }))}
                      />
                    </td>
                  </tr>
                ))}
                {packages.length === 0 && (
                  <tr>
                    <td colSpan={4} className="p-6 text-center text-slate-500">
                      Belum ada PPP Profile pada router ini. Silakan sync dari menu PPP terlebih dahulu.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
            <button type="button" onClick={() => setShowPkgModal(false)} className="px-4 py-2 rounded-xs bg-slate-800 cursor-pointer">
              Batal
            </button>
            <button
              type="submit"
              disabled={savingPkg || packages.length === 0}
              className="px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 disabled:opacity-50 font-semibold cursor-pointer"
            >
              {savingPkg ? 'Menyimpan...' : 'Simpan Harga Paket'}
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL ATUR TARIF BULANAN PELANGGAN */}
      <Modal
        open={Boolean(tariffTarget)}
        onClose={() => setTariffTarget(null)}
        title="Atur Tarif Khusus Pelanggan"
        subtitle={
          tariffTarget
            ? `${tariffTarget.nama_pengguna || tariffTarget.secret_name} (${tariffTarget.secret_name}) • Paket: ${tariffTarget.profile} (${
                tariffTarget.package_price ? formatCurrency(tariffTarget.package_price) : 'Harga paket belum diatur'
              })`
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
                  ? `Tarif khusus ${tariffTarget.secret_name} diatur ke ${formatCurrency(num)}.`
                  : `Tarif ${tariffTarget.secret_name} dikembalikan mengikuti harga paket.`,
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
            <label className="block text-xs text-slate-400 mb-1.5">
              Tarif Khusus Bulanan ({currency}) — kosongkan untuk mengikuti harga paket
            </label>
            <RupiahInput
              min={0}
              placeholder={
                tariffTarget?.package_price
                  ? `${tariffTarget.package_price.toLocaleString('id-ID')} (kosong = ikut paket)`
                  : '100.000'
              }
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
                <p className="text-xs text-slate-500">{activeRouter?.hotspot_name || 'SabaLink'}</p>
              </div>
              <span className="font-mono text-xs font-bold">{receiptPayment.payment_number}</span>
            </div>
            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between"><span className="text-slate-500">Pelanggan</span><strong>{receiptPayment.secret_name}</strong></div>
              <div className="flex justify-between"><span className="text-slate-500">Tanggal Bayar</span><span>{new Date(receiptPayment.paid_at).toLocaleString('id-ID')}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Metode</span><span className="uppercase">{receiptPayment.payment_method}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Diterima Oleh</span><span>{receiptPayment.received_by}</span></div>
              {(receiptPayment.discount_amount || 0) > 0 && (
                <>
                  <div className="flex justify-between border-t border-slate-200 pt-2">
                    <span className="text-slate-500">Subtotal Tagihan</span>
                    <span>
                      {formatCurrency(
                        receiptPayment.gross_amount || receiptPayment.amount + (receiptPayment.discount_amount || 0),
                        currency,
                      )}
                    </span>
                  </div>
                  <div className="flex justify-between text-amber-700">
                    <span>Diskon Pembayaran</span>
                    <span>-{formatCurrency(receiptPayment.discount_amount || 0, currency)}</span>
                  </div>
                </>
              )}
              {(receiptPayment.credit_used || 0) > 0 && (
                <div className="flex justify-between text-cyan-700">
                  <span>Pemakaian Saldo Pelanggan</span>
                  <span>{formatCurrency(receiptPayment.credit_used || 0, currency)}</span>
                </div>
              )}
              {(receiptPayment.credit_added || 0) > 0 && (
                <div className="flex justify-between text-cyan-700">
                  <span>Kelebihan Masuk Saldo (+)</span>
                  <span>+{formatCurrency(receiptPayment.credit_added || 0, currency)}</span>
                </div>
              )}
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

      {/* MODAL ATUR DISKON PELANGGAN */}
      <CustomerDiscountModal
        open={Boolean(discountModalCustomer)}
        onClose={() => setDiscountModalCustomer(null)}
        customer={discountModalCustomer}
        currency={currency}
        onSaved={async (m) => {
          if (m) setMsg(m);
          await load();
        }}
        onError={(e) => setErrMsg(e)}
      />
    </div>
  );
};
