import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Lock,
  PieChart,
  Printer,
  RefreshCw,
  Scale,
  TrendingUp,
  Unlock,
  Wallet,
  XCircle,
} from 'lucide-react';
import {
  AccountingPeriod,
  api,
  BalanceSheetReport,
  CashFlowAccountRow,
  CashFlowStatementReport,
  FinanceAccount,
  FinancialStatisticsReport,
  formatCurrency,
  GeneralLedgerReport,
  JournalEntryDto,
  ProfitAndLossReport,
  TrialBalanceReport,
} from '../lib/api';
import { FinanceStatisticsTab } from '../components/FinanceStatisticsTab';
import {
  downloadCsv,
  exportAccountingPdf,
  fmtRpPlain,
} from '../lib/financeExport';
import {
  AlertBanner,
  PageHeader,
  StatCard,
  TablePagination,
  usePagination,
} from '../components';
import { useAppDispatch, useAppSelector } from '../store';
import { fetchRouters } from '../store/routersSlice';
import { usePermission } from '../hooks/usePermission';

type ReportTab =
  | 'stats'
  | 'jurnal'
  | 'ledger'
  | 'trial'
  | 'pnl'
  | 'cashflow'
  | 'balance'
  | 'closing';

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function fmtDateLocal(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function monthRange(offsetMonths = 0): { start: string; end: string } {
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth() + offsetMonths, 1);
  const last =
    offsetMonths === 0
      ? now
      : new Date(now.getFullYear(), now.getMonth() + offsetMonths + 1, 0);
  return { start: fmtDateLocal(first), end: fmtDateLocal(last) };
}

function yearRange(): { start: string; end: string } {
  const now = new Date();
  return { start: `${now.getFullYear()}-01-01`, end: fmtDateLocal(now) };
}

function quarterRange(): { start: string; end: string } {
  const now = new Date();
  const qStartMonth = Math.floor(now.getMonth() / 3) * 3;
  return {
    start: fmtDateLocal(new Date(now.getFullYear(), qStartMonth, 1)),
    end: fmtDateLocal(now),
  };
}

function currentPeriodKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

const SOURCE_LABELS: Record<string, string> = {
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
  hotspot_sale: 'Rekap Voucher Hotspot',
  recurring_expense: 'Beban Berulang',
  prepaid_initial: 'Bayar di Muka (1105)',
  prepaid_amortization: 'Amortisasi Prepaid',
  registration_fee: 'Biaya Pendaftaran',
  payroll: 'Penggajian (Payroll)',
  reversal: 'Jurnal Pembalik',
  custom: 'Jurnal Manual',
};

