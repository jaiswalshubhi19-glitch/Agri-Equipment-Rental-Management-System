import type { LucideIcon } from 'lucide-react';

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="panel-reveal py-10 px-6 text-center space-y-2.5 flex flex-col items-center justify-center">
      <div className="w-10 h-10 rounded-xl bg-[var(--bg-subtle)] text-[var(--ink-muted)] flex items-center justify-center">
        <Icon className="w-5 h-5" />
      </div>
      <p className="text-sm font-medium text-[var(--ink-primary)]">{title}</p>
      {description && (
        <p className="text-xs text-[var(--ink-muted)] max-w-xs leading-relaxed">
          {description}
        </p>
      )}
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}
