import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Ticket } from 'lucide-react';
import { api, formatCurrency, RouterItem, VoucherBatch } from '../lib/api';
import { DataColumn, DataTable, PageHeader } from '../components';

export const VoucherBatchesPage: React.FC = () => {
  const { routerId } = useParams();
  const rid = Number(routerId);
  const [router, setRouter] = useState<RouterItem | null>(null);
  const [batches, setBatches] = useState<VoucherBatch[]>([]);

  useEffect(() => {
    api<RouterItem>(`/api/routers/${rid}`).then(setRouter).catch(() => {});
    api<VoucherBatch[]>(`/api/routers/${rid}/batches`).then(setBatches).catch(() => {});
  }, [rid]);

  const columns: DataColumn<VoucherBatch>[] = [
    {
      key: 'batch_code',
      header: 'Batch Code',
      render: (b) => <span className="font-medium text-sky-400">{b.batch_code}</span>,
    },
    {
      key: 'user_mode',
      header: 'Mode',
      render: (b) => <span className="uppercase">{b.user_mode}</span>,
    },
    {
      key: 'qty',
      header: 'Qty',
      render: (b) => b.qty,
    },
    {
      key: 'profile_name',
      header: 'Profile',
      render: (b) => b.profile_name,
    },
    {
      key: 'validity',
      header: 'Validity',
      render: (b) => b.validity || '—',
    },
    {
      key: 'price',
      header: 'Harga',
      align: 'right',
      render: (b) => formatCurrency(b.price, router?.currency),
    },
    {
      key: 'selling_price',
      header: 'Harga Jual',
      align: 'right',
      render: (b) => formatCurrency(b.selling_price, router?.currency),
    },
    {
      key: 'created_at',
      header: 'Dibuat',
      render: (b) => (
        <span className="text-xs text-slate-400">{new Date(b.created_at).toLocaleString('id-ID')}</span>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Riwayat Batch Voucher"
        subtitle="Menggantikan voucher/temp.php dengan histori batch persisten di database lokal."
        actions={
          <Link
            to={`/r/${rid}/users?action=generate`}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xs bg-rose-600 hover:bg-rose-500 text-sm font-semibold"
          >
            <Ticket className="w-4 h-4" /> Generate Baru
          </Link>
        }
      />

      <DataTable
        columns={columns}
        data={batches}
        rowKey={(b) => b.id}
        rowClassName={() => 'hover:bg-slate-800/40'}
        emptyMessage="Belum ada riwayat batch voucher."
        textSizeClass="text-sm"
      />
    </div>
  );
};
