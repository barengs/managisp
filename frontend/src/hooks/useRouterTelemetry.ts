import { useEffect, useRef, useState } from 'react';
import { getToken } from '../lib/api';

export interface TrafficPoint {
  time: string;
  tx: number;
  rx: number;
}

export interface SystemResourceState {
  date: string;
  time: string;
  timezone: string;
  uptime: string;
  board_name: string;
  model: string;
  version: string;
  cpu_load: string;
  free_memory: string;
  free_hdd: string;
  temperature_c?: number | null;
  voltage_v?: number | null;
}

export interface HotspotStatsState {
  active_count: string;
  total_users: string;
}

export interface PppStatsState {
  active_count: string;
  total_secrets: string;
}

export interface LogEntryState {
  time: string;
  user_ip: string;
  message: string;
}

export function useRouterTelemetry(routerId: number | null) {
  const [connected, setConnected] = useState(false);
  const [iface, setIface] = useState<string>('');
  const [traffic, setTraffic] = useState<TrafficPoint[]>([]);
  const [resource, setResource] = useState<SystemResourceState | null>(null);
  const [stats, setStats] = useState<HotspotStatsState>({ active_count: '0', total_users: '0' });
  const [pppStats, setPppStats] = useState<PppStatsState>({ active_count: '0', total_secrets: '0' });
  const [logs, setLogs] = useState<LogEntryState[]>([]);
  const [error, setError] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    if (!routerId) return;
    const token = getToken();
    if (!token) return;

    let unmounted = false;
    let retryMs = 1000;
    let timer: number | undefined;

    const connect = () => {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws/monitor/${routerId}?token=${encodeURIComponent(token)}`;
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        if (unmounted) return;
        setConnected(true);
        setError(null);
        retryMs = 1000;
      };

      ws.onmessage = (ev) => {
        if (unmounted) return;
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === 'Traffic') {
            setIface(msg.data.iface);
            const label = new Date(msg.data.timestamp_ms).toLocaleTimeString('id-ID', {
              hour12: false,
            });
            setTraffic((prev) => [
              ...prev.slice(-24),
              { time: label, tx: msg.data.tx_bps, rx: msg.data.rx_bps },
            ]);
          } else if (msg.type === 'SystemResource') {
            setResource(msg.data);
          } else if (msg.type === 'HotspotStats') {
            setStats(msg.data);
          } else if (msg.type === 'PppStats') {
            setPppStats(msg.data);
          } else if (msg.type === 'HotspotLogs') {
            setLogs(msg.data.entries || []);
          } else if (msg.type === 'Error') {
            setError(msg.data.message);
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = () => {
        if (unmounted) return;
        setConnected(false);
        timer = window.setTimeout(connect, retryMs);
        retryMs = Math.min(retryMs * 2, 15000);
      };
    };

    connect();
    return () => {
      unmounted = true;
      if (timer) clearTimeout(timer);
      wsRef.current?.close();
    };
  }, [routerId]);

  const switchInterface = (newIface: string) => {
    setTraffic([]);
    setIface(newIface);
    wsRef.current?.send(JSON.stringify({ action: 'switch_iface', iface: newIface }));
  };

  return { connected, iface, traffic, resource, stats, pppStats, logs, error, switchInterface };
}
