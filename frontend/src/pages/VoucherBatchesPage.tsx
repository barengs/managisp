import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Ticket } from 'lucide-react';
import { api, formatCurrency, RouterItem, VoucherBatch } from '../lib/api';

export const VoucherBatchesPage: React.FC = () => {
  const { routerId } = useParams();
  const rid = Number(routerId);
  const [router, setRouter] = useState<RouterItem | null>(null);
  const [batches, setBatches] = useState<VoucherBatch[]>([]);

  useEffect(() => {
    api<RouterItem>(`/api/routers/${rid}`).then(setRouter).catch(() => {});
    api<VoucherBatch[]>(`/api/routers/${rid}/batches`).then(setBatches).catch(() => {});
  }, [rid]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Riwayat Batch Voucher</h1>
          <p className="text-xs text-slate-400">Menggantikan voucher/temp.php dengan histori batch persisten di database lokal.</p>
        </div>
        <Link to={`/r/${rid}/users?action=generate`} className="flex items-center gap-1.5 px-4 py-2 rounded-xs bg-rose-600 hover:bg-rose-500 text-sm font-semibold">
          <Ticket className="w-4 h-4" /> Generate Baru
        </Link>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-xs overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
            <tr>
              <th className="p-3">Batch Code</th>
              <th className="p-3">Mode</th>
              <th className="p-3">Qty</th>
              <th className="p-3">Profile</th>
              <th className="p-3">Validity</th>
              <th className="p-3 text-right">Harga</th>
              <th className="p-3 text-right">Harga Jual</th>
              <th className="p-3">Dibuat</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {batches.map((b) => (
              <tr key={b.id} className="hover:bg-slate-800/40">
                <td className="p-3 font-medium text-sky-400">{b.batch_code}</td>
                <td className="p-3 uppercase">{b.user_mode}</td>
                <td className="p-3">{b.qty}</td>
                <td className="p-3">{b.profile_name}</td>
                <td className="p-3">{b.validity || '—'}</td>
                <td className="p-3 text-right">{formatCurrency(b.price, router?.currency)}</td>
                <td className="p-3 text-right">{formatCurrency(b.selling_price, router?.currency)}</td>
                <td className="p-3 text-xs text-slate-400">{new Date(b.created_at).toLocaleString('id-ID')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