function BalanceBadge({ ok, okLabel, failLabel }: { ok: boolean; okLabel: string; failLabel: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xs text-xs font-semibold border ${
        ok
          ? 'bg-emerald-950/80 text-emerald-300 border-emerald-800/70'
          : 'bg-rose-950/80 text-rose-300 border-rose-800/70'
      }`}
    >
      {ok ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
      {ok ? okLabel : failLabel}
    </span>
  );
}

export const FinanceReportsPage: React.FC = () => {
  const { routerId } = useParams();
  const dispatch = useAppDispatch();
  const routers = useAppSelector((s) => s.routers.items);
  const authProfile = useAppSelector((s) => s.auth.profile);
  const financePerm = usePermission('finance');
  const canClosePeriod = financePerm.isAdmin || financePerm.canEdit;

  const companyName = authProfile?.tenant?.company_name || 'SabaLink';
  const currency = 'Rp';

  const initialRange = monthRange(0);
  const [tab, setTab] = useState<ReportTab>('stats');
  const [trendMonths, setTrendMonths] = useState<number>(6);
  const [routerFilter, setRouterFilter] = useState<string>(routerId || '');
  const [startDate, setStartDate] = useState(initialRange.start);
  const [endDate, setEndDate] = useState(initialRange.end);
  const [journalStatusFilter, setJournalStatusFilter] = useState<'all' | 'posted' | 'voided'>('all');
  const [hideZeroTrial, setHideZeroTrial] = useState(true);

  const [accounts, setAccounts] = useState<FinanceAccount[]>([]);
  const [ledgerAccountId, setLedgerAccountId] = useState<number>(0);

  const [statsReport, setStatsReport] = useState<FinancialStatisticsReport | null>(null);

  const [journals, setJournals] = useState<JournalEntryDto[]>([]);
  const [ledgerReport, setLedgerReport] = useState<GeneralLedgerReport | null>(null);
  const [trialReport, setTrialReport] = useState<TrialBalanceReport | null>(null);
  const [pnlReport, setPnlReport] = useState<ProfitAndLossReport | null>(null);
  const [cashFlowReport, setCashFlowReport] = useState<CashFlowStatementReport | null>(null);
  const [balanceReport, setBalanceReport] = useState<BalanceSheetReport | null>(null);
  const [periods, setPeriods] = useState<AccountingPeriod[]>([]);
  const [closePeriodInput, setClosePeriodInput] = useState(currentPeriodKey());

  const [loading, setLoading] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (routerId) setRouterFilter(routerId);
  }, [routerId]);

  useEffect(() => {
    if (routers.length === 0) {
      dispatch(fetchRouters()).catch(() => {});
    }
  }, [dispatch, routers.length]);

  const routerQuery = routerFilter ? `&router_id=${encodeURIComponent(routerFilter)}` : '';
  const scopeLabel = useMemo(() => {
    if (!routerFilter) return 'Konsolidasi Semua Router';
    const r = routers.find((x) => String(x.id) === routerFilter);
    return r ? `Router: ${r.hotspot_name} (${r.session_name})` : `Router #${routerFilter}`;
  }, [routerFilter, routers]);

  const periodSubtitle = useMemo(
    () => `Periode ${startDate || 'Awal'} s/d ${endDate || 'Sekarang'} • ${scopeLabel}`,
    [startDate, endDate, scopeLabel],
  );

  const loadAllReports = async () => {
    setLoading(true);
    setErrMsg(null);
    try {
      const statusQ =
        journalStatusFilter !== 'all' ? `&status=${encodeURIComponent(journalStatusFilter)}` : '';
      const [accs, jrns, tb, pnl, cf, bs, prds, stats] = await Promise.all([
        api<FinanceAccount[]>('/api/finance/accounts'),
        api<JournalEntryDto[]>(
          `/api/finance/journals?start_date=${startDate}&end_date=${endDate}${routerQuery}${statusQ}`,
        ),
        api<TrialBalanceReport>(
          `/api/finance/reports/trial-balance?start_date=${startDate}&end_date=${endDate}${routerQuery}`,
        ),
        api<ProfitAndLossReport>(
          `/api/finance/reports/pnl?start_date=${startDate}&end_date=${endDate}${routerQuery}`,
        ),
        api<CashFlowStatementReport>(
          `/api/finance/reports/cashflow-statement?start_date=${startDate}&end_date=${endDate}${routerQuery}`,
        ),
        api<BalanceSheetReport>(
          `/api/finance/reports/balance-sheet?as_of_date=${endDate}${routerQuery}`,
        ),
        api<AccountingPeriod[]>('/api/finance/periods'),
        api<FinancialStatisticsReport>(
          `/api/finance/reports/statistics?start_date=${startDate}&end_date=${endDate}&months=${trendMonths}${routerQuery}`,
        ),
      ]);

      setAccounts(accs);
      setJournals(jrns);
      setTrialReport(tb);
      setPnlReport(pnl);
      setCashFlowReport(cf);
      setBalanceReport(bs);
      setPeriods(prds);
      setStatsReport(stats);

      let activeAccId = ledgerAccountId;
      if (!activeAccId || !accs.some((a) => a.id === activeAccId && !a.is_header)) {
        const cashAcc = accs.find((a) => !a.is_header && a.is_cash_bank) || accs.find((a) => !a.is_header);
        if (cashAcc) {
          activeAccId = cashAcc.id;
          setLedgerAccountId(cashAcc.id);
        }
      }
      if (activeAccId) {
        const ldg = await api<GeneralLedgerReport>(
          `/api/finance/reports/ledger-detail?account_id=${activeAccId}&start_date=${startDate}&end_date=${endDate}${routerQuery}`,
        );
        setLedgerReport(ldg);
      }
    } catch (err: unknown) {
      setErrMsg(err instanceof Error ? err.message : 'Gagal memuat laporan keuangan');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAllReports();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startDate, endDate, routerFilter, journalStatusFilter, trendMonths]);

  useEffect(() => {
    if (!ledgerAccountId) return;
    api<GeneralLedgerReport>(
      `/api/finance/reports/ledger-detail?account_id=${ledgerAccountId}&start_date=${startDate}&end_date=${endDate}${routerQuery}`,
    )
      .then(setLedgerReport)
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ledgerAccountId]);

  const postingAccounts = useMemo(() => accounts.filter((a) => !a.is_header), [accounts]);

  const journalTotals = useMemo(() => {
    let totalDebit = 0;
    let totalCredit = 0;
    for (const j of journals) {
      for (const l of j.lines) {
        totalDebit += l.debit;
        totalCredit += l.credit;
      }
    }
    return {
      totalDebit,
      totalCredit,
      isBalanced: totalDebit === totalCredit,
    };
  }, [journals]);

  const visibleTrialRows = useMemo(() => {
    const rows = trialReport?.rows || [];
    if (!hideZeroTrial) return rows;
    return rows.filter(
      (r) =>
        r.opening_debit !== 0 ||
        r.opening_credit !== 0 ||
        r.mutation_debit !== 0 ||
        r.mutation_credit !== 0 ||
        r.ending_debit !== 0 ||
        r.ending_credit !== 0,
    );
  }, [trialReport, hideZeroTrial]);

  const journalsPagination = usePagination(journals, 15);
  const ledgerRows = ledgerReport?.rows || [];
  const ledgerPagination = usePagination(ledgerRows, 20);

  const profitMarginPct = useMemo(() => {
    if (!pnlReport || pnlReport.total_revenue <= 0) return null;
    return ((pnlReport.net_profit / pnlReport.total_revenue) * 100).toFixed(1);
  }, [pnlReport]);

  const applyPreset = (preset: 'this_month' | 'last_month' | 'quarter' | 'year' | 'all') => {
    if (preset === 'this_month') {
      const r = monthRange(0);
      setStartDate(r.start);
      setEndDate(r.end);
    } else if (preset === 'last_month') {
      const r = monthRange(-1);
      setStartDate(r.start);
      setEndDate(r.end);
    } else if (preset === 'quarter') {
      const r = quarterRange();
      setStartDate(r.start);
      setEndDate(r.end);
    } else if (preset === 'year') {
      const r = yearRange();
      setStartDate(r.start);
      setEndDate(r.end);
    } else {
      setStartDate('2020-01-01');
      setEndDate(fmtDateLocal(new Date()));
    }
  };

  // --- CSV Export ---
  const handleExportCsv = () => {
    const rangeTag = `${startDate}_${endDate}`;
    if (tab === 'stats' && statsReport) {
      downloadCsv(
        `statistik-keuangan-${rangeTag}.csv`,
        ['Periode', 'Pendapatan', 'Beban', 'Laba Bersih', 'Kas Masuk', 'Kas Keluar'],
        statsReport.monthly_trend.map((m) => [
          m.period_key,
          m.revenue,
          m.expense,
          m.net_profit,
          m.cash_inflow,
          m.cash_outflow,
        ]),
      );
    } else if (tab === 'jurnal') {
      downloadCsv(
        `jurnal-umum-${rangeTag}.csv`,
        ['No Jurnal', 'Tanggal', 'Periode', 'Sumber', 'Referensi', 'Kode Trx', 'Status', 'Deskripsi', 'Kode Akun', 'Nama Akun', 'Memo', 'Debit', 'Kredit', 'Petugas'],
        journals.flatMap((j) =>
          j.lines.map((l) => [
            j.entry_number,
            j.entry_date,
            j.period_key,
            SOURCE_LABELS[j.source_type] || j.source_type,
            j.source_id ?? '',
            j.transaction_type_code || '',
            j.status,
            j.description,
            l.account_code,
            l.account_name,
            l.memo,
            l.debit,
            l.credit,
            j.created_by,
          ]),
        ),
      );
    } else if (tab === 'ledger' && ledgerReport) {
      downloadCsv(
        `buku-besar-${ledgerReport.account.code}-${rangeTag}.csv`,
        ['Tanggal', 'No Jurnal', 'Sumber', 'Deskripsi', 'Memo', 'Debit', 'Kredit', 'Saldo Berjalan'],
        [
          ['', '', '', 'SALDO AWAL', '', '', '', ledgerReport.opening_balance],
          ...ledgerReport.rows.map((r) => [
            r.entry_date,
            r.entry_number,
            SOURCE_LABELS[r.source_type || ''] || r.source_type || '',
            r.description,
            r.memo,
            r.debit,
            r.credit,
            r.running_balance,
          ]),
          ['', '', '', 'TOTAL MUTASI & SALDO AKHIR', '', ledgerReport.total_debit, ledgerReport.total_credit, ledgerReport.closing_balance],
        ],
      );
    } else if (tab === 'trial' && trialReport) {
      downloadCsv(
        `neraca-saldo-${rangeTag}.csv`,
        ['Kode Akun', 'Nama Akun', 'Tipe', 'Saldo Awal Debit', 'Saldo Awal Kredit', 'Mutasi Debit', 'Mutasi Kredit', 'Saldo Akhir Debit', 'Saldo Akhir Kredit'],
        [
          ...visibleTrialRows.map((r) => [
            r.code,
            r.name,
            r.account_type,
            r.opening_debit,
            r.opening_credit,
            r.mutation_debit,
            r.mutation_credit,
            r.ending_debit,
            r.ending_credit,
          ]),
          [
            '',
            'TOTAL',
            '',
            trialReport.total_opening_debit,
            trialReport.total_opening_credit,
            trialReport.total_mutation_debit,
            trialReport.total_mutation_credit,
            trialReport.total_ending_debit,
            trialReport.total_ending_credit,
          ],
        ],
      );
    } else if (tab === 'pnl' && pnlReport) {
      downloadCsv(
        `laba-rugi-${rangeTag}.csv`,
        ['Kategori', 'Kode Akun', 'Nama Akun', 'Jumlah'],
        [
          ...pnlReport.revenues.map((r) => ['Pendapatan', r.code, r.name, r.balance]),
          ['Pendapatan', '', 'TOTAL PENDAPATAN', pnlReport.total_revenue],
          ...pnlReport.expenses.map((r) => ['Beban', r.code, r.name, r.balance]),
          ['Beban', '', 'TOTAL BEBAN', pnlReport.total_expense],
          ['Ringkasan', '', 'LABA / RUGI BERSIH', pnlReport.net_profit],
        ],
      );
    } else if (tab === 'cashflow' && cashFlowReport) {
      const pushAct = (label: string, items: CashFlowAccountRow[], net: number) => [
        ...items.map((r) => [label, r.code, r.name, r.inflow, r.outflow, r.net]),
        [label, '', `Arus Kas Bersih - ${label}`, '', '', net],
      ];
      downloadCsv(
        `arus-kas-${rangeTag}.csv`,
        ['Aktivitas', 'Kode Akun', 'Nama Akun', 'Kas Masuk', 'Kas Keluar', 'Netto'],
        [
          ['Saldo Awal', '', 'Saldo Kas & Bank Awal Periode', '', '', cashFlowReport.opening_cash_balance],
          ...pushAct('Operasi', cashFlowReport.operating, cashFlowReport.net_operating),
          ...pushAct('Investasi', cashFlowReport.investing, cashFlowReport.net_investing),
          ...pushAct('Pendanaan', cashFlowReport.financing, cashFlowReport.net_financing),
          ['Ringkasan', '', 'Perubahan Kas Bersih', '', '', cashFlowReport.net_change],
          ['Ringkasan', '', 'Saldo Kas & Bank Akhir Periode', '', '', cashFlowReport.closing_cash_balance],
        ],
      );
    } else if (tab === 'balance' && balanceReport) {
      downloadCsv(
        `neraca-${balanceReport.as_of_date}.csv`,
        ['Kelompok', 'Kode Akun', 'Nama Akun', 'Saldo'],
        [
          ...balanceReport.assets.map((r) => ['Aset', r.code, r.name, r.balance]),
          ['Aset', '', 'TOTAL ASET', balanceReport.total_assets],
          ...balanceReport.liabilities.map((r) => ['Kewajiban', r.code, r.name, r.balance]),
          ['Kewajiban', '', 'TOTAL KEWAJIBAN', balanceReport.total_liabilities],
          ...balanceReport.equities.map((r) => ['Ekuitas', r.code, r.name, r.balance]),
          ['Ekuitas', '', 'Laba / Rugi Berjalan', balanceReport.current_net_profit],
          ['Ringkasan', '', 'TOTAL KEWAJIBAN + EKUITAS', balanceReport.total_liabilities_and_equity],
        ],
      );
    } else if (tab === 'closing') {
      downloadCsv(
        `periode-tutup-buku.csv`,
        ['Periode', 'Status', 'Ditutup Oleh', 'Waktu Tutup'],
        periods.map((p) => [p.period_key, p.is_closed ? 'Terkunci' : 'Terbuka', p.closed_by || '', p.closed_at || '']),
      );
    }
  };

  // --- PDF Export ---
  const handleExportPdf = () => {
    const rangeTag = `${startDate}_${endDate}`;
    if (tab === 'stats' && statsReport) {
      exportAccountingPdf({
        companyName,
        title: 'Statistik Keuangan',
        subtitle: periodSubtitle,
        filename: `statistik-keuangan-${rangeTag}.pdf`,
        orientation: 'landscape',
        summaryCards: [
          { label: 'Total Pendapatan', value: fmtRpPlain(statsReport.kpis.total_revenue) },
          { label: 'Total Beban', value: fmtRpPlain(statsReport.kpis.total_expense) },
          { label: 'Laba / Rugi Bersih', value: fmtRpPlain(statsReport.kpis.net_profit) },
          { label: 'Saldo Kas & Bank', value: fmtRpPlain(statsReport.kpis.total_cash_balance) },
        ],
        sections: [
          {
            title: `Tren Bulanan (${statsReport.months_count} Bulan)`,
            columns: [
              { header: 'Periode', width: 1.5 },
              { header: 'Pendapatan', width: 2.0, align: 'right' },
              { header: 'Beban', width: 2.0, align: 'right' },
              { header: 'Laba Bersih', width: 2.0, align: 'right' },
              { header: 'Kas Masuk', width: 2.0, align: 'right' },
              { header: 'Kas Keluar', width: 2.0, align: 'right' },
            ],
            rows: statsReport.monthly_trend.map((m) => [
              m.label,
              fmtRpPlain(m.revenue),
              fmtRpPlain(m.expense),
              fmtRpPlain(m.net_profit),
              fmtRpPlain(m.cash_inflow),
              fmtRpPlain(m.cash_outflow),
            ]),
          },
          {
            title: 'Komposisi Beban per Akun COA',
            columns: [
              { header: 'Kode', width: 1.2 },
              { header: 'Nama Akun', width: 4.0 },
              { header: 'Nominal', width: 2.2, align: 'right' },
              { header: 'Porsi (%)', width: 1.2, align: 'right' },
            ],
            rows: statsReport.expense_breakdown.map((r) => [
              r.code,
              r.name,
              fmtRpPlain(r.amount),
              `${r.share_pct}%`,
            ]),
          },
        ],
      });
    } else if (tab === 'jurnal') {
      exportAccountingPdf({
        companyName,
        title: 'Jurnal Umum (General Journal)',
        subtitle: periodSubtitle,
        filename: `jurnal-umum-${rangeTag}.pdf`,
        orientation: 'landscape',
        statusBadge: {
          label: journalTotals.isBalanced ? 'SEIMBANG' : 'TIDAK SEIMBANG',
          ok: journalTotals.isBalanced,
        },
        summaryCards: [
          { label: 'Jumlah Jurnal', value: `${journals.length} entri` },
          { label: 'Total Debit', value: fmtRpPlain(journalTotals.totalDebit) },
          { label: 'Total Kredit', value: fmtRpPlain(journalTotals.totalCredit) },
        ],
        sections: [
          {
            columns: [
              { header: 'Tanggal', width: 1.2 },
              { header: 'No. Jurnal', width: 2.0 },
              { header: 'Sumber / Ref', width: 1.6 },
              { header: 'Akun / Keterangan', width: 4.0 },
              { header: 'Debit', width: 1.6, align: 'right' },
              { header: 'Kredit', width: 1.6, align: 'right' },
            ],
            rows: journals.flatMap((j) =>
              j.lines.map((l, idx) => [
                idx === 0 ? j.entry_date : '',
                idx === 0 ? j.entry_number : '',
                idx === 0 ? `${SOURCE_LABELS[j.source_type] || j.source_type}${j.source_id ? ` #${j.source_id}` : ''}` : '',
                `${l.account_code} ${l.account_name}${idx === 0 ? ` — ${j.description}` : l.memo ? ` (${l.memo})` : ''}`,
                l.debit > 0 ? fmtRpPlain(l.debit) : '-',
                l.credit > 0 ? fmtRpPlain(l.credit) : '-',
              ]),
            ),
            totalsRow: ['', '', '', 'TOTAL JURNAL', fmtRpPlain(journalTotals.totalDebit), fmtRpPlain(journalTotals.totalCredit)],
          },
        ],
      });
    } else if (tab === 'ledger' && ledgerReport) {
      exportAccountingPdf({
        companyName,
        title: `Buku Besar — ${ledgerReport.account.code} ${ledgerReport.account.name}`,
        subtitle: `${periodSubtitle} • Saldo Normal: ${ledgerReport.account.normal_balance.toUpperCase()}`,
        filename: `buku-besar-${ledgerReport.account.code}-${rangeTag}.pdf`,
        orientation: 'landscape',
        summaryCards: [
          { label: 'Saldo Awal', value: fmtRpPlain(ledgerReport.opening_balance) },
          { label: 'Mutasi Debit', value: fmtRpPlain(ledgerReport.total_debit) },
          { label: 'Mutasi Kredit', value: fmtRpPlain(ledgerReport.total_credit) },
          { label: 'Saldo Akhir', value: fmtRpPlain(ledgerReport.closing_balance) },
        ],
        sections: [
          {
            columns: [
              { header: 'Tanggal', width: 1.3 },
              { header: 'No. Jurnal', width: 2.0 },
              { header: 'Uraian / Referensi', width: 4.0 },
              { header: 'Debit', width: 1.5, align: 'right' },
              { header: 'Kredit', width: 1.5, align: 'right' },
              { header: 'Saldo Berjalan', width: 1.7, align: 'right' },
            ],
            rows: [
              ['-', '-', 'SALDO AWAL PERIODE', '-', '-', fmtRpPlain(ledgerReport.opening_balance)],
              ...ledgerReport.rows.map((r) => [
                r.entry_date,
                r.entry_number,
                r.description + (r.memo && r.memo !== r.description ? ` (${r.memo})` : ''),
                r.debit > 0 ? fmtRpPlain(r.debit) : '-',
                r.credit > 0 ? fmtRpPlain(r.credit) : '-',
                fmtRpPlain(r.running_balance),
              ]),
            ],
            totalsRow: [
              '',
              '',
              'TOTAL MUTASI & SALDO AKHIR',
              fmtRpPlain(ledgerReport.total_debit),
              fmtRpPlain(ledgerReport.total_credit),
              fmtRpPlain(ledgerReport.closing_balance),
            ],
          },
        ],
      });
    } else if (tab === 'trial' && trialReport) {
      exportAccountingPdf({
        companyName,
        title: 'Neraca Saldo (Trial Balance)',
        subtitle: periodSubtitle,
        filename: `neraca-saldo-${rangeTag}.pdf`,
        orientation: 'landscape',
        statusBadge: {
          label: trialReport.is_balanced ? 'SEIMBANG' : 'TIDAK SEIMBANG',
          ok: trialReport.is_balanced,
        },
        sections: [
          {
            columns: [
              { header: 'Kode', width: 1.0 },
              { header: 'Nama Akun', width: 3.0 },
              { header: 'Awal Debit', width: 1.5, align: 'right' },
              { header: 'Awal Kredit', width: 1.5, align: 'right' },
              { header: 'Mutasi Debit', width: 1.5, align: 'right' },
              { header: 'Mutasi Kredit', width: 1.5, align: 'right' },
              { header: 'Akhir Debit', width: 1.5, align: 'right' },
              { header: 'Akhir Kredit', width: 1.5, align: 'right' },
            ],
            rows: visibleTrialRows.map((r) => [
              r.code,
              r.name,
              r.opening_debit > 0 ? fmtRpPlain(r.opening_debit) : '-',
              r.opening_credit > 0 ? fmtRpPlain(r.opening_credit) : '-',
              r.mutation_debit > 0 ? fmtRpPlain(r.mutation_debit) : '-',
              r.mutation_credit > 0 ? fmtRpPlain(r.mutation_credit) : '-',
              r.ending_debit > 0 ? fmtRpPlain(r.ending_debit) : '-',
              r.ending_credit > 0 ? fmtRpPlain(r.ending_credit) : '-',
            ]),
            totalsRow: [
              '',
              'TOTAL',
              fmtRpPlain(trialReport.total_opening_debit),
              fmtRpPlain(trialReport.total_opening_credit),
              fmtRpPlain(trialReport.total_mutation_debit),
              fmtRpPlain(trialReport.total_mutation_credit),
              fmtRpPlain(trialReport.total_ending_debit),
              fmtRpPlain(trialReport.total_ending_credit),
            ],
          },
        ],
      });
    } else if (tab === 'pnl' && pnlReport) {
      exportAccountingPdf({
        companyName,
        title: 'Laporan Laba Rugi (Profit & Loss)',
        subtitle: periodSubtitle,
        filename: `laba-rugi-${rangeTag}.pdf`,
        summaryCards: [
          { label: 'Total Pendapatan', value: fmtRpPlain(pnlReport.total_revenue) },
          { label: 'Total Beban', value: fmtRpPlain(pnlReport.total_expense) },
          { label: 'Laba / Rugi Bersih', value: fmtRpPlain(pnlReport.net_profit) },
          { label: 'Margin Bersih', value: profitMarginPct ? `${profitMarginPct}%` : '-' },
        ],
        sections: [
          {
            title: 'Pendapatan (Revenue)',
            columns: [
              { header: 'Kode', width: 1.4 },
              { header: 'Nama Akun', width: 5.0 },
              { header: 'Jumlah', width: 2.2, align: 'right' },
            ],
            rows: pnlReport.revenues.map((r) => [r.code, r.name, fmtRpPlain(r.balance)]),
            totalsRow: ['', 'Total Pendapatan', fmtRpPlain(pnlReport.total_revenue)],
          },
          {
            title: 'Beban & Pengeluaran (Expense)',
            columns: [
              { header: 'Kode', width: 1.4 },
              { header: 'Nama Akun', width: 5.0 },
              { header: 'Jumlah', width: 2.2, align: 'right' },
            ],
            rows: pnlReport.expenses.map((r) => [r.code, r.name, fmtRpPlain(r.balance)]),
            totalsRow: ['', 'Total Beban', fmtRpPlain(pnlReport.total_expense)],
          },
          {
            title: 'Ringkasan Laba / Rugi',
            columns: [
              { header: 'Keterangan', width: 6.4 },
              { header: 'Nominal', width: 2.2, align: 'right' },
            ],
            rows: [['Laba / Rugi Bersih (Total Pendapatan - Total Beban)', fmtRpPlain(pnlReport.net_profit)]],
          },
        ],
      });
    } else if (tab === 'cashflow' && cashFlowReport) {
      const cfCols = [
        { header: 'Kode', width: 1.2 },
        { header: 'Nama Akun Lawan', width: 3.6 },
        { header: 'Kas Masuk', width: 1.6, align: 'right' as const },
        { header: 'Kas Keluar', width: 1.6, align: 'right' as const },
        { header: 'Netto', width: 1.6, align: 'right' as const },
      ];
      exportAccountingPdf({
        companyName,
        title: 'Laporan Arus Kas (Cash Flow Statement)',
        subtitle: periodSubtitle,
        filename: `arus-kas-${rangeTag}.pdf`,
        statusBadge: {
          label: cashFlowReport.is_reconciled ? 'TEREKONSILIASI' : 'SELISIH',
          ok: cashFlowReport.is_reconciled,
        },
        summaryCards: [
          { label: 'Saldo Kas Awal', value: fmtRpPlain(cashFlowReport.opening_cash_balance) },
          { label: 'Arus Kas Bersih', value: fmtRpPlain(cashFlowReport.net_change) },
          { label: 'Saldo Kas Akhir', value: fmtRpPlain(cashFlowReport.closing_cash_balance) },
        ],
        sections: [
          {
            title: 'Aktivitas Operasi',
            columns: cfCols,
            rows: cashFlowReport.operating.map((r) => [r.code, r.name, fmtRpPlain(r.inflow), fmtRpPlain(r.outflow), fmtRpPlain(r.net)]),
            totalsRow: ['', 'Arus Kas Bersih dari Operasi', fmtRpPlain(cashFlowReport.operating_inflow), fmtRpPlain(cashFlowReport.operating_outflow), fmtRpPlain(cashFlowReport.net_operating)],
          },
          {
            title: 'Aktivitas Investasi',
            columns: cfCols,
            rows: cashFlowReport.investing.map((r) => [r.code, r.name, fmtRpPlain(r.inflow), fmtRpPlain(r.outflow), fmtRpPlain(r.net)]),
            totalsRow: ['', 'Arus Kas Bersih dari Investasi', fmtRpPlain(cashFlowReport.investing_inflow), fmtRpPlain(cashFlowReport.investing_outflow), fmtRpPlain(cashFlowReport.net_investing)],
          },
          {
            title: 'Aktivitas Pendanaan',
            columns: cfCols,
            rows: cashFlowReport.financing.map((r) => [r.code, r.name, fmtRpPlain(r.inflow), fmtRpPlain(r.outflow), fmtRpPlain(r.net)]),
            totalsRow: ['', 'Arus Kas Bersih dari Pendanaan', fmtRpPlain(cashFlowReport.financing_inflow), fmtRpPlain(cashFlowReport.financing_outflow), fmtRpPlain(cashFlowReport.net_financing)],
          },
          {
            title: 'Rekonsiliasi Dompet Kas & Bank',
            columns: [
              { header: 'Kode', width: 1.2 },
              { header: 'Akun Kas / Bank', width: 3.0 },
              { header: 'Saldo Awal', width: 1.6, align: 'right' },
              { header: 'Masuk', width: 1.5, align: 'right' },
              { header: 'Keluar', width: 1.5, align: 'right' },
              { header: 'Saldo Akhir', width: 1.6, align: 'right' },
            ],
            rows: cashFlowReport.wallets.map((w) => [
              w.code,
              w.name,
              fmtRpPlain(w.opening_balance),
              fmtRpPlain(w.period_inflow),
              fmtRpPlain(w.period_outflow),
              fmtRpPlain(w.closing_balance),
            ]),
          },
        ],
      });
    } else if (tab === 'balance' && balanceReport) {
      exportAccountingPdf({
        companyName,
        title: 'Neraca / Posisi Keuangan (Balance Sheet)',
        subtitle: `Per Tanggal ${balanceReport.as_of_date} • ${scopeLabel}`,
        filename: `neraca-${balanceReport.as_of_date}.pdf`,
        statusBadge: {
          label: balanceReport.is_balanced ? 'SEIMBANG' : 'TIDAK SEIMBANG',
          ok: balanceReport.is_balanced,
        },
        summaryCards: [
          { label: 'Total Aset', value: fmtRpPlain(balanceReport.total_assets) },
          { label: 'Total Kewajiban', value: fmtRpPlain(balanceReport.total_liabilities) },
          { label: 'Ekuitas + Laba Berjalan', value: fmtRpPlain(balanceReport.total_equity_base + balanceReport.current_net_profit) },
        ],
        sections: [
          {
            title: 'Aset (Assets)',
            columns: [
              { header: 'Kode', width: 1.4 },
              { header: 'Nama Akun', width: 5.0 },
              { header: 'Saldo', width: 2.2, align: 'right' },
            ],
            rows: balanceReport.assets.map((r) => [r.code, r.name, fmtRpPlain(r.balance)]),
            totalsRow: ['', 'Total Aset', fmtRpPlain(balanceReport.total_assets)],
          },
          {
            title: 'Kewajiban (Liabilities)',
            columns: [
              { header: 'Kode', width: 1.4 },
              { header: 'Nama Akun', width: 5.0 },
              { header: 'Saldo', width: 2.2, align: 'right' },
            ],
            rows: balanceReport.liabilities.map((r) => [r.code, r.name, fmtRpPlain(r.balance)]),
            totalsRow: ['', 'Total Kewajiban', fmtRpPlain(balanceReport.total_liabilities)],
          },
          {
            title: 'Ekuitas & Laba Berjalan',
            columns: [
              { header: 'Kode', width: 1.4 },
              { header: 'Nama Akun', width: 5.0 },
              { header: 'Saldo', width: 2.2, align: 'right' },
            ],
            rows: [
              ...balanceReport.equities.map((r) => [r.code, r.name, fmtRpPlain(r.balance)]),
              ['-', 'Laba / Rugi Berjalan', fmtRpPlain(balanceReport.current_net_profit)],
            ],
            totalsRow: ['', 'Total Kewajiban + Ekuitas', fmtRpPlain(balanceReport.total_liabilities_and_equity)],
          },
        ],
      });
    }
  };

  const renderCashFlowSection = (
    title: string,
    accentClass: string,
    items: CashFlowAccountRow[],
    inflow: number,
    outflow: number,
    net: number,
  ) => (
    <div className="border border-slate-800 rounded-xs overflow-hidden">
      <div className="px-4 py-2.5 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
        <h3 className={`text-xs font-bold uppercase tracking-wider ${accentClass}`}>{title}</h3>
        <span className={`font-mono text-xs font-bold ${net >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
          {formatCurrency(net, currency)}
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="bg-slate-950/60 text-slate-400 border-b border-slate-800">
            <tr>
              <th className="p-2.5">Akun Lawan</th>
              <th className="p-2.5 text-right">Kas Masuk</th>
              <th className="p-2.5 text-right">Kas Keluar</th>
              <th className="p-2.5 text-right">Arus Netto</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80">
            {items.map((r) => (
              <tr key={r.code}>
                <td className="p-2.5">
                  <span className="font-mono text-slate-400 mr-2">{r.code}</span>
                  <span className="text-slate-100">{r.name}</span>
                </td>
                <td className="p-2.5 text-right font-mono text-emerald-300">
                  {r.inflow > 0 ? formatCurrency(r.inflow, currency) : '—'}
                </td>
                <td className="p-2.5 text-right font-mono text-rose-300">
                  {r.outflow > 0 ? formatCurrency(r.outflow, currency) : '—'}
                </td>
                <td className={`p-2.5 text-right font-mono font-semibold ${r.net >= 0 ? 'text-white' : 'text-rose-300'}`}>
                  {formatCurrency(r.net, currency)}
                </td>
              </tr>
            ))}
            {items.length === 0 && (
              <tr>
                <td colSpan={4} className="p-3 text-center text-slate-500">
                  Tidak ada mutasi kas pada kelompok ini.
                </td>
              </tr>
            )}
            <tr className="bg-slate-950 font-bold">
              <td className="p-2.5">Subtotal {title}</td>
              <td className="p-2.5 text-right font-mono text-emerald-300">{formatCurrency(inflow, currency)}</td>
              <td className="p-2.5 text-right font-mono text-rose-300">{formatCurrency(outflow, currency)}</td>
              <td className={`p-2.5 text-right font-mono ${net >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                {formatCurrency(net, currency)}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );

  const tabs: Array<[ReportTab, string, React.ReactNode]> = [
    ['stats', 'Statistik Keuangan', <PieChart className="w-3.5 h-3.5" />],
    ['jurnal', 'Jurnal Umum', <FileText className="w-3.5 h-3.5" />],
    ['ledger', 'Buku Besar', <BookOpen className="w-3.5 h-3.5" />],
    ['trial', 'Neraca Saldo', <Scale className="w-3.5 h-3.5" />],
    ['pnl', 'Laba Rugi', <TrendingUp className="w-3.5 h-3.5" />],
    ['cashflow', 'Arus Kas', <Wallet className="w-3.5 h-3.5" />],
    ['balance', 'Neraca', <BarChart3 className="w-3.5 h-3.5" />],
    ['closing', 'Tutup Buku', <Lock className="w-3.5 h-3.5" />],
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Laporan Keuangan & Akuntansi"
        subtitle="Pembukuan double-entry berbasis Chart of Accounts: Jurnal Umum, Buku Besar, Neraca Saldo, Laba Rugi, Arus Kas & Neraca."
        icon={<BarChart3 className="w-6 h-6 text-sky-400" />}
        actions={
          <div className="flex flex-wrap items-center gap-2 no-print">
            <Link
              to={routerFilter ? `/r/${routerFilter}/finance` : '/finance'}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-200"
            >
              <Wallet className="w-3.5 h-3.5 text-emerald-400" /> Transaksi Keuangan
            </Link>
            <button
              onClick={() => loadAllReports()}
              disabled={loading}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 text-xs cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>
        }
      />

      {errMsg && <AlertBanner variant="error" message={errMsg} onDismiss={() => setErrMsg(null)} />}
      {msg && <AlertBanner variant="info" message={msg} onDismiss={() => setMsg(null)} />}

      {/* KPI Ringkas Akuntansi */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 no-print">
        <StatCard
          label="Saldo Kas & Bank Akhir"
          value={formatCurrency(cashFlowReport?.closing_cash_balance || 0, currency)}
          tone="emerald"
        />
        <StatCard
          label="Total Pendapatan Periode"
          value={formatCurrency(pnlReport?.total_revenue || 0, currency)}
          tone="sky"
        />
        <StatCard
          label="Laba / Rugi Bersih"
          value={formatCurrency(pnlReport?.net_profit || 0, currency)}
          tone={(pnlReport?.net_profit || 0) >= 0 ? 'emerald' : 'rose'}
        />
        <StatCard
          label="Status Keseimbangan"
          value={
            balanceReport && trialReport
              ? balanceReport.is_balanced && trialReport.is_balanced
                ? 'Seimbang (Valid)'
                : 'Perlu Cek'
              : '—'
          }
          tone={balanceReport?.is_balanced && trialReport?.is_balanced ? 'emerald' : 'amber'}
        />
      </div>

      {/* Filter Periode & Aksi Export */}
      <div className="bg-slate-900 border border-slate-800 rounded-xs p-4 space-y-3 text-xs no-print">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={routerFilter}
              onChange={(e) => setRouterFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
            >
              <option value="">Semua Router (Konsolidasi)</option>
              {routers.map((r) => (
                <option key={r.id} value={r.id}>
                  Router: {r.hotspot_name} ({r.session_name})
                </option>
              ))}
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
            <div className="flex flex-wrap gap-1">
              {(
                [
                  ['this_month', 'Bulan Ini'],
                  ['last_month', 'Bulan Lalu'],
                  ['quarter', 'Kuartal Ini'],
                  ['year', 'Tahun Ini'],
                  ['all', 'Semua'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => applyPreset(key)}
                  className="px-2 py-1.5 rounded-xs bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 cursor-pointer"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleExportCsv}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" /> Export CSV
            </button>
            {tab !== 'closing' && (
              <button
                onClick={handleExportPdf}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xs bg-sky-700 hover:bg-sky-600 text-white font-medium cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Export PDF
              </button>
            )}
            <button
              onClick={() => window.print()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" /> Cetak
            </button>
          </div>
        </div>

        {/* Sub-Tabs */}
        <div className="flex flex-wrap gap-1 pt-2 border-t border-slate-800">
          {tabs.map(([k, lbl, icon]) => (
            <button
              key={k}
              onClick={() => setTab(k)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xs font-medium cursor-pointer transition-colors ${
                tab === k
                  ? 'bg-sky-600 text-white'
                  : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
              }`}
            >
              {icon}
              {lbl}
            </button>
          ))}
        </div>
      </div>

      {/* Print Header */}
      <div className="hidden print:block border-b border-slate-400 pb-3 mb-4 text-black">
        <div className="text-lg font-bold">{companyName}</div>
        <div className="text-sm font-semibold">{tabs.find(([k]) => k === tab)?.[1]}</div>
        <div className="text-xs">{periodSubtitle}</div>
      </div>

      {/* TAB 0: STATISTIK KEUANGAN */}
      {tab === 'stats' && statsReport && (
        <FinanceStatisticsTab
          data={statsReport}
          currency={currency}
          routerFilter={routerFilter}
          trendMonths={trendMonths}
          onChangeTrendMonths={setTrendMonths}
        />
      )}

      {/* TAB 1: JURNAL UMUM */}
      {tab === 'jurnal' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xs overflow-hidden space-y-0">
          <div className="p-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-white">Jurnal Umum (General Journal)</h2>
              <p className="text-xs text-slate-400">{periodSubtitle}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 no-print">
              <select
                value={journalStatusFilter}
                onChange={(e) => setJournalStatusFilter(e.target.value as typeof journalStatusFilter)}
                className="px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700 text-xs"
              >
                <option value="all">Semua Status</option>
                <option value="posted">Posted</option>
                <option value="voided">Voided</option>
              </select>
              <BalanceBadge
                ok={journalTotals.isBalanced}
                okLabel="Debit = Kredit (Seimbang)"
                failLabel="Tidak Seimbang"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="p-3">Tanggal &amp; No. Jurnal</th>
                  <th className="p-3">Referensi / Sumber</th>
                  <th className="p-3">Akun &amp; Keterangan</th>
                  <th className="p-3 text-right">Debit</th>
                  <th className="p-3 text-right">Kredit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {journalsPagination.paginatedItems.map((j) =>
                  j.lines.map((l, idx) => (
                    <tr
                      key={`${j.id}-${l.id}`}
                      className={j.status === 'voided' ? 'opacity-60' : ''}
                    >
                      <td className="p-2.5 align-top whitespace-nowrap">
                        {idx === 0 ? (
                          <>
                            <div className="font-mono font-semibold text-white">{j.entry_number}</div>
                            <div className="text-slate-400">{j.entry_date}</div>
                          </>
                        ) : null}
                      </td>
                      <td className="p-2.5 align-top whitespace-nowrap">
                        {idx === 0 ? (
                          <div className="space-y-1">
                            <span className="inline-block px-1.5 py-0.5 rounded-xs bg-slate-800 text-[10px] text-slate-300">
                              {SOURCE_LABELS[j.source_type] || j.source_type}
                            </span>
                            {j.source_id && (
                              <div className="text-[10px] text-slate-500 font-mono">
                                Ref #{j.source_id}
                              </div>
                            )}
                            {j.transaction_type_code && (
                              <div className="text-[10px] text-sky-400 font-mono">
                                {j.transaction_type_code}
                              </div>
                            )}
                          </div>
                        ) : null}
                      </td>
                      <td className="p-2.5 align-top">
                        <div className={l.credit > 0 ? 'pl-5 text-slate-300' : 'text-white font-medium'}>
                          <span className="font-mono text-slate-400 mr-1.5">{l.account_code}</span>
                          {l.account_name}
                        </div>
                        {idx === 0 && (
                          <div className="text-[11px] text-slate-400 mt-0.5">{j.description}</div>
                        )}
                      </td>
                      <td className="p-2.5 align-top text-right font-mono text-emerald-300 whitespace-nowrap">
                        {l.debit > 0 ? formatCurrency(l.debit, currency) : '—'}
                      </td>
                      <td className="p-2.5 align-top text-right font-mono text-sky-300 whitespace-nowrap">
                        {l.credit > 0 ? formatCurrency(l.credit, currency) : '—'}
                      </td>
                    </tr>
                  )),
                )}
                {journals.length === 0 && (
                  <tr>
                    <td colSpan={5} className="p-6 text-center text-slate-500">
                      Belum ada entri jurnal pada rentang tanggal ini.
                    </td>
                  </tr>
                )}
                <tr className="bg-slate-950 font-bold text-white border-t border-slate-700">
                  <td colSpan={3} className="p-3">
                    TOTAL JURNAL ({journals.length} entri)
                  </td>
                  <td className="p-3 text-right font-mono text-emerald-300">
                    {formatCurrency(journalTotals.totalDebit, currency)}
                  </td>
                  <td className="p-3 text-right font-mono text-sky-300">
                    {formatCurrency(journalTotals.totalCredit, currency)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="no-print">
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
        </div>
      )}

      {/* TAB 2: BUKU BESAR */}
      {tab === 'ledger' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xs p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-white">Buku Besar (General Ledger)</h2>
              <p className="text-xs text-slate-400">{periodSubtitle}</p>
            </div>
            <div className="flex items-center gap-2 text-xs no-print">
              <span className="text-slate-400">Akun COA:</span>
              <select
                value={ledgerAccountId}
                onChange={(e) => setLedgerAccountId(Number(e.target.value))}
                className="px-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
              >
                {postingAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} — {a.name} ({a.account_type})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {ledgerReport && (
            <>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                <div className="rounded-xs bg-slate-950 border border-slate-800 p-3">
                  <div className="text-slate-400">Saldo Awal</div>
                  <div className="font-mono text-base font-bold text-white mt-0.5">
                    {formatCurrency(ledgerReport.opening_balance, currency)}
                  </div>
                </div>
                <div className="rounded-xs bg-slate-950 border border-slate-800 p-3">
                  <div className="text-slate-400">Total Mutasi Debit</div>
                  <div className="font-mono text-base font-bold text-emerald-300 mt-0.5">
                    {formatCurrency(ledgerReport.total_debit, currency)}
                  </div>
                </div>
                <div className="rounded-xs bg-slate-950 border border-slate-800 p-3">
                  <div className="text-slate-400">Total Mutasi Kredit</div>
                  <div className="font-mono text-base font-bold text-sky-300 mt-0.5">
                    {formatCurrency(ledgerReport.total_credit, currency)}
                  </div>
                </div>
                <div className="rounded-xs bg-slate-950 border border-slate-800 p-3">
                  <div className="text-slate-400">Saldo Akhir ({ledgerReport.account.normal_balance})</div>
                  <div className="font-mono text-base font-bold text-amber-300 mt-0.5">
                    {formatCurrency(ledgerReport.closing_balance, currency)}
                  </div>
                </div>
              </div>

              <div className="border border-slate-800 rounded-xs overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                      <tr>
                        <th className="p-2.5">Tanggal</th>
                        <th className="p-2.5">No. Jurnal &amp; Sumber</th>
                        <th className="p-2.5">Uraian / Memo</th>
                        <th className="p-2.5 text-right">Debit</th>
                        <th className="p-2.5 text-right">Kredit</th>
                        <th className="p-2.5 text-right">Saldo Berjalan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      <tr className="bg-slate-950/70 font-semibold text-slate-200">
                        <td className="p-2.5" colSpan={5}>
                          SALDO AWAL PERIODE (sebelum {startDate || 'awal'})
                        </td>
                        <td className="p-2.5 text-right font-mono">
                          {formatCurrency(ledgerReport.opening_balance, currency)}
                        </td>
                      </tr>
                      {ledgerPagination.paginatedItems.map((l, idx) => (
                        <tr key={`${l.entry_id}-${idx}`}>
                          <td className="p-2.5 whitespace-nowrap">{l.entry_date}</td>
                          <td className="p-2.5 whitespace-nowrap">
                            <div className="font-mono text-white">{l.entry_number}</div>
                            {l.source_type && (
                              <div className="text-[10px] text-slate-500">
                                {SOURCE_LABELS[l.source_type] || l.source_type}
                              </div>
                            )}
                          </td>
                          <td className="p-2.5">
                            <div>{l.description}</div>
                            {l.memo && l.memo !== l.description && (
                              <div className="text-[10px] text-slate-400">{l.memo}</div>
                            )}
                          </td>
                          <td className="p-2.5 text-right font-mono text-emerald-300">
                            {l.debit > 0 ? formatCurrency(l.debit, currency) : '—'}
                          </td>
                          <td className="p-2.5 text-right font-mono text-sky-300">
                            {l.credit > 0 ? formatCurrency(l.credit, currency) : '—'}
                          </td>
                          <td className="p-2.5 text-right font-mono font-semibold text-white">
                            {formatCurrency(l.running_balance, currency)}
                          </td>
                        </tr>
                      ))}
                      {ledgerRows.length === 0 && (
                        <tr>
                          <td colSpan={6} className="p-6 text-center text-slate-500">
                            Tidak ada mutasi pada akun ini di rentang tanggal terpilih.
                          </td>
                        </tr>
                      )}
                      <tr className="bg-slate-950 font-bold text-white border-t border-slate-700">
                        <td className="p-2.5" colSpan={3}>
                          TOTAL MUTASI &amp; SALDO AKHIR
                        </td>
                        <td className="p-2.5 text-right font-mono text-emerald-300">
                          {formatCurrency(ledgerReport.total_debit, currency)}
                        </td>
                        <td className="p-2.5 text-right font-mono text-sky-300">
                          {formatCurrency(ledgerReport.total_credit, currency)}
                        </td>
                        <td className="p-2.5 text-right font-mono text-amber-300">
                          {formatCurrency(ledgerReport.closing_balance, currency)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <div className="no-print">
                  <TablePagination
                    page={ledgerPagination.page}
                    pageSize={ledgerPagination.pageSize}
                    totalItems={ledgerPagination.totalItems}
                    totalPages={ledgerPagination.totalPages}
                    startItem={ledgerPagination.startItem}
                    endItem={ledgerPagination.endItem}
                    onPageChange={ledgerPagination.setPage}
                    onPageSizeChange={ledgerPagination.setPageSize}
                  />
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 3: NERACA SALDO */}
      {tab === 'trial' && trialReport && (
        <div className="bg-slate-900 border border-slate-800 rounded-xs overflow-hidden">
          <div className="p-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-white">Neraca Saldo (Trial Balance)</h2>
              <p className="text-xs text-slate-400">{periodSubtitle}</p>
            </div>
            <div className="flex flex-wrap items-center gap-3 no-print">
              <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={hideZeroTrial}
                  onChange={(e) => setHideZeroTrial(e.target.checked)}
                />
                Sembunyikan akun nol
              </label>
              <BalanceBadge
                ok={trialReport.is_balanced}
                okLabel="SEIMBANG"
                failLabel="TIDAK SEIMBANG"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="p-2.5" rowSpan={2}>Kode</th>
                  <th className="p-2.5" rowSpan={2}>Nama Akun</th>
                  <th className="p-2 text-center border-l border-slate-800" colSpan={2}>Saldo Awal</th>
                  <th className="p-2 text-center border-l border-slate-800" colSpan={2}>Mutasi Periode</th>
                  <th className="p-2 text-center border-l border-slate-800" colSpan={2}>Saldo Akhir</th>
                </tr>
                <tr className="border-t border-slate-800">
                  <th className="p-2 text-right border-l border-slate-800">Debit</th>
                  <th className="p-2 text-right">Kredit</th>
                  <th className="p-2 text-right border-l border-slate-800">Debit</th>
                  <th className="p-2 text-right">Kredit</th>
                  <th className="p-2 text-right border-l border-slate-800">Debit</th>
                  <th className="p-2 text-right">Kredit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {visibleTrialRows.map((r) => (
                  <tr key={r.account_id} className="hover:bg-slate-800/30">
                    <td className="p-2.5 font-mono text-slate-400">{r.code}</td>
                    <td className="p-2.5 text-slate-100">{r.name}</td>
                    <td className="p-2.5 text-right font-mono border-l border-slate-800/60">
                      {r.opening_debit > 0 ? formatCurrency(r.opening_debit, currency) : '—'}
                    </td>
                    <td className="p-2.5 text-right font-mono">
                      {r.opening_credit > 0 ? formatCurrency(r.opening_credit, currency) : '—'}
                    </td>
                    <td className="p-2.5 text-right font-mono text-emerald-300 border-l border-slate-800/60">
                      {r.mutation_debit > 0 ? formatCurrency(r.mutation_debit, currency) : '—'}
                    </td>
                    <td className="p-2.5 text-right font-mono text-sky-300">
                      {r.mutation_credit > 0 ? formatCurrency(r.mutation_credit, currency) : '—'}
                    </td>
                    <td className="p-2.5 text-right font-mono font-semibold border-l border-slate-800/60">
                      {r.ending_debit > 0 ? formatCurrency(r.ending_debit, currency) : '—'}
                    </td>
                    <td className="p-2.5 text-right font-mono font-semibold">
                      {r.ending_credit > 0 ? formatCurrency(r.ending_credit, currency) : '—'}
                    </td>
                  </tr>
                ))}
                {visibleTrialRows.length === 0 && (
                  <tr>
                    <td colSpan={8} className="p-6 text-center text-slate-500">
                      Belum ada saldo atau mutasi akun pada periode ini.
                    </td>
                  </tr>
                )}
                <tr className="bg-slate-950 font-bold text-white border-t border-slate-700">
                  <td colSpan={2} className="p-3">TOTAL</td>
                  <td className="p-3 text-right font-mono border-l border-slate-800">
                    {formatCurrency(trialReport.total_opening_debit, currency)}
                  </td>
                  <td className="p-3 text-right font-mono">
                    {formatCurrency(trialReport.total_opening_credit, currency)}
                  </td>
                  <td className="p-3 text-right font-mono text-emerald-300 border-l border-slate-800">
                    {formatCurrency(trialReport.total_mutation_debit, currency)}
                  </td>
                  <td className="p-3 text-right font-mono text-sky-300">
                    {formatCurrency(trialReport.total_mutation_credit, currency)}
                  </td>
                  <td className="p-3 text-right font-mono text-amber-300 border-l border-slate-800">
                    {formatCurrency(trialReport.total_ending_debit, currency)}
                  </td>
                  <td className="p-3 text-right font-mono text-amber-300">
                    {formatCurrency(trialReport.total_ending_credit, currency)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: LABA RUGI */}
      {tab === 'pnl' && pnlReport && (
        <div className="bg-slate-900 border border-slate-800 rounded-xs p-6 space-y-5 text-sm">
          <div className="border-b border-slate-800 pb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-white">Laporan Laba Rugi (Profit &amp; Loss)</h2>
              <p className="text-xs text-slate-400">{periodSubtitle}</p>
            </div>
            {profitMarginPct !== null && (
              <span className="px-2.5 py-1 rounded-xs bg-slate-950 border border-slate-700 text-xs text-slate-200">
                Margin Bersih: <strong className="font-mono text-sky-300">{profitMarginPct}%</strong>
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <h3 className="font-semibold text-emerald-400 mb-2 flex items-center gap-1.5">
                <ArrowDownLeft className="w-4 h-4" /> Pendapatan (Revenue)
              </h3>
              <div className="divide-y divide-slate-800 border border-slate-800 rounded-xs">
                {pnlReport.revenues.map((r) => (
                  <div key={r.account_id} className="flex justify-between gap-3 p-2.5 text-xs">
                    <span>
                      <span className="font-mono text-slate-400 mr-1.5">{r.code}</span>
                      {r.name}
                    </span>
                    <span className={`font-mono ${r.balance < 0 ? 'text-amber-300' : 'text-slate-100'}`}>
                      {formatCurrency(r.balance, currency)}
                    </span>
                  </div>
                ))}
                <div className="flex justify-between p-3 text-xs font-bold bg-slate-950">
                  <span>Total Pendapatan</span>
                  <span className="font-mono text-emerald-300">
                    {formatCurrency(pnlReport.total_revenue, currency)}
                  </span>
                </div>
              </div>
            </div>

            <div>
              <h3 className="font-semibold text-rose-400 mb-2 flex items-center gap-1.5">
                <ArrowUpRight className="w-4 h-4" /> Beban &amp; Pengeluaran (Expense)
              </h3>
              <div className="divide-y divide-slate-800 border border-slate-800 rounded-xs">
                {pnlReport.expenses.map((r) => (
                  <div key={r.account_id} className="flex justify-between gap-3 p-2.5 text-xs">
                    <span>
                      <span className="font-mono text-slate-400 mr-1.5">{r.code}</span>
                      {r.name}
                    </span>
                    <span className="font-mono text-slate-100">{formatCurrency(r.balance, currency)}</span>
                  </div>
                ))}
                <div className="flex justify-between p-3 text-xs font-bold bg-slate-950">
                  <span>Total Beban</span>
                  <span className="font-mono text-rose-300">
                    {formatCurrency(pnlReport.total_expense, currency)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="p-4 rounded-xs bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-bold text-base text-white">Laba / Rugi Bersih (Net Profit)</div>
              <div className="text-[11px] text-slate-400">Total Pendapatan dikurangi Total Beban</div>
            </div>
            <span
              className={`font-mono text-2xl font-bold ${
                pnlReport.net_profit >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {formatCurrency(pnlReport.net_profit, currency)}
            </span>
          </div>
        </div>
      )}

      {/* TAB 5: ARUS KAS */}
      {tab === 'cashflow' && cashFlowReport && (
        <div className="bg-slate-900 border border-slate-800 rounded-xs p-6 space-y-5 text-sm">
          <div className="border-b border-slate-800 pb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-white">Laporan Arus Kas (Cash Flow Statement)</h2>
              <p className="text-xs text-slate-400">{periodSubtitle}</p>
            </div>
            <BalanceBadge
              ok={cashFlowReport.is_reconciled}
              okLabel="TEREKONSILIASI"
              failLabel="ADA SELISIH"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="p-3.5 rounded-xs bg-slate-950 border border-slate-800">
              <div className="text-slate-400">Saldo Kas &amp; Bank Awal Periode</div>
              <div className="text-lg font-bold font-mono text-white mt-1">
                {formatCurrency(cashFlowReport.opening_cash_balance, currency)}
              </div>
            </div>
            <div className="p-3.5 rounded-xs bg-slate-950 border border-slate-800">
              <div className="text-slate-400">Perubahan Kas Bersih Periode</div>
              <div
                className={`text-lg font-bold font-mono mt-1 ${
                  cashFlowReport.net_change >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {cashFlowReport.net_change >= 0 ? '+' : ''}
                {formatCurrency(cashFlowReport.net_change, currency)}
              </div>
            </div>
            <div className="p-3.5 rounded-xs bg-slate-950 border border-slate-800">
              <div className="text-slate-400">Saldo Kas &amp; Bank Akhir Periode</div>
              <div className="text-lg font-bold font-mono text-sky-300 mt-1">
                {formatCurrency(cashFlowReport.closing_cash_balance, currency)}
              </div>
            </div>
          </div>

          {renderCashFlowSection(
            'Aktivitas Operasi (Operating)',
            'text-emerald-400',
            cashFlowReport.operating,
            cashFlowReport.operating_inflow,
            cashFlowReport.operating_outflow,
            cashFlowReport.net_operating,
          )}
          {renderCashFlowSection(
            'Aktivitas Investasi (Investing)',
            'text-sky-400',
            cashFlowReport.investing,
            cashFlowReport.investing_inflow,
            cashFlowReport.investing_outflow,
            cashFlowReport.net_investing,
          )}
          {renderCashFlowSection(
            'Aktivitas Pendanaan (Financing)',
            'text-violet-400',
            cashFlowReport.financing,
            cashFlowReport.financing_inflow,
            cashFlowReport.financing_outflow,
            cashFlowReport.net_financing,
          )}

          {/* Rekonsiliasi per Dompet Kas & Bank */}
          <div className="border border-slate-800 rounded-xs overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-950 border-b border-slate-800">
              <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300">
                Rekonsiliasi Saldo per Akun Kas &amp; Bank
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-950/60 text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="p-2.5">Dompet Kas / Bank</th>
                    <th className="p-2.5 text-right">Saldo Awal</th>
                    <th className="p-2.5 text-right">Kas Masuk</th>
                    <th className="p-2.5 text-right">Kas Keluar</th>
                    <th className="p-2.5 text-right">Saldo Akhir</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {cashFlowReport.wallets.map((w) => (
                    <tr key={w.account_id}>
                      <td className="p-2.5">
                        <span className="font-mono text-slate-400 mr-2">{w.code}</span>
                        {w.name}
                      </td>
                      <td className="p-2.5 text-right font-mono">{formatCurrency(w.opening_balance, currency)}</td>
                      <td className="p-2.5 text-right font-mono text-emerald-300">
                        {formatCurrency(w.period_inflow, currency)}
                      </td>
                      <td className="p-2.5 text-right font-mono text-rose-300">
                        {formatCurrency(w.period_outflow, currency)}
                      </td>
                      <td className="p-2.5 text-right font-mono font-bold text-white">
                        {formatCurrency(w.closing_balance, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {cashFlowReport.internal_transfers.length > 0 && (
            <div className="border border-slate-800 rounded-xs overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-950 border-b border-slate-800">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  Catatan: Transfer Internal Antar Kas &amp; Bank (Dampak Netto Rp 0)
                </h3>
              </div>
              <div className="divide-y divide-slate-800 text-xs">
                {cashFlowReport.internal_transfers.map((tr) => (
                  <div key={tr.entry_id} className="p-2.5 flex items-center justify-between gap-3">
                    <div>
                      <span className="font-mono text-slate-400 mr-2">{tr.entry_date}</span>
                      <span className="font-mono text-sky-400 mr-2">{tr.entry_number}</span>
                      <span className="text-slate-200">{tr.description}</span>
                    </div>
                    <span className="font-mono text-slate-300 whitespace-nowrap">
                      {formatCurrency(tr.amount, currency)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 6: NERACA */}
      {tab === 'balance' && balanceReport && (
        <div className="bg-slate-900 border border-slate-800 rounded-xs p-6 space-y-5 text-sm">
          <div className="border-b border-slate-800 pb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-white">Neraca / Posisi Keuangan (Balance Sheet)</h2>
              <p className="text-xs text-slate-400">Per tanggal {balanceReport.as_of_date} • {scopeLabel}</p>
            </div>
            <BalanceBadge
              ok={balanceReport.is_balanced}
              okLabel="SEIMBANG (Aset = Kewajiban + Ekuitas)"
              failLabel={`SELISIH ${formatCurrency(balanceReport.total_assets - balanceReport.total_liabilities_and_equity, currency)}`}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <h3 className="font-semibold text-sky-400 mb-2">Aset (Assets)</h3>
              <div className="divide-y divide-slate-800 border border-slate-800 rounded-xs">
                {balanceReport.assets.map((r) => (
                  <div key={r.account_id} className="flex justify-between p-2.5 text-xs">
                    <span>
                      <span className="font-mono text-slate-400 mr-1.5">{r.code}</span>
                      {r.name}
                    </span>
                    <span className="font-mono">{formatCurrency(r.balance, currency)}</span>
                  </div>
                ))}
                <div className="flex justify-between p-3 text-xs font-bold bg-slate-950">
                  <span>Total Aset</span>
                  <span className="font-mono text-sky-300">
                    {formatCurrency(balanceReport.total_assets, currency)}
                  </span>
                </div>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <h3 className="font-semibold text-amber-400 mb-2">Kewajiban (Liabilities)</h3>
                <div className="divide-y divide-slate-800 border border-slate-800 rounded-xs">
                  {balanceReport.liabilities.map((r) => (
                    <div key={r.account_id} className="flex justify-between p-2.5 text-xs">
                      <span>
                        <span className="font-mono text-slate-400 mr-1.5">{r.code}</span>
                        {r.name}
                      </span>
                      <span className="font-mono">{formatCurrency(r.balance, currency)}</span>
                    </div>
                  ))}
                  <div className="flex justify-between p-2.5 text-xs font-bold bg-slate-950">
                    <span>Total Kewajiban</span>
                    <span className="font-mono text-amber-300">
                      {formatCurrency(balanceReport.total_liabilities, currency)}
                    </span>
                  </div>
                </div>
              </div>

              <div>
                <h3 className="font-semibold text-emerald-400 mb-2">Ekuitas (Equity &amp; Laba Berjalan)</h3>
                <div className="divide-y divide-slate-800 border border-slate-800 rounded-xs">
                  {balanceReport.equities.map((r) => (
                    <div key={r.account_id} className="flex justify-between p-2.5 text-xs">
                      <span>
                        <span className="font-mono text-slate-400 mr-1.5">{r.code}</span>
                        {r.name}
                      </span>
                      <span className="font-mono">{formatCurrency(r.balance, currency)}</span>
                    </div>
                  ))}
                  <div className="flex justify-between p-2.5 text-xs text-emerald-300">
                    <span>Laba / Rugi Berjalan</span>
                    <span className="font-mono">
                      {formatCurrency(balanceReport.current_net_profit, currency)}
                    </span>
                  </div>
                  <div className="flex justify-between p-3 text-xs font-bold bg-slate-950">
                    <span>Total Kewajiban + Ekuitas</span>
                    <span className="font-mono text-emerald-300">
                      {formatCurrency(balanceReport.total_liabilities_and_equity, currency)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 7: TUTUP BUKU PERIODE */}
      {tab === 'closing' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xs p-5 space-y-4 max-w-2xl">
          <div>
            <h2 className="font-semibold text-base flex items-center gap-2 text-white">
              <ArrowLeftRight className="w-4 h-4 text-amber-400" /> Tutup Buku Bulanan (Period Lock)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Mengunci periode akuntansi bulan tertentu agar transaksi &amp; jurnal tidak dapat
              ditambah, diedit, atau di-void setelah rekonsiliasi.
            </p>
          </div>
          {canClosePeriod && (
            <div className="flex gap-2 text-xs">
              <input
                type="month"
                value={closePeriodInput}
                onChange={(e) => setClosePeriodInput(e.target.value)}
                className="flex-1 px-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
              />
              <button
                onClick={async () => {
                  try {
                    await api(`/api/finance/periods/${closePeriodInput}/toggle-close`, {
                      method: 'POST',
                    });
                    setMsg(`Status kunci periode ${closePeriodInput} berhasil diperbarui.`);
                    await loadAllReports();
                  } catch (err: unknown) {
                    setErrMsg(err instanceof Error ? err.message : 'Gagal mengubah status periode');
                  }
                }}
                className="px-3 py-1.5 rounded-xs bg-amber-600 hover:bg-amber-500 font-semibold cursor-pointer text-white"
              >
                Kunci / Buka Periode
              </button>
            </div>
          )}
          <div className="divide-y divide-slate-800 border border-slate-800 rounded-xs text-xs">
            {periods.map((p) => (
              <div key={p.id} className="flex items-center justify-between p-2.5">
                <div>
                  <span className="font-mono font-semibold text-white">{p.period_key}</span>
                  {p.closed_by && <span className="text-slate-400 ml-2">({p.closed_by})</span>}
                </div>
                <button
                  disabled={!canClosePeriod}
                  onClick={async () => {
                    try {
                      await api(`/api/finance/periods/${p.period_key}/toggle-close`, {
                        method: 'POST',
                      });
                      await loadAllReports();
                    } catch (err: unknown) {
                      setErrMsg(err instanceof Error ? err.message : 'Gagal mengubah status periode');
                    }
                  }}
                  className={`flex items-center gap-1 px-2 py-0.5 rounded-xs cursor-pointer disabled:opacity-60 ${
                    p.is_closed
                      ? 'bg-rose-950 text-rose-300 border border-rose-800/60'
                      : 'bg-emerald-950 text-emerald-300 border border-emerald-800/60'
                  }`}
                >
                  {p.is_closed ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                  {p.is_closed ? 'Terkunci' : 'Terbuka'}
                </button>
              </div>
            ))}
            {periods.length === 0 && (
              <div className="p-4 text-center text-slate-500">
                Belum ada periode yang ditutup buku.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
