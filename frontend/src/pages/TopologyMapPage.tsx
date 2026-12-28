import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Cable,
  GitBranch,
  MapPin,
  Network,
  RefreshCw,
  Server,
  Users,
} from 'lucide-react';
import {
  api,
  TopologyCustomerNode,
  TopologyOltNode,
  TopologyResponse,
  TopologyRouterNode,
} from '../lib/api';
import { AlertBanner, Badge, PageHeader, StatCard } from '../components';

type MapTab = 'geo' | 'hierarchy';
type MapFilter = 'all' | 'issues' | 'infra' | 'customers';

const DEFAULT_CENTER: [number, number] = [-7.055, 113.405];

function customerDotColor(color: string): string {
  switch (color) {
    case 'critical':
      return '#f43f5e'; // LOS -> red
    case 'optical_critical':
      return '#f97316'; // <= -27 dBm -> orange
    case 'optical_warning':
      return '#facc15'; // -25..-27 dBm -> yellow
    case 'dying_gasp':
    case 'offline':
      return '#94a3b8'; // gray
    case 'isolated':
      return '#a855f7'; // purple
    default:
      return '#22c55e'; // healthy green
  }
}

function customerHealthLabel(color: string): string {
  switch (color) {
    case 'critical':
      return 'LOS (Putus FO)';
    case 'optical_critical':
      return 'Redaman Kritis (≤ -27 dBm)';
    case 'optical_warning':
      return 'Redaman Warning (-25..-27 dBm)';
    case 'dying_gasp':
      return 'Dying Gasp (Listrik Mati)';
    case 'offline':
      return 'Offline';
    case 'isolated':
      return 'Terisolir / Disabled';
    default:
      return 'Online / Normal';
  }
}

