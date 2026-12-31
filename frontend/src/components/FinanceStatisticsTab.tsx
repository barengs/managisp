import React from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Percent,
  PieChart as PieIcon,
  ShieldAlert,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CategoryBreakdownRow, FinancialStatisticsReport, formatCurrency } from '../lib/api';

interface Props {
  data: FinancialStatisticsReport;
  currency?: string;
  routerFilter: string;
  trendMonths: number;
  onChangeTrendMonths: (m: number) => void;
}

function fmtCompactRp(val: number): string {
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(1)}M`;
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1)}jt`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(0)}rb`;
  return `${sign}${abs}`;
}

function TrendBadge({
  pct,
  invertGood = false,
}: {
  pct: number | null;
  invertGood?: boolean;
}) {
  if (pct === null) {
    return <span className="text-[10px] text-slate-500">vs periode lalu: —</span>;
  }
  const isUp = pct >= 0;
  const good = invertGood ? !isUp : isUp;
  return (
    <span
      className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-xs text-[10px] font-semibold border ${
        good
          ? 'bg-emerald-950/80 text-emerald-300 border-emerald-800/60'
          : 'bg-rose-950/80 text-rose-300 border-rose-800/60'
      }`}
    >
      {isUp ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
      {isUp ? '+' : ''}
      {pct}%
    </span>
  );
}

function BreakdownList({
  title,
  items,
  barColor,
  emptyLabel,
  currency,
  accentClass,
}: {
  title: string;
  items: CategoryBreakdownRow[];
  barColor: string;
  emptyLabel: string;
  currency: string;
  accentClass: string;
}) {
  const maxAbs = Math.max(...items.map((i) => Math.abs(i.amount)), 1);
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xs p-5 space-y-4">
      <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
        <h3 className={`text-sm font-semibold flex items-center gap-1.5 ${accentClass}`}>
          <PieIcon className="w-4 h-4" /> {title}
        </h3>
        <span className="text-[11px] text-slate-400">{items.length} akun COA</span>
      </div>
      <div className="space-y-3">
        {items.slice(0, 8).map((row) => {
          const widthPct = Math.max(2, Math.min(100, (Math.abs(row.amount) / maxAbs) * 100));
          const isNeg = row.amount < 0;
          return (
            <div key={row.account_id} className="space-y-1 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="truncate">
                  <span className="font-mono text-slate-400 mr-1.5">{row.code}</span>
                  <span className="text-slate-100">{row.name}</span>
                </div>
                <div className="flex items-center gap-2 whitespace-nowrap font-mono">
                  <span className={isNeg ? 'text-amber-300' : 'text-white font-semibold'}>
                    {formatCurrency(row.amount, currency)}
                  </span>
                  <span className="text-[10px] text-slate-400 w-11 text-right">
                    {row.share_pct}%
                  </span>
                </div>
              </div>
              <div className="h-2 bg-slate-950 rounded-xs overflow-hidden border border-slate-800/80">
                <div
                  className={`h-full transition-all ${isNeg ? 'bg-amber-500/80' : barColor}`}
                  style={{ width: `${widthPct}%` }}
                />
              </div>
            </div>
          );
        })}
        {items.length === 0 && (
          <div className="py-6 text-center text-xs text-slate-500">{emptyLabel}</div>
        )}
      </div>
    </div>
  );
}

