import React from 'react';

export type StatTone = 'default' | 'emerald' | 'sky' | 'rose' | 'amber' | 'orange';

interface StatCardProps {
  label: React.ReactNode;
  value: React.ReactNode;
  subtext?: React.ReactNode;
  tone?: StatTone;
  className?: string;
}

const BORDER_MAP: Record<StatTone, string> = {
  default: 'border-slate-800',
  emerald: 'border-emerald-900/60',
  sky: 'border-sky-900/60',
  rose: 'border-rose-900/60',
  amber: 'border-amber-900/60',
  orange: 'border-orange-900/60',
};

const LABEL_MAP: Record<StatTone, string> = {
  default: 'text-slate-400',
  emerald: 'text-emerald-400',
  sky: 'text-sky-400',
  rose: 'text-rose-400',
  amber: 'text-amber-400',
  orange: 'text-orange-400',
};

const VALUE_MAP: Record<StatTone, string> = {
  default: 'text-white',
  emerald: 'text-emerald-300',
  sky: 'text-sky-300',
  rose: 'text-rose-300',
  amber: 'text-amber-300',
  orange: 'text-orange-300',
};

export const StatCard: React.FC<StatCardProps> = ({
  label,
  value,
  subtext,
  tone = 'default',
  className = '',
}) => (
  <div className={`bg-slate-900 border ${BORDER_MAP[tone]} rounded-xs p-3.5 ${className}`}>
    <div className={`text-xs ${LABEL_MAP[tone]}`}>{label}</div>
    <div className={`text-lg font-bold mt-0.5 ${VALUE_MAP[tone]}`}>{value}</div>
    {subtext && <div className="text-[11px] text-slate-400 mt-0.5">{subtext}</div>}
  </div>
);
