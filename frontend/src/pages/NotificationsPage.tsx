import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Bot,
  CheckCircle2,
  Eye,
  EyeOff,
  FileText,
  History,
  MessageSquare,
  Phone,
  RefreshCw,
  Save,
  Send,
  Smartphone,
} from 'lucide-react';
import {
  AlertBanner,
  Badge,
  DataColumn,
  DataTable,
  PageHeader,
  StatCard,
} from '../components';
import {
  api,
  NotificationLogItem,
  NotificationSettingsDto,
  PppSecret,
} from '../lib/api';
import { useAppSelector } from '../store';

type NotifTab = 'telegram' | 'whatsapp' | 'templates';

const WA_PROVIDERS: Array<{
  id: string;
  label: string;
  defaultUrl: string;
  hint: string;
}> = [
  {
    id: 'waha',
    label: 'WAHA (WhatsApp HTTP API — Gratis / Docker)',
    defaultUrl: 'http://127.0.0.1:3000',
    hint: 'Endpoint POST {baseUrl}/api/sendText dengan header X-Api-Key (opsional). Scan QR sekali via dashboard WAHA.',
  },
  {
    id: 'go_whatsapp',
    label: 'go-whatsapp-web-multidevice (Gratis & Sangat Ringan)',
    defaultUrl: 'http://127.0.0.1:3000',
    hint: 'Binary Go ringan (~30MB RAM). Endpoint POST {baseUrl}/send/message dengan Basic Auth jika diatur.',
  },
  {
    id: 'evolution',
    label: 'Evolution API (Gratis / Open Source)',
    defaultUrl: 'http://127.0.0.1:8080',
    hint: 'Endpoint POST {baseUrl}/message/sendText/{session} dengan header apikey.',
  },
  {
    id: 'fonnte',
    label: 'Fonnte (Cloud Gateway Indonesia)',
    defaultUrl: 'https://api.fonnte.com/send',
    hint: 'Masukkan API Token Fonnte pada API Key. Base URL default: https://api.fonnte.com/send.',
  },
  {
    id: 'custom',
    label: 'Custom HTTP Webhook (JSON POST)',
    defaultUrl: 'http://127.0.0.1:4000/send',
    hint: 'Mengirim JSON {"phone","message"} dengan header Authorization: Bearer <API Key>.',
  },
];