export const TopologyMapPage: React.FC = () => {
  const [data, setData] = useState<TopologyResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [tab, setTab] = useState<MapTab>('geo');
  const [filter, setFilter] = useState<MapFilter>('all');

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  const loadTopology = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api<TopologyResponse>('/api/noc/topology');
      setData(res);
      setErrMsg(null);
    } catch (err: unknown) {
      setErrMsg(err instanceof Error ? err.message : 'Gagal memuat data topologi jaringan');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTopology();
  }, [loadTopology]);

  // Initialize Leaflet map when geo tab is active
  useEffect(() => {
    if (tab !== 'geo' || !mapContainerRef.current) return;
    if (mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: DEFAULT_CENTER,
      zoom: 13,
      zoomControl: true,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, [tab]);

  // Render markers & edges on Leaflet map
  useEffect(() => {
    if (tab !== 'geo' || !data || !mapRef.current || !layerGroupRef.current) return;
    const map = mapRef.current;
    const layer = layerGroupRef.current;
    layer.clearLayers();

    const routerById = new Map<number, TopologyRouterNode>(data.routers.map((r) => [r.id, r]));
    const oltById = new Map<number, TopologyOltNode>(data.olts.map((o) => [o.id, o]));
    const bounds: [number, number][] = [];

    const showInfra = filter === 'all' || filter === 'infra' || filter === 'issues';
    const showCustomers = filter === 'all' || filter === 'customers' || filter === 'issues';

    // 1. Router-to-router & Router-to-OLT polylines
    if (showInfra) {
      for (const r of data.routers) {
        if (r.lat != null && r.lng != null && r.parent_router_id) {
          const parent = routerById.get(r.parent_router_id);
          if (parent && parent.lat != null && parent.lng != null) {
            L.polyline(
              [
                [parent.lat, parent.lng],
                [r.lat, r.lng],
              ],
              {
                color: r.health_status === 'down' ? '#f43f5e' : '#38bdf8',
                weight: 3,
                opacity: 0.8,
              },
            ).addTo(layer);
          }
        }
      }
      for (const o of data.olts) {
        if (o.lat != null && o.lng != null && o.router_id) {
          const parent = routerById.get(o.router_id);
          if (parent && parent.lat != null && parent.lng != null) {
            L.polyline(
              [
                [parent.lat, parent.lng],
                [o.lat, o.lng],
              ],
              {
                color: o.last_status === 'error' ? '#f59e0b' : '#a78bfa',
                weight: 2,
                dashArray: '5 5',
                opacity: 0.75,
              },
            ).addTo(layer);
          }
        }
      }
    }

    // 2. Customer links & markers
    if (showCustomers) {
      for (const c of data.customers) {
        if (c.lat == null || c.lng == null) continue;
        const isIssue = c.health_color !== 'healthy';
        if (filter === 'issues' && !isIssue) continue;

        const color = customerDotColor(c.health_color);
        bounds.push([c.lat, c.lng]);

        // Draw link to OLT (or Router if unlinked)
        const olt = c.olt_id ? oltById.get(c.olt_id) : undefined;
        const rtr = routerById.get(c.router_id);
        if (olt && olt.lat != null && olt.lng != null) {
          L.polyline(
            [
              [olt.lat, olt.lng],
              [c.lat, c.lng],
            ],
            { color, weight: 1.2, opacity: 0.45 },
          ).addTo(layer);
        } else if (rtr && rtr.lat != null && rtr.lng != null) {
          L.polyline(
            [
              [rtr.lat, rtr.lng],
              [c.lat, c.lng],
            ],
            { color, weight: 1, opacity: 0.3, dashArray: '3 4' },
          ).addTo(layer);
        }

        const marker = L.circleMarker([c.lat, c.lng], {
          radius: isIssue ? 7 : 5.5,
          color: '#0f172a',
          weight: 1.5,
          fillColor: color,
          fillOpacity: 0.92,
        }).addTo(layer);

        marker.bindPopup(`
          <div style="font-size:12px;line-height:1.4;min-width:180px">
            <div style="font-weight:700">${c.nama_pengguna || c.secret_name}</div>
            <div style="color:#64748b;font-family:monospace;font-size:11px">${c.secret_name} • ${c.profile}</div>
            <div style="margin-top:4px"><strong>Status:</strong> ${customerHealthLabel(c.health_color)}</div>
            ${c.olt_name ? `<div><strong>OLT:</strong> ${c.olt_name} (${c.pon_port || '-'})</div>` : ''}
            ${c.rx_power_dbm != null ? `<div><strong>RX Power:</strong> ${c.rx_power_dbm.toFixed(2)} dBm</div>` : ''}
            ${c.alamat ? `<div style="margin-top:3px;color:#475569">${c.alamat}</div>` : ''}
          </div>
        `);
      }
    }

    // 3. OLT markers
    if (showInfra) {
      for (const o of data.olts) {
        if (o.lat == null || o.lng == null) continue;
        const hasIssue = o.last_status === 'error' || o.onu_los_count > 0;
        if (filter === 'issues' && !hasIssue) continue;

        bounds.push([o.lat, o.lng]);
        const fillColor = o.last_status === 'error' ? '#f43f5e' : o.onu_los_count > 0 ? '#f59e0b' : '#8b5cf6';
        const marker = L.circleMarker([o.lat, o.lng], {
          radius: 9,
          color: '#ffffff',
          weight: 2,
          fillColor,
          fillOpacity: 0.95,
        }).addTo(layer);
        marker.bindPopup(`
          <div style="font-size:12px;line-height:1.4;min-width:180px">
            <div style="font-weight:700">OLT: ${o.name}</div>
            <div style="color:#64748b;font-family:monospace;font-size:11px">${o.vendor.toUpperCase()} (${o.pon_mode}) • ${o.host}</div>
            <div style="margin-top:4px"><strong>ONU:</strong> ${o.onu_online_count} online / ${o.onu_offline_count} offline (${o.onu_los_count} LOS)</div>
          </div>
        `);
      }

      // 4. Router markers
      for (const r of data.routers) {
        if (r.lat == null || r.lng == null) continue;
        const hasIssue = r.health_status === 'down' || r.health_status === 'degraded';
        if (filter === 'issues' && !hasIssue) continue;

        bounds.push([r.lat, r.lng]);
        const fillColor =
          r.health_status === 'down'
            ? '#f43f5e'
            : r.health_status === 'degraded'
              ? '#f59e0b'
              : '#0ea5e9';
        const marker = L.circleMarker([r.lat, r.lng], {
          radius: 10,
          color: '#ffffff',
          weight: 2.5,
          fillColor,
          fillOpacity: 0.95,
        }).addTo(layer);
        marker.bindPopup(`
          <div style="font-size:12px;line-height:1.4;min-width:190px">
            <div style="font-weight:700">MikroTik: ${r.name}</div>
            <div style="color:#64748b;font-family:monospace;font-size:11px">${r.device_role.toUpperCase()} • ${r.host}</div>
            <div style="margin-top:4px"><strong>Status:</strong> ${r.health_status.toUpperCase()} ${r.last_latency_ms != null ? `(${r.last_latency_ms} ms)` : ''}</div>
            <div><strong>CPU:</strong> ${r.last_cpu_load ?? '—'}% • <strong>Temp:</strong> ${r.last_temperature_c != null ? `${r.last_temperature_c}°C` : '—'}</div>
            ${r.location_name ? `<div>${r.location_name}</div>` : ''}
          </div>
        `);
      }
    }

    if (bounds.length > 0) {
      map.fitBounds(L.latLngBounds(bounds).pad(0.15), { maxZoom: 16 });
    }
  }, [tab, data, filter]);

  const geoStats = useMemo(() => {
    const routersWithGeo = (data?.routers || []).filter((r) => r.lat != null && r.lng != null).length;
    const oltsWithGeo = (data?.olts || []).filter((o) => o.lat != null && o.lng != null).length;
    const custWithGeo = (data?.customers || []).filter((c) => c.lat != null && c.lng != null).length;
    const custIssues = (data?.customers || []).filter((c) => c.health_color !== 'healthy').length;
    return { routersWithGeo, oltsWithGeo, custWithGeo, custIssues };
  }, [data]);

  const hierarchyRoots = useMemo(() => {
    const list = data?.routers || [];
    const idSet = new Set(list.map((r) => r.id));
    return list.filter((r) => !r.parent_router_id || !idSet.has(r.parent_router_id));
  }, [data]);

  const renderRouterBranch = (r: TopologyRouterNode, depth = 0): React.ReactNode => {
    const childRouters = (data?.routers || []).filter((c) => c.parent_router_id === r.id);
    const attachedVlans = (data?.vlans || []).filter((v) => v.router_id === r.id);
    const attachedOlts = (data?.olts || []).filter((o) => o.router_id === r.id);
    const attachedCusts: TopologyCustomerNode[] = (data?.customers || []).filter(
      (c) => c.router_id === r.id,
    );
    const issueCusts = attachedCusts.filter((c) => c.health_color !== 'healthy').length;

    return (
      <div key={r.id} style={{ marginLeft: `${depth * 24}px` }} className="space-y-2">
        <div className="bg-slate-900 border border-slate-800 rounded-xs p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Server className="w-4 h-4 text-sky-400" />
              <Link
                to={`/r/${r.id}/dashboard`}
                className="font-semibold text-white hover:text-sky-400"
              >
                {r.name}
              </Link>
              <Badge tone="info">{r.device_role.toUpperCase()}</Badge>
              <Badge
                tone={
                  r.health_status === 'online'
                    ? 'success'
                    : r.health_status === 'degraded'
                      ? 'warning'
                      : r.health_status === 'down'
                        ? 'danger'
                        : 'neutral'
                }
              >
                {r.health_status.toUpperCase()}
              </Badge>
              <span className="text-[11px] font-mono text-slate-400">{r.host}</span>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
              <span>Latency: {r.last_latency_ms != null ? `${r.last_latency_ms} ms` : '—'}</span>
              <span>CPU: {r.last_cpu_load != null ? `${r.last_cpu_load}%` : '—'}</span>
              <span>
                Pelanggan: <strong className="text-slate-200">{attachedCusts.length}</strong>
                {issueCusts > 0 && <span className="text-rose-400 ml-1">({issueCusts} gangguan)</span>}
              </span>
            </div>
          </div>

          {/* Attached VLANs & OLTs */}
          {(attachedVlans.length > 0 || attachedOlts.length > 0) && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pl-4 border-l-2 border-slate-800">
              {attachedVlans.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] uppercase font-semibold text-slate-400 flex items-center gap-1">
                    <Network className="w-3.5 h-3.5 text-sky-400" /> VLAN ({attachedVlans.length})
                  </div>
                  <div className="space-y-1">
                    {attachedVlans.map((v) => (
                      <div
                        key={v.id}
                        className="px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-800 flex items-center justify-between text-xs"
                      >
                        <span className="truncate">
                          <span className="font-mono text-sky-300 mr-1.5">#{v.vlan_id}</span>
                          {v.name}
                          {v.monitor_target_ip && (
                            <span className="text-[10px] text-slate-500 font-mono ml-1.5">
                              ({v.monitor_target_ip})
                            </span>
                          )}
                        </span>
                        <Badge
                          tone={v.status === 'up' ? 'success' : v.status === 'down' ? 'danger' : 'neutral'}
                        >
                          {v.status.toUpperCase()}
                          {v.last_latency_ms != null ? ` ${v.last_latency_ms}ms` : ''}
                        </Badge>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {attachedOlts.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] uppercase font-semibold text-slate-400 flex items-center gap-1">
                    <Cable className="w-3.5 h-3.5 text-purple-400" /> OLT ({attachedOlts.length})
                  </div>
                  <div className="space-y-1">
                    {attachedOlts.map((o) => (
                      <div
                        key={o.id}
                        className="px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-800 flex items-center justify-between text-xs"
                      >
                        <div className="truncate">
                          <span className="font-semibold text-white">{o.name}</span>
                          <span className="text-[10px] text-slate-400 ml-1.5 uppercase">
                            {o.vendor} • {o.pon_mode}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[11px] text-emerald-300">
                            {o.onu_online_count} ON
                          </span>
                          {o.onu_los_count > 0 && <Badge tone="danger">{o.onu_los_count} LOS</Badge>}
                          <Badge tone={o.last_status === 'online' ? 'success' : 'warning'}>
                            {o.last_status.toUpperCase()}
                          </Badge>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {childRouters.map((child) => renderRouterBranch(child, depth + 1))}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Peta Gangguan & Topologi Jaringan"
        subtitle="Korelasi visual end-to-end antara Router MikroTik, VLAN, OLT, dan status redaman/LOS pelanggan."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex bg-slate-900 p-1 rounded-xs border border-slate-800 text-xs">
              <button
                type="button"
                onClick={() => setTab('geo')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xs cursor-pointer ${
                  tab === 'geo' ? 'bg-sky-600 text-white font-semibold' : 'text-slate-400 hover:text-white'
                }`}
              >
                <MapPin className="w-3.5 h-3.5" /> Peta Gangguan
              </button>
              <button
                type="button"
                onClick={() => setTab('hierarchy')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xs cursor-pointer ${
                  tab === 'hierarchy' ? 'bg-sky-600 text-white font-semibold' : 'text-slate-400 hover:text-white'
                }`}
              >
                <GitBranch className="w-3.5 h-3.5" /> Topologi Hierarki
              </button>
            </div>
            <button
              type="button"
              onClick={loadTopology}
              disabled={loading}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 text-xs font-medium cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>
        }
      />

      {errMsg && <AlertBanner variant="error" message={errMsg} onDismiss={() => setErrMsg(null)} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          label="Router di Peta"
          value={`${geoStats.routersWithGeo} / ${data?.routers.length ?? 0}`}
          tone="sky"
        />
        <StatCard
          label="OLT di Peta"
          value={`${geoStats.oltsWithGeo} / ${data?.olts.length ?? 0}`}
          tone="sky"
        />
        <StatCard
          label="Pelanggan di Peta"
          value={`${geoStats.custWithGeo} / ${data?.customers.length ?? 0}`}
          tone="emerald"
        />
        <StatCard
          label="Pelanggan Terindikasi Gangguan"
          value={geoStats.custIssues}
          tone={geoStats.custIssues > 0 ? 'rose' : 'emerald'}
        />
      </div>

      {tab === 'geo' && (
        <div className="space-y-3">
          {geoStats.routersWithGeo + geoStats.oltsWithGeo + geoStats.custWithGeo === 0 && !loading && (
            <AlertBanner
              variant="info"
              message="Belum ada titik koordinat (Lat/Lng) tersimpan pada Router, OLT, atau Pelanggan PPPoE. Atur lokasi melalui form Edit Router, Edit OLT, atau Edit PPPoE Secret untuk menampilkan pin di peta."
            />
          )}

          <div className="bg-slate-900 border border-slate-800 rounded-xs p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['all', 'Semua Node'],
                  ['issues', 'Gangguan Saja'],
                  ['infra', 'Router & OLT'],
                  ['customers', 'Pelanggan'],
                ] as [MapFilter, string][]
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setFilter(k)}
                  className={`px-2.5 py-1 rounded-xs cursor-pointer ${
                    filter === k
                      ? 'bg-indigo-600 text-white font-semibold'
                      : 'bg-slate-950 border border-slate-800 text-slate-300 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-300">
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-sky-500 inline-block" /> MikroTik
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-violet-500 inline-block" /> OLT
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" /> Normal
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-yellow-400 inline-block" /> Warning (-25..-27)
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-orange-500 inline-block" /> Kritis (≤ -27)
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block" /> LOS / Down
              </span>
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xs overflow-hidden">
            <div ref={mapContainerRef} className="w-full h-[540px] z-0" />
          </div>
        </div>
      )}

      {tab === 'hierarchy' && (
        <div className="space-y-4">
          {hierarchyRoots.length === 0 ? (
            <div className="p-8 text-center bg-slate-900 border border-slate-800 rounded-xs text-xs text-slate-500">
              <Users className="w-6 h-6 mx-auto mb-2 opacity-40" />
              Belum ada perangkat router untuk ditampilkan pada diagram hierarki.
            </div>
          ) : (
            hierarchyRoots.map((root) => renderRouterBranch(root, 0))
          )}
        </div>
      )}
    </div>
  );
};
