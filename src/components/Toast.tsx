import { CheckCircle2, AlertCircle, X } from 'lucide-react';

export interface ToastMessage {
  id: number;
  tone: 'ok' | 'error' | 'info';
  text: string;
}

export function ToastStack({
  toasts,
  onDismiss,
}: {
  toasts: ToastMessage[];
  onDismiss: (id: number) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div
      className="no-print fixed top-16 left-4 right-4 sm:left-auto sm:right-5 sm:w-96 z-50 flex flex-col gap-2 pointer-events-none"
      aria-live="polite"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className="pointer-events-auto flex items-start gap-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--line-strong)] px-3.5 py-2.5 text-sm shadow-sm"
        >
          {t.tone === 'error' ? (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[var(--state-crit)]" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[var(--state-ok)]" />
          )}
          <span className="flex-1 text-[var(--ink-primary)] leading-snug">{t.text}</span>
          <button
            onClick={() => onDismiss(t.id)}
            className="text-[var(--ink-muted)] hover:text-[var(--ink-primary)] p-0.5 cursor-pointer"
            aria-label="Dismiss notification"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
