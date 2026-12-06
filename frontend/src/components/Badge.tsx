import React from 'react';

export type BadgeTone = 'neutral' | 'success' | 'danger' | 'warning' | 'info';

interface BadgeProps {
  tone?: BadgeTone;
  children: React.ReactNode;
  className?: string;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-slate-800 text-slate-300 border-slate-700/70',
  success: 'bg-emerald-950 text-emerald-300 border-emerald-800/70',
  danger: 'bg-rose-950 text-rose-300 border-rose-800/70',
  warning: 'bg-amber-950 text-amber-300 border-amber-800/70',
  info: 'bg-sky-950 text-sky-300 border-sky-800/70',
};

export const Badge: React.FC<BadgeProps> = ({ tone = 'neutral', children, className = '' }) => (
  <span
    className={`inline-flex items-center px-1.5 py-0.5 rounded-xs border text-[10px] font-medium ${TONE_CLASSES[tone]} ${className}`}
  >
    {children}
  </span>
);
