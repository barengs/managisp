import React, { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  Activity,
  Cable,
  Edit3,
  LineChart as LineChartIcon,
  Plus,
  RefreshCw,
  Search,
  Terminal,
  Trash2,
  Wifi,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  api,
  OltConnectionTestResult,
  OltDevice,
  OltOnuRow,
  OltOpticalHistoryResponse,
  OltVendorMeta,
  PppSecret,
} from '../lib/api';
import {
  AlertBanner,
  Badge,
  DataColumn,
  DataTable,
  Modal,
  PageHeader,
  StatCard,
} from '../components';
import { MapPicker } from '../components/MapPicker';
import { useAppDispatch, useAppSelector } from '../store';
import { fetchRouters } from '../store/routersSlice';

type OltTab = 'devices' | 'onus';

const emptyOltForm = {
  router_id: '',
  name: '',
  vendor: 'vsol',
  pon_mode: 'GPON',
  model: '',
  host: '',
  management_protocol: 'snmp_telnet' as 'snmp_telnet' | 'telnet' | 'snmp',
  snmp_port: '161',
  snmp_community: 'public',
  cli_port: '23',
  cli_username: '',
  cli_password: '',
  enable_password: '',
  notes: '',
  lat: '',
  lng: '',
};

function rxBadgeTone(rx: number | null): 'success' | 'warning' | 'danger' | 'neutral' {
  if (rx === null || Number.isNaN(rx)) return 'neutral';
  if (rx >= -25.0) return 'success';
  if (rx >= -28.0) return 'warning';
  return 'danger';
}

