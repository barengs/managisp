import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  Activity,
  Download,
  Edit3,
  Lock,
  Network,
  Plus,
  RefreshCw,
  Search,
  Server,
  Trash2,
  Unlock,
  Users,
} from 'lucide-react';
import {
  api,
  LiveBridgeVlan,
  LiveMikrotikInterface,
  LiveMikrotikNeighbor,
  LiveMikrotikVlan,
  LiveVlanSnapshot,
  NetworkVlanItem,
  PppSecret,
  VlanRole,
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
import { useAppDispatch, useAppSelector } from '../store';
import { fetchRouters, setSelectedRouterId } from '../store/routersSlice';

type VlanTab = 'live' | 'customers' | 'switches';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let val = bytes;
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024;
    i++;
  }
  return `${val.toFixed(i === 0 ? 0 : 2)} ${units[i]}`;
}

const emptyVlanForm = {
  router_id: '',
  vlan_id: '',
  name: '',
  role: 'customer' as VlanRole,
  parent_interface: '',
  switch_device: '',
  tagged_ports: '',
  untagged_ports: '',
  ip_subnet: '',
  monitor_target_ip: '',
  ppp_secret_id: '',
  customer_name: '',
  bandwidth_label: '',
  notes: '',
};

export const VlanPage: React.FC = () => {
  const { routerId } = useParams();
  const dispatch = useAppDispatch();
  const routers = useAppSelector((s) => s.routers.items);
  const storeRid = useAppSelector((s) => s.routers.selectedRouterId);
  const selectedRid = routerId ? Number(routerId) : storeRid || routers[0]?.id || 0;
  const setSelectedRid = (rid: number) => dispatch(setSelectedRouterId(rid));

  const [tab, setTab] = useState<VlanTab>('live');
  const [vlans, setVlans] = useState<NetworkVlanItem[]>([]);
  const [liveSnap, setLiveSnap] = useState<LiveVlanSnapshot | null>(null);
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [secrets, setSecrets] = useState<PppSecret[]>([]);

  const [search, setSearch] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [pingingId, setPingingId] = useState<number | null>(null);

  const [showModal, setShowModal] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [form, setForm] = useState(emptyVlanForm);

  const loadRegistry = useCallback(async () => {
    const q = routerId ? `?router_id=${Number(routerId)}` : '';
    const rows = await api<NetworkVlanItem[]>(`/api/vlans${q}`);
    setVlans(rows);
  }, [routerId]);

  const loadLive = useCallback(async () => {
    if (!selectedRid) return;
    setLiveLoading(true);
    setLiveError(null);
    try {
      const [snap, sec] = await Promise.all([
        api<LiveVlanSnapshot>(`/api/routers/${selectedRid}/vlans/live`),
        api<PppSecret[]>(`/api/routers/${selectedRid}/ppp/secrets`),
      ]);
      setLiveSnap(snap);
      setSecrets(sec);
    } catch (err: unknown) {
      setLiveError(err instanceof Error ? err.message : 'Gagal membaca VLAN live dari MikroTik');
    } finally {
      setLiveLoading(false);
    }
  }, [selectedRid]);

  useEffect(() => {
    if (routerId) dispatch(setSelectedRouterId(Number(routerId)));
    if (routers.length === 0) dispatch(fetchRouters());
  }, [routerId, dispatch]);

  useEffect(() => {
    loadRegistry().catch((e) => setErrMsg(e instanceof Error ? e.message : 'Gagal memuat registry VLAN'));
  }, [loadRegistry]);

  useEffect(() => {
    if (selectedRid) {
      loadLive();
    }
  }, [selectedRid, loadLive]);

  const customerVlans = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vlans
      .filter((v) => v.role === 'customer')
      .filter((v) => {
        if (!q) return true;
        return (
          String(v.vlan_id).includes(q) ||
          v.name.toLowerCase().includes(q) ||
          v.customer_name.toLowerCase().includes(q) ||
          (v.secret_name || '').toLowerCase().includes(q) ||
          v.ip_subnet.toLowerCase().includes(q) ||
          v.parent_interface.toLowerCase().includes(q)
        );
      });
  }, [vlans, search]);

  const infraVlans = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vlans
      .filter((v) => v.role !== 'customer')
      .filter((v) => {
        if (!q) return true;
        return (
          String(v.vlan_id).includes(q) ||
          v.name.toLowerCase().includes(q) ||
          v.switch_device.toLowerCase().includes(q) ||
          v.tagged_ports.toLowerCase().includes(q) ||
          v.untagged_ports.toLowerCase().includes(q) ||
          v.ip_subnet.toLowerCase().includes(q)
        );
      });
  }, [vlans, search]);

  const filteredLiveIfaces = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = liveSnap?.interfaces || [];
    if (!q) return list;
    return list.filter(
      (i) =>
        String(i.vlan_id).includes(q) ||
        i.name.toLowerCase().includes(q) ||
        i.parent_interface.toLowerCase().includes(q) ||
        i.ip_addresses.some((ip) => ip.toLowerCase().includes(q)) ||
        i.comment.toLowerCase().includes(q),
    );
  }, [liveSnap, search]);

  const filteredBridgeVlans = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = liveSnap?.bridge_vlans || [];
    if (!q) return list;
    return list.filter(
      (b) =>
        b.vlan_ids.toLowerCase().includes(q) ||
        b.bridge.toLowerCase().includes(q) ||
        b.current_tagged.toLowerCase().includes(q) ||
        b.current_untagged.toLowerCase().includes(q),
    );
  }, [liveSnap, search]);

  const filteredAllIfaces = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = liveSnap?.all_interfaces || [];
    if (!q) return list;
    return list.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        i.iface_type.toLowerCase().includes(q) ||
        i.mac_address.toLowerCase().includes(q) ||
        i.ip_addresses.some((ip) => ip.toLowerCase().includes(q)) ||
        i.comment.toLowerCase().includes(q),
    );
  }, [liveSnap, search]);

  const filteredNeighbors = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = liveSnap?.neighbors || [];
    if (!q) return list;
    return list.filter(
      (n) =>
        n.identity.toLowerCase().includes(q) ||
        n.interface_name.toLowerCase().includes(q) ||
        n.address.toLowerCase().includes(q) ||
        n.mac_address.toLowerCase().includes(q) ||
        n.board.toLowerCase().includes(q),
    );
  }, [liveSnap, search]);

  const kpis = useMemo(() => {
    const custCount = vlans.filter((v) => v.role === 'customer').length;
    const infraCount = vlans.filter((v) => v.role !== 'customer').length;
    const liveActive = (liveSnap?.interfaces || []).filter((i) => !i.disabled && i.running).length;
    const ifaceRunning = (liveSnap?.all_interfaces || []).filter((i) => !i.disabled && i.running).length;
    return {
      custCount,
      infraCount,
      liveActive,
      liveTotal: liveSnap?.interfaces.length || 0,
      ifaceRunning,
      ifaceTotal: liveSnap?.all_interfaces?.length || 0,
      neighborsCount: liveSnap?.neighbors?.length || 0,
    };
  }, [vlans, liveSnap]);

  const liveColumns: DataColumn<LiveMikrotikVlan>[] = [
    {
      key: 'aksi',
      header: 'Aksi',
      render: (r) => (
        <button
          type="button"
          title={r.disabled ? 'Enable VLAN' : 'Disable VLAN'}
          onClick={async () => {
            await api(`/api/routers/${selectedRid}/vlans/${encodeURIComponent(r.mikrotik_id)}/toggle?disabled=${!r.disabled}`, {
              method: 'POST',
            });
            await loadLive();
          }}
          className={`p-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 cursor-pointer ${
            r.disabled ? 'text-amber-400' : 'text-emerald-400'
          }`}
        >
          {r.disabled ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
        </button>
      ),
    },
    {
      key: 'vlan_id',
      header: 'VLAN ID',
      render: (r) => (
        <span className="px-2 py-0.5 rounded-xs bg-sky-950 border border-sky-800/70 font-mono font-bold text-sky-300">
          VLAN {r.vlan_id}
        </span>
      ),
    },
    {
      key: 'name',
      header: 'Interface & Parent Trunk',
      render: (r) => (
        <div>
          <div className="font-semibold text-white">{r.name}</div>
          <div className="text-[11px] text-slate-400 font-mono">
            Parent: {r.parent_interface || '—'} • MTU {r.mtu}
          </div>
          {r.comment && <div className="text-[10px] text-slate-500">{r.comment}</div>}
        </div>
      ),
    },
    {
      key: 'ip',
      header: 'IP / Gateway Subnet',
      render: (r) =>
        r.ip_addresses.length > 0 ? (
          <div className="space-y-0.5 font-mono text-[11px] text-emerald-300">
            {r.ip_addresses.map((ip) => (
              <div key={ip}>{ip}</div>
            ))}
          </div>
        ) : (
          <span className="text-slate-500">—</span>
        ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) =>
        r.disabled ? (
          <Badge tone="warning">Disabled</Badge>
        ) : r.running ? (
          <Badge tone="success">Running</Badge>
        ) : (
          <Badge tone="danger">Down</Badge>
        ),
    },
    {
      key: 'traffic',
      header: 'Akumulasi Rx / Tx',
      align: 'right',
      render: (r) => (
        <div className="text-[11px] font-mono">
          <div className="text-sky-300">Rx: {formatBytes(r.rx_byte)}</div>
          <div className="text-emerald-300">Tx: {formatBytes(r.tx_byte)}</div>
          {r.link_downs > 0 && <div className="text-amber-400">Link downs: {r.link_downs}x</div>}
        </div>
      ),
    },
  ];

  const bridgeColumns: DataColumn<LiveBridgeVlan>[] = [
    {
      key: 'vlan_ids',
      header: 'VLAN IDs',
      render: (b) => <span className="font-mono font-bold text-indigo-300">{b.vlan_ids}</span>,
    },
    {
      key: 'bridge',
      header: 'Bridge / Switch Chip',
      render: (b) => <span className="font-medium text-white">{b.bridge}</span>,
    },
    {
      key: 'tagged',
      header: 'Tagged Ports (Trunk)',
      render: (b) => (
        <span className="font-mono text-[11px] text-sky-300">{b.current_tagged || b.tagged || '—'}</span>
      ),
    },
    {
      key: 'untagged',
      header: 'Untagged Ports (Access)',
      render: (b) => (
        <span className="font-mono text-[11px] text-emerald-300">{b.current_untagged || b.untagged || '—'}</span>
      ),
    },
    {
      key: 'flags',
      header: 'Tipe',
      render: (b) => (
        <div className="flex gap-1">
          {b.dynamic && <Badge tone="info">Dynamic</Badge>}
          {b.disabled ? <Badge tone="warning">Disabled</Badge> : <Badge tone="success">Active</Badge>}
        </div>
      ),
    },
  ];

  const ifaceColumns: DataColumn<LiveMikrotikInterface>[] = [
    {
      key: 'aksi',
      header: 'Aksi',
      render: (i) => (
        <button
          type="button"
          onClick={() => {
            setEditId(null);
            setForm({
              ...emptyVlanForm,
              router_id: selectedRid ? String(selectedRid) : '',
              role: 'infrastructure',
              parent_interface: i.name,
              switch_device: liveSnap?.identity || '',
              ip_subnet: i.ip_addresses[0] || '',
            });
            setShowModal(true);
          }}
          className="px-2 py-1 rounded-xs bg-sky-600/20 border border-sky-500/40 text-sky-300 hover:border-sky-400 text-[11px] cursor-pointer"
        >
          + Catat VLAN
        </button>
      ),
    },
    {
      key: 'name',
      header: 'Interface MikroTik',
      render: (i) => (
        <div>
          <div className="font-mono font-semibold text-white">{i.name}</div>
          <div className="text-[11px] text-slate-400">
            Tipe: <span className="text-sky-300">{i.iface_type || 'ether'}</span> • MTU {i.mtu || '1500'}
            {i.mac_address ? ` • ${i.mac_address}` : ''}
          </div>
          {i.comment && <div className="text-[10px] text-slate-500">{i.comment}</div>}
        </div>
      ),
    },
    {
      key: 'ip',
      header: 'IP / Gateway',
      render: (i) =>
        i.ip_addresses.length > 0 ? (
          <div className="font-mono text-[11px] text-emerald-300 space-y-0.5">
            {i.ip_addresses.map((ip) => (
              <div key={ip}>{ip}</div>
            ))}
          </div>
        ) : (
          <span className="text-slate-500">—</span>
        ),
    },
    {
      key: 'status',
      header: 'Status Link',
      render: (i) =>
        i.disabled ? (
          <Badge tone="warning">Disabled</Badge>
        ) : i.running ? (
          <Badge tone="success">Running / Aktif</Badge>
        ) : (
          <Badge tone="danger">No Link / Down</Badge>
        ),
    },
    {
      key: 'traffic',
      header: 'Rx / Tx',
      align: 'right',
      render: (i) => (
        <div className="text-[11px] font-mono">
          <div className="text-sky-300">Rx: {formatBytes(i.rx_byte)}</div>
          <div className="text-emerald-300">Tx: {formatBytes(i.tx_byte)}</div>
        </div>
      ),
    },
  ];

  const neighborColumns: DataColumn<LiveMikrotikNeighbor>[] = [
    {
      key: 'aksi',
      header: 'Aksi',
      render: (n) => (
        <button
          type="button"
          onClick={() => {
            setEditId(null);
            setForm({
              ...emptyVlanForm,
              router_id: selectedRid ? String(selectedRid) : '',
              role: 'infrastructure',
              name: n.identity,
              switch_device: `${n.identity}${n.board ? ` (${n.board})` : ''}`,
              parent_interface: n.interface_name,
              monitor_target_ip: n.address,
              ip_subnet: n.address,
            });
            setShowModal(true);
          }}
          className="px-2 py-1 rounded-xs bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 hover:border-emerald-400 text-[11px] cursor-pointer"
        >
          + Simpan ke Registry
        </button>
      ),
    },
    {
      key: 'identity',
      header: 'Identity Router / Switch',
      render: (n) => (
        <div>
          <div className="font-semibold text-white">{n.identity}</div>
          <div className="text-[11px] text-slate-400">
            {n.platform} {n.board ? `• ${n.board}` : ''} {n.version ? `• v${n.version}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'iface',
      header: 'Port / Interface Terhubung',
      render: (n) => <span className="font-mono text-sky-300">{n.interface_name || '—'}</span>,
    },
    {
      key: 'addr',
      header: 'IP & MAC Address',
      render: (n) => (
        <div className="font-mono text-[11px]">
          <div className="text-emerald-300">{n.address || '—'}</div>
          <div className="text-slate-400">{n.mac_address || '—'}</div>
        </div>
      ),
    },
  ];

  const registryColumns = (isCustomer: boolean): DataColumn<NetworkVlanItem>[] => [
    {
      key: 'actions',
      header: 'Aksi',
      render: (v) => (
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            title="Cek Ping via MikroTik"
            disabled={pingingId === v.id}
            onClick={async () => {
              setPingingId(v.id);
              setErrMsg(null);
              try {
                const res = await api<{ ok: boolean; target_ip: string; latency_ms: number | null }>(
                  `/api/vlans/${v.id}/ping`,
                  { method: 'POST' },
                );
                setMsg(
                  res.ok
                    ? `VLAN ${v.vlan_id} (${res.target_ip}) UP • latency ${res.latency_ms} ms`
                    : `VLAN ${v.vlan_id} (${res.target_ip}) TIDAK MERESPONS (Request Timed Out)`,
                );
                await loadRegistry();
              } catch (err: unknown) {
                setErrMsg(err instanceof Error ? err.message : 'Gagal ping VLAN');
              } finally {
                setPingingId(null);
              }
            }}
            className="px-2 py-1 rounded-xs bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 hover:border-emerald-400 text-[11px] cursor-pointer disabled:opacity-50"
          >
            <Activity className={`w-3.5 h-3.5 inline mr-1 ${pingingId === v.id ? 'animate-spin' : ''}`} />
            Ping
          </button>
          <button
            type="button"
            title="Edit VLAN"
            onClick={() => {
              setEditId(v.id);
              setForm({
                router_id: v.router_id ? String(v.router_id) : '',
                vlan_id: String(v.vlan_id),
                name: v.name,
                role: v.role,
                parent_interface: v.parent_interface,
                switch_device: v.switch_device,
                tagged_ports: v.tagged_ports,
                untagged_ports: v.untagged_ports,
                ip_subnet: v.ip_subnet,
                monitor_target_ip: v.monitor_target_ip,
                ppp_secret_id: v.ppp_secret_id ? String(v.ppp_secret_id) : '',
                customer_name: v.customer_name,
                bandwidth_label: v.bandwidth_label,
                notes: v.notes,
              });
              setShowModal(true);
            }}
            className="p-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 text-sky-400 cursor-pointer"
          >
            <Edit3 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Hapus VLAN"
            onClick={async () => {
              if (!confirm(`Hapus catatan VLAN ${v.vlan_id} (${v.name})?`)) return;
              await api(`/api/vlans/${v.id}`, { method: 'DELETE' });
              await loadRegistry();
            }}
            className="p-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 text-rose-400 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ),
    },
    {
      key: 'vlan',
      header: 'VLAN ID & Nama',
      render: (v) => (
        <div>
          <div className="flex items-center gap-1.5">
            <span className="px-2 py-0.5 rounded-xs bg-sky-950 border border-sky-800/70 font-mono font-bold text-sky-300">
              {v.vlan_id}
            </span>
            <span className="font-semibold text-white">{v.name}</span>
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {v.router_name || 'Global'} {v.parent_interface ? `• ${v.parent_interface}` : ''}
          </div>
        </div>
      ),
    },
    ...(isCustomer
      ? [
          {
            key: 'customer',
            header: 'Pelanggan ISP & Bandwidth',
            render: (v: NetworkVlanItem) => (
              <div>
                <div className="font-medium text-white">{v.customer_name || v.secret_name || '—'}</div>
                <div className="text-[11px] text-slate-400">
                  {v.secret_name ? `PPP: ${v.secret_name} ` : ''}
                  {v.bandwidth_label && <span className="text-emerald-300">• {v.bandwidth_label}</span>}
                </div>
              </div>
            ),
          },
        ]
      : [
          {
            key: 'device',
            header: 'Router / Switch Lapangan',
            render: (v: NetworkVlanItem) => (
              <div>
                <div className="font-medium text-white">{v.switch_device || '—'}</div>
                <div className="text-[11px] font-mono text-slate-400">
                  {v.tagged_ports && <span>Tag: {v.tagged_ports} </span>}
                  {v.untagged_ports && <span className="text-emerald-300">Untag: {v.untagged_ports}</span>}
                </div>
              </div>
            ),
          },
        ]),
    {
      key: 'ip',
      header: 'IP Subnet / Target Monitor',
      render: (v) => (
        <div className="font-mono text-[11px]">
          <div className="text-slate-200">{v.ip_subnet || '—'}</div>
          {v.monitor_target_ip && <div className="text-sky-400">Ping: {v.monitor_target_ip}</div>}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status & Latency',
      render: (v) => (
        <div>
          {v.status === 'up' ? (
            <Badge tone="success">UP {v.last_latency_ms != null ? `(${v.last_latency_ms} ms)` : ''}</Badge>
          ) : v.status === 'down' ? (
            <Badge tone="danger">DOWN / RTO</Badge>
          ) : v.status === 'disabled' ? (
            <Badge tone="warning">Disabled</Badge>
          ) : (
            <Badge tone="neutral">Belum Dicek</Badge>
          )}
          {v.last_checked_at && (
            <div className="text-[10px] text-slate-500 mt-0.5">
              {new Date(v.last_checked_at).toLocaleString('id-ID')}
            </div>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Monitoring VLAN ISP & Switch Lapangan"
        subtitle="Pantau interface VLAN & Bridge VLAN Table MikroTik, pelanggan dedicated/metro VLAN, serta trunk router/switch di lapangan."
        actions={
          <>
            {!routerId && routers.length > 0 && (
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
              <button
                onClick={() => setTab('live')}
                className={`px-3 py-1.5 rounded-xs font-medium cursor-pointer ${
                  tab === 'live' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Live MikroTik ({kpis.liveTotal})
              </button>
              <button
                onClick={() => setTab('customers')}
                className={`px-3 py-1.5 rounded-xs font-medium cursor-pointer ${
                  tab === 'customers' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                VLAN Pelanggan ({kpis.custCount})
              </button>
              <button
                onClick={() => setTab('switches')}
                className={`px-3 py-1.5 rounded-xs font-medium cursor-pointer ${
                  tab === 'switches' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Router &amp; Switch ({kpis.infraCount})
              </button>
            </div>
            <button
              onClick={() => {
                setEditId(null);
                setForm({
                  ...emptyVlanForm,
                  router_id: selectedRid ? String(selectedRid) : '',
                  role: tab === 'switches' ? 'infrastructure' : 'customer',
                });
                setShowModal(true);
              }}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Tambah Data VLAN
            </button>
          </>
        }
      />

      {errMsg && <AlertBanner variant="error" message={errMsg} onDismiss={() => setErrMsg(null)} />}
      {msg && <AlertBanner variant="info" message={msg} onDismiss={() => setMsg(null)} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          label={liveSnap?.router_online ? `MikroTik Online (${liveSnap.identity})` : 'MikroTik & Interface Aktif'}
          value={`${kpis.ifaceRunning} / ${kpis.ifaceTotal} iface`}
          tone={liveSnap?.router_online ? 'emerald' : 'default'}
        />
        <StatCard
          label="Interface VLAN Live"
          value={`${kpis.liveActive} / ${kpis.liveTotal}`}
          tone="sky"
        />
        <StatCard
          label="Switch/Router Terdeteksi (MNDP)"
          value={kpis.neighborsCount}
          tone="amber"
        />
        <StatCard
          label="Registry VLAN (Cust / Switch)"
          value={`${kpis.custCount} / ${kpis.infraCount}`}
          tone="sky"
        />
      </div>

      {/* Filter & Actions Bar */}
      <div className="bg-slate-900 border border-slate-800 rounded-xs p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari VLAN ID, nama, IP, interface, switch, atau pelanggan..."
            className="w-full pl-8 pr-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
          />
        </div>
        {selectedRid > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={liveLoading}
              onClick={() => loadLive()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${liveLoading ? 'animate-spin' : ''}`} /> Refresh Live MikroTik
            </button>
            <button
              type="button"
              onClick={async () => {
                setErrMsg(null);
                try {
                  const res = await api<{ imported_count: number; bridge_vlans_seen: number }>(
                    `/api/routers/${selectedRid}/vlans/import`,
                    { method: 'POST' },
                  );
                  setMsg(
                    `Import selesai: ${res.imported_count} VLAN baru ditambahkan ke registry (terdeteksi ${res.bridge_vlans_seen} entri Bridge VLAN).`,
                  );
                  await loadRegistry();
                } catch (err: unknown) {
                  setErrMsg(err instanceof Error ? err.message : 'Gagal import VLAN');
                }
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xs bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 hover:border-emerald-400 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Import VLAN dari MikroTik
            </button>
          </div>
        )}
      </div>

      {tab === 'live' && (
        <div className="space-y-5">
          {liveError && <AlertBanner variant="error" message={liveError} />}
          {liveSnap?.router_online && (
            <div className="p-3 rounded-xs bg-emerald-950/40 border border-emerald-800/70 text-xs flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-emerald-200">
                <Badge tone="success">MikroTik Aktif</Badge>
                <span className="font-semibold text-white">{liveSnap.identity}</span>
                {liveSnap.board_name && <span className="text-slate-300">• {liveSnap.board_name}</span>}
                {liveSnap.version && <span className="text-slate-300">• RouterOS {liveSnap.version}</span>}
                {liveSnap.uptime && <span className="text-slate-400">• Uptime {liveSnap.uptime}</span>}
              </div>
              <span className="text-slate-300">
                {kpis.ifaceRunning}/{kpis.ifaceTotal} interface aktif • {kpis.neighborsCount} perangkat neighbor terdeteksi
              </span>
            </div>
          )}

          <div className="space-y-2">
            <h2 className="font-semibold text-sm flex items-center gap-2 text-slate-200">
              <Activity className="w-4 h-4 text-emerald-400" />
              Semua Interface Aktif di MikroTik ({liveSnap?.identity || liveSnap?.router_name || '—'})
            </h2>
            <DataTable
              columns={ifaceColumns}
              data={filteredAllIfaces}
              rowKey={(i) => i.name}
              defaultPageSize={10}
              emptyMessage={
                liveLoading
                  ? 'Membaca daftar interface dari MikroTik...'
                  : 'Tidak ada data interface terbaca.'
              }
            />
          </div>

          <div className="space-y-2">
            <h2 className="font-semibold text-sm flex items-center gap-2 text-slate-200">
              <Server className="w-4 h-4 text-amber-400" />
              Router &amp; Switch Lapangan Terdeteksi Otomatis (/ip/neighbor) ({filteredNeighbors.length})
            </h2>
            <DataTable
              columns={neighborColumns}
              data={filteredNeighbors}
              rowKey={(n) => `${n.interface_name}-${n.mac_address}-${n.identity}`}
              defaultPageSize={10}
              emptyMessage="Belum ada perangkat MikroTik/Switch neighbor terdeteksi di MNDP/LLDP router ini."
            />
          </div>

          <div className="space-y-2">
            <h2 className="font-semibold text-sm flex items-center gap-2 text-slate-200">
              <Network className="w-4 h-4 text-sky-400" />
              Interface VLAN (/interface/vlan) ({filteredLiveIfaces.length})
            </h2>
            <DataTable
              columns={liveColumns}
              data={filteredLiveIfaces}
              rowKey={(r) => r.mikrotik_id || `${r.vlan_id}-${r.name}`}
              defaultPageSize={10}
              emptyMessage={
                liveLoading
                  ? 'Membaca /interface/vlan dari MikroTik...'
                  : 'Router aktif, namun belum ada /interface/vlan yang dikonfigurasi di router ini.'
              }
            />
          </div>

          <div className="space-y-2">
            <h2 className="font-semibold text-sm flex items-center gap-2 text-slate-200">
              <Server className="w-4 h-4 text-indigo-400" />
              Bridge &amp; Switch Chip VLAN Table ({filteredBridgeVlans.length})
            </h2>
            <DataTable
              columns={bridgeColumns}
              data={filteredBridgeVlans}
              rowKey={(b) => b.mikrotik_id || `${b.bridge}-${b.vlan_ids}`}
              defaultPageSize={10}
              emptyMessage="Tidak ada entri /interface/bridge/vlan maupun /interface/ethernet/switch/vlan pada router ini."
            />
          </div>
        </div>
      )}

      {tab === 'customers' && (
        <div className="space-y-2">
          <h2 className="font-semibold text-sm flex items-center gap-2 text-slate-200">
            <Users className="w-4 h-4 text-sky-400" />
            Daftar Pelanggan Terhubung via VLAN ({customerVlans.length})
          </h2>
          <DataTable
            columns={registryColumns(true)}
            data={customerVlans}
            rowKey={(v) => v.id}
            defaultPageSize={10}
            emptyMessage="Belum ada VLAN pelanggan ISP tercatat. Klik Tambah Data VLAN atau Import VLAN dari MikroTik."
          />
        </div>
      )}

      {tab === 'switches' && (
        <div className="space-y-2">
          <h2 className="font-semibold text-sm flex items-center gap-2 text-slate-200">
            <Server className="w-4 h-4 text-amber-400" />
            Daftar VLAN Router, Switch Lapangan &amp; Management ({infraVlans.length})
          </h2>
          <DataTable
            columns={registryColumns(false)}
            data={infraVlans}
            rowKey={(v) => v.id}
            defaultPageSize={10}
            emptyMessage="Belum ada data VLAN router/switch lapangan. Klik Tambah Data VLAN untuk mendata trunk switch & subnet monitoring."
          />
        </div>
      )}

      {/* MODAL TAMBAH / EDIT VLAN */}
      <Modal
        open={showModal}
        onClose={() => setShowModal(false)}
        title={editId ? 'Edit Data VLAN' : 'Tambah Data VLAN ISP'}
        subtitle="Catat VLAN pelanggan dedicated/metro maupun trunk router/switch di lapangan untuk monitoring."
        maxWidthClass="max-w-2xl"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setErrMsg(null);
            try {
              const payload = {
                router_id: form.router_id ? Number(form.router_id) : null,
                vlan_id: Number(form.vlan_id),
                name: form.name,
                role: form.role,
                parent_interface: form.parent_interface,
                switch_device: form.switch_device,
                tagged_ports: form.tagged_ports,
                untagged_ports: form.untagged_ports,
                ip_subnet: form.ip_subnet,
                monitor_target_ip: form.monitor_target_ip,
                ppp_secret_id: form.ppp_secret_id ? Number(form.ppp_secret_id) : null,
                customer_name: form.customer_name,
                bandwidth_label: form.bandwidth_label,
                notes: form.notes,
              };
              if (editId) {
                await api(`/api/vlans/${editId}`, { method: 'PUT', body: JSON.stringify(payload) });
              } else {
                await api('/api/vlans', { method: 'POST', body: JSON.stringify(payload) });
              }
              setShowModal(false);
              await loadRegistry();
            } catch (err: unknown) {
              setErrMsg(err instanceof Error ? err.message : 'Gagal menyimpan VLAN');
            }
          }}
          className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm"
        >
          <div>
            <label className="block text-xs text-slate-400 mb-1">Peran / Kategori VLAN *</label>
            <select
              value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value as VlanRole })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            >
              <option value="customer">Pelanggan ISP (Dedicated / Metro / VLAN Client)</option>
              <option value="infrastructure">Infrastruktur (Router / Switch Lapangan / Trunk)</option>
              <option value="management">Management (OLT / Switch / NOC)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Router MikroTik POP</label>
            <select
              value={form.router_id}
              onChange={(e) => setForm({ ...form, router_id: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            >
              <option value="">-- Global / Tidak terikat router tertentu --</option>
              {routers.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.hotspot_name} ({r.session_name})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">VLAN ID (1 - 4094) *</label>
            <input
              type="number"
              min={1}
              max={4094}
              required
              placeholder="mis. 102"
              value={form.vlan_id}
              onChange={(e) => setForm({ ...form, vlan_id: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Nama VLAN / Interface *</label>
            <input
              required
              placeholder="mis. vlan102-pt-maju atau vlan200-sw-timur"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>

          {form.role === 'customer' ? (
            <>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Nama Pelanggan / Perusahaan</label>
                <input
                  placeholder="mis. PT Nusantara / Kantor Camat"
                  value={form.customer_name}
                  onChange={(e) => setForm({ ...form, customer_name: e.target.value })}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Link PPPoE Secret (Opsional)</label>
                <select
                  value={form.ppp_secret_id}
                  onChange={(e) => setForm({ ...form, ppp_secret_id: e.target.value })}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                >
                  <option value="">-- Non-PPPoE / Dedicated Static --</option>
                  {secrets.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.nama_pengguna ? `${s.nama_pengguna} (${s.name})` : s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Kapasitas / Paket Bandwidth</label>
                <input
                  placeholder="mis. 100 Mbps Dedicated 1:1"
                  value={form.bandwidth_label}
                  onChange={(e) => setForm({ ...form, bandwidth_label: e.target.value })}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                />
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Nama Perangkat Switch / Router Lapangan</label>
                <input
                  placeholder="mis. CRS326 Switch POP Barat"
                  value={form.switch_device}
                  onChange={(e) => setForm({ ...form, switch_device: e.target.value })}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Tagged Ports (Trunk)</label>
                <input
                  placeholder="mis. sfp-sfpplus1,ether1"
                  value={form.tagged_ports}
                  onChange={(e) => setForm({ ...form, tagged_ports: e.target.value })}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Untagged Ports (Access)</label>
                <input
                  placeholder="mis. ether3,ether4"
                  value={form.untagged_ports}
                  onChange={(e) => setForm({ ...form, untagged_ports: e.target.value })}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono"
                />
              </div>
            </>
          )}

          <div>
            <label className="block text-xs text-slate-400 mb-1">Parent Interface Trunk</label>
            <input
              placeholder="mis. sfp-sfpplus1 / bridge-core"
              value={form.parent_interface}
              onChange={(e) => setForm({ ...form, parent_interface: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">IP Subnet / Gateway VLAN</label>
            <input
              placeholder="mis. 10.102.0.1/30"
              value={form.ip_subnet}
              onChange={(e) => setForm({ ...form, ip_subnet: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Target IP Monitor (untuk Cek Ping)</label>
            <input
              placeholder="mis. 10.102.0.2 (IP router pelanggan / switch)"
              value={form.monitor_target_ip}
              onChange={(e) => setForm({ ...form, monitor_target_ip: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs text-slate-400 mb-1">Catatan</label>
            <input
              placeholder="Lokasi ODP, port switch, atau keterangan tambahan"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>

          <div className="sm:col-span-2 flex justify-end gap-2 pt-3 border-t border-slate-800">
            <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 rounded-xs bg-slate-800 cursor-pointer">
              Batal
            </button>
            <button type="submit" className="px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 font-semibold cursor-pointer">
              Simpan Data VLAN
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
