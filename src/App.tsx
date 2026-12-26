import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard,
  PhoneIncoming,
  CalendarRange,
  Smartphone,
  Package,
  Wrench,
  ReceiptIndianRupee,
  Users,
  BarChart3,
  Settings,
  ExternalLink,
  Menu,
  X,
  Globe,
  Sun,
  Moon,
  LogOut,
  RotateCcw,
  ArrowLeft,
  Plus,
} from 'lucide-react';
import { apiRequest, clearAuthToken, setAuthToken } from './lib/api.ts';
import { SHORT_NAV, tr } from './lib/i18n.ts';
import {
  applyPreferencesToDom,
  loadPreferences,
  savePreferences,
  type UiPreferences,
} from './lib/preferences.ts';
import { ToastStack, type ToastMessage } from './components/Toast.tsx';
import { DemoDataModal } from './components/DemoDataModal.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { AppShellSkeleton, ViewSkeleton } from './components/Skeleton.tsx';
import { LoginView, type AccountSession, type AuthStatus } from './views/LoginView.tsx';
import type { DatabaseState, Language, UserRole } from './shared/types.ts';

// Code-split views by page for faster initial load
const OverviewView = lazy(() => import('./views/OverviewView.tsx').then((m) => ({ default: m.OverviewView })));
const IntakeView = lazy(() => import('./views/IntakeView.tsx').then((m) => ({ default: m.IntakeView })));
const ScheduleView = lazy(() => import('./views/ScheduleView.tsx').then((m) => ({ default: m.ScheduleView })));
const OperatorPwaView = lazy(() => import('./views/OperatorPwaView.tsx').then((m) => ({ default: m.OperatorPwaView })));
const ToolsView = lazy(() => import('./views/ToolsView.tsx').then((m) => ({ default: m.ToolsView })));
const MaintenanceView = lazy(() => import('./views/MaintenanceView.tsx').then((m) => ({ default: m.MaintenanceView })));
const BillingKhataView = lazy(() => import('./views/BillingKhataView.tsx').then((m) => ({ default: m.BillingKhataView })));
const FarmersView = lazy(() => import('./views/FarmersView.tsx').then((m) => ({ default: m.FarmersView })));
const AnalyticsView = lazy(() => import('./views/AnalyticsView.tsx').then((m) => ({ default: m.AnalyticsView })));
const SettingsView = lazy(() => import('./views/SettingsView.tsx').then((m) => ({ default: m.SettingsView })));
const FarmerPortalView = lazy(() => import('./views/FarmerPortalView.tsx').then((m) => ({ default: m.FarmerPortalView })));

type ViewId =
  | 'overview'
  | 'intake'
  | 'schedule'
  | 'operator'
  | 'tools'
  | 'maintenance'
  | 'billing'
  | 'farmers'
  | 'analytics'
  | 'settings'
  | 'portal';

type NavGroup = 'daily' | 'field' | 'finance';

const NAV_ITEMS: Array<{
  id: ViewId;
  group: NavGroup;
  icon: typeof LayoutDashboard;
  roles: UserRole[];
}> = [
  { id: 'overview', group: 'daily', icon: LayoutDashboard, roles: ['owner', 'manager', 'mechanic', 'storekeeper'] },
  { id: 'intake', group: 'daily', icon: PhoneIncoming, roles: ['owner', 'manager'] },
  { id: 'schedule', group: 'daily', icon: CalendarRange, roles: ['owner', 'manager'] },
  { id: 'portal', group: 'daily', icon: ExternalLink, roles: ['owner', 'manager', 'farmer'] },

  { id: 'operator', group: 'field', icon: Smartphone, roles: ['owner', 'manager', 'operator'] },
  { id: 'tools', group: 'field', icon: Package, roles: ['owner', 'manager', 'storekeeper'] },
  { id: 'maintenance', group: 'field', icon: Wrench, roles: ['owner', 'manager', 'mechanic'] },
  { id: 'farmers', group: 'field', icon: Users, roles: ['owner', 'manager'] },

  { id: 'billing', group: 'finance', icon: ReceiptIndianRupee, roles: ['owner', 'manager'] },
  { id: 'analytics', group: 'finance', icon: BarChart3, roles: ['owner'] },
  { id: 'settings', group: 'finance', icon: Settings, roles: ['owner', 'manager', 'operator', 'mechanic', 'storekeeper', 'farmer'] },
];

