import React, { useState } from 'react';
import { Search, Ticket } from 'lucide-react';
import { api } from '../lib/api';

export const PublicStatusPage: React.FC = () => {
  const [sessionName, setSessionName] = useState('');
  const [username, setUsername] = useState('');
  const [result, setResult] = useState<{ hotspot_name: string; username: string; status: string } | null>(null);
  const [error, setError] = useState('');

  const handleCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setResult(null);
    try {
      const data = await api<typeof result>(`/api/public/status/${encodeURIComponent(sessionName)}/${encodeURIComponent(username)}`);
      setResult(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Voucher tidak ditemukan');
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-950 px-4">
      <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-xs p-6 space-y-5">
        <div className="flex items-center gap-2.5 text-sky-400">
          <Ticket className="w-6 h-6" />
          <h1 className="text-xl font-bold text-white">Cek Masa Aktif Voucher</h1>
        </div>
        <form onSubmit={handleCheck} className="space-y-3 text-sm">
          <input
            required
            placeholder="Session Router (mis. kantor-pusat)"
            value={sessionName}
            onChange={(e) => setSessionName(e.target.value)}
            className="w-full px-3 py-2.5 rounded-xs bg-slate-950 border border-slate-700"
          />
          <input
            required
            placeholder="Kode Voucher / Username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="w-full px-3 py-2.5 rounded-xs bg-slate-950 border border-slate-700"
          />
          <button
            type="submit"
            className="w-full py-2.5 rounded-xs bg-sky-600 hover:bg-sky-500 font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Search className="w-4 h-4" /> Cek Status
          </button>
        </form>

        {error && <div className="p-3 rounded-xs bg-rose-950/60 border border-rose-800 text-rose-200 text-sm">{error}</div>}
        {result && (
          <div className="p-4 rounded-xs bg-slate-950 border border-emerald-800 space-y-1 text-sm">
            <div className="text-slate-400 text-xs">{result.hotspot_name}</div>
            <div className="font-bold text-white">User: {result.username}</div>
            <div className="text-emerald-400">Masa Aktif / Expired: {result.status || 'Belum login'}</div>
          </div>
        )}
      </div>
    </div>
  );
};
