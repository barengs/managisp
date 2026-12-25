import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, RefreshCw, WifiOff, X } from 'lucide-react';
import { api } from '../lib/api';

interface RebootReconnectModalProps {
  open: boolean;
  routerId: number | null;
  routerName: string;
  onClose: () => void;
  onReconnected?: (routerId: number, latencyMs?: number) => void;
}

type Phase = 'waiting_down' | 'polling' | 'online' | 'timeout';

const INITIAL_DELAY_SEC = 5;
const POLL_INTERVAL_MS = 3000;
const MAX_WAIT_SEC = 180;

export const RebootReconnectModal: React.FC<RebootReconnectModalProps> = ({
  open,
  routerId,
  routerName,
  onClose,
  onReconnected,
}) => {
  const [phase, setPhase] = useState<Phase>('waiting_down');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [attempts, setAttempts] = useState(0);
  const [latencyMs, setLatencyMs] = useState<number | undefined>(undefined);
  const [lastError, setLastError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);
  const onReconnectedRef = useRef(onReconnected);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onReconnectedRef.current = onReconnected;
  }, [onReconnected]);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open || !routerId) return;

    let cancelled = false;
    let pollTimer: number | undefined;
    let autoCloseTimer: number | undefined;
    let startTime = Date.now();

    setPhase('waiting_down');
    setElapsedSec(0);
    setAttempts(0);
    setLatencyMs(undefined);
    setLastError(null);

    const tickTimer = window.setInterval(() => {
      if (cancelled) return;
      const secs = Math.floor((Date.now() - startTime) / 1000);
      setElapsedSec(secs);
    }, 1000);

    const scheduleNext = () => {
      if (cancelled) return;
      pollTimer = window.setTimeout(doPing, POLL_INTERVAL_MS);
    };

    const doPing = async () => {
      if (cancelled) return;
      const secs = Math.floor((Date.now() - startTime) / 1000);
      if (secs >= MAX_WAIT_SEC) {
        setPhase('timeout');
        return;
      }

      setPhase('polling');
      setAttempts((n) => n + 1);
      try {
        const res = await api<{ ok: boolean; latency_ms?: number; error?: string }>(
          `/api/routers/${routerId}/ping`,
          { method: 'POST' },
        );
        if (cancelled) return;
        if (res.ok) {
          setLatencyMs(res.latency_ms);
          setPhase('online');
          setLastError(null);
          onReconnectedRef.current?.(routerId, res.latency_ms);
          autoCloseTimer = window.setTimeout(() => {
            if (!cancelled) onCloseRef.current();
          }, 2200);
          return;
        }
        setLastError(res.error || 'Router belum merespons');
      } catch (err: unknown) {
        if (cancelled) return;
        setLastError(err instanceof Error ? err.message : 'Koneksi ke router belum tersedia');
      }
      scheduleNext();
    };

    pollTimer = window.setTimeout(doPing, INITIAL_DELAY_SEC * 1000);

    return () => {
      cancelled = true;
      window.clearInterval(tickTimer);
      if (pollTimer) window.clearTimeout(pollTimer);
      if (autoCloseTimer) window.clearTimeout(autoCloseTimer);
    };
  }, [open, routerId, retryToken]);

  if (!open || !routerId) return null;

  const mm = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
  const ss = String(elapsedSec % 60).padStart(2, '0');
  const progressPct = phase === 'online' ? 100 : Math.min(95, Math.round((elapsedSec / 60) * 100));

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-xs p-6 space-y-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-white">
              {phase === 'online'
                ? 'MikroTik Tersambung Kembali'
                : phase === 'timeout'
                ? 'Router Belum Merespons'
                : 'Menunggu MikroTik Reboot...'}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {routerName} (ID #{routerId})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog"
            className="p-1 rounded-xs text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-4 p-4 rounded-xs bg-slate-950 border border-slate-800">
          <div className="shrink-0">
            {phase === 'online' ? (
              <CheckCircle2 className="w-10 h-10 text-emerald-400" />
            ) : phase === 'timeout' ? (
              <WifiOff className="w-10 h-10 text-rose-400" />
            ) : (
              <Loader2 className="w-10 h-10 text-amber-400 animate-spin" />
            )}
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="text-sm font-medium text-slate-100">
              {phase === 'waiting_down' && 'Mode idle — menunggu router restart...'}
              {phase === 'polling' && 'Mencoba menyambung kembali otomatis...'}
              {phase === 'online' &&
                `Berhasil tersambung kembali${latencyMs != null ? ` (${latencyMs} ms)` : ''}!`}
              {phase === 'timeout' && 'Batas waktu tunggu habis (3 menit).'}
            </div>
            <div className="text-xs text-slate-400 font-mono">
              Waktu tunggu: {mm}:{ss} • Percobaan: {attempts}
            </div>
            {lastError && phase !== 'online' && (
              <div className="text-[11px] text-amber-300/90 truncate" title={lastError}>
                {lastError}
              </div>
            )}
          </div>
        </div>

        <div className="h-1.5 w-full bg-slate-800 rounded-xs overflow-hidden">
          <div
            className={`h-full transition-all duration-500 ${
              phase === 'online'
                ? 'bg-emerald-500'
                : phase === 'timeout'
                ? 'bg-rose-500'
                : 'bg-amber-500'
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="flex justify-end gap-2">
          {phase === 'timeout' && (
            <button
              type="button"
              onClick={() => setRetryToken((t) => t + 1)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xs bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Coba Sambung Lagi
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className={`px-3 py-1.5 rounded-xs text-xs font-semibold cursor-pointer ${
              phase === 'online'
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
            }`}
          >
            {phase === 'online' ? 'Selesai' : 'Tutup'}
          </button>
        </div>
      </div>
    </div>
  );
};
