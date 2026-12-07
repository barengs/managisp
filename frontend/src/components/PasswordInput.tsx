import React, { useState } from 'react';
import { Check, Eye, EyeOff, ShieldAlert, ShieldCheck, X } from 'lucide-react';

export interface PasswordChecks {
  minLength: boolean;
  hasUpper: boolean;
  hasLower: boolean;
  hasNumber: boolean;
  hasSymbol: boolean;
}

export interface PasswordStrengthResult {
  checks: PasswordChecks;
  score: number;
  isValid: boolean;
  label: string;
  barColor: string;
  textColor: string;
}

export function evaluatePasswordStrength(password: string): PasswordStrengthResult {
  const checks: PasswordChecks = {
    minLength: password.length >= 8,
    hasUpper: /[A-Z]/.test(password),
    hasLower: /[a-z]/.test(password),
    hasNumber: /[0-9]/.test(password),
    hasSymbol: /[^A-Za-z0-9\s]/.test(password),
  };
  const score = Object.values(checks).filter(Boolean).length;
  const isValid = score === 5;

  if (!password) {
    return {
      checks,
      score: 0,
      isValid: false,
      label: 'Belum diisi',
      barColor: 'bg-slate-700',
      textColor: 'text-slate-400',
    };
  }
  if (score <= 1) {
    return {
      checks,
      score,
      isValid,
      label: 'Sangat Lemah',
      barColor: 'bg-rose-500',
      textColor: 'text-rose-400',
    };
  }
  if (score === 2) {
    return {
      checks,
      score,
      isValid,
      label: 'Lemah',
      barColor: 'bg-orange-500',
      textColor: 'text-orange-400',
    };
  }
  if (score === 3) {
    return {
      checks,
      score,
      isValid,
      label: 'Sedang',
      barColor: 'bg-amber-400',
      textColor: 'text-amber-300',
    };
  }
  if (score === 4) {
    return {
      checks,
      score,
      isValid,
      label: 'Hampir Kuat',
      barColor: 'bg-lime-400',
      textColor: 'text-lime-300',
    };
  }
  return {
    checks,
    score,
    isValid: true,
    label: 'Kuat (Memenuhi Standar)',
    barColor: 'bg-emerald-500',
    textColor: 'text-emerald-400',
  };
}

export function validatePasswordWithConfirmError(
  password: string,
  confirmPassword: string,
  required = true,
): string | null {
  if (!password) {
    if (required) return 'Password wajib diisi.';
    if (confirmPassword) return 'Password baru harus diisi jika konfirmasi password diisi.';
    return null;
  }
  const { checks } = evaluatePasswordStrength(password);
  if (!checks.minLength) return 'Password minimal 8 karakter.';
  if (!checks.hasUpper) return 'Password harus mengandung minimal 1 huruf besar (A-Z).';
  if (!checks.hasLower) return 'Password harus mengandung minimal 1 huruf kecil (a-z).';
  if (!checks.hasNumber) return 'Password harus mengandung minimal 1 angka (0-9).';
  if (!checks.hasSymbol) return 'Password harus mengandung minimal 1 karakter simbol (contoh: !@#$%).';
  if (password !== confirmPassword) return 'Konfirmasi password tidak cocok dengan password.';
  return null;
}

interface PasswordInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  autoComplete?: string;
  leftIcon?: React.ReactNode;
  inputClassName?: string;
}

