import React, { useEffect, useState } from 'react';
import { api, PlanModuleMeta, SubscriptionPlanDto } from '../lib/api';
import { Modal } from './Modal';

export interface PlanFormValues {
  code: string;
  name: string;
  description: string;
  price_monthly: number;
  price_yearly: number;
  trial_days: number;
  max_routers: number;
  max_ppp_secrets: number;
  max_olts: number;
  max_staff_users: number;
  enabled_modules: string[];
  is_active: boolean;
  is_public: boolean;
  sort_order: number;
}

const DEFAULT_PLAN_FORM: PlanFormValues = {
  code: '',
  name: '',
  description: '',
  price_monthly: 100000,
  price_yearly: 1000000,
  trial_days: 14,
  max_routers: 2,
  max_ppp_secrets: 200,
  max_olts: 2,
  max_staff_users: 5,
  enabled_modules: ['hotspot', 'pppoe', 'auto_isolir', 'notifications', 'rbac'],
  is_active: true,
  is_public: true,
  sort_order: 25,
};

interface PlanFormModalProps {
  open: boolean;
  onClose: () => void;
  editingPlan: SubscriptionPlanDto | null;
  allModules: PlanModuleMeta[];
  onSaved: (msg: string) => Promise<void> | void;
}

export const PlanFormModal: React.FC<PlanFormModalProps> = ({
  open,
  onClose,
  editingPlan,
  allModules,
  onSaved,
}) => {
  const [form, setForm] = useState<PlanFormValues>(DEFAULT_PLAN_FORM);
  const [codeEditedManually, setCodeEditedManually] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErr(null);
    if (editingPlan) {
      setForm({
        code: editingPlan.code,
        name: editingPlan.name,
        description: editingPlan.description || '',
        price_monthly: editingPlan.price_monthly,
        price_yearly: editingPlan.price_yearly,
        trial_days: editingPlan.trial_days ?? 14,
        max_routers: editingPlan.max_routers,
        max_ppp_secrets: editingPlan.max_ppp_secrets,
        max_olts: editingPlan.max_olts,
        max_staff_users: editingPlan.max_staff_users,
        enabled_modules: editingPlan.enabled_modules || [],
        is_active: editingPlan.is_active ?? true,
        is_public: editingPlan.is_public ?? true,
        sort_order: editingPlan.sort_order ?? 10,
      });
      setCodeEditedManually(true);
    } else {
      setForm(DEFAULT_PLAN_FORM);
      setCodeEditedManually(false);
    }
  }, [open, editingPlan]);

  const autoSlug = (val: string) =>
    val
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (!form.name.trim()) {
      setErr('Nama paket wajib diisi.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ...form,
        code: form.code.trim() || autoSlug(form.name),
        name: form.name.trim(),
        price_monthly: Number(form.price_monthly) || 0,
        price_yearly: Number(form.price_yearly) || 0,
        trial_days: Number(form.trial_days) || 0,
        max_routers: Number(form.max_routers),
        max_ppp_secrets: Number(form.max_ppp_secrets),
        max_olts: Number(form.max_olts),
        max_staff_users: Number(form.max_staff_users),
        sort_order: Number(form.sort_order) || 10,
      };
      if (editingPlan) {
        await api(`/api/platform/plans/${editingPlan.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await api('/api/platform/plans', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      onClose();
      await onSaved(
        editingPlan
          ? `Paket "${payload.name}" berhasil diperbarui.`
          : `Paket baru "${payload.name}" berhasil dibuat.`,
      );
    } catch (error: unknown) {
      setErr(error instanceof Error ? error.message : 'Gagal menyimpan paket');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingPlan ? `Edit Paket: ${editingPlan.name}` : 'Tambah Paket Langganan Baru'}
      subtitle="Atur harga, kuota batas tenant (-1 = Unlimited), masa trial, dan modul fitur yang dibuka."
      maxWidthClass="max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-3 text-sm">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-slate-400 mb-1">Nama Paket *</label>
            <input
              required
              placeholder="mis. ISP Business"
              value={form.name}
              onChange={(e) => {
                const nextName = e.target.value;
                setForm((prev) => ({
                  ...prev,
                  name: nextName,
                  code: !editingPlan && !codeEditedManually ? autoSlug(nextName) : prev.code,
                }));
              }}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Kode Paket (Slug Unik) *</label>
            <input
              disabled={Boolean(editingPlan)}
              required
              placeholder="mis. business"
              value={form.code}
              onChange={(e) => {
                setCodeEditedManually(true);
                setForm({ ...form, code: e.target.value.toLowerCase() });
              }}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono disabled:opacity-60"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs text-slate-400 mb-1">Deskripsi Singkat</label>
            <input
              placeholder="Keterangan target pengguna & keunggulan paket..."
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Harga Bulanan (Rp)</label>
            <input
              type="number"
              min={0}
              value={form.price_monthly}
              onChange={(e) => setForm({ ...form, price_monthly: Number(e.target.value) || 0 })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Harga Tahunan (Rp)</label>
            <input
              type="number"
              min={0}
              value={form.price_yearly}
              onChange={(e) => setForm({ ...form, price_yearly: Number(e.target.value) || 0 })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs">
          <div>
            <label className="block text-slate-400 mb-1">Max Router (-1=∞)</label>
            <input
              type="number"
              min={-1}
              value={form.max_routers}
              onChange={(e) => setForm({ ...form, max_routers: Number(e.target.value) })}
              className="w-full px-2 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Max PPPoE (-1=∞)</label>
            <input
              type="number"
              min={-1}
              value={form.max_ppp_secrets}
              onChange={(e) => setForm({ ...form, max_ppp_secrets: Number(e.target.value) })}
              className="w-full px-2 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Max OLT (-1=∞)</label>
            <input
              type="number"
              min={-1}
              value={form.max_olts}
              onChange={(e) => setForm({ ...form, max_olts: Number(e.target.value) })}
              className="w-full px-2 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Max Staf (-1=∞)</label>
            <input
              type="number"
              min={-1}
              value={form.max_staff_users}
              onChange={(e) => setForm({ ...form, max_staff_users: Number(e.target.value) })}
              className="w-full px-2 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Trial (hari)</label>
            <input
              type="number"
              min={0}
              value={form.trial_days}
              onChange={(e) => setForm({ ...form, trial_days: Number(e.target.value) || 0 })}
              className="w-full px-2 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Urutan</label>
            <input
              type="number"
              value={form.sort_order}
              onChange={(e) => setForm({ ...form, sort_order: Number(e.target.value) || 0 })}
              className="w-full px-2 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="block text-xs text-slate-400">
              Modul Fitur yang Diizinkan pada Paket Ini ({form.enabled_modules.length}/{allModules.length}):
            </label>
            <div className="flex items-center gap-2 text-[11px]">
              <button
                type="button"
                onClick={() => setForm({ ...form, enabled_modules: allModules.map((m) => m.code) })}
                className="text-sky-400 hover:underline cursor-pointer"
              >
                Pilih Semua
              </button>
              <span className="text-slate-700">•</span>
              <button
                type="button"
                onClick={() => setForm({ ...form, enabled_modules: [] })}
                className="text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                Kosongkan
              </button>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs max-h-56 overflow-y-auto pr-1">
            {allModules.map((m) => {
              const checked = form.enabled_modules.includes(m.code);
              return (
                <label
                  key={m.code}
                  className={`flex items-start gap-2 p-2 rounded-xs border cursor-pointer ${
                    checked ? 'bg-sky-950/30 border-sky-700/70' : 'bg-slate-950 border-slate-800'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => {
                      const next = e.target.checked
                        ? [...form.enabled_modules, m.code]
                        : form.enabled_modules.filter((x) => x !== m.code);
                      setForm({ ...form, enabled_modules: next });
                    }}
                    className="accent-sky-500 mt-0.5"
                  />
                  <div>
                    <div className="font-medium text-slate-200">{m.label}</div>
                    <div className="text-[10px] text-slate-400">{m.description}</div>
                  </div>
                </label>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap gap-4 pt-1 text-xs">
          <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={form.is_active}
              onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
              className="accent-emerald-500"
            />
            Paket Aktif (dapat dipilih / diperpanjang)
          </label>
          <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={form.is_public}
              onChange={(e) => setForm({ ...form, is_public: e.target.checked })}
              className="accent-sky-500"
            />
            Tampilkan di Katalog Publik &amp; Registrasi
          </label>
        </div>

        {err && (
          <div className="p-2.5 rounded-xs bg-rose-950/60 border border-rose-800 text-rose-200 text-xs">
            {err}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xs bg-slate-800 cursor-pointer">
            Batal
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 disabled:opacity-60 font-semibold cursor-pointer"
          >
            {saving ? 'Menyimpan...' : editingPlan ? 'Simpan Perubahan Paket' : 'Tambah Paket'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
