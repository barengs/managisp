import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Printer, Ticket } from 'lucide-react';
import { api, formatCurrency, HotspotUser, RouterItem, VoucherBatch } from '../lib/api';
import { AlertBanner, DataColumn, DataTable, PageHeader } from '../components';
import type { VoucherRenderData } from '../components/VoucherRenderer';
import { VoucherPdfPreviewModal } from '../components/VoucherPdfPreviewModal';

export const VoucherBatchesPage: React.FC = () => {
  const { routerId } = useParams();
  const rid = Number(routerId);
  const [router, setRouter] = useState<RouterItem | null>(null);
  const [batches, setBatches] = useState<VoucherBatch[]>([]);
  const [loadingBatchId, setLoadingBatchId] = useState<number | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [pdfVouchers, setPdfVouchers] = useState<VoucherRenderData[]>([]);
  const [pdfBatchCode, setPdfBatchCode] = useState<string>('');
  const [showPdfPreview, setShowPdfPreview] = useState(false);

  useEffect(() => {
    api<RouterItem>(`/api/routers/${rid}`).then(setRouter).catch(() => {});
    api<VoucherBatch[]>(`/api/routers/${rid}/batches`).then(setBatches).catch(() => {});
  }, [rid]);

  const handlePrintBatch = async (b: VoucherBatch) => {
    setLoadingBatchId(b.id);
    setErrMsg(null);
    try {
      const users = await api<HotspotUser[]>(
        `/api/routers/${rid}/hotspot/users?comment=${encodeURIComponent(b.batch_code)}`,
      );
      if (users.length === 0) {
        setErrMsg(`Tidak ada voucher tersisa pada batch "${b.batch_code}" (kemungkinan sudah dihapus).`);
        return;
      }
      const priceNum = b.selling_price > 0 ? b.selling_price : b.price;
      const rendered: VoucherRenderData[] = users.map((u, idx) => ({
        num: idx + 1,
        username: u.name,
        password: u.password,
        profile: u.profile || b.profile_name,
        validity: b.validity || '',
        time_limit: u.limit_uptime,
        data_limit: u.limit_bytes_fmt,
        price: priceNum > 0 ? formatCurrency(priceNum, router?.currency) : '',
        comment: u.comment,
        hotspot_name: router?.hotspot_name || 'Hotspot',
        dns_name: router?.dns_name || 'hotspot.local',
        logo_url: router?.logo_filename ? `/api/uploads/${router.logo_filename}` : null,
        show_qr: true,
      }));
      setPdfVouchers(rendered);
      setPdfBatchCode(b.batch_code);
      setShowPdfPreview(true);
    } catch (err: unknown) {
      setErrMsg(err instanceof Error ? err.message : 'Gagal memuat voucher batch untuk PDF');
    } finally {
      setLoadingBatchId(null);
    }
  };

  const columns: DataColumn<VoucherBatch>[] = [
    {
      key: 'actions',
      header: 'Aksi',
      render: (b) => (
        <button
          type="button"
          disabled={loadingBatchId === b.id}
          onClick={() => handlePrintBatch(b)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xs bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
        >
          <Printer className="w-3.5 h-3.5" />
          {loadingBatchId === b.id ? 'Memuat...' : 'Preview PDF A4'}
        </button>
      ),
    },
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
        subtitle="Histori batch persisten di database lokal dengan cetak langsung ke PDF A4 multi-halaman."
        actions={
          <Link
            to={`/r/${rid}/users?action=generate`}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xs bg-rose-600 hover:bg-rose-500 text-sm font-semibold"
          >
            <Ticket className="w-4 h-4" /> Generate Baru
          </Link>
        }
      />

      {errMsg && <AlertBanner variant="error" message={errMsg} onDismiss={() => setErrMsg(null)} />}

      <DataTable
        columns={columns}
        data={batches}
        rowKey={(b) => b.id}
        rowClassName={() => 'hover:bg-slate-800/40'}
        emptyMessage="Belum ada riwayat batch voucher."
        textSizeClass="text-sm"
      />

      <VoucherPdfPreviewModal
        open={showPdfPreview}
        onClose={() => setShowPdfPreview(false)}
        vouchers={pdfVouchers}
        initialTemplateSlug="default"
        initialShowQr={true}
        batchLabel={pdfBatchCode}
        routerLabel={router?.hotspot_name || router?.session_name}
      />
    </div>
  );
};