export const NotificationsPage: React.FC = () => {
  const routers = useAppSelector((s) => s.routers.items);
  const [tab, setTab] = useState<NotifTab>('telegram');
  const [scopeRouterId, setScopeRouterId] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<{ variant: 'error' | 'success' | 'info'; text: string } | null>(null);

  const [settings, setSettings] = useState<NotificationSettingsDto | null>(null);
  const [logs, setLogs] = useState<NotificationLogItem[]>([]);

  // Form states — Telegram
  const [telegramEnabled, setTelegramEnabled] = useState(false);
  const [telegramToken, setTelegramToken] = useState('');
  const [showTgToken, setShowTgToken] = useState(false);
  const [telegramDefaultChatId, setTelegramDefaultChatId] = useState('');
  const [telegramParseMode, setTelegramParseMode] = useState('HTML');

  // Form states — WhatsApp
  const [waEnabled, setWaEnabled] = useState(false);
  const [waProvider, setWaProvider] = useState('waha');
  const [waBaseUrl, setWaBaseUrl] = useState('http://127.0.0.1:3000');
  const [waSessionName, setWaSessionName] = useState('default');
  const [waApiKey, setWaApiKey] = useState('');
  const [showWaKey, setShowWaKey] = useState(false);
  const [waDelaySec, setWaDelaySec] = useState(6);

  // Form states — Events & Templates
  const [notifyInvoice, setNotifyInvoice] = useState(true);
  const [notifyPayment, setNotifyPayment] = useState(true);
  const [notifyIsolir, setNotifyIsolir] = useState(true);
  const [notifyOltLos, setNotifyOltLos] = useState(true);
  const [notifyRouterDown, setNotifyRouterDown] = useState(true);
  const [templateInvoice, setTemplateInvoice] = useState('');
  const [templatePayment, setTemplatePayment] = useState('');
  const [templateIsolir, setTemplateIsolir] = useState('');

  // Test Telegram
  const [tgTestChatId, setTgTestChatId] = useState('');
  const [tgTesting, setTgTesting] = useState(false);
  const [tgTestResult, setTgTestResult] = useState<{
    ok: boolean;
    bot_username?: string | null;
    message_sent: boolean;
    message: string;
  } | null>(null);

  // Test WhatsApp
  const [waTestPhone, setWaTestPhone] = useState('');
  const [waTestMessage, setWaTestMessage] = useState(
    '*ManagISP WA Gateway Terhubung!* Ini adalah pesan uji notifikasi ISP.',
  );
  const [waTesting, setWaTesting] = useState(false);
  const [waTestResult, setWaTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  // Manual send
  const [manualRouterId, setManualRouterId] = useState<string>('');
  const [routerSecrets, setRouterSecrets] = useState<PppSecret[]>([]);
  const [manualSecretId, setManualSecretId] = useState<string>('');
  const [manualChannel, setManualChannel] = useState<'telegram' | 'whatsapp' | 'both'>('telegram');
  const [manualRecipient, setManualRecipient] = useState('');
  const [manualMessage, setManualMessage] = useState(
    '<b>Informasi Layanan Internet</b>\nHalo pelanggan, mohon cek status koneksi Anda.',
  );
  const [sendingManual, setSendingManual] = useState(false);

  const selectedRouterQuery = scopeRouterId ? `?router_id=${encodeURIComponent(scopeRouterId)}` : '';

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [cfg, logRows] = await Promise.all([
        api<NotificationSettingsDto>(`/api/notifications/settings${selectedRouterQuery}`),
        api<NotificationLogItem[]>(`/api/notifications/logs${selectedRouterQuery}`),
      ]);
      setSettings(cfg);
      setLogs(logRows);

      setTelegramEnabled(cfg.telegram_enabled);
      setTelegramToken('');
      setTelegramDefaultChatId(cfg.telegram_default_chat_id || '');
      setTelegramParseMode(cfg.telegram_parse_mode || 'HTML');

      setWaEnabled(cfg.wa_enabled);
      setWaProvider(cfg.wa_provider || 'waha');
      setWaBaseUrl(cfg.wa_base_url || 'http://127.0.0.1:3000');
      setWaSessionName(cfg.wa_session_name || 'default');
      setWaApiKey('');
      setWaDelaySec(cfg.wa_delay_sec || 6);

      setNotifyInvoice(cfg.notify_on_invoice);
      setNotifyPayment(cfg.notify_on_payment);
      setNotifyIsolir(cfg.notify_on_isolir);
      setNotifyOltLos(cfg.notify_on_olt_los);
      setNotifyRouterDown(cfg.notify_on_router_down ?? true);
      setTemplateInvoice(cfg.template_invoice || '');
      setTemplatePayment(cfg.template_payment || '');
      setTemplateIsolir(cfg.template_isolir || '');

      if (!tgTestChatId && cfg.telegram_default_chat_id) {
        setTgTestChatId(cfg.telegram_default_chat_id);
      }
    } catch (e: unknown) {
      setBanner({
        variant: 'error',
        text: e instanceof Error ? e.message : 'Gagal memuat pengaturan notifikasi',
      });
    } finally {
      setLoading(false);
    }
  }, [selectedRouterQuery, tgTestChatId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!manualRouterId && routers.length > 0) {
      setManualRouterId(String(routers[0].id));
    }
  }, [routers, manualRouterId]);

  useEffect(() => {
    if (!manualRouterId) {
      setRouterSecrets([]);
      return;
    }
    api<PppSecret[]>(`/api/routers/${encodeURIComponent(manualRouterId)}/ppp/secrets`)
      .then(setRouterSecrets)
      .catch(() => setRouterSecrets([]));
  }, [manualRouterId]);

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setSaving(true);
    setBanner(null);
    try {
      await api('/api/notifications/settings', {
        method: 'PUT',
        body: JSON.stringify({
          router_id: scopeRouterId ? Number(scopeRouterId) : null,
          telegram_enabled: telegramEnabled,
          telegram_bot_token: telegramToken.trim() || null,
          telegram_default_chat_id: telegramDefaultChatId.trim(),
          telegram_parse_mode: telegramParseMode,
          wa_enabled: waEnabled,
          wa_provider: waProvider,
          wa_base_url: waBaseUrl.trim(),
          wa_session_name: waSessionName.trim() || 'default',
          wa_api_key: waApiKey.trim() || null,
          wa_delay_sec: Number(waDelaySec) || 6,
          notify_on_invoice: notifyInvoice,
          notify_on_payment: notifyPayment,
          notify_on_isolir: notifyIsolir,
          notify_on_olt_los: notifyOltLos,
          notify_on_router_down: notifyRouterDown,
          template_invoice: templateInvoice,
          template_payment: templatePayment,
          template_isolir: templateIsolir,
        }),
      });
      setBanner({ variant: 'success', text: 'Pengaturan WhatsApp & Telegram berhasil disimpan.' });
      await loadAll();
    } catch (err: unknown) {
      setBanner({
        variant: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTestTelegram = async () => {
    setTgTesting(true);
    setTgTestResult(null);
    try {
      const res = await api<{
        ok: boolean;
        bot_username?: string | null;
        message_sent: boolean;
        message: string;
      }>('/api/notifications/test-telegram', {
        method: 'POST',
        body: JSON.stringify({
          router_id: scopeRouterId ? Number(scopeRouterId) : null,
          bot_token: telegramToken.trim() || null,
          chat_id: tgTestChatId.trim() || telegramDefaultChatId.trim() || null,
          parse_mode: telegramParseMode,
        }),
      });
      setTgTestResult(res);
      await loadAll();
    } catch (err: unknown) {
      setTgTestResult({
        ok: false,
        message_sent: false,
        message: err instanceof Error ? err.message : 'Gagal menguji koneksi Telegram',
      });
    } finally {
      setTgTesting(false);
    }
  };

  const handleTestWhatsapp = async () => {
    if (!waTestPhone.trim()) {
      setWaTestResult({ ok: false, message: 'Masukkan nomor HP/WhatsApp tujuan uji.' });
      return;
    }
    setWaTesting(true);
    setWaTestResult(null);
    try {
      const res = await api<{ ok: boolean; message: string }>('/api/notifications/test-whatsapp', {
        method: 'POST',
        body: JSON.stringify({
          router_id: scopeRouterId ? Number(scopeRouterId) : null,
          provider: waProvider,
          base_url: waBaseUrl.trim(),
          session_name: waSessionName.trim() || 'default',
          api_key: waApiKey.trim() || null,
          target_phone: waTestPhone.trim(),
          message: waTestMessage,
        }),
      });
      setWaTestResult(res);
      await loadAll();
    } catch (err: unknown) {
      setWaTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal menguji WhatsApp Gateway',
      });
    } finally {
      setWaTesting(false);
    }
  };

  const handleSendManual = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendingManual(true);
    setBanner(null);
    try {
      const res = await api<{ ok: boolean; sent_channels: string[]; errors: string[] }>(
        '/api/notifications/send',
        {
          method: 'POST',
          body: JSON.stringify({
            router_id: manualRouterId ? Number(manualRouterId) : scopeRouterId ? Number(scopeRouterId) : null,
            ppp_secret_id: manualSecretId ? Number(manualSecretId) : null,
            channel: manualChannel,
            recipient: manualRecipient.trim() || null,
            message: manualMessage,
          }),
        },
      );
      const sentInfo = res.sent_channels.length > 0 ? `Terkirim ke: ${res.sent_channels.join(', ')}. ` : '';
      const errInfo = res.errors.length > 0 ? `Catatan: ${res.errors.join(' | ')}` : '';
      setBanner({
        variant: res.errors.length > 0 ? 'info' : 'success',
        text: `${sentInfo}${errInfo}`.trim() || 'Notifikasi dikirim.',
      });
      await loadAll();
    } catch (err: unknown) {
      setBanner({
        variant: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengirim notifikasi manual',
      });
    } finally {
      setSendingManual(false);
    }
  };

  const selectedWaMeta = useMemo(
    () => WA_PROVIDERS.find((p) => p.id === waProvider) || WA_PROVIDERS[0],
    [waProvider],
  );

  const sentCount = useMemo(() => logs.filter((l) => l.status === 'sent').length, [logs]);
  const failedCount = useMemo(() => logs.filter((l) => l.status !== 'sent').length, [logs]);

  const logColumns: DataColumn<NotificationLogItem>[] = [
    {
      key: 'sent_at',
      header: 'Waktu',
      render: (r) => (
        <span className="text-slate-400 whitespace-nowrap">
          {new Date(r.sent_at).toLocaleString('id-ID')}
        </span>
      ),
    },
    {
      key: 'channel',
      header: 'Channel',
      render: (r) => (
        <Badge tone={r.channel === 'telegram' ? 'info' : 'success'}>
          {r.channel.toUpperCase()}
        </Badge>
      ),
    },
    {
      key: 'event_type',
      header: 'Event',
      render: (r) => <Badge tone="neutral">{r.event_type}</Badge>,
    },
    {
      key: 'recipient',
      header: 'Penerima',
      render: (r) => <span className="font-mono text-slate-200">{r.recipient || '—'}</span>,
    },
    {
      key: 'message',
      header: 'Pesan',
      render: (r) => (
        <div className="max-w-md truncate text-slate-300" title={r.message}>
          {r.message}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <div>
          <Badge tone={r.status === 'sent' ? 'success' : 'danger'}>
            {r.status === 'sent' ? 'Terkirim' : 'Gagal'}
          </Badge>
          {r.error_message && (
            <div className="text-[11px] text-rose-400 mt-0.5 max-w-xs truncate" title={r.error_message}>
              {r.error_message}
            </div>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Setting WA & Telegram"
        subtitle="Atur Telegram Bot untuk notifikasi aktif saat ini dan siapkan WhatsApp Gateway (WAHA / Go-WA / Evolution / Fonnte) untuk tagihan, pembayaran & auto-isolir."
        icon={<MessageSquare className="w-6 h-6 text-sky-400" />}
        actions={
          <>
            <select
              value={scopeRouterId}
              onChange={(e) => setScopeRouterId(e.target.value)}
              className="px-3 py-2 rounded-xs bg-slate-900 border border-slate-700 text-xs text-slate-200"
              title="Cakupan Konfigurasi"
            >
              <option value="">Global (Semua Router)</option>
              {routers.map((r) => (
                <option key={r.id} value={String(r.id)}>
                  Override Router: {r.session_name || r.host}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => loadAll()}
              disabled={loading}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-sm cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
            <button
              type="button"
              onClick={() => handleSave()}
              disabled={saving}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-sm font-medium cursor-pointer"
            >
              <Save className="w-4 h-4" /> {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
            </button>
          </>
        }
      />

      {banner && (
        <AlertBanner
          variant={banner.variant}
          message={banner.text}
          onDismiss={() => setBanner(null)}
        />
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          label="Telegram Bot"
          value={telegramEnabled ? 'AKTIF' : 'Nonaktif'}
          subtext={
            settings?.has_telegram_token
              ? `Token tersimpan${telegramDefaultChatId ? ` • Chat ${telegramDefaultChatId}` : ''}`
              : 'Bot token belum diatur'
          }
          tone={telegramEnabled ? 'emerald' : 'default'}
        />
        <StatCard
          label="WhatsApp Gateway"
          value={waEnabled ? 'AKTIF' : 'Siap Kapan Saja'}
          subtext={`${waProvider.toUpperCase()} • ${waBaseUrl || 'URL belum diset'}`}
          tone={waEnabled ? 'emerald' : 'amber'}
        />
        <StatCard
          label="Notifikasi Terkirim"
          value={sentCount}
          subtext="Dari 200 log terbaru"
          tone="sky"
        />
        <StatCard
          label="Gagal Terkirim"
          value={failedCount}
          subtext="Periksa token / Chat ID / URL gateway"
          tone={failedCount > 0 ? 'rose' : 'default'}
        />
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1 bg-slate-900 p-1 rounded-xs border border-slate-800 w-fit text-sm">
        <button
          type="button"
          onClick={() => setTab('telegram')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xs cursor-pointer ${
            tab === 'telegram' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
          }`}
        >
          <Bot className="w-4 h-4" /> Setting Telegram
        </button>
        <button
          type="button"
          onClick={() => setTab('whatsapp')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xs cursor-pointer ${
            tab === 'whatsapp' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
          }`}
        >
          <Smartphone className="w-4 h-4" /> Setting WhatsApp Gateway
        </button>
        <button
          type="button"
          onClick={() => setTab('templates')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xs cursor-pointer ${
            tab === 'templates' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
          }`}
        >
          <FileText className="w-4 h-4" /> Event, Template, Kirim &amp; Log
        </button>
      </div>

      {tab === 'telegram' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form
            onSubmit={handleSave}
            className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-xs p-5 space-y-4 text-sm"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Bot className="w-5 h-5 text-sky-400" />
                <div>
                  <h2 className="font-semibold text-base">Konfigurasi Telegram Bot API</h2>
                  <p className="text-xs text-slate-400">
                    Gratis tanpa batas, tanpa QR scan, langsung lewat HTTPS api.telegram.org.
                  </p>
                </div>
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={telegramEnabled}
                  onChange={(e) => setTelegramEnabled(e.target.checked)}
                  className="accent-sky-500 w-4 h-4"
                />
                <span className="text-xs font-semibold text-sky-300">Aktifkan Telegram</span>
              </label>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Bot Token (@BotFather)
                {settings?.has_telegram_token && (
                  <span className="ml-2 text-emerald-400">(Token sudah tersimpan terenkripsi AES-256)</span>
                )}
              </label>
              <div className="flex gap-2">
                <input
                  type={showTgToken ? 'text' : 'password'}
                  placeholder={
                    settings?.has_telegram_token
                      ? 'Kosongkan jika tidak ingin mengganti token yang tersimpan'
                      : 'Contoh: 7123456789:AAHxxxxxxxxxxxxxxxxxxxxxxxxxxxxx'
                  }
                  value={telegramToken}
                  onChange={(e) => setTelegramToken(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowTgToken((v) => !v)}
                  className="px-3 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                  title={showTgToken ? 'Sembunyikan' : 'Tampilkan'}
                >
                  {showTgToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">
                  Default Chat ID (Admin / NOC / Grup Laporan)
                </label>
                <input
                  placeholder="Contoh: 5123456789 atau -1001234567890"
                  value={telegramDefaultChatId}
                  onChange={(e) => setTelegramDefaultChatId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Format Pesan (Parse Mode)</label>
                <select
                  value={telegramParseMode}
                  onChange={(e) => setTelegramParseMode(e.target.value)}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 text-xs"
                >
                  <option value="HTML">HTML (&lt;b&gt;, &lt;code&gt;)</option>
                  <option value="Markdown">Markdown (*bold*, `code`)</option>
                  <option value="Plain">Plain Text</option>
                </select>
              </div>
            </div>

            <div className="bg-slate-950/70 border border-slate-800 rounded-xs p-3 text-xs text-slate-300 space-y-1">
              <div className="font-semibold text-sky-300">Panduan Singkat Setup Bot Telegram:</div>
              <ol className="list-decimal list-inside space-y-0.5 text-slate-400">
                <li>
                  Buka Telegram, cari <span className="text-slate-200 font-mono">@BotFather</span> lalu kirim{' '}
                  <span className="text-slate-200 font-mono">/newbot</span> untuk mendapatkan Bot Token.
                </li>
                <li>
                  Start chat ke bot Anda lalu cek Chat ID melalui{' '}
                  <span className="text-slate-200 font-mono">@userinfobot</span> (untuk personal) atau tambahkan bot ke grup NOC (Chat ID diawali{' '}
                  <span className="text-slate-200 font-mono">-100...</span>).
                </li>
                <li>
                  Untuk kirim langsung ke pelanggan PPPoE, isi kolom <span className="text-slate-200">Telegram Chat ID</span> di menu{' '}
                  <span className="text-slate-200">PPP Secrets</span>. Jika kosong, laporan tetap dikirim ke Chat ID Admin di atas.
                </li>
              </ol>
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-800">
              <button
                type="submit"
                disabled={saving}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 disabled:opacity-50 font-medium cursor-pointer"
              >
                <Save className="w-4 h-4" /> {saving ? 'Menyimpan...' : 'Simpan Pengaturan Telegram'}
              </button>
            </div>
          </form>

          <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-xs p-5 space-y-4 text-sm">
            <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
              <Send className="w-5 h-5 text-emerald-400" />
              <div>
                <h2 className="font-semibold text-base">Uji Koneksi Telegram Bot</h2>
                <p className="text-xs text-slate-400">
                  Verifikasi token (/getMe) sekaligus kirim pesan tes ke Chat ID tujuan.
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Chat ID Uji</label>
              <input
                placeholder="Kosongkan untuk pakai Default Chat ID"
                value={tgTestChatId}
                onChange={(e) => setTgTestChatId(e.target.value)}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono text-xs"
              />
            </div>

            <button
              type="button"
              onClick={handleTestTelegram}
              disabled={tgTesting}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xs bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 font-medium cursor-pointer"
            >
              <Send className="w-4 h-4" />
              {tgTesting ? 'Menguji Koneksi...' : 'Test Telegram Bot & Kirim Pesan Uji'}
            </button>

            {tgTestResult && (
              <div
                className={`p-3 rounded-xs border text-xs space-y-1 ${
                  tgTestResult.ok
                    ? 'bg-emerald-950/60 border-emerald-800 text-emerald-200'
                    : 'bg-rose-950/60 border-rose-800 text-rose-200'
                }`}
              >
                <div className="font-semibold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  {tgTestResult.ok ? 'Koneksi Berhasil' : 'Gagal Terhubung'}
                  {tgTestResult.bot_username && (
                    <span className="font-mono text-sky-300">(@{tgTestResult.bot_username})</span>
                  )}
                </div>
                <div>{tgTestResult.message}</div>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'whatsapp' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form
            onSubmit={handleSave}
            className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-xs p-5 space-y-4 text-sm"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Smartphone className="w-5 h-5 text-emerald-400" />
                <div>
                  <h2 className="font-semibold text-base">Konfigurasi WhatsApp Gateway</h2>
                  <p className="text-xs text-slate-400">
                    Siapkan integrasi WhatsApp gratis self-hosted (WAHA / Go-WA / Evolution) atau gateway cloud agar tinggal aktifkan kapan saja.
                  </p>
                </div>
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={waEnabled}
                  onChange={(e) => setWaEnabled(e.target.checked)}
                  className="accent-emerald-500 w-4 h-4"
                />
                <span className="text-xs font-semibold text-emerald-300">Aktifkan WhatsApp</span>
              </label>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Provider / Engine Gateway</label>
              <select
                value={waProvider}
                onChange={(e) => {
                  const next = e.target.value;
                  setWaProvider(next);
                  const meta = WA_PROVIDERS.find((p) => p.id === next);
                  if (meta) setWaBaseUrl(meta.defaultUrl);
                }}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 text-xs"
              >
                {WA_PROVIDERS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-slate-400 mt-1">{selectedWaMeta.hint}</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Base URL Gateway</label>
                <input
                  placeholder="http://127.0.0.1:3000"
                  value={waBaseUrl}
                  onChange={(e) => setWaBaseUrl(e.target.value)}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Session Name / Instance</label>
                <input
                  placeholder="default"
                  value={waSessionName}
                  onChange={(e) => setWaSessionName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs text-slate-400 mb-1">
                  API Key / Token Gateway (Opsional)
                  {settings?.has_wa_api_key && (
                    <span className="ml-2 text-emerald-400">(Tersimpan terenkripsi)</span>
                  )}
                </label>
                <div className="flex gap-2">
                  <input
                    type={showWaKey ? 'text' : 'password'}
                    placeholder={
                      settings?.has_wa_api_key
                        ? 'Kosongkan jika tidak ingin mengganti API Key'
                        : 'Kosongkan jika gateway lokal tanpa auth'
                    }
                    value={waApiKey}
                    onChange={(e) => setWaApiKey(e.target.value)}
                    className="flex-1 px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setShowWaKey((v) => !v)}
                    className="px-3 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                  >
                    {showWaKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Jeda Kirim Massal (detik)</label>
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={waDelaySec}
                  onChange={(e) => setWaDelaySec(Number(e.target.value) || 6)}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono text-xs"
                />
              </div>
            </div>

            <div className="bg-slate-950/70 border border-slate-800 rounded-xs p-3 text-xs text-slate-300 space-y-1">
              <div className="font-semibold text-emerald-300">Tips Deployment WA Gateway Gratis (Saat Siap Nanti):</div>
              <p className="text-slate-400">
                Untuk pengiriman tagihan otomatis ke nomor <span className="text-slate-200 font-mono">No. HP</span> pelanggan tanpa biaya per pesan:
                jalankan Docker <span className="text-slate-200 font-mono">devlikeapro/waha</span> atau <span className="text-slate-200 font-mono">aldinokemal2104/go-whatsapp-web-multidevice</span> di server yang sama, scan QR menggunakan nomor WA khusus admin ISP, aktifkan checkbox di atas, lalu atur jeda 5–10 detik agar aman dari blokir.
              </p>
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-800">
              <button
                type="submit"
                disabled={saving}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xs bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 font-medium cursor-pointer"
              >
                <Save className="w-4 h-4" /> {saving ? 'Menyimpan...' : 'Simpan Pengaturan WhatsApp'}
              </button>
            </div>
          </form>

          <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-xs p-5 space-y-4 text-sm">
            <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
              <Phone className="w-5 h-5 text-emerald-400" />
              <div>
                <h2 className="font-semibold text-base">Uji Kirim WhatsApp Gateway</h2>
                <p className="text-xs text-slate-400">
                  Coba panggil endpoint gateway sekarang (tetap bisa dites meski status masih Nonaktif).
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Nomor WhatsApp Tujuan Uji</label>
              <input
                placeholder="081234567890"
                value={waTestPhone}
                onChange={(e) => setWaTestPhone(e.target.value)}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono text-xs"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Pesan Uji</label>
              <textarea
                rows={3}
                value={waTestMessage}
                onChange={(e) => setWaTestMessage(e.target.value)}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 text-xs"
              />
            </div>

            <button
              type="button"
              onClick={handleTestWhatsapp}
              disabled={waTesting}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xs bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 font-medium cursor-pointer"
            >
              <Send className="w-4 h-4" />
              {waTesting ? 'Mengirim ke Gateway...' : 'Kirim Tes WhatsApp'}
            </button>

            {waTestResult && (
              <div
                className={`p-3 rounded-xs border text-xs space-y-1 ${
                  waTestResult.ok
                    ? 'bg-emerald-950/60 border-emerald-800 text-emerald-200'
                    : 'bg-rose-950/60 border-rose-800 text-rose-200'
                }`}
              >
                <div className="font-semibold">
                  {waTestResult.ok ? 'Gateway Merespons Sukses' : 'Gateway Gagal / Belum Berjalan'}
                </div>
                <div className="break-words">{waTestResult.message}</div>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'templates' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Event Triggers & Message Templates */}
            <form
              onSubmit={handleSave}
              className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-xs p-5 space-y-4 text-sm"
            >
              <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
                <Bell className="w-5 h-5 text-amber-400" />
                <div>
                  <h2 className="font-semibold text-base">Event Otomatis &amp; Template Pesan</h2>
                  <p className="text-xs text-slate-400">
                    Pilih kejadian yang memicu notifikasi otomatis ke channel aktif (Telegram &amp; WA).
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <label className="flex items-center gap-2 p-2.5 rounded-xs bg-slate-950 border border-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={notifyInvoice}
                    onChange={(e) => setNotifyInvoice(e.target.checked)}
                    className="accent-sky-500"
                  />
                  <span>Tagihan Baru Dibuat (Generate / Single)</span>
                </label>
                <label className="flex items-center gap-2 p-2.5 rounded-xs bg-slate-950 border border-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={notifyPayment}
                    onChange={(e) => setNotifyPayment(e.target.checked)}
                    className="accent-sky-500"
                  />
                  <span>Konfirmasi Pembayaran &amp; Saldo</span>
                </label>
                <label className="flex items-center gap-2 p-2.5 rounded-xs bg-slate-950 border border-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={notifyIsolir}
                    onChange={(e) => setNotifyIsolir(e.target.checked)}
                    className="accent-sky-500"
                  />
                  <span>Auto-Isolir &amp; Buka Isolir (Unisolir)</span>
                </label>
                <label className="flex items-center gap-2 p-2.5 rounded-xs bg-slate-950 border border-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={notifyOltLos}
                    onChange={(e) => setNotifyOltLos(e.target.checked)}
                    className="accent-sky-500"
                  />
                  <span>Peringatan OLT / ONU LOS</span>
                </label>
                <label className="flex items-center gap-2 p-2.5 rounded-xs bg-slate-950 border border-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={notifyRouterDown}
                    onChange={(e) => setNotifyRouterDown(e.target.checked)}
                    className="accent-sky-500"
                  />
                  <span>Peringatan NOC MikroTik Down / CPU / Suhu / Voltase</span>
                </label>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Template Tagihan — Variabel:{' '}
                    <span className="font-mono text-sky-300">
                      {'{nama} {username} {paket} {invoice} {periode} {nominal} {jatuh_tempo} {saldo}'}
                    </span>
                  </label>
                  <textarea
                    rows={4}
                    value={templateInvoice}
                    onChange={(e) => setTemplateInvoice(e.target.value)}
                    className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Template Pembayaran — Variabel:{' '}
                    <span className="font-mono text-emerald-300">
                      {'{nama} {username} {paket} {no_bayar} {nominal} {diskon} {saldo_masuk} {sisa_saldo}'}
                    </span>
                  </label>
                  <textarea
                    rows={4}
                    value={templatePayment}
                    onChange={(e) => setTemplatePayment(e.target.value)}
                    className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Template Isolir / Unisolir — Variabel:{' '}
                    <span className="font-mono text-amber-300">
                      {'{nama} {username} {paket} {aksi} {alasan}'}
                    </span>
                  </label>
                  <textarea
                    rows={3}
                    value={templateIsolir}
                    onChange={(e) => setTemplateIsolir(e.target.value)}
                    className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono text-xs"
                  />
                </div>
              </div>

              <div className="flex justify-end pt-2 border-t border-slate-800">
                <button
                  type="submit"
                  disabled={saving}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 disabled:opacity-50 font-medium cursor-pointer"
                >
                  <Save className="w-4 h-4" /> {saving ? 'Menyimpan...' : 'Simpan Event & Template'}
                </button>
              </div>
            </form>

            {/* Manual Notification Sender */}
            <form
              onSubmit={handleSendManual}
              className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-xs p-5 space-y-3 text-sm"
            >
              <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
                <Send className="w-5 h-5 text-sky-400" />
                <div>
                  <h2 className="font-semibold text-base">Kirim Notifikasi Manual</h2>
                  <p className="text-xs text-slate-400">
                    Kirim pengumuman gangguan, info maintenance, atau pengingat ke pelanggan / admin.
                  </p>
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1">Channel Pengiriman</label>
                <select
                  value={manualChannel}
                  onChange={(e) => setManualChannel(e.target.value as 'telegram' | 'whatsapp' | 'both')}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 text-xs"
                >
                  <option value="telegram">Telegram Saja</option>
                  <option value="whatsapp">WhatsApp Saja</option>
                  <option value="both">Keduanya (Telegram + WhatsApp)</option>
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Pilih Router (Pelanggan)</label>
                  <select
                    value={manualRouterId}
                    onChange={(e) => {
                      setManualRouterId(e.target.value);
                      setManualSecretId('');
                    }}
                    className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 text-xs"
                  >
                    <option value="">— Tanpa Pilih Router —</option>
                    {routers.map((r) => (
                      <option key={r.id} value={String(r.id)}>
                        {r.session_name || r.host}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Pelanggan PPPoE (Opsional)</label>
                  <select
                    value={manualSecretId}
                    onChange={(e) => setManualSecretId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 text-xs"
                  >
                    <option value="">— Ketik Manual / Admin —</option>
                    {routerSecrets.map((s) => (
                      <option key={s.id} value={String(s.id)}>
                        {s.nama_pengguna || s.name} ({s.no_hp || s.telegram_chat_id || 'no contact'})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1">
                  Chat ID / No. HP Override (Opsional)
                </label>
                <input
                  placeholder="Kosongkan untuk memakai kontak pelanggan / default admin"
                  value={manualRecipient}
                  onChange={(e) => setManualRecipient(e.target.value)}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono text-xs"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1">Isi Pesan</label>
                <textarea
                  rows={5}
                  required
                  value={manualMessage}
                  onChange={(e) => setManualMessage(e.target.value)}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 text-xs"
                />
              </div>

              <button
                type="submit"
                disabled={sendingManual}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xs bg-sky-600 hover:bg-sky-500 disabled:opacity-50 font-medium cursor-pointer"
              >
                <Send className="w-4 h-4" />
                {sendingManual ? 'Mengirim...' : 'Kirim Notifikasi Sekarang'}
              </button>
            </form>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold flex items-center gap-2 text-slate-200">
                <History className="w-4 h-4 text-sky-400" />
                Riwayat Pengiriman Notifikasi (200 Terbaru)
              </h3>
              <button
                type="button"
                onClick={() => loadAll()}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 text-xs cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Muat Ulang Log
              </button>
            </div>
            <DataTable
              columns={logColumns}
              data={logs}
              rowKey={(r) => r.id}
              defaultPageSize={10}
              emptyMessage="Belum ada riwayat pengiriman notifikasi."
            />
          </div>
        </div>
      )}
    </div>
  );
};
