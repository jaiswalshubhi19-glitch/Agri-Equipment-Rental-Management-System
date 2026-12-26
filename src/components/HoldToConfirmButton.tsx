import { useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';

export function HoldToConfirmButton({
  label,
  holdingLabel,
  disabled,
  durationMs = 1100,
  onConfirm,
}: {
  label: string;
  holdingLabel?: string;
  disabled?: boolean;
  durationMs?: number;
  onConfirm: () => void;
}) {
  const [progress, setProgress] = useState(0);
  const [holding, setHolding] = useState(false);
  const rafRef = useRef<number | null>(null);
  const startRef = useRef<number>(0);
  const triggeredRef = useRef(false);

  const stop = () => {
    setHolding(false);
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setProgress(0);
    triggeredRef.current = false;
  };

  const start = () => {
    if (disabled || holding) return;
    setHolding(true);
    triggeredRef.current = false;
    startRef.current = performance.now();

    const tick = (now: number) => {
      const pct = Math.min(1, (now - startRef.current) / durationMs);
      setProgress(pct);
      if (pct >= 1) {
        if (!triggeredRef.current) {
          triggeredRef.current = true;
          stop();
          onConfirm();
        }
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  return (
    <button
      type="button"
      disabled={disabled}
      onPointerDown={start}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onKeyDown={(e) => {
        if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) start();
      }}
      onKeyUp={(e) => {
        if (e.key === ' ' || e.key === 'Enter') stop();
      }}
      className="relative overflow-hidden inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--line-strong)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--state-crit)] select-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors hover:border-[var(--state-crit)]"
      aria-label={label}
    >
      <span
        className="absolute inset-y-0 left-0 bg-[var(--state-crit)]/18 pointer-events-none transition-none"
        style={{ width: `${Math.round(progress * 100)}%` }}
        aria-hidden="true"
      />
      <RotateCcw className="w-3.5 h-3.5 relative z-10" />
      <span className="relative z-10 whitespace-nowrap">
        {holding && holdingLabel ? holdingLabel : label}
      </span>
    </button>
  );
}
