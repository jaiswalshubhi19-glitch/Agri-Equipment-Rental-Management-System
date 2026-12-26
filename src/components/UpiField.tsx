import { CheckCircle2, AlertCircle } from 'lucide-react';
import { validateUpiId } from '../data/upi.ts';
import type { Language } from '../shared/types.ts';
import { tr } from '../lib/i18n.ts';

export function UpiField({
  value,
  onChange,
  lang = 'en',
  required = false,
  id = 'upi-id-input',
  label,
  placeholder = 'e.g. ramesh.patel@okicici',
  compact = false,
}: {
  value: string;
  onChange: (next: string) => void;
  lang?: Language;
  required?: boolean;
  id?: string;
  label?: string;
  placeholder?: string;
  compact?: boolean;
}) {
  const hasValue = value.trim().length > 0;
  const validation = validateUpiId(value, required);
  const showError = hasValue && !validation.valid;
  const showSuccess = hasValue && validation.valid;

  return (
    <div className="space-y-1">
      {label !== '' && (
        <label htmlFor={id} className="block text-xs font-medium text-[var(--ink-secondary)]">
          {label || tr(lang, 'UPI ID', 'UPI आईडी')}
          {required && <span className="text-[var(--state-crit)] ml-0.5">*</span>}
        </label>
      )}
      <div className="relative">
        <input
          id={id}
          type="text"
          autoComplete="off"
          spellCheck={false}
          required={required}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          aria-invalid={showError ? 'true' : undefined}
          aria-describedby={`${id}-feedback`}
          className={`field-input font-mono-num pr-9 ${compact ? 'text-xs py-1.5' : 'text-sm'} ${
            showError
              ? 'border-[var(--state-crit)] focus:border-[var(--state-crit)]'
              : showSuccess
              ? 'border-[var(--state-ok)] focus:border-[var(--state-ok)]'
              : ''
          }`}
        />
        {showSuccess && (
          <CheckCircle2
            className="w-4 h-4 text-[var(--state-ok)] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
        )}
        {showError && (
          <AlertCircle
            className="w-4 h-4 text-[var(--state-crit)] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
        )}
      </div>
      <div id={`${id}-feedback`} className="min-h-[14px]">
        {showError && (
          <p className="text-[11px] text-[var(--state-crit)]" role="alert">
            {tr(
              lang,
              'Invalid UPI ID format (use handle@bank, e.g. name@okicici).',
              'अमान्य UPI ID (उदाहरण: name@okicici)।'
            )}
          </p>
        )}
        {showSuccess && (
          <p className="text-[11px] text-[var(--state-ok)]">
            {tr(lang, 'Valid UPI ID', 'सही UPI ID')}
          </p>
        )}
      </div>
    </div>
  );
}
