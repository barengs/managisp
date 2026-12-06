import React, { useEffect, useRef } from 'react';

interface RupiahInputProps {
  value: string | number;
  onChange: (digits: string) => void;
  placeholder?: string;
  required?: boolean;
  min?: number;
  disabled?: boolean;
  className?: string;
  inputClassName?: string;
  id?: string;
}

/** Format digit string into Indonesian thousand-separated string, e.g. "150000" -> "150.000". */
export function formatRupiahDigits(value: string | number): string {
  if (value === '' || value === null || value === undefined) return '';
  const digits = String(value).replace(/\D/g, '');
  if (!digits) return '';
  return Number(digits).toLocaleString('id-ID');
}

/**
 * Currency input formatted in Indonesian Rupiah (`Rp` prefix + dot thousand separators).
 * Emits raw digit string (e.g. "150000" or "") on change and preserves caret position.
 */
export const RupiahInput: React.FC<RupiahInputProps> = ({
  value,
  onChange,
  placeholder = '0',
  required = false,
  min,
  disabled = false,
  className = '',
  inputClassName = '',
  id,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const pendingCaretDigits = useRef<number | null>(null);
  const displayValue = formatRupiahDigits(value);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;

    if (pendingCaretDigits.current !== null) {
      const targetDigits = pendingCaretDigits.current;
      pendingCaretDigits.current = null;
      let seen = 0;
      let pos = 0;
      while (pos < el.value.length && seen < targetDigits) {
        if (/\d/.test(el.value[pos])) seen += 1;
        pos += 1;
      }
      el.setSelectionRange(pos, pos);
    }

    // Apply HTML5 validity message cleanly when `min` is specified.
    const rawDigits = String(value ?? '').replace(/\D/g, '');
    if (rawDigits && min !== undefined && Number(rawDigits) < min) {
      el.setCustomValidity(`Nominal minimal Rp ${min.toLocaleString('id-ID')}`);
    } else {
      el.setCustomValidity('');
    }
  }, [displayValue, value, min]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawInput = e.target.value;
    const caret = e.target.selectionStart ?? rawInput.length;
    const digitsBeforeCaret = rawInput.slice(0, caret).replace(/\D/g, '').length;
    const rawDigits = rawInput.replace(/\D/g, '');
    pendingCaretDigits.current = digitsBeforeCaret;
    onChange(rawDigits);
  };

  return (
    <div
      className={`flex items-stretch w-full rounded-xs bg-slate-950 border border-slate-700 focus-within:border-sky-500 overflow-hidden ${
        disabled ? 'opacity-60' : ''
      } ${className}`}
    >
      <span className="inline-flex items-center px-2.5 bg-slate-900 border-r border-slate-700 text-xs font-semibold text-slate-400 select-none shrink-0">
        Rp
      </span>
      <input
        ref={inputRef}
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        required={required}
        disabled={disabled}
        placeholder={placeholder}
        value={displayValue}
        onChange={handleChange}
        className={`w-full min-w-0 px-3 py-2 bg-transparent text-slate-100 font-mono text-sm focus:outline-none ${inputClassName}`}
      />
    </div>
  );
};