export const OltPage: React.FC = () => {
  const { routerId } = useParams();
  const routeRid = routerId ? Number(routerId) : null;
  const dispatch = useAppDispatch();
  const routers = useAppSelector((s) => s.routers.items);

  const [tab, setTab] = useState<OltTab>('devices');
  const [vendors, setVendors] = useState<OltVendorMeta[]>([]);
  const [olts, setOlts] = useState<OltDevice[]>([]);
  const [selectedOltId, setSelectedOltId] = useState<number>(0);
  const [onus, setOnus] = useState<OltOnuRow[]>([]);
  const [secrets, setSecrets] = useState<PppSecret[]>([]);

  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const [showModal, setShowModal] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [form, setForm] = useState(emptyOltForm);

  const [testReport, setTestReport] = useState<OltConnectionTestResult | null>(null);

  // CLI Console Modal
  const [cliTarget, setCliTarget] = useState<OltDevice | null>(null);
  const [cliCmd, setCliCmd] = useState('');
  const [cliRunning, setCliRunning] = useState(false);
  const [cliOutput, setCliOutput] = useState('');

  // ONU search/filter
  const [onuSearch, setOnuSearch] = useState('');
  const [onuStatusFilter, setOnuStatusFilter] = useState<'all' | 'online' | 'offline' | 'los' | 'dying_gasp'>('all');

  // Optical Trend Modal
  const [trendOnu, setTrendOnu] = useState<OltOnuRow | null>(null);
  const [trendRange, setTrendRange] = useState<'24h' | '7d' | '30d'>('7d');
  const [trendData, setTrendData] = useState<OltOpticalHistoryResponse | null>(null);
  const [trendLoading, setTrendLoading] = useState(false);

  useEffect(() => {
    if (!trendOnu) return;
    setTrendLoading(true);
    api<OltOpticalHistoryResponse>(
      `/api/noc/olts/${trendOnu.olt_id}/optical-history?onu_id=${trendOnu.id}&range=${trendRange}`,
    )
      .then(setTrendData)
      .catch(() => setTrendData(null))
      .finally(() => setTrendLoading(false));
  }, [trendOnu, trendRange]);

  const loadDevices = async () => {
    const [vList, dList] = await Promise.all([
      api<OltVendorMeta[]>('/api/olts/vendors'),
      api<OltDevice[]>(routeRid ? `/api/olts?router_id=${routeRid}` : '/api/olts'),
    ]);
    setVendors(vList);
    setOlts(dList);
    if (dList.length > 0 && (!selectedOltId || !dList.some((o) => o.id === selectedOltId))) {
      setSelectedOltId(dList[0].id);
    }
  };

  const loadOnusForOlt = async (oltId: number) => {
    if (!oltId) {
      setOnus([]);
      return;
    }
    const list = await api<OltOnuRow[]>(`/api/olts/${oltId}/onus`);
    setOnus(list);
    const dev = olts.find((o) => o.id === oltId);
    const targetRid = dev?.router_id || routeRid;
    if (targetRid) {
      const s = await api<PppSecret[]>(`/api/routers/${targetRid}/ppp/secrets`);
      setSecrets(s);
    } else {
      setSecrets([]);
    }
  };

  useEffect(() => {
    if (routers.length === 0) dispatch(fetchRouters());
    loadDevices().catch((e) => setErrMsg(e instanceof Error ? e.message : 'Gagal memuat daftar OLT'));
  }, [routeRid]);

  useEffect(() => {
    if (tab === 'onus' && selectedOltId) {
      loadOnusForOlt(selectedOltId).catch(() => {});
    }
  }, [tab, selectedOltId]);

  const activeVendorMeta = useMemo(
    () => vendors.find((v) => v.id === form.vendor),
    [vendors, form.vendor],
  );

  const cliVendorMeta = useMemo(
    () => vendors.find((v) => v.id === cliTarget?.vendor),
    [vendors, cliTarget],
  );

  const kpis = useMemo(() => {
    let onlineOlt = 0;
    let totalOnuOnline = 0;
    let totalOnuOffline = 0;
    for (const o of olts) {
      if (o.last_status === 'online') onlineOlt++;
      totalOnuOnline += o.onu_online_count || 0;
      totalOnuOffline += o.onu_offline_count || 0;
    }
    return { onlineOlt, totalOnuOnline, totalOnuOffline };
  }, [olts]);

  const filteredOnus = useMemo(() => {
    const q = onuSearch.trim().toLowerCase();
    return onus.filter((o) => {
      if (onuStatusFilter !== 'all' && o.status !== onuStatusFilter) return false;
      if (!q) return true;
      return (
        o.pon_port.toLowerCase().includes(q) ||
        o.onu_index.toLowerCase().includes(q) ||
        o.identifier.toLowerCase().includes(q) ||
        o.name.toLowerCase().includes(q) ||
        (o.secret_name || '').toLowerCase().includes(q) ||
        (o.nama_pengguna || '').toLowerCase().includes(q)
      );
    });
  }, [onus, onuSearch, onuStatusFilter]);

  const deviceColumns: DataColumn<OltDevice>[] = [
    {
      key: 'actions',
      header: 'Aksi',
      render: (o) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            title="Test Koneksi SNMP & Telnet via VPN"
            disabled={busyId === o.id}
            onClick={async () => {
              setBusyId(o.id);
              setErrMsg(null);
              try {
                const res = await api<OltConnectionTestResult>(`/api/olts/${o.id}/test`, { method: 'POST' });
                setTestReport(res);
                await loadDevices();
              } catch (err: unknown) {
                setErrMsg(err instanceof Error ? err.message : 'Gagal mengetes OLT');
              } finally {
                setBusyId(null);
              }
            }}
            className="px-2 py-1 rounded-xs bg-sky-600/20 border border-sky-500/40 text-sky-300 hover:border-sky-400 text-[11px] font-medium cursor-pointer disabled:opacity-50"
          >
            <Wifi className="w-3.5 h-3.5 inline mr-1" />
            Test
          </button>
          <button
            type="button"
            title="Sync ONU & Redaman Optik"
            disabled={busyId === o.id}
            onClick={async () => {
              setBusyId(o.id);
              setErrMsg(null);
              try {
                const res = await api<{
                  ok: boolean;
                  pon_port_count: number;
                  onu_online_count: number;
                  onu_offline_count: number;
                  raw_summary: string;
                }>(`/api/olts/${o.id}/sync`, { method: 'POST' });
                if (res.ok) setMsg(res.raw_summary);
                else setErrMsg(res.raw_summary);
                setSelectedOltId(o.id);
                await loadDevices();
                await loadOnusForOlt(o.id);
              } catch (err: unknown) {
                setErrMsg(err instanceof Error ? err.message : 'Gagal sync OLT');
              } finally {
                setBusyId(null);
              }
            }}
            className="px-2 py-1 rounded-xs bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 hover:border-emerald-400 text-[11px] font-medium cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 inline mr-1 ${busyId === o.id ? 'animate-spin' : ''}`} />
            Sync
          </button>
          <button
            type="button"
            title="Console CLI Telnet"
            onClick={() => {
              const vMeta = vendors.find((v) => v.id === o.vendor);
              setCliTarget(o);
              setCliCmd(vMeta?.cli_presets[0]?.command || '');
              setCliOutput('');
            }}
            className="p-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 text-amber-300 cursor-pointer"
          >
            <Terminal className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Edit OLT"
            onClick={() => {
              setEditId(o.id);
              setForm({
                router_id: o.router_id ? String(o.router_id) : '',
                name: o.name,
                vendor: o.vendor,
                pon_mode: o.pon_mode || 'GPON',
                model: o.model || '',
                host: o.host,
                management_protocol: o.management_protocol,
                snmp_port: String(o.snmp_port),
                snmp_community: o.snmp_community,
                cli_port: String(o.cli_port),
                cli_username: o.cli_username,
                cli_password: '',
                enable_password: '',
                notes: o.notes || '',
                lat: o.lat != null ? String(o.lat) : '',
                lng: o.lng != null ? String(o.lng) : '',
              });
              setShowModal(true);
            }}
            className="p-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 text-sky-400 cursor-pointer"
          >
            <Edit3 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Hapus OLT"
            onClick={async () => {
              if (!confirm(`Hapus perangkat OLT "${o.name}"?`)) return;
              await api(`/api/olts/${o.id}`, { method: 'DELETE' });
              await loadDevices();
            }}
            className="p-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 text-rose-400 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ),
    },
    {
      key: 'name',
      header: 'Nama & Merk OLT',
      render: (o) => {
        const vName = vendors.find((v) => v.id === o.vendor)?.name || o.vendor.toUpperCase();
        const rName = routers.find((r) => r.id === o.router_id)?.session_name;
        return (
          <div>
            <div className="font-semibold text-white">{o.name}</div>
            <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px] text-slate-400">
              <Badge tone="info">{vName}</Badge>
              <Badge tone="neutral">{o.pon_mode}</Badge>
              {o.model && <span>{o.model}</span>}
              {rName && <span className="text-sky-400">• POP: {rName}</span>}
            </div>
          </div>
        );
      },
    },
    {
      key: 'host',
      header: 'IP & Protokol (via VPN)',
      render: (o) => (
        <div>
          <div className="font-mono text-slate-200">{o.host}</div>
          <div className="text-[11px] text-slate-400">
            SNMP:{o.snmp_port} • Telnet:{o.cli_port} ({o.management_protocol})
          </div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status Koneksi',
      render: (o) => (
        <div>
          {o.last_status === 'online' ? (
            <Badge tone="success">Online</Badge>
          ) : o.last_status === 'error' ? (
            <Badge tone="danger">Error</Badge>
          ) : (
            <Badge tone="neutral">Belum Dicek</Badge>
          )}
          {o.last_message && (
            <div className="text-[10px] text-slate-400 mt-1 max-w-xs truncate" title={o.last_message}>
              {o.last_message}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'counts',
      header: 'PON / ONU',
      align: 'right',
      render: (o) => (
        <button
          type="button"
          onClick={() => {
            setSelectedOltId(o.id);
            setTab('onus');
          }}
          className="text-right hover:underline cursor-pointer"
        >
          <div className="text-slate-200 font-semibold">{o.pon_port_count} PON</div>
          <div className="text-[11px]">
            <span className="text-emerald-400">{o.onu_online_count} On</span> /{' '}
            <span className="text-rose-400">{o.onu_offline_count} Off</span>
          </div>
        </button>
      ),
    },
  ];

  const onuColumns: DataColumn<OltOnuRow>[] = [
    {
      key: 'pon',
      header: 'PON / Index',
      render: (o) => (
        <span className="font-mono text-sky-300 font-semibold">
          {o.pon_port}:{o.onu_index}
        </span>
      ),
    },
    {
      key: 'identifier',
      header: 'SN / MAC & Nama ONU',
      render: (o) => (
        <div>
          <div className="font-mono text-white">{o.identifier || '—'}</div>
          <div className="text-[11px] text-slate-400">{o.name || '—'}</div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status ONU',
      render: (o) => {
        if (o.status === 'online') return <Badge tone="success">Online</Badge>;
        if (o.status === 'los') return <Badge tone="danger">LOS (Putus)</Badge>;
        if (o.status === 'dying_gasp') return <Badge tone="warning">Dying Gasp (Mati Listrik)</Badge>;
        if (o.status === 'offline') return <Badge tone="neutral">Offline</Badge>;
        return <Badge tone="neutral">{o.status}</Badge>;
      },
    },
    {
      key: 'optical',
      header: 'Redaman Rx / Tx',
      render: (o) => (
        <div className="flex items-center gap-2">
          <div className="space-y-0.5">
            {o.rx_power_dbm != null ? (
              <Badge tone={rxBadgeTone(o.rx_power_dbm)}>Rx: {o.rx_power_dbm.toFixed(2)} dBm</Badge>
            ) : (
              <span className="text-slate-500">—</span>
            )}
            {o.tx_power_dbm != null && (
              <div className="text-[10px] text-slate-400 font-mono">Tx: {o.tx_power_dbm.toFixed(2)} dBm</div>
            )}
          </div>
          <button
            type="button"
            title="Lihat Grafik Tren Redaman"
            onClick={() => {
              setTrendRange('7d');
              setTrendOnu(o);
            }}
            className="p-1 rounded-xs bg-slate-800 hover:bg-slate-700 text-sky-300 cursor-pointer"
          >
            <LineChartIcon className="w-3.5 h-3.5" />
          </button>
        </div>
      ),
    },
    {
      key: 'customer',
      header: 'Pelanggan PPPoE Terkait',
      render: (o) =>
        secrets.length > 0 ? (
          <select
            value={o.ppp_secret_id || ''}
            onChange={async (e) => {
              const sid = e.target.value ? Number(e.target.value) : null;
              await api(`/api/olts/onus/${o.id}/bind`, {
                method: 'PUT',
                body: JSON.stringify({ ppp_secret_id: sid }),
              });
              await loadOnusForOlt(o.olt_id);
            }}
            className="px-2 py-1 rounded-xs bg-slate-950 border border-slate-700 text-xs max-w-[220px]"
          >
            <option value="">-- Belum di-link ke PPPoE --</option>
            {secrets.map((s) => (
              <option key={s.id} value={s.id}>
                {s.nama_pengguna ? `${s.nama_pengguna} (${s.name})` : s.name}
              </option>
            ))}
          </select>
        ) : (
          <span className="text-slate-400">
            {o.secret_name ? `${o.nama_pengguna || ''} (${o.secret_name})` : 'Pilih POP Router di OLT untuk link PPPoE'}
          </span>
        ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="OLT Manager Multi-Vendor"
        subtitle="Kelola OLT berbagai merk via VPN MikroTik (SNMPv2c + Telnet CLI): VSOL, Jo-Link, HIOSO, GLOBAL, HSGQ, C-DATA, ZTE, dan Huawei."
        actions={
          <>
            <div className="flex gap-1 bg-slate-900 p-1 rounded-xs border border-slate-800 text-xs">
              <button
                onClick={() => setTab('devices')}
                className={`px-3 py-1.5 rounded-xs font-medium cursor-pointer ${
                  tab === 'devices' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Perangkat OLT ({olts.length})
              </button>
              <button
                onClick={() => setTab('onus')}
                className={`px-3 py-1.5 rounded-xs font-medium cursor-pointer ${
                  tab === 'onus' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Monitoring ONU &amp; Redaman
              </button>
            </div>
            <button
              onClick={() => {
                setEditId(null);
                setForm({
                  ...emptyOltForm,
                  router_id: routeRid ? String(routeRid) : routers[0]?.id ? String(routers[0].id) : '',
                });
                setShowModal(true);
              }}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Tambah OLT
            </button>
          </>
        }
      />

      {errMsg && <AlertBanner variant="error" message={errMsg} onDismiss={() => setErrMsg(null)} />}
      {msg && <AlertBanner variant="info" message={msg} onDismiss={() => setMsg(null)} />}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Merk OLT Didukung" value={`${vendors.length} Vendor`} tone="sky" />
        <StatCard label="OLT Online" value={`${kpis.onlineOlt} / ${olts.length}`} tone="emerald" />
        <StatCard label="Total ONU Online" value={kpis.totalOnuOnline} tone="emerald" />
        <StatCard label="ONU Offline / LOS" value={kpis.totalOnuOffline} tone="rose" />
      </div>

      {/* Supported Brands Banner */}
      <div className="bg-slate-900 border border-slate-800 rounded-xs p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-slate-400 mr-1 flex items-center gap-1">
            <Cable className="w-3.5 h-3.5 text-sky-400" /> Driver Aktif:
          </span>
          {vendors.map((v) => (
            <span
              key={v.id}
              title={`OID ${v.enterprise_oid} • Model: ${v.sample_models}`}
              className="px-2 py-0.5 rounded-xs bg-slate-950 border border-slate-700 text-slate-200 font-medium"
            >
              {v.name}
            </span>
          ))}
        </div>
        <span className="text-[11px] text-slate-400">
          Pastikan route VPN MikroTik menuju IP management OLT terbuka (UDP 161 SNMP / TCP 23 Telnet).
        </span>
      </div>

      {tab === 'devices' && (
        <DataTable
          columns={deviceColumns}
          data={olts}
          rowKey={(o) => o.id}
          defaultPageSize={10}
          emptyMessage="Belum ada OLT terdaftar. Klik Tambah OLT untuk menghubungkan VSOL, Jo-Link, HIOSO, GLOBAL, HSGQ, C-DATA, ZTE, atau Huawei."
        />
      )}

      {tab === 'onus' && (
        <div className="space-y-3">
          <div className="bg-slate-900 border border-slate-800 rounded-xs p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={selectedOltId || ''}
                onChange={(e) => setSelectedOltId(Number(e.target.value))}
                className="px-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
              >
                {olts.length === 0 && <option value="">Belum ada OLT</option>}
                {olts.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name} ({o.host})
                  </option>
                ))}
              </select>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                <input
                  placeholder="Cari PON, SN/MAC, nama ONU, PPPoE..."
                  value={onuSearch}
                  onChange={(e) => setOnuSearch(e.target.value)}
                  className="pl-8 pr-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700 w-64"
                />
              </div>
              <select
                value={onuStatusFilter}
                onChange={(e) => setOnuStatusFilter(e.target.value as typeof onuStatusFilter)}
                className="px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
              >
                <option value="all">Semua Status ({onus.length})</option>
                <option value="online">Online</option>
                <option value="los">LOS (Kabel Putus)</option>
                <option value="dying_gasp">Dying Gasp (Mati Listrik)</option>
                <option value="offline">Offline</option>
              </select>
            </div>
            {selectedOltId > 0 && (
              <button
                type="button"
                disabled={busyId === selectedOltId}
                onClick={async () => {
                  setBusyId(selectedOltId);
                  try {
                    const res = await api<{ ok: boolean; raw_summary: string }>(
                      `/api/olts/${selectedOltId}/sync`,
                      { method: 'POST' },
                    );
                    if (res.ok) setMsg(res.raw_summary);
                    else setErrMsg(res.raw_summary);
                    await loadDevices();
                    await loadOnusForOlt(selectedOltId);
                  } finally {
                    setBusyId(null);
                  }
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xs bg-emerald-600 hover:bg-emerald-500 font-semibold cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busyId === selectedOltId ? 'animate-spin' : ''}`} />
                Sync OLT Sekarang
              </button>
            )}
          </div>

          <DataTable
            columns={onuColumns}
            data={filteredOnus}
            rowKey={(o) => o.id}
            defaultPageSize={25}
            emptyMessage="Belum ada data ONU untuk OLT ini. Klik Sync OLT Sekarang untuk menarik data via VPN."
          />
        </div>
      )}

      {/* MODAL TAMBAH / EDIT OLT */}
      <Modal
        open={showModal}
        onClose={() => setShowModal(false)}
        title={editId ? 'Edit Perangkat OLT' : 'Tambah Perangkat OLT Baru'}
        subtitle="Hubungkan OLT melalui jalur VPN MikroTik menggunakan SNMPv2c dan/atau Telnet CLI."
        maxWidthClass="max-w-2xl"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setErrMsg(null);
            try {
              const payload = {
                router_id: form.router_id ? Number(form.router_id) : null,
                name: form.name,
                vendor: form.vendor,
                pon_mode: form.pon_mode,
                model: form.model,
                host: form.host,
                management_protocol: form.management_protocol,
                snmp_port: Number(form.snmp_port) || 161,
                snmp_community: form.snmp_community || 'public',
                cli_port: Number(form.cli_port) || 23,
                cli_username: form.cli_username,
                cli_password: form.cli_password || null,
                enable_password: form.enable_password || null,
                notes: form.notes,
                lat: form.lat.trim() ? Number(form.lat) : null,
                lng: form.lng.trim() ? Number(form.lng) : null,
              };
              if (editId) {
                await api(`/api/olts/${editId}`, { method: 'PUT', body: JSON.stringify(payload) });
              } else {
                await api('/api/olts', { method: 'POST', body: JSON.stringify(payload) });
              }
              setShowModal(false);
              await loadDevices();
            } catch (err: unknown) {
              setErrMsg(err instanceof Error ? err.message : 'Gagal menyimpan OLT');
            }
          }}
          className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm"
        >
          <div>
            <label className="block text-xs text-slate-400 mb-1">Merk / Vendor OLT *</label>
            <select
              value={form.vendor}
              onChange={(e) => {
                const v = vendors.find((x) => x.id === e.target.value);
                setForm((f) => ({
                  ...f,
                  vendor: e.target.value,
                  pon_mode: v?.supported_modes[0] || f.pon_mode,
                }));
              }}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            >
              {vendors.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} ({v.supported_modes.join('/')})
                </option>
              ))}
            </select>
            {activeVendorMeta && (
              <p className="text-[10px] text-slate-400 mt-1">
                Contoh model: {activeVendorMeta.sample_models} • OID {activeVendorMeta.enterprise_oid}
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Router POP (Terhubung VPN)</label>
            <select
              value={form.router_id}
              onChange={(e) => setForm({ ...form, router_id: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            >
              <option value="">-- Global / Tidak terkait POP tertentu --</option>
              {routers.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.hotspot_name} ({r.session_name})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Nama OLT *</label>
            <input
              required
              placeholder="mis. OLT POP Timur - VSOL 8P"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">IP / Host Management OLT (via VPN) *</label>
            <input
              required
              placeholder="mis. 10.10.20.2 atau 192.168.100.2"
              value={form.host}
              onChange={(e) => setForm({ ...form, host: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Mode PON</label>
            <select
              value={form.pon_mode}
              onChange={(e) => setForm({ ...form, pon_mode: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            >
              <option value="GPON">GPON</option>
              <option value="EPON">EPON</option>
              <option value="XGPON">XGPON</option>
              <option value="Combo">Combo (EPON + GPON)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Model / Tipe (Opsional)</label>
            <input
              placeholder="mis. V1600D8 / C320 / MA5608T / HA7304"
              value={form.model}
              onChange={(e) => setForm({ ...form, model: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Protokol Akses</label>
            <select
              value={form.management_protocol}
              onChange={(e) => setForm({ ...form, management_protocol: e.target.value as typeof form.management_protocol })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            >
              <option value="snmp_telnet">SNMP + Telnet CLI (Direkomendasikan)</option>
              <option value="telnet">Telnet CLI saja</option>
              <option value="snmp">SNMP saja (Monitoring)</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs text-slate-400 mb-1">SNMP Port</label>
              <input
                type="number"
                value={form.snmp_port}
                onChange={(e) => setForm({ ...form, snmp_port: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">SNMP Community</label>
              <input
                value={form.snmp_community}
                onChange={(e) => setForm({ ...form, snmp_community: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Telnet Port</label>
            <input
              type="number"
              value={form.cli_port}
              onChange={(e) => setForm({ ...form, cli_port: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Username Telnet CLI</label>
            <input
              placeholder="mis. admin / zte / root"
              value={form.cli_username}
              onChange={(e) => setForm({ ...form, cli_username: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">
              Password Telnet {editId && '(kosongkan jika tidak diubah)'}
            </label>
            <input
              type="password"
              value={form.cli_password}
              onChange={(e) => setForm({ ...form, cli_password: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Password Enable (opsional)</label>
            <input
              type="password"
              placeholder="Dipakai jika prompt butuh enable password"
              value={form.enable_password}
              onChange={(e) => setForm({ ...form, enable_password: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs text-slate-400 mb-1">
              Lokasi OLT di Peta Topologi (Opsional)
            </label>
            <MapPicker
              lat={form.lat}
              lang={form.lng}
              onChange={(lat, lng) => setForm((f) => ({ ...f, lat, lng }))}
            />
          </div>

          <div className="sm:col-span-2 flex justify-end gap-2 pt-3 border-t border-slate-800">
            <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 rounded-xs bg-slate-800 cursor-pointer">
              Batal
            </button>
            <button type="submit" className="px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 font-semibold cursor-pointer">
              Simpan Perangkat OLT
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL HASIL TEST KONEKSI OLT */}
      <Modal
        open={Boolean(testReport)}
        onClose={() => setTestReport(null)}
        title="Hasil Test Koneksi OLT via VPN"
        subtitle={testReport ? `${testReport.host} (${testReport.vendor.toUpperCase()})` : undefined}
        maxWidthClass="max-w-lg"
      >
        {testReport && (
          <div className="space-y-3 text-xs">
            <div
              className={`p-3 rounded-xs border ${
                testReport.ok
                  ? 'bg-emerald-950/60 border-emerald-700 text-emerald-200'
                  : 'bg-rose-950/60 border-rose-700 text-rose-200'
              }`}
            >
              {testReport.message}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="p-2.5 rounded-xs bg-slate-950 border border-slate-800">
                <div className="text-slate-400">SNMPv2c</div>
                <div className="font-semibold text-white mt-0.5">
                  {testReport.snmp_ok ? `Terhubung (${testReport.snmp_latency_ms}ms)` : 'Gagal / Timeout'}
                </div>
              </div>
              <div className="p-2.5 rounded-xs bg-slate-950 border border-slate-800">
                <div className="text-slate-400">Telnet CLI</div>
                <div className="font-semibold text-white mt-0.5">
                  {testReport.cli_login_ok
                    ? `Login OK (${testReport.cli_latency_ms}ms)`
                    : testReport.cli_tcp_ok
                    ? 'Port terbuka, login gagal'
                    : 'Port tidak terjangkau'}
                </div>
              </div>
            </div>
            {testReport.sys_descr && (
              <div className="p-2.5 rounded-xs bg-slate-950 border border-slate-800">
                <div className="text-slate-400">sysDescr / Sistem:</div>
                <div className="font-mono text-slate-200 mt-0.5">{testReport.sys_descr}</div>
              </div>
            )}
            {testReport.pon_ports_detected.length > 0 && (
              <div className="p-2.5 rounded-xs bg-slate-950 border border-slate-800">
                <div className="text-slate-400 mb-1">Port PON Terdeteksi ({testReport.pon_ports_detected.length}):</div>
                <div className="flex flex-wrap gap-1">
                  {testReport.pon_ports_detected.map((p) => (
                    <Badge key={p} tone="info">{p}</Badge>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* MODAL CLI TERMINAL OLT */}
      <Modal
        open={Boolean(cliTarget)}
        onClose={() => setCliTarget(null)}
        title={cliTarget ? `Terminal CLI — ${cliTarget.name}` : 'Terminal CLI OLT'}
        subtitle={cliTarget ? `${cliTarget.host}:${cliTarget.cli_port} (${cliVendorMeta?.name || cliTarget.vendor})` : undefined}
        maxWidthClass="max-w-3xl"
      >
        {cliTarget && (
          <div className="space-y-3 text-xs">
            {cliVendorMeta && (
              <div className="flex flex-wrap gap-1.5">
                {cliVendorMeta.cli_presets.map((pr) => (
                  <button
                    key={pr.command}
                    type="button"
                    onClick={() => setCliCmd(pr.command)}
                    className="px-2.5 py-1 rounded-xs bg-slate-800 hover:bg-slate-700 text-sky-300 cursor-pointer"
                  >
                    {pr.label}
                  </button>
                ))}
              </div>
            )}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!cliCmd.trim()) return;
                setCliRunning(true);
                try {
                  const res = await api<{ output: string }>(`/api/olts/${cliTarget.id}/cli`, {
                    method: 'POST',
                    body: JSON.stringify({ command: cliCmd }),
                  });
                  setCliOutput(res.output || '(Tidak ada output)');
                } catch (err: unknown) {
                  setCliOutput(`ERROR: ${err instanceof Error ? err.message : 'Gagal menjalankan perintah'}`);
                } finally {
                  setCliRunning(false);
                }
              }}
              className="flex gap-2"
            >
              <input
                value={cliCmd}
                onChange={(e) => setCliCmd(e.target.value)}
                placeholder="Ketik perintah CLI OLT (mis. show gpon onu state)..."
                className="flex-1 px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono"
              />
              <button
                type="submit"
                disabled={cliRunning}
                className="px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 font-semibold cursor-pointer disabled:opacity-50"
              >
                <Activity className="w-3.5 h-3.5 inline mr-1" />
                {cliRunning ? 'Menjalankan...' : 'Eksekusi'}
              </button>
            </form>
            <pre className="p-3 rounded-xs bg-slate-950 border border-slate-800 text-slate-200 font-mono text-[11px] h-72 overflow-auto whitespace-pre-wrap">
              {cliOutput || 'Pilih tombol preset perintah di atas atau ketik perintah CLI untuk eksekusi via Telnet VPN.'}
            </pre>
          </div>
        )}
      </Modal>

      {/* MODAL TREN REDAMAN OPTIK ONU */}
      <Modal
        open={Boolean(trendOnu)}
        onClose={() => setTrendOnu(null)}
        title={`Tren Redaman Optik: ${trendOnu?.nama_pengguna || trendOnu?.name || trendOnu?.identifier || ''}`}
        subtitle={trendOnu ? `PON ${trendOnu.pon_port}:${trendOnu.onu_index} • ${trendOnu.identifier}` : undefined}
        maxWidthClass="max-w-2xl"
      >
        <div className="space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1 bg-slate-950 p-1 rounded-xs border border-slate-800">
              {(['24h', '7d', '30d'] as const).map((rng) => (
                <button
                  key={rng}
                  type="button"
                  onClick={() => setTrendRange(rng)}
                  className={`px-2.5 py-1 rounded-xs cursor-pointer ${
                    trendRange === rng ? 'bg-sky-600 text-white font-semibold' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {rng.toUpperCase()}
                </button>
              ))}
            </div>
            {trendData?.summary && (
              <div className="flex flex-wrap items-center gap-3 text-slate-300">
                <span>Terbaru: <strong>{trendData.summary.latest_rx_dbm ?? '—'} dBm</strong></span>
                <span>
                  Delta:{' '}
                  <strong className={(trendData.summary.delta_dbm ?? 0) <= -3 ? 'text-rose-400' : 'text-emerald-300'}>
                    {trendData.summary.delta_dbm != null
                      ? `${trendData.summary.delta_dbm > 0 ? '+' : ''}${trendData.summary.delta_dbm} dB`
                      : '—'}
                  </strong>
                </span>
                {trendData.summary.degraded_alert && <Badge tone="danger">Degradasi Optik</Badge>}
              </div>
            )}
          </div>

          {trendLoading ? (
            <div className="py-10 text-center text-slate-400">Memuat riwayat redaman optik...</div>
          ) : (trendData?.samples || []).length === 0 ? (
            <div className="py-10 text-center text-slate-500">
              Belum ada histori redaman tersimpan untuk ONU ini. Lakukan Sync OLT secara berkala untuk mulai merekam grafik tren dBm.
            </div>
          ) : (
            <div className="h-60 bg-slate-950 border border-slate-800 rounded-xs p-3">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={(trendData?.samples || []).map((s) => ({
                    time: new Date(s.recorded_at).toLocaleString('id-ID', {
                      day: '2-digit',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    }),
                    rx: s.rx_power_dbm,
                  }))}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="time" stroke="#64748b" fontSize={10} />
                  <YAxis stroke="#64748b" fontSize={10} domain={[-35, -10]} />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', fontSize: 12 }}
                    formatter={(v: unknown) => `${v} dBm`}
                  />
                  <ReferenceLine y={-25} stroke="#f59e0b" strokeDasharray="3 3" />
                  <ReferenceLine y={-27} stroke="#f43f5e" strokeDasharray="3 3" />
                  <Line type="monotone" dataKey="rx" name="RX Power (dBm)" stroke="#38bdf8" strokeWidth={2} dot={{ r: 2 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
};