const GROUP_LABELS: Record<NavGroup, Record<Language, string>> = {
  daily: { en: 'Daily Work', hi: 'दैनिक कार्य' },
  field: { en: 'Field & Fleet', hi: 'खेत व मशीन' },
  finance: { en: 'Money & Setup', hi: 'हिसाब व सेटिंग्स' },
};

const ROLE_DEFAULT_VIEW: Record<UserRole, ViewId> = {
  owner: 'overview',
  manager: 'overview',
  operator: 'operator',
  mechanic: 'overview',
  storekeeper: 'overview',
  farmer: 'portal',
};

export default function App() {
  const [db, setDb] = useState<DatabaseState | null>(null);
  const [error, setError] = useState<string>('');
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [prefs, setPrefs] = useState<UiPreferences>(() => loadPreferences());
  // Keep session and Bearer token strictly in memory (never auto-login from localStorage)
  const [session, setSession] = useState<AccountSession | null>(null);
  const [view, setView] = useState<ViewId>('overview');
  const [viewHistory, setViewHistory] = useState<ViewId[]>([]);
  const [lang, setLang] = useState<Language>('en');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [demoModalOpen, setDemoModalOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Apply theme, accent, font, text size, motion immediately on mount and change
  useEffect(() => {
    applyPreferencesToDom(prefs);
    savePreferences(prefs);
  }, [prefs]);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const notify = useCallback((tone: 'ok' | 'error' | 'info', text: string) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-3), { id, tone, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const loadAuthStatus = useCallback(async () => {
    try {
      const status = await apiRequest<AuthStatus>('/api/auth/status');
      setAuthStatus(status);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach backend server.');
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    loadAuthStatus();
  }, [loadAuthStatus]);

  const handleLogout = useCallback(() => {
    clearAuthToken();
    setSession(null);
    setDb(null);
    setViewHistory([]);
    setMobileMenuOpen(false);
    try {
      window.history.replaceState(null, '', window.location.pathname);
    } catch {
      // ignore
    }
    loadAuthStatus();
  }, [loadAuthStatus]);

  const refresh = useCallback(async () => {
    try {
      const data = await apiRequest<DatabaseState>('/api/state');
      setDb(data);
      setError('');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to reach backend server.';
      if (/authentication required|session expired|invalid/i.test(message)) {
        handleLogout();
        notify('info', tr(lang, 'Your session ended. Please sign in again.', 'आपका सत्र समाप्त हो गया। कृपया पुनः लॉग इन करें।'));
        return;
      }
      setError(message);
    }
  }, [handleLogout, notify, lang]);

  useEffect(() => {
    if (session) {
      const allowed = NAV_ITEMS.filter((i) => i.roles.includes(session.role)).map((i) => i.id);
      if (!allowed.includes(view)) {
        setView(ROLE_DEFAULT_VIEW[session.role]);
      }
    }
  }, [session, view]);

  const navigateTo = useCallback(
    (nextView: ViewId) => {
      if (nextView === view) return;
      setViewHistory((prev) => [...prev.slice(-29), view]);
      setView(nextView);
      try {
        window.history.pushState({ dhartiView: nextView }, '', `#${nextView}`);
      } catch {
        // ignore history errors inside restricted iframes
      }
    },
    [view]
  );

  const goBack = useCallback(() => {
    if (viewHistory.length === 0) return;
    const previous = viewHistory[viewHistory.length - 1];
    setViewHistory((prev) => prev.slice(0, -1));
    setView(previous);
    try {
      window.history.replaceState({ dhartiView: previous }, '', `#${previous}`);
    } catch {
      // ignore history errors
    }
  }, [viewHistory]);

  // Keep browser/phone Back button in sync with in-app history
  useEffect(() => {
    if (!session) return;
    const onPopState = (e: PopStateEvent) => {
      const allowed = NAV_ITEMS.filter((i) => i.roles.includes(session.role)).map((i) => i.id);
      const stateView = e.state?.dhartiView as ViewId | undefined;
      if (stateView && allowed.includes(stateView)) {
        setView(stateView);
        setViewHistory((prev) => {
          const idx = prev.lastIndexOf(stateView);
          return idx >= 0 ? prev.slice(0, idx) : prev;
        });
      } else {
        setViewHistory((prev) => {
          if (prev.length === 0) return prev;
          const previous = prev[prev.length - 1];
          if (allowed.includes(previous)) setView(previous);
          return prev.slice(0, -1);
        });
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [session]);

  const handleAuthenticated = async (nextSession: AccountSession, token: string) => {
    setAuthToken(token);
    const startView = ROLE_DEFAULT_VIEW[nextSession.role];
    setSession(nextSession);
    setView(startView);
    setViewHistory([]);
    try {
      window.history.replaceState({ dhartiView: startView }, '', `#${startView}`);
    } catch {
      // ignore history errors
    }
    await refresh();
    await loadAuthStatus();
    notify('ok', tr(lang, `Signed in as ${nextSession.displayName}.`, `${nextSession.displayName} के रूप में प्रवेश हुआ।`));
  };

  // Close mobile drawer on Escape
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileMenuOpen]);

  const handleQuickThemeToggle = () => {
    const nextTheme = prefs.theme === 'dark' ? 'light' : 'dark';
    const doc = document as Document & { startViewTransition?: (cb: () => void) => void };
    if (doc.startViewTransition && prefs.motion !== 'reduced') {
      doc.startViewTransition(() => {
        setPrefs((p) => ({ ...p, theme: nextTheme }));
      });
    } else {
      setPrefs((p) => ({ ...p, theme: nextTheme }));
    }
  };

  if (error && !db && !session) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
        <div className="surface-card panel-reveal p-8 max-w-md text-center space-y-4">
          <h1 className="font-display text-2xl font-semibold">Dharti Agri Rentals</h1>
          <p className="text-sm text-[var(--state-crit)]">{error}</p>
          <button onClick={loadAuthStatus} className="btn-primary">
            <RotateCcw className="w-3.5 h-3.5" />
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  // Show Login / First-run Owner Setup when signed out (never fetch /api/state before auth)
  if (!session) {
    return (
      <>
        <LoginView
          authStatus={authStatus}
          loadingStatus={loadingStatus}
          lang={lang}
          onToggleLang={() => setLang((l) => (l === 'en' ? 'hi' : 'en'))}
          prefs={prefs}
          onToggleTheme={handleQuickThemeToggle}
          onAuthenticated={handleAuthenticated}
          onRefreshAuthStatus={loadAuthStatus}
          notify={notify}
        />
        <ToastStack
          toasts={toasts}
          onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
        />
      </>
    );
  }

  if (!db) {
    return <AppShellSkeleton />;
  }

  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(session.role));
  const groupedNav: Array<{ group: NavGroup; items: typeof visibleNav }> = (
    ['daily', 'field', 'finance'] as NavGroup[]
  )
    .map((g) => ({ group: g, items: visibleNav.filter((i) => i.group === g) }))
    .filter((entry) => entry.items.length > 0);

  const navCounts: Partial<Record<ViewId, number>> = {
    intake: db.enquiries.filter((e) => e.status === 'new' || e.status === 'draft_ready').length,
    schedule: db.bookings.filter((b) => b.status === 'requested').length,
    maintenance: db.breakdowns.filter((b) => b.status !== 'resolved').length,
    tools: db.tool_checkouts.filter(
      (c) => c.status === 'out' && new Date(`${c.due_date}T23:59:59`).getTime() < Date.now()
    ).length,
  };

  const renderSidebarNav = (closeOnPick = false) => (
    <nav aria-label={tr(lang, 'Primary navigation', 'मुख्य नेविगेशन')} className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
      {groupedNav.map(({ group, items }) => (
        <div key={group} className="space-y-1">
          <div className="px-3 text-xs font-medium text-[var(--ink-muted)] mb-1">
            {GROUP_LABELS[group][lang]}
          </div>
          {items.map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            const badgeCount = navCounts[item.id] || 0;
            return (
              <button
                key={item.id}
                onClick={() => {
                  navigateTo(item.id);
                  if (closeOnPick) setMobileMenuOpen(false);
                }}
                aria-current={active ? 'page' : undefined}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium whitespace-nowrap cursor-pointer transition-all duration-150 ${
                  active
                    ? 'bg-[var(--accent-forest)] text-[var(--accent-ink)]'
                    : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="truncate flex-1 text-left">{SHORT_NAV[item.id][lang]}</span>
                {badgeCount > 0 && (
                  <span
                    className={`font-mono-num text-[11px] font-semibold px-1.5 py-0.5 rounded ${
                      active
                        ? 'bg-white/20 text-[var(--accent-ink)]'
                        : 'bg-[var(--bg-subtle)] text-[var(--ink-primary)]'
                    }`}
                  >
                    {badgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      ))}
    </nav>
  );

  return (
    <div className="min-h-screen flex bg-[var(--bg-canvas)] text-[var(--ink-primary)] transition-colors duration-200">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] btn-primary text-xs"
      >
        {tr(lang, 'Skip to main content', 'मुख्य सामग्री पर जाएं')}
      </a>
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex lg:flex-col w-64 shrink-0 bg-[var(--bg-sidebar)] hairline-r sticky top-0 h-screen">
        <div className="px-5 h-16 flex items-center hairline-b shrink-0">
          <button
            onClick={() => navigateTo(ROLE_DEFAULT_VIEW[session.role])}
            className="flex items-center gap-2.5 font-display text-xl font-semibold tracking-tight text-[var(--ink-primary)] whitespace-nowrap cursor-pointer"
          >
            <img src="/icon.svg" alt="" width={26} height={26} className="rounded-md shrink-0" />
            <span>Dharti Agri</span>
          </button>
        </div>

        {renderSidebarNav(false)}

        <div className="p-4 hairline-t space-y-3 shrink-0">
          <div className="px-1">
            <div className="text-xs font-semibold text-[var(--ink-primary)] truncate">
              {session.displayName}
            </div>
            <div className="text-[11px] text-[var(--ink-muted)] capitalize">
              {session.role} view
            </div>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => setLang((l) => (l === 'en' ? 'hi' : 'en'))}
              className="btn-secondary flex-1 py-1.5 px-2 text-xs"
            >
              <Globe className="w-3.5 h-3.5" />
              {lang === 'en' ? 'हिन्दी' : 'EN'}
            </button>
            <button
              onClick={handleLogout}
              className="btn-secondary flex-1 py-1.5 px-2 text-xs"
              title="Switch account"
            >
              <LogOut className="w-3.5 h-3.5" />
              {tr(lang, 'Switch', 'बदलें')}
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex panel-reveal">
          <div className="fixed inset-0 bg-black/40" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative w-64 max-w-[82vw] bg-[var(--bg-sidebar)] h-full flex flex-col z-10 shadow-xl">
            <div className="px-5 h-14 flex items-center justify-between hairline-b">
              <span className="flex items-center gap-2 font-display text-lg font-semibold">
                <img src="/icon.svg" alt="" width={22} height={22} className="rounded shrink-0" />
                <span>Dharti Agri</span>
              </span>
              <button onClick={() => setMobileMenuOpen(false)} className="p-2 -mr-1.5 rounded-lg hover:bg-[var(--bg-subtle)] cursor-pointer" aria-label="Close menu">
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderSidebarNav(true)}
            <div className="p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] hairline-t space-y-2">
              <div className="text-xs font-semibold truncate">{session.displayName} · <span className="capitalize font-normal text-[var(--ink-muted)]">{session.role}</span></div>
              <div className="flex gap-2">
                <button
                  onClick={() => setLang((l) => (l === 'en' ? 'hi' : 'en'))}
                  className="btn-secondary flex-1 py-2 px-2 text-xs"
                >
                  <Globe className="w-3.5 h-3.5" />
                  {lang === 'en' ? 'हिन्दी' : 'EN'}
                </button>
                <button onClick={handleLogout} className="btn-secondary flex-1 py-2 px-2 text-xs">
                  <LogOut className="w-3.5 h-3.5" />
                  {tr(lang, 'Switch', 'बदलें')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="no-print sticky top-0 z-30 h-14 px-4 sm:px-8 flex items-center justify-between gap-4 bg-[var(--bg-canvas)]/92 backdrop-blur-md hairline-b">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-md hover:bg-[var(--bg-subtle)] cursor-pointer"
              aria-label="Open menu"
              aria-expanded={mobileMenuOpen}
            >
              <Menu className="w-5 h-5" />
            </button>
            {viewHistory.length > 0 && (() => {
              const prevView = viewHistory[viewHistory.length - 1];
              const prevLabel = SHORT_NAV[prevView][lang];
              return (
                <div className="flex items-center gap-2 min-w-0 panel-reveal">
                  <button
                    type="button"
                    onClick={goBack}
                    title={tr(lang, `Back to ${prevLabel}`, `${prevLabel} पर वापस जाएं`)}
                    className="btn-secondary py-1 px-2.5 text-xs gap-1.5"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span className="sm:hidden">{tr(lang, 'Back', 'वापस')}</span>
                    <span className="hidden sm:inline max-w-[140px] truncate">{prevLabel}</span>
                  </button>
                  <span className="text-[var(--ink-muted)] text-xs select-none" aria-hidden="true">/</span>
                </div>
              );
            })()}
            <span className="text-sm font-medium text-[var(--ink-primary)] truncate whitespace-nowrap">
              {SHORT_NAV[view][lang]}
            </span>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              onClick={handleQuickThemeToggle}
              className="p-2.5 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors"
              aria-label="Toggle dark/light theme"
            >
              {prefs.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            {(session.role === 'owner' || session.role === 'manager') && view !== 'intake' && (
              <button
                onClick={() => navigateTo('intake')}
                className="btn-primary py-1.5 px-3.5 text-xs"
              >
                {tr(lang, 'New Booking', 'नई बुकिंग')}
              </button>
            )}
          </div>
        </header>

        {/* Smooth keyed transition wrapper with ErrorBoundary + Suspense skeleton */}
        <main
          id="main-content"
          tabIndex={-1}
          className={`flex-1 px-4 sm:px-8 py-6 sm:py-8 max-w-[1320px] w-full mx-auto focus:outline-none ${
            session.role === 'owner'
              ? 'pb-[calc(4.5rem+env(safe-area-inset-bottom))]'
              : 'pb-[calc(2rem+env(safe-area-inset-bottom))]'
          }`}
        >
          <ErrorBoundary fallbackTitle={tr(lang, 'Section failed to load', 'यह भाग लोड नहीं हो सका')}>
            <Suspense fallback={<ViewSkeleton />}>
              <div key={`${session.role}-${view}`} className="view-enter">
                {view === 'overview' && (
                  <OverviewView
                    db={db}
                    lang={lang}
                    role={session.role}
                    onNavigate={(v) => navigateTo(v as ViewId)}
                  />
                )}
                {view === 'intake' && (
                  <IntakeView db={db} lang={lang} onRefresh={refresh} notify={notify} />
                )}
                {view === 'schedule' && (
                  <ScheduleView db={db} lang={lang} onRefresh={refresh} notify={notify} />
                )}
                {view === 'operator' && (
                  <OperatorPwaView
                    db={db}
                    lang={lang}
                    onRefresh={refresh}
                    notify={notify}
                  />
                )}
                {view === 'tools' && (
                  <ToolsView db={db} lang={lang} onRefresh={refresh} notify={notify} />
                )}
                {view === 'maintenance' && (
                  <MaintenanceView db={db} lang={lang} onRefresh={refresh} notify={notify} />
                )}
                {view === 'billing' && (
                  <BillingKhataView db={db} lang={lang} onRefresh={refresh} notify={notify} />
                )}
                {view === 'farmers' && (
                  <FarmersView db={db} lang={lang} onRefresh={refresh} notify={notify} />
                )}
                {view === 'analytics' && (
                  <AnalyticsView db={db} lang={lang} onRefresh={refresh} notify={notify} />
                )}
                {view === 'settings' && (
                  <SettingsView
                    db={db}
                    lang={lang}
                    role={session.role}
                    prefs={prefs}
                    authStatus={authStatus}
                    onUpdatePrefs={setPrefs}
                    onRefresh={refresh}
                    onRefreshAuthStatus={loadAuthStatus}
                    onTokenRotated={(token) => setAuthToken(token)}
                    notify={notify}
                  />
                )}
                {view === 'portal' && (
                  <FarmerPortalView
                    db={db}
                    lang={lang}
                    lockedFarmerId={session.role === 'farmer' ? session.farmerId : undefined}
                  />
                )}
              </div>
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>

      {session.role === 'owner' && (
        <div className="no-print fixed bottom-5 right-5 z-30 pb-[env(safe-area-inset-bottom)]">
          <button
            type="button"
            onClick={() => setDemoModalOpen(true)}
            aria-label={tr(lang, 'Edit local demo data', 'स्थानीय डेमो डेटा संपादित करें')}
            className="btn-secondary min-h-[40px] px-3.5 text-xs shadow-sm"
          >
            <Plus className="w-4 h-4 text-[var(--accent-forest)]" />
            <span>{tr(lang, 'Demo Data', 'डेमो डेटा')}</span>
          </button>
        </div>
      )}

      {demoModalOpen && session.role === 'owner' && (
        <DemoDataModal
          db={db}
          lang={lang}
          onClose={() => setDemoModalOpen(false)}
          onSaved={refresh}
          notify={notify}
        />
      )}

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}
