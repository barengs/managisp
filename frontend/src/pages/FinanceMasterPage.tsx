import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Database,
  Edit3,
  FolderPlus,
  GitCompareArrows,
  Plus,
  RefreshCw,
  Search,
  Tags,
  Trash2,
} from 'lucide-react';
import { api, FinanceAccount, TransactionTypeDto } from '../lib/api';
import { AlertBanner, Modal, PageHeader, StatCard, TablePagination, usePagination } from '../components';
import { useAppDispatch, useAppSelector } from '../store';
import { fetchFinanceMaster } from '../store/financeSlice';

type MasterTab = 'types' | 'coa' | 'mapping';

const CATEGORY_LABELS: Record<TransactionTypeDto['category'], string> = {
  expense: 'Pengeluaran',
  income: 'Pemasukan',
  transfer: 'Transfer Kas',
  adjustment: 'Penyesuaian / Modal',
};

const ACCOUNT_TYPE_LABELS: Record<FinanceAccount['account_type'], string> = {
  asset: 'Asset (Aset)',
  liability: 'Liability (Kewajiban)',
  equity: 'Equity (Modal)',
  revenue: 'Revenue (Pendapatan)',
  expense: 'Expense (Beban)',
};

export const FinanceMasterPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const paramTab = searchParams.get('tab') as MasterTab | null;
  const tab: MasterTab =
    paramTab && ['types', 'coa', 'mapping'].includes(paramTab) ? paramTab : 'types';

  const setTab = (next: MasterTab) => {
    setSearchParams({ tab: next });
  };

  const dispatch = useAppDispatch();
  const accounts = useAppSelector((s) => s.finance.accounts);
  const transactionTypes = useAppSelector((s) => s.finance.transactionTypes);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [accountTypeFilter, setAccountTypeFilter] = useState<string>('all');

  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  // Modal Tambah/Edit COA
  const [showCoaModal, setShowCoaModal] = useState(false);
  const [editingCoaId, setEditingCoaId] = useState<number | null>(null);
  const [collapsedIds, setCollapsedIds] = useState<Record<number, boolean>>({});
  const [coaForm, setCoaForm] = useState({
    parent_id: '' as string,
    code: '',
    name: '',
    account_type: 'expense' as FinanceAccount['account_type'],
    is_header: false,
    is_cash_bank: false,
    active: true,
  });

  // Modal Tambah/Edit Jenis Transaksi & Mapping COA
  const [showTrxModal, setShowTrxModal] = useState(false);
  const [trxModalMode, setTrxModalMode] = useState<'full' | 'mapping_only'>('full');
  const [editingTrxId, setEditingTrxId] = useState<number | null>(null);
  const [trxForm, setTrxForm] = useState({
    code: '',
    name: '',
    category: 'expense' as TransactionTypeDto['category'],
    debit_account_id: '',
    credit_account_id: '',
    description_template: '',
    active: true,
  });

  const load = async () => {
    setErrMsg(null);
    await dispatch(fetchFinanceMaster()).unwrap();
  };

  useEffect(() => {
    load().catch((e) => setErrMsg(typeof e === 'string' ? e : 'Gagal memuat master data keuangan'));
  }, [dispatch]);

  const activeAccounts = useMemo(() => accounts.filter((a) => a.active), [accounts]);
  const postingAccounts = useMemo(() => activeAccounts.filter((a) => !a.is_header), [activeAccounts]);
  const cashAccounts = useMemo(() => postingAccounts.filter((a) => a.is_cash_bank), [postingAccounts]);
  const expenseAccounts = useMemo(() => postingAccounts.filter((a) => a.account_type === 'expense'), [postingAccounts]);

  const filteredTypes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return transactionTypes.filter((t) => {
      if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        t.code.toLowerCase().includes(q) ||
        t.name.toLowerCase().includes(q) ||
        t.debit_account_code.toLowerCase().includes(q) ||
        t.debit_account_name.toLowerCase().includes(q) ||
        t.credit_account_code.toLowerCase().includes(q) ||
        t.credit_account_name.toLowerCase().includes(q)
      );
    });
  }, [transactionTypes, searchQuery, categoryFilter]);

  type CoaTreeRow = FinanceAccount & { depth: number; hasChildren: boolean };
  const hierarchicalCoaRows = useMemo(() => {
    const childrenMap = new Map<number | null, FinanceAccount[]>();
    for (const acc of accounts) {
      const pid = acc.parent_id && accounts.some((x) => x.id === acc.parent_id) ? acc.parent_id : null;
      const list = childrenMap.get(pid) || [];
      list.push(acc);
      childrenMap.set(pid, list);
    }
    for (const list of childrenMap.values()) {
      list.sort((a, b) => a.code.localeCompare(b.code));
    }

    const q = searchQuery.trim().toLowerCase();
    const hasActiveFilter = Boolean(q) || accountTypeFilter !== 'all';

    const matchesSelf = (a: FinanceAccount) => {
      if (accountTypeFilter !== 'all' && a.account_type !== accountTypeFilter) return false;
      if (!q) return true;
      return a.code.toLowerCase().includes(q) || a.name.toLowerCase().includes(q);
    };
    const hasMatchingDescendant = (id: number): boolean => {
      const kids = childrenMap.get(id) || [];
      return kids.some((k) => matchesSelf(k) || hasMatchingDescendant(k.id));
    };

    const result: CoaTreeRow[] = [];
    const walk = (parentId: number | null, depth: number) => {
      const nodes = childrenMap.get(parentId) || [];
      for (const node of nodes) {
        const kids = childrenMap.get(node.id) || [];
        const hasChildren = kids.length > 0;
        if (hasActiveFilter && !matchesSelf(node) && !hasMatchingDescendant(node.id)) {
          continue;
        }
        result.push({ ...node, depth, hasChildren });
        const isCollapsed = !hasActiveFilter && Boolean(collapsedIds[node.id]);
        if (hasChildren && !isCollapsed) {
          walk(node.id, depth + 1);
        }
      }
    };
    walk(null, 0);
    return result;
  }, [accounts, collapsedIds, searchQuery, accountTypeFilter]);

  const typesPagination = usePagination(filteredTypes, 25);
  const coaPagination = usePagination(hierarchicalCoaRows, 50);
  const mappingPagination = usePagination(filteredTypes, 25);

  const openCreateTrx = () => {
    setEditingTrxId(null);
    setTrxModalMode('full');
    setTrxForm({
      code: '',
      name: '',
      category: 'expense',
      debit_account_id: expenseAccounts[0]
        ? String(expenseAccounts[0].id)
        : postingAccounts[0]
        ? String(postingAccounts[0].id)
        : '',
      credit_account_id: cashAccounts[0]
        ? String(cashAccounts[0].id)
        : postingAccounts[0]
        ? String(postingAccounts[0].id)
        : '',
      description_template: '',
      active: true,
    });
    setShowTrxModal(true);
  };

  const openEditTrx = (t: TransactionTypeDto, mode: 'full' | 'mapping_only') => {
    setEditingTrxId(t.id);
    setTrxModalMode(mode);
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
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Master Data Keuangan (COA & Transaksi)"
        subtitle="Pengelolaan terpusat Master Jenis Transaksi, Master Chart of Accounts (COA), serta Mapping Debit/Kredit COA."
        icon={<Database className="w-6 h-6 text-sky-400" />}
        actions={
          <>
            <div className="flex gap-1 bg-slate-900 p-1 rounded-xs border border-slate-800 text-xs">
              {(
                [
                  ['types', 'Master Jenis Transaksi', Tags],
                  ['coa', 'Master COA (Bagan Akun)', BookOpen],
                  ['mapping', 'Mapping Transaksi & COA', GitCompareArrows],
                ] as const
              ).map(([k, label, Icon]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setTab(k)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xs font-medium cursor-pointer ${
                    tab === k ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <button
              type="button"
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

      {/* KPI Ringkas Master Data */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <StatCard
          label="Total Jenis Transaksi"
          value={transactionTypes.length}
          subtext={`${transactionTypes.filter((t) => t.active).length} jenis transaksi aktif`}
        />
        <StatCard
          label="Total Akun COA (Hirarki)"
          value={accounts.length}
          subtext={`${cashAccounts.length} akun Kas/Bank • ${accounts.filter((a) => a.is_header).length} header`}
          tone="sky"
        />
        <StatCard
          label="Mapping COA Terhubung"
          value={`${transactionTypes.filter((t) => t.debit_account_id && t.credit_account_id).length} / ${transactionTypes.length} Kode`}
          tone="emerald"
        />
      </div>

      {/* TAB 1: MASTER JENIS TRANSAKSI */}
      {tab === 'types' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xs p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold text-base">Master Jenis Transaksi ({filteredTypes.length})</h2>
              <p className="text-xs text-slate-400">
                Daftar kode transaksi standar operasional (mis. BW, LSTR, GAJI, PSB) beserta kategori dan template keterangan.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2.5" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari kode / nama..."
                  className="pl-8 pr-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700 text-xs"
                />
              </div>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700 text-xs"
              >
                <option value="all">Semua Kategori</option>
                <option value="expense">Pengeluaran</option>
                <option value="income">Pemasukan</option>
                <option value="transfer">Transfer Kas</option>
                <option value="adjustment">Penyesuaian</option>
              </select>
              <button
                type="button"
                onClick={openCreateTrx}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Tambah Jenis Transaksi
              </button>
            </div>
          </div>

          <div className="border border-slate-800 rounded-xs overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="p-2.5">Aksi</th>
                  <th className="p-2.5">Kode</th>
                  <th className="p-2.5">Nama Jenis Transaksi</th>
                  <th className="p-2.5">Kategori</th>
                  <th className="p-2.5">Template Keterangan</th>
                  <th className="p-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {typesPagination.paginatedItems.map((t) => (
                  <tr key={t.id} className={!t.active ? 'opacity-50' : 'hover:bg-slate-800/30'}>
                    <td className="p-2.5 flex items-center gap-2">
                      <button
                        type="button"
                        title="Edit Jenis Transaksi"
                        onClick={() => openEditTrx(t, 'full')}
                        className="text-sky-400 hover:text-sky-300 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Hapus Jenis Transaksi"
                        onClick={async () => {
                          if (!confirm(`Hapus jenis transaksi ${t.code} (${t.name})?`)) return;
                          setErrMsg(null);
                          try {
                            await api(`/api/finance/transaction-types/${t.id}`, { method: 'DELETE' });
                            setMsg(`Jenis transaksi ${t.code} dihapus.`);
                            await load();
                          } catch (err: unknown) {
                            setErrMsg(err instanceof Error ? err.message : 'Gagal menghapus jenis transaksi');
                          }
                        }}
                        className="text-rose-400 hover:text-rose-300 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                    <td className="p-2.5 font-mono font-semibold text-sky-300">{t.code}</td>
                    <td className="p-2.5 font-medium text-white">{t.name}</td>
                    <td className="p-2.5">
                      <span className="px-1.5 py-0.5 rounded-xs bg-slate-800 text-slate-300 text-[10px] uppercase">
                        {CATEGORY_LABELS[t.category] || t.category}
                      </span>
                    </td>
                    <td className="p-2.5 text-slate-400">{t.description_template || '—'}</td>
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
                {typesPagination.paginatedItems.length === 0 && (
                  <tr>
                    <td colSpan={6} className="p-6 text-center text-slate-500">
                      Tidak ada jenis transaksi yang sesuai filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            <TablePagination
              page={typesPagination.page}
              pageSize={typesPagination.pageSize}
              totalItems={typesPagination.totalItems}
              totalPages={typesPagination.totalPages}
              startItem={typesPagination.startItem}
              endItem={typesPagination.endItem}
              onPageChange={typesPagination.setPage}
              onPageSizeChange={typesPagination.setPageSize}
            />
          </div>
        </div>
      )}

      {/* TAB 2: MASTER COA (BAGAN AKUN HIRARKI) */}
      {tab === 'coa' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xs p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold text-base">
                Master Chart of Accounts / Bagan Akun Hirarki ({hierarchicalCoaRows.length})
              </h2>
              <p className="text-xs text-slate-400">
                Struktur standar akuntansi: Golongan Utama (Level 1) &rarr; Sub-Kelompok (Level 2) &rarr; Akun Detail / Posting (Level 3+).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2.5" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari kode / nama akun..."
                  className="pl-8 pr-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700 text-xs"
                />
              </div>
              <select
                value={accountTypeFilter}
                onChange={(e) => setAccountTypeFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700 text-xs"
              >
                <option value="all">Semua Tipe Akun</option>
                <option value="asset">Asset (Aset)</option>
                <option value="liability">Liability (Kewajiban)</option>
                <option value="equity">Equity (Modal)</option>
                <option value="revenue">Revenue (Pendapatan)</option>
                <option value="expense">Expense (Beban)</option>
              </select>
              <button
                type="button"
                onClick={() => setCollapsedIds({})}
                className="px-2.5 py-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 text-xs cursor-pointer"
              >
                Buka Semua
              </button>
              <button
                type="button"
                onClick={() => {
                  const next: Record<number, boolean> = {};
                  accounts.filter((a) => a.is_header).forEach((a) => {
                    next[a.id] = true;
                  });
                  setCollapsedIds(next);
                }}
                className="px-2.5 py-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 text-xs cursor-pointer"
              >
                Tutup Header
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingCoaId(null);
                  setCoaForm({
                    parent_id: '',
                    code: '',
                    name: '',
                    account_type: 'expense',
                    is_header: false,
                    is_cash_bank: false,
                    active: true,
                  });
                  setShowCoaModal(true);
                }}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Tambah Akun COA
              </button>
            </div>
          </div>

          <div className="border border-slate-800 rounded-xs overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="p-2.5">Aksi</th>
                  <th className="p-2.5">Kode</th>
                  <th className="p-2.5">Hirarki &amp; Nama Akun</th>
                  <th className="p-2.5">Level / Peran</th>
                  <th className="p-2.5">Tipe</th>
                  <th className="p-2.5">Saldo Normal</th>
                  <th className="p-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {coaPagination.paginatedItems.map((a) => {
                  const isCollapsed = Boolean(collapsedIds[a.id]);
                  const indentPx = a.depth * 20;
                  return (
                    <tr
                      key={a.id}
                      className={`${!a.active ? 'opacity-50' : ''} ${
                        a.level === 1
                          ? 'bg-slate-950/80 font-bold text-white'
                          : a.is_header
                          ? 'bg-slate-900/80 font-semibold text-sky-200'
                          : 'hover:bg-slate-800/30'
                      }`}
                    >
                      <td className="p-2.5 flex items-center gap-2 whitespace-nowrap">
                        <button
                          type="button"
                          title="Edit COA"
                          onClick={() => {
                            setEditingCoaId(a.id);
                            setCoaForm({
                              parent_id: a.parent_id ? String(a.parent_id) : '',
                              code: a.code,
                              name: a.name,
                              account_type: a.account_type,
                              is_header: a.is_header,
                              is_cash_bank: a.is_cash_bank,
                              active: a.active,
                            });
                            setShowCoaModal(true);
                          }}
                          className="text-sky-400 hover:text-sky-300 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        {a.is_header && (
                          <button
                            type="button"
                            title={`Tambah Sub-Akun di bawah ${a.code}`}
                            onClick={() => {
                              setEditingCoaId(null);
                              setCoaForm({
                                parent_id: String(a.id),
                                code: '',
                                name: '',
                                account_type: a.account_type,
                                is_header: false,
                                is_cash_bank: false,
                                active: true,
                              });
                              setShowCoaModal(true);
                            }}
                            className="text-emerald-400 hover:text-emerald-300 cursor-pointer"
                          >
                            <FolderPlus className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {!a.is_system && (
                          <button
                            type="button"
                            title="Hapus COA"
                            onClick={async () => {
                              if (!confirm(`Hapus akun COA ${a.code} ${a.name}?`)) return;
                              setErrMsg(null);
                              try {
                                await api(`/api/finance/accounts/${a.id}`, { method: 'DELETE' });
                                setMsg(`Akun COA ${a.code} dihapus.`);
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
                      <td className="p-2.5 font-mono font-semibold whitespace-nowrap">{a.code}</td>
                      <td className="p-2.5">
                        <div className="flex items-center gap-1.5" style={{ paddingLeft: `${indentPx}px` }}>
                          {a.hasChildren ? (
                            <button
                              type="button"
                              onClick={() =>
                                setCollapsedIds((prev) => ({ ...prev, [a.id]: !prev[a.id] }))
                              }
                              className="p-0.5 text-slate-400 hover:text-white cursor-pointer"
                            >
                              {isCollapsed ? (
                                <ChevronRight className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>
                          ) : (
                            <span className="text-slate-600 font-mono select-none w-4 text-center">
                              {a.depth > 0 ? '└' : ''}
                            </span>
                          )}
                          <span>{a.name}</span>
                          {a.is_cash_bank && (
                            <span className="text-[10px] font-normal px-1.5 py-0.5 rounded-xs bg-emerald-950/70 text-emerald-300 border border-emerald-800/60">
                              Kas/Bank
                            </span>
                          )}
                          {a.is_system && <span className="text-[10px] font-normal text-slate-500">[Sistem]</span>}
                        </div>
                      </td>
                      <td className="p-2.5 whitespace-nowrap">
                        <span
                          className={`px-1.5 py-0.5 rounded-xs text-[10px] font-medium ${
                            a.is_header
                              ? 'bg-amber-950/80 text-amber-300 border border-amber-800/60'
                              : 'bg-sky-950/80 text-sky-300 border border-sky-800/60'
                          }`}
                        >
                          L{a.level} • {a.is_header ? 'Header' : 'Posting'}
                        </span>
                      </td>
                      <td className="p-2.5 uppercase whitespace-nowrap">{ACCOUNT_TYPE_LABELS[a.account_type] || a.account_type}</td>
                      <td className="p-2.5 uppercase font-mono">{a.normal_balance}</td>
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
                  );
                })}
                {coaPagination.paginatedItems.length === 0 && (
                  <tr>
                    <td colSpan={7} className="p-6 text-center text-slate-500">
                      Tidak ada akun COA yang sesuai filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            <TablePagination
              page={coaPagination.page}
              pageSize={coaPagination.pageSize}
              totalItems={coaPagination.totalItems}
              totalPages={coaPagination.totalPages}
              startItem={coaPagination.startItem}
              endItem={coaPagination.endItem}
              onPageChange={coaPagination.setPage}
              onPageSizeChange={coaPagination.setPageSize}
            />
          </div>
        </div>
      )}

      {/* TAB 3: MAPPING JENIS TRANSAKSI & COA */}
      {tab === 'mapping' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xs p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold text-base">Pengaturan Mapping Jenis Transaksi ke COA ({filteredTypes.length})</h2>
              <p className="text-xs text-slate-400">
                Atur pasangan Akun COA Debit (+) dan Kredit (-) untuk setiap kode transaksi agar pencatatan transaksi di menu Keuangan otomatis terjurnal seimbang.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2.5" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari kode / akun COA..."
                  className="pl-8 pr-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700 text-xs"
                />
              </div>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700 text-xs"
              >
                <option value="all">Semua Kategori</option>
                <option value="expense">Pengeluaran</option>
                <option value="income">Pemasukan</option>
                <option value="transfer">Transfer Kas</option>
                <option value="adjustment">Penyesuaian</option>
              </select>
            </div>
          </div>

          <div className="border border-slate-800 rounded-xs overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="p-2.5">Kode</th>
                  <th className="p-2.5">Jenis Transaksi</th>
                  <th className="p-2.5">Akun COA Debit (+)</th>
                  <th className="p-2.5 text-center w-8"></th>
                  <th className="p-2.5">Akun COA Kredit (-)</th>
                  <th className="p-2.5">Status</th>
                  <th className="p-2.5 text-right">Pengaturan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {mappingPagination.paginatedItems.map((t) => (
                  <tr key={t.id} className={!t.active ? 'opacity-50' : 'hover:bg-slate-800/30'}>
                    <td className="p-2.5 font-mono font-semibold text-sky-300">{t.code}</td>
                    <td className="p-2.5">
                      <div className="font-medium text-white">{t.name}</div>
                      <div className="text-[10px] text-slate-400 uppercase">{CATEGORY_LABELS[t.category] || t.category}</div>
                    </td>
                    <td className="p-2.5 font-mono text-emerald-300">
                      {t.debit_account_code} — {t.debit_account_name}
                    </td>
                    <td className="p-2.5 text-center text-slate-500">
                      <ArrowRight className="w-3.5 h-3.5 inline" />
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
                    <td className="p-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => openEditTrx(t, 'mapping_only')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xs bg-slate-800 hover:bg-sky-700 text-sky-300 hover:text-white cursor-pointer"
                      >
                        <GitCompareArrows className="w-3 h-3" /> Atur Mapping COA
                      </button>
                    </td>
                  </tr>
                ))}
                {mappingPagination.paginatedItems.length === 0 && (
                  <tr>
                    <td colSpan={7} className="p-6 text-center text-slate-500">
                      Tidak ada mapping transaksi yang sesuai filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            <TablePagination
              page={mappingPagination.page}
              pageSize={mappingPagination.pageSize}
              totalItems={mappingPagination.totalItems}
              totalPages={mappingPagination.totalPages}
              startItem={mappingPagination.startItem}
              endItem={mappingPagination.endItem}
              onPageChange={mappingPagination.setPage}
              onPageSizeChange={mappingPagination.setPageSize}
            />
          </div>
        </div>
      )}

      {/* MODAL TAMBAH / EDIT JENIS TRANSAKSI & MAPPING COA */}
      <Modal
        open={showTrxModal}
        onClose={() => setShowTrxModal(false)}
        title={
          trxModalMode === 'mapping_only'
            ? `Atur Mapping COA: [${trxForm.code}] ${trxForm.name}`
            : editingTrxId
            ? 'Edit Jenis Transaksi & Mapping COA'
            : 'Tambah Jenis Transaksi Baru'
        }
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
              setMsg(`Data & mapping COA jenis transaksi ${payload.code} tersimpan.`);
              await load();
            } catch (err: unknown) {
              setErrMsg(err instanceof Error ? err.message : 'Gagal menyimpan jenis transaksi');
            }
          }}
          className="space-y-3 text-sm"
        >
          {trxModalMode === 'full' && (
            <>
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
                      setTrxForm({ ...trxForm, category: e.target.value as TransactionTypeDto['category'] })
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
            </>
          )}

          <div>
            <label className="block text-xs text-slate-400 mb-1">Akun COA Debit (+) *</label>
            <select
              required
              value={trxForm.debit_account_id}
              onChange={(e) => setTrxForm({ ...trxForm, debit_account_id: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            >
              {postingAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code} — {a.name} ({a.account_type})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Akun COA Kredit (-) *</label>
            <select
              required
              value={trxForm.credit_account_id}
              onChange={(e) => setTrxForm({ ...trxForm, credit_account_id: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            >
              {postingAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code} — {a.name} ({a.account_type})
                </option>
              ))}
            </select>
          </div>

          {trxModalMode === 'full' && (
            <div>
              <label className="block text-xs text-slate-400 mb-1">Template Keterangan Default</label>
              <input
                placeholder="mis. Pembayaran tagihan bandwidth bulan ini"
                value={trxForm.description_template}
                onChange={(e) => setTrxForm({ ...trxForm, description_template: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
          )}

          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={trxForm.active}
              onChange={(e) => setTrxForm({ ...trxForm, active: e.target.checked })}
            />
            <span>Jenis transaksi aktif (dapat digunakan saat pencatatan transaksi)</span>
          </label>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
            <button type="button" onClick={() => setShowTrxModal(false)} className="px-4 py-2 rounded-xs bg-slate-800 cursor-pointer">
              Batal
            </button>
            <button type="submit" className="px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 font-semibold cursor-pointer">
              Simpan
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
              const payload = {
                parent_id: coaForm.parent_id ? Number(coaForm.parent_id) : null,
                code: coaForm.code,
                name: coaForm.name,
                account_type: coaForm.account_type,
                is_header: coaForm.is_header,
                is_cash_bank: !coaForm.is_header && coaForm.is_cash_bank,
                active: coaForm.active,
              };
              if (editingCoaId) {
                await api(`/api/finance/accounts/${editingCoaId}`, {
                  method: 'PUT',
                  body: JSON.stringify(payload),
                });
              } else {
                await api('/api/finance/accounts', {
                  method: 'POST',
                  body: JSON.stringify(payload),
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
            <label className="block text-xs text-slate-400 mb-1">Akun Induk (Parent COA)</label>
            <select
              value={coaForm.parent_id}
              onChange={(e) => {
                const pid = e.target.value;
                const parentAcc = accounts.find((x) => String(x.id) === pid);
                setCoaForm((prev) => ({
                  ...prev,
                  parent_id: pid,
                  account_type: parentAcc ? parentAcc.account_type : prev.account_type,
                }));
              }}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            >
              <option value="">-- Golongan Utama (Level 1 / Tanpa Induk) --</option>
              {accounts
                .filter((x) => x.id !== editingCoaId && x.is_header)
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.code} — {x.name} (L{x.level})
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Tipe Akun {coaForm.parent_id ? '(mengikuti induk)' : ''}</label>
            <select
              disabled={Boolean(coaForm.parent_id)}
              value={coaForm.account_type}
              onChange={(e) => setCoaForm({ ...coaForm, account_type: e.target.value as FinanceAccount['account_type'] })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 disabled:opacity-70"
            >
              <option value="asset">Asset (Aset)</option>
              <option value="liability">Liability (Kewajiban)</option>
              <option value="equity">Equity (Modal)</option>
              <option value="revenue">Revenue (Pendapatan)</option>
              <option value="expense">Expense (Beban)</option>
            </select>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Kode Akun *</label>
              <input
                required
                placeholder="mis. 5106"
                value={coaForm.code}
                onChange={(e) => setCoaForm({ ...coaForm, code: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono"
              />
            </div>
            <div className="col-span-2">
              <label className="block text-xs text-slate-400 mb-1">Nama Akun *</label>
              <input
                required
                placeholder="Nama Akun"
                value={coaForm.name}
                onChange={(e) => setCoaForm({ ...coaForm, name: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={coaForm.is_header}
              onChange={(e) =>
                setCoaForm({
                  ...coaForm,
                  is_header: e.target.checked,
                  is_cash_bank: e.target.checked ? false : coaForm.is_cash_bank,
                })
              }
            />
            <span>Akun Header / Kelompok (Induk saja, tidak dipakai langsung di jurnal)</span>
          </label>
          {coaForm.account_type === 'asset' && !coaForm.is_header && (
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
    </div>
  );
};