export const FinanceStatisticsTab: React.FC<Props> = ({
  data,
  currency = 'Rp',
  routerFilter,
  trendMonths,
  onChangeTrendMonths,
}) => {
  const { kpis, monthly_trend, revenue_breakdown, expense_breakdown, cash_wallets, cash_health, recurring_status } =
    data;

  const healthMeta =
    cash_health.status === 'sehat'
      ? {
          label: 'SEHAT',
          cls: 'bg-emerald-950/80 text-emerald-300 border-emerald-800/70',
          icon: <CheckCircle2 className="w-4 h-4" />,
        }
      : cash_health.status === 'waspada'
      ? {
          label: 'WASPADA',
          cls: 'bg-amber-950/80 text-amber-300 border-amber-800/70',
          icon: <Activity className="w-4 h-4" />,
        }
      : {
          label: 'KRITIS',
          cls: 'bg-rose-950/80 text-rose-300 border-rose-800/70',
          icon: <ShieldAlert className="w-4 h-4" />,
        };

  return (
    <div className="space-y-5">
      {/* Primary KPI Grid (8 metrics with period-over-period trends) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-slate-900 border border-slate-800 rounded-xs p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Total Pendapatan</span>
            <TrendBadge pct={kpis.revenue_change_pct} />
          </div>
          <div className="text-xl font-bold font-mono text-emerald-400">
            {formatCurrency(kpis.total_revenue, currency)}
          </div>
          <div className="text-[11px] text-slate-500">
            Periode lalu: {formatCurrency(kpis.prev_revenue, currency)}
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xs p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Total Beban</span>
            <TrendBadge pct={kpis.expense_change_pct} invertGood />
          </div>
          <div className="text-xl font-bold font-mono text-rose-400">
            {formatCurrency(kpis.total_expense, currency)}
          </div>
          <div className="text-[11px] text-slate-500">
            Periode lalu: {formatCurrency(kpis.prev_expense, currency)}
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xs p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Laba / Rugi Bersih</span>
            <TrendBadge pct={kpis.profit_change_pct} />
          </div>
          <div
            className={`text-xl font-bold font-mono ${
              kpis.net_profit >= 0 ? 'text-sky-400' : 'text-rose-400'
            }`}
          >
            {formatCurrency(kpis.net_profit, currency)}
          </div>
          <div className="text-[11px] text-slate-500">
            Periode lalu: {formatCurrency(kpis.prev_net_profit, currency)}
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xs p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Profit Margin &amp; Rasio Beban</span>
            <Percent className="w-3.5 h-3.5 text-sky-400" />
          </div>
          <div className="flex items-baseline gap-3">
            <span className="text-xl font-bold font-mono text-white">
              {kpis.profit_margin_pct !== null ? `${kpis.profit_margin_pct}%` : '—'}
            </span>
            <span className="text-xs text-slate-400 font-mono">
              Beban: {kpis.expense_ratio_pct !== null ? `${kpis.expense_ratio_pct}%` : '—'}
            </span>
          </div>
          <div className="text-[11px] text-slate-500">Rasio terhadap total pendapatan</div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xs p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Saldo Kas &amp; Bank</span>
            <Wallet className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <div className="text-lg font-bold font-mono text-white">
            {formatCurrency(kpis.total_cash_balance, currency)}
          </div>
          <div className="text-[11px] text-slate-500">Per tanggal {data.end_date}</div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xs p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Total Piutang Pelanggan</span>
            <CreditCard className="w-3.5 h-3.5 text-amber-400" />
          </div>
          <div className="text-lg font-bold font-mono text-amber-300">
            {formatCurrency(kpis.total_receivables, currency)}
          </div>
          <div className="text-[11px] text-slate-500">Akun Piutang (12xx)</div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xs p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Biaya Dibayar di Muka</span>
            <TrendingUp className="w-3.5 h-3.5 text-violet-400" />
          </div>
          <div className="text-lg font-bold font-mono text-violet-300">
            {formatCurrency(kpis.prepaid_balance, currency)}
          </div>
          <div className="text-[11px] text-slate-500">Sisa saldo aset 1105</div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xs p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Beban Rutin / Bulan</span>
            <CalendarClock className="w-3.5 h-3.5 text-sky-400" />
          </div>
          <div className="text-lg font-bold font-mono text-sky-300">
            {formatCurrency(kpis.scheduled_monthly_recurring, currency)}
          </div>
          <div className="text-[11px] text-slate-500">
            {recurring_status.posted_count}/{recurring_status.due_count} sudah dicatat ({recurring_status.period_key})
          </div>
        </div>
      </div>

      {/* Grafik Tren Bulanan */}
      <div className="bg-slate-900 border border-slate-800 rounded-xs p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-sky-400" /> Tren Bulanan: Pendapatan vs Beban vs Laba Bersih
            </h3>
            <p className="text-xs text-slate-400">
              {trendMonths} bulan terakhir berakhir pada {data.end_date.slice(0, 7)} (berbasis jurnal double-entry).
            </p>
          </div>
          <div className="flex gap-1 bg-slate-950 p-1 rounded-xs border border-slate-800 text-xs no-print">
            {[6, 12].map((m) => (
              <button
                key={m}
                onClick={() => onChangeTrendMonths(m)}
                className={`px-3 py-1 rounded-xs cursor-pointer ${
                  trendMonths === m ? 'bg-sky-600 text-white font-medium' : 'text-slate-400 hover:text-white'
                }`}
              >
                {m} Bulan
              </button>
            ))}
          </div>
        </div>

        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={monthly_trend} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 11 }} />
              <YAxis
                tickFormatter={fmtCompactRp}
                tick={{ fill: '#94a3b8', fontSize: 11 }}
                width={58}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#020617',
                  borderColor: '#334155',
                  borderRadius: '2px',
                  fontSize: '12px',
                  color: '#f8fafc',
                }}
                formatter={(value: unknown, name: string) => [
                  formatCurrency(Number(value) || 0, currency),
                  name,
                ]}
              />
              <Legend wrapperStyle={{ fontSize: '11px' }} />
              <Bar dataKey="revenue" name="Pendapatan" fill="#10b981" radius={[2, 2, 0, 0]} />
              <Bar dataKey="expense" name="Beban" fill="#f43f5e" radius={[2, 2, 0, 0]} />
              <Line
                type="monotone"
                dataKey="net_profit"
                name="Laba Bersih"
                stroke="#38bdf8"
                strokeWidth={2.5}
                dot={{ r: 3, fill: '#38bdf8' }}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Komposisi Pendapatan & Beban */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <BreakdownList
          title="Komposisi Pendapatan (per Akun COA)"
          items={revenue_breakdown}
          barColor="bg-emerald-500"
          emptyLabel="Belum ada pendapatan pada periode ini."
          currency={currency}
          accentClass="text-emerald-400"
        />
        <BreakdownList
          title="Komposisi Beban (per Akun COA)"
          items={expense_breakdown}
          barColor="bg-rose-500"
          emptyLabel="Belum ada beban pada periode ini."
          currency={currency}
          accentClass="text-rose-400"
        />
      </div>

      {/* Kesehatan Arus Kas, Dompet Kas/Bank, dan Status Beban Berulang */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Saldo per Akun Kas/Bank */}
        <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-xs p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
            <h3 className="text-sm font-semibold text-white flex items-center gap-1.5">
              <Wallet className="w-4 h-4 text-emerald-400" /> Saldo per Akun Kas &amp; Bank
            </h3>
            <span className="font-mono text-xs font-bold text-emerald-300">
              {formatCurrency(kpis.total_cash_balance, currency)}
            </span>
          </div>
          <div className="divide-y divide-slate-800 text-xs">
            {cash_wallets.map((w) => (
              <div key={w.account_id} className="py-2 flex items-center justify-between gap-2">
                <div>
                  <span className="font-mono text-slate-400 mr-1.5">{w.code}</span>
                  <span className="text-slate-200">{w.name}</span>
                </div>
                <span className="font-mono font-semibold text-white">
                  {formatCurrency(w.balance, currency)}
                </span>
              </div>
            ))}
            {cash_wallets.length === 0 && (
              <div className="py-4 text-center text-slate-500">Belum ada akun kas/bank.</div>
            )}
          </div>
        </div>

        {/* Kesehatan Arus Kas */}
        <div className="lg:col-span-4 bg-slate-900 border border-slate-800 rounded-xs p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
            <h3 className="text-sm font-semibold text-white">Kesehatan Arus Kas</h3>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-xs border text-[11px] font-bold ${healthMeta.cls}`}
            >
              {healthMeta.icon}
              {healthMeta.label}
            </span>
          </div>
          <div className="space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-400">Arus Kas Masuk (periode)</span>
              <span className="font-mono text-emerald-300">
                {formatCurrency(cash_health.period_inflow, currency)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Arus Kas Keluar (periode)</span>
              <span className="font-mono text-rose-300">
                {formatCurrency(cash_health.period_outflow, currency)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Arus Kas Operasi</span>
              <span
                className={`font-mono font-semibold ${
                  cash_health.operating_cash_flow >= 0 ? 'text-emerald-300' : 'text-rose-300'
                }`}
              >
                {formatCurrency(cash_health.operating_cash_flow, currency)}
              </span>
            </div>
            <div className="flex justify-between pt-2 border-t border-slate-800">
              <span className="text-slate-400">Rata-rata Beban / Bulan</span>
              <span className="font-mono text-white">
                {formatCurrency(cash_health.avg_monthly_expense, currency)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Estimasi Ketahanan Kas</span>
              <span className="font-mono font-bold text-sky-300">
                {cash_health.runway_months !== null ? `${cash_health.runway_months} bulan` : '—'}
              </span>
            </div>
          </div>
        </div>

        {/* Status Beban Berulang Bulan Berjalan */}
        <div className="lg:col-span-3 bg-slate-900 border border-slate-800 rounded-xs p-5 space-y-3 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
              <h3 className="text-sm font-semibold text-white">Beban Berulang</h3>
              <span className="font-mono text-[11px] text-slate-400">
                {recurring_status.period_key}
              </span>
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-400">Sudah Dicatat</span>
                <span className="font-mono text-emerald-300 font-semibold">
                  {recurring_status.posted_count} ({formatCurrency(recurring_status.posted_total, currency)})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Belum Dicatat</span>
                <span className="font-mono text-amber-300 font-semibold">
                  {recurring_status.pending_count} ({formatCurrency(recurring_status.pending_total, currency)})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Dilewati</span>
                <span className="font-mono text-slate-300">{recurring_status.skipped_count} item</span>
              </div>
            </div>
          </div>
          <Link
            to={routerFilter ? `/r/${routerFilter}/finance` : '/finance'}
            className="mt-3 w-full py-2 text-center rounded-xs bg-slate-800 hover:bg-sky-600 text-xs font-medium text-white transition-colors no-print"
          >
            Kelola Beban Berulang
          </Link>
        </div>
      </div>
    </div>
  );
};
