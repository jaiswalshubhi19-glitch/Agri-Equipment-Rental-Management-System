import { useState } from 'react';
import { Eye, EyeOff, Copy, Check } from 'lucide-react';
import { copyToClipboard, maskUpiId } from '../data/upi.ts';
import type { Language } from '../shared/types.ts';
import { tr } from '../lib/i18n.ts';

export function UpiDisplay({
  upiId,
  lang = 'en',
  showCopy = true,
  className = '',
}: {
  upiId?: string;
  lang?: Language;
  showCopy?: boolean;
  className?: string;
}) {
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!upiId || !upiId.trim()) {
    return <span className={`text-xs text-[var(--ink-muted)] ${className}`}>—</span>;
  }

  const handleCopy = async () => {
    const ok = await copyToClipboard(upiId);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <span className={`inline-flex items-center gap-1.5 font-mono-num text-xs ${className}`}>
      <span className="text-[var(--ink-primary)] select-all">
        {revealed ? upiId : maskUpiId(upiId)}
      </span>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setRevealed((v) => !v);
        }}
        className="p-1 rounded hover:bg-[var(--bg-subtle)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer transition-colors"
        aria-label={revealed ? tr(lang, 'Hide UPI ID', 'UPI छुपाएं') : tr(lang, 'Reveal UPI ID', 'UPI दिखाएं')}
        title={revealed ? tr(lang, 'Hide UPI ID', 'UPI छुपाएं') : tr(lang, 'Reveal UPI ID', 'UPI दिखाएं')}
      >
        {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
      </button>
      {showCopy && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void handleCopy();
          }}
          className="p-1 rounded hover:bg-[var(--bg-subtle)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer transition-colors"
          aria-label={copied ? tr(lang, 'Copied UPI ID', 'UPI कॉपी हुआ') : tr(lang, 'Copy UPI ID', 'UPI कॉपी करें')}
          title={copied ? tr(lang, 'Copied!', 'कॉपी हो गया!') : tr(lang, 'Copy UPI ID', 'UPI कॉपी करें')}
        >
          {copied ? <Check className="w-3.5 h-3.5 text-[var(--state-ok)]" /> : <Copy className="w-3.5 h-3.5" />}
        </button>
      )}
    </span>
  );
}