export const PasswordInput: React.FC<PasswordInputProps> = ({
  value,
  onChange,
  placeholder,
  required,
  disabled,
  autoComplete,
  leftIcon,
  inputClassName,
}) => {
  const [visible, setVisible] = useState(false);

  return (
    <div className="relative">
      {leftIcon && <div className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">{leftIcon}</div>}
      <input
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        required={required}
        disabled={disabled}
        autoComplete={autoComplete}
        className={
          inputClassName ||
          `w-full ${leftIcon ? 'pl-9' : 'px-3'} pr-9 py-2 rounded-xs bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:border-sky-500`
        }
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        tabIndex={-1}
        aria-label={visible ? 'Sembunyikan password' : 'Tampilkan password'}
        title={visible ? 'Sembunyikan password' : 'Tampilkan password'}
        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 p-0.5 cursor-pointer"
      >
        {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>
    </div>
  );
};

interface PasswordWithConfirmProps {
  password: string;
  onPasswordChange: (value: string) => void;
  confirmPassword: string;
  onConfirmPasswordChange: (value: string) => void;
  passwordLabel?: string;
  confirmLabel?: string;
  passwordPlaceholder?: string;
  confirmPlaceholder?: string;
  required?: boolean;
  layout?: 'stack' | 'grid';
  autoComplete?: string;
}

export const PasswordWithConfirm: React.FC<PasswordWithConfirmProps> = ({
  password,
  onPasswordChange,
  confirmPassword,
  onConfirmPasswordChange,
  passwordLabel = 'Password *',
  confirmLabel = 'Konfirmasi Password *',
  passwordPlaceholder = 'Minimal 8 karakter, huruf besar/kecil, angka & simbol',
  confirmPlaceholder = 'Ulangi password',
  required = true,
  layout = 'stack',
  autoComplete = 'new-password',
}) => {
  const strength = evaluatePasswordStrength(password);
  const showRules = required || password.length > 0;
  const hasConfirmTyped = confirmPassword.length > 0;
  const matches = password.length > 0 && confirmPassword === password;

  const ruleItems = [
    { key: 'minLength', ok: strength.checks.minLength, text: 'Min. 8 karakter' },
    { key: 'hasUpper', ok: strength.checks.hasUpper, text: 'Huruf besar (A-Z)' },
    { key: 'hasLower', ok: strength.checks.hasLower, text: 'Huruf kecil (a-z)' },
    { key: 'hasNumber', ok: strength.checks.hasNumber, text: 'Angka (0-9)' },
    { key: 'hasSymbol', ok: strength.checks.hasSymbol, text: 'Simbol (!@#$...)' },
  ];

  return (
    <div className="space-y-2.5">
      <div className={layout === 'grid' ? 'grid grid-cols-1 sm:grid-cols-2 gap-3' : 'space-y-3'}>
        <div>
          <label className="block text-xs text-slate-400 mb-1">{passwordLabel}</label>
          <PasswordInput
            value={password}
            onChange={onPasswordChange}
            placeholder={passwordPlaceholder}
            required={required}
            autoComplete={autoComplete}
          />
        </div>
        <div>
          <label className="block text-xs text-slate-400 mb-1">{confirmLabel}</label>
          <PasswordInput
            value={confirmPassword}
            onChange={onConfirmPasswordChange}
            placeholder={confirmPlaceholder}
            required={required || password.length > 0}
            autoComplete={autoComplete}
          />
          {hasConfirmTyped && (
            <div
              className={`mt-1 flex items-center gap-1 text-[11px] ${
                matches ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {matches ? <Check className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}
              <span>{matches ? 'Password cocok' : 'Konfirmasi password belum cocok'}</span>
            </div>
          )}
        </div>
      </div>

      {showRules && (
        <div className="p-2.5 rounded-xs bg-slate-950/80 border border-slate-800 space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-slate-400 flex items-center gap-1">
              {strength.isValid ? (
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
              )}
              Tingkat Keamanan Password
            </span>
            <span className={`font-semibold ${strength.textColor}`}>{strength.label}</span>
          </div>

          <div className="grid grid-cols-5 gap-1">
            {[1, 2, 3, 4, 5].map((level) => (
              <div
                key={level}
                className={`h-1.5 rounded-xs transition-colors ${
                  strength.score >= level ? strength.barColor : 'bg-slate-800'
                }`}
              />
            ))}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-2 gap-y-1 text-[11px]">
            {ruleItems.map((r) => (
              <div
                key={r.key}
                className={`flex items-center gap-1 ${r.ok ? 'text-emerald-400' : 'text-slate-400'}`}
              >
                {r.ok ? <Check className="w-3 h-3 shrink-0" /> : <span className="w-3 h-3 inline-flex items-center justify-center text-[10px]">•</span>}
                <span>{r.text}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
