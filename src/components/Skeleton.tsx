export function SkeletonBlock({ className = '' }: { className?: string }) {
  return <div className={`skeleton-shimmer rounded-lg ${className}`} aria-hidden="true" />;
}

export function AppShellSkeleton() {
  return (
    <div
      className="min-h-screen flex bg-[var(--bg-canvas)] text-[var(--ink-primary)]"
      aria-busy="true"
      aria-label="Loading application"
    >
      <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 bg-[var(--bg-sidebar)] hairline-r p-4 gap-5">
        <SkeletonBlock className="h-7 w-32" />
        <div className="space-y-2.5 pt-2">
          <SkeletonBlock className="h-3 w-20" />
          <SkeletonBlock className="h-9 w-full" />
          <SkeletonBlock className="h-9 w-full" />
          <SkeletonBlock className="h-9 w-full" />
        </div>
        <div className="space-y-2.5">
          <SkeletonBlock className="h-3 w-24" />
          <SkeletonBlock className="h-9 w-full" />
          <SkeletonBlock className="h-9 w-full" />
        </div>
      </aside>
      <div className="flex-1 flex flex-col">
        <div className="h-14 px-6 flex items-center justify-between hairline-b">
          <SkeletonBlock className="h-4 w-28" />
          <SkeletonBlock className="h-8 w-28" />
        </div>
        <main className="p-6 sm:p-8 max-w-[1320px] w-full mx-auto space-y-6">
          <div className="space-y-2 pb-5 hairline-b">
            <SkeletonBlock className="h-8 w-64" />
            <SkeletonBlock className="h-4 w-96 max-w-full" />
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <SkeletonBlock className="h-24 w-full" />
            <SkeletonBlock className="h-24 w-full" />
            <SkeletonBlock className="h-24 w-full" />
            <SkeletonBlock className="h-24 w-full" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <SkeletonBlock className="h-36 w-full" />
            <SkeletonBlock className="h-36 w-full" />
            <SkeletonBlock className="h-36 w-full" />
          </div>
        </main>
      </div>
    </div>
  );
}

export function ViewSkeleton() {
  return (
    <div className="space-y-6 view-enter" aria-busy="true" aria-label="Loading section">
      <div className="space-y-2 pb-5 hairline-b">
        <SkeletonBlock className="h-8 w-56" />
        <SkeletonBlock className="h-4 w-80 max-w-full" />
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <SkeletonBlock className="h-24 w-full" />
        <SkeletonBlock className="h-24 w-full" />
        <SkeletonBlock className="h-24 w-full" />
        <SkeletonBlock className="h-24 w-full" />
      </div>
      <SkeletonBlock className="h-56 w-full" />
    </div>
  );
}
