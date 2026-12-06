import React from 'react';
import { X } from 'lucide-react';

export type AlertVariant = 'error' | 'info' | 'success' | 'warning';

interface AlertBannerProps {
  variant?: AlertVariant;
  message: React.ReactNode;
  onDismiss?: () => void;
  className?: string;
}

const VARIANT_CLASSES: Record<AlertVariant, string> = {
  error: 'bg-rose-950/70 border-rose-800 text-rose-200',
  info: 'bg-slate-900 border-sky-800 text-sky-200',
  success: 'bg-emerald-950/70 border-emerald-800 text-emerald-200',
  warning: 'bg-amber-950/70 border-amber-800 text-amber-200',
};

export const AlertBanner: React.FC<AlertBannerProps> = ({
  variant = 'info',
  message,
  onDismiss,
  className = '',
}) => {
  if (!message) return null;
  return (
    <div
      className={`p-3 rounded-xs border text-sm flex items-center justify-between gap-3 no-print ${VARIANT_CLASSES[variant]} ${className}`}
    >
      <div className="min-w-0">{message}</div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="text-current opacity-70 hover:opacity-100 shrink-0 cursor-pointer"
          aria-label="Tutup notifikasi"
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
};
