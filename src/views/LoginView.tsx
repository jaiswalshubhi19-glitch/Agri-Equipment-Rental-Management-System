import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  ClipboardList,
  Smartphone,
  Wrench,
  Package,
  UserCheck,
  Globe,
  Sun,
  Moon,
  Info,
  Eye,
  EyeOff,
  Lock,
  RotateCcw,
  Users,
  Search,
  X,
  Plus,
} from 'lucide-react';
import { DemoDataModal } from '../components/DemoDataModal.tsx';
import { RoleGuideModal } from '../components/RoleGuideModal.tsx';
import { apiRequest, setAuthToken } from '../lib/api.ts';
import type { DatabaseState, Language, UserRole } from '../shared/types.ts';
import type { UiPreferences } from '../lib/preferences.ts';
import { tr } from '../lib/i18n.ts';

export interface AccountSession {
  role: UserRole;
  displayName: string;
  farmerId?: string;
}

export interface AuthStatus {
  ownerConfigured: boolean;
  usingDefaultDemoPassword?: boolean;
  envManaged: boolean;
  whatsappConfigured?: boolean;
  whatsappEnvManaged?: boolean;
  geminiConfigured?: boolean;
  geminiEnvManaged?: boolean;
  businessName: string;
  staffConfigured: Record<Exclude<UserRole, 'owner'>, boolean>;
}

const ROLES: Array<{
  role: UserRole;
  labelEn: string;
  labelHi: string;
  icon: typeof Briefcase;
}> = [
  { role: 'owner', labelEn: 'Owner', labelHi: 'मालिक', icon: Briefcase },
  { role: 'manager', labelEn: 'Manager', labelHi: 'मैनेजर', icon: ClipboardList },
  { role: 'operator', labelEn: 'Operator', labelHi: 'ऑपरेटर', icon: Smartphone },
  { role: 'mechanic', labelEn: 'Mechanic', labelHi: 'मैकेनिक', icon: Wrench },
  { role: 'storekeeper', labelEn: 'Store', labelHi: 'स्टोर', icon: Package },
  { role: 'farmer', labelEn: 'Farmer', labelHi: 'किसान', icon: UserCheck },
];

export function LoginView({
  authStatus,
  loadingStatus,
  lang,
  onToggleLang,
  prefs,
  onToggleTheme,
  onAuthenticated,
  onRefreshAuthStatus,
  notify,
}: {
  authStatus: AuthStatus | null;
  loadingStatus: boolean;
  lang: Language;
  onToggleLang: () => void;
  prefs: UiPreferences;
  onToggleTheme: () => void;
  onAuthenticated: (session: AccountSession, token: string) => void;
  onRefreshAuthStatus?: () => Promise<void>;
  notify?: (tone: 'ok' | 'error' | 'info', text: string) => void;
}) {
  const [role, setRole] = useState<UserRole>('owner');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resettingDemo, setResettingDemo] = useState(false);
  const [errorText, setErrorText] = useState('');
  const [guideOpen, setGuideOpen] = useState(false);

  // Full farmer directory for Farmer sign-in table picker
  interface FarmerDirectoryEntry {
    id: string;
    name: string;
    phone: string;
    village: string;
    village_hi: string;
    fields_count: number;
  }
  const [farmersList, setFarmersList] = useState<FarmerDirectoryEntry[]>([]);
  const [loadingFarmers, setLoadingFarmers] = useState(false);
  const [farmerPickerOpen, setFarmerPickerOpen] = useState(false);
  const [farmerQuery, setFarmerQuery] = useState('');

  // Bottom-right Demo Data editor state (Owner-authenticated)
  const [demoAuthOpen, setDemoAuthOpen] = useState(false);
  const [demoPass, setDemoPass] = useState('');
  const [demoAuthBusy, setDemoAuthBusy] = useState(false);
  const [demoAuthError, setDemoAuthError] = useState('');
  const [demoDb, setDemoDb] = useState<DatabaseState | null>(null);

  const fetchFarmers = useCallback(async () => {
    setLoadingFarmers(true);
    try {
      const res = await apiRequest<{ farmers: FarmerDirectoryEntry[] }>('/api/auth/farmers');
      setFarmersList(res.farmers || []);
    } catch {
      setFarmersList([]);
    } finally {
      setLoadingFarmers(false);
    }
  }, []);

  useEffect(() => {
    fetchFarmers();
  }, [fetchFarmers]);

  const handleOpenDemoEditor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!demoPass) {
      setDemoAuthError(tr(lang, 'Enter Owner password.', 'मालिक पासवर्ड दर्ज करें।'));
      return;
    }
    setDemoAuthBusy(true);
    setDemoAuthError('');
    try {
      const loginRes = await apiRequest<{ token: string }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ role: 'owner', displayName: 'Owner', password: demoPass }),
      });
      setAuthToken(loginRes.token);
      const state = await apiRequest<DatabaseState>('/api/state');
      setDemoAuthOpen(false);
      setDemoPass('');
      setDemoDb(state);
    } catch (err) {
      setAuthToken(null);
      setDemoAuthError(err instanceof Error ? err.message : 'Unable to open Demo Data Editor.');
    } finally {
      setDemoAuthBusy(false);
    }
  };

  const selectedFarmerRecord = useMemo(() => {
    const cleanPhone = phone.replace(/\D/g, '').slice(-10);
    if (cleanPhone.length < 10) return null;
    return farmersList.find((f) => f.phone.replace(/\D/g, '').slice(-10) === cleanPhone) || null;
  }, [farmersList, phone]);

  const filteredFarmers = useMemo(() => {
    const q = farmerQuery.trim().toLowerCase();
    if (!q) return farmersList;
    return farmersList.filter(
      (f) =>
        f.name.toLowerCase().includes(q) ||
        f.village.toLowerCase().includes(q) ||
        f.village_hi.toLowerCase().includes(q) ||
        f.phone.includes(q)
    );
  }, [farmersList, farmerQuery]);

  const handleForgotDemoReset = async () => {
    setResettingDemo(true);
    setErrorText('');
    try {
      await apiRequest('/api/auth/forgot-demo-reset', { method: 'POST' });
      await onRefreshAuthStatus?.();
      setPassword('');
      notify?.(
        'ok',
        tr(
          lang,
          'Owner password reset to temporary demo password: 1234',
          'मालिक पासवर्ड अस्थायी डेमो पासवर्ड 1234 पर रीसेट हो गया।'
        )
      );
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setResettingDemo(false);
    }
  };

  const staffPassConfigured =
    role !== 'owner' && authStatus ? authStatus.staffConfigured[role] : true;
  const requiresPassword =
    role === 'owner' || role === 'manager' || staffPassConfigured;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorText('');
    if (requiresPassword && !password) {
      setErrorText(tr(lang, 'Please enter your password.', 'कृपया अपना पासवर्ड दर्ज करें।'));
      return;
    }
    if (role === 'farmer' && phone.replace(/\D/g, '').length < 10) {
      setErrorText(
        tr(
          lang,
          'Enter your registered 10-digit mobile number.',
          'अपना पंजीकृत 10-अंकों का मोबाइल नंबर दर्ज करें।'
        )
      );
      return;
    }
    setSubmitting(true);
    try {
      const chosen = ROLES.find((r) => r.role === role);
      const displayName = chosen ? (lang === 'hi' ? chosen.labelHi : chosen.labelEn) : 'User';
      const res = await apiRequest<{
        token: string;
        role: UserRole;
        displayName: string;
        farmerId?: string;
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          role,
          displayName,
          ...(requiresPassword ? { password } : {}),
          ...(role === 'farmer' ? { phone } : {}),
        }),
      });
      setPassword('');
      onAuthenticated(
        { role: res.role, displayName: res.displayName, farmerId: res.farmerId },
        res.token
      );
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--ink-primary)] transition-colors">
      <div className="flex justify-end items-center gap-2 px-5 py-4">
        <button
          onClick={onToggleTheme}
          className="btn-secondary py-1.5 px-2.5 text-xs"
          aria-label="Toggle theme"
        >
          {prefs.theme === 'dark' ? (
            <Sun className="w-3.5 h-3.5" />
          ) : (
            <Moon className="w-3.5 h-3.5" />
          )}
        </button>
        <button onClick={onToggleLang} className="btn-secondary py-1.5 px-2.5 text-xs">
          <Globe className="w-3.5 h-3.5" />
          {lang === 'en' ? 'हिन्दी' : 'EN'}
        </button>
      </div>

      <main className="flex-1 flex items-center justify-center px-4 pb-16">
        {loadingStatus ? (
          <div className="surface-card w-full max-w-sm p-7 text-center text-sm text-[var(--ink-muted)]">
            {tr(lang, 'Checking workspace security…', 'सुरक्षा स्थिति जांची जा रही है…')}
          </div>
        ) : (
          <form
            onSubmit={handleLogin}
            className="surface-card panel-reveal w-full max-w-sm p-6 sm:p-7 space-y-5"
          >
            <div className="text-center space-y-1.5">
              <div className="mx-auto w-11 h-11 rounded-xl overflow-hidden shadow-xs border border-[var(--line-hairline)]">
                <img src="/icon.svg" alt="" width={44} height={44} className="w-full h-full" />
              </div>
              <h1 className="font-display text-2xl font-semibold tracking-tight pt-0.5">
                {authStatus?.businessName || 'Dharti Agri'}
              </h1>
              <p className="text-xs text-[var(--ink-secondary)]">
                {tr(lang, 'Select a role to sign in', 'प्रवेश के लिए भूमिका चुनें')}
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {ROLES.map((item) => {
                const Icon = item.icon;
                const active = role === item.role;
                const locked =
                  item.role === 'owner' ||
                  item.role === 'manager' ||
                  Boolean(authStatus?.staffConfigured[item.role]);
                return (
                  <button
                    key={item.role}
                    type="button"
                    onClick={() => {
                      setRole(item.role);
                      setErrorText('');
                    }}
                    className={`relative flex flex-col items-center justify-center gap-1.5 py-3 px-2 rounded-lg border text-xs font-medium cursor-pointer transition-all duration-150 ${
                      active
                        ? 'bg-[var(--accent-forest)] border-[var(--accent-forest)] text-[var(--accent-ink)]'
                        : 'bg-[var(--bg-surface)] border-[var(--line-hairline)] text-[var(--ink-secondary)] hover:border-[var(--line-strong)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    {locked && (
                      <Lock
                        className={`w-2.5 h-2.5 absolute top-1.5 right-1.5 ${
                          active ? 'opacity-80' : 'opacity-45'
                        }`}
                        aria-hidden="true"
                      />
                    )}
                    <Icon className="w-4 h-4" />
                    <span className="truncate">{lang === 'hi' ? item.labelHi : item.labelEn}</span>
                  </button>
                );
              })}
            </div>

            <div className="space-y-3">
              {role === 'farmer' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="farmer-phone-input"
                      className="text-xs font-medium text-[var(--ink-secondary)]"
                    >
                      {tr(lang, 'Mobile number', 'मोबाइल नंबर')}
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setFarmerQuery('');
                        setFarmerPickerOpen(true);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-forest)] hover:underline cursor-pointer"
                    >
                      <Users className="w-3.5 h-3.5" />
                      {loadingFarmers
                        ? tr(lang, 'Loading list…', 'लोड हो रहा…')
                        : tr(
                            lang,
                            `Choose from list (${farmersList.length})`,
                            `सूची से चुनें (${farmersList.length})`
                          )}
                    </button>
                  </div>
                  <input
                    id="farmer-phone-input"
                    type="tel"
                    inputMode="numeric"
                    className="field-input font-mono-num text-sm"
                    autoComplete="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="5550100001"
                    required
                  />
                  {selectedFarmerRecord && (
                    <div className="flex items-center justify-between text-xs text-[var(--accent-forest)] bg-[var(--accent-forest-soft)] rounded-md px-2.5 py-1.5">
                      <span className="font-medium truncate">{selectedFarmerRecord.name}</span>
                      <span className="text-[11px] opacity-85 shrink-0">
                        {lang === 'hi' ? selectedFarmerRecord.village_hi : selectedFarmerRecord.village}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {requiresPassword ? (
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[var(--ink-secondary)]">
                    {role === 'owner'
                      ? tr(lang, 'Owner password', 'मालिक पासवर्ड')
                      : role === 'manager'
                      ? tr(lang, 'Manager passcode (or Owner password)', 'मैनेजर पासकोड (या मालिक पासवर्ड)')
                      : tr(lang, 'Role passcode (or Owner password)', 'भूमिका पासकोड (या मालिक पासवर्ड)')}
                  </span>
                  <div className="relative">
                    <input
                      type={showPass ? 'text' : 'password'}
                      className="field-input pr-9 text-sm"
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((s) => !s)}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
                      aria-label={showPass ? 'Hide password' : 'Show password'}
                    >
                      {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {authStatus?.usingDefaultDemoPassword && !authStatus?.envManaged && (role === 'owner' || (role === 'manager' && !staffPassConfigured)) && (
                    <p className="text-[11px] text-[var(--accent-forest)] font-medium">
                      {tr(lang, 'Demo password: 1234', 'डेमो पासवर्ड: 1234')}
                    </p>
                  )}
                  {role === 'manager' && !staffPassConfigured && !authStatus?.usingDefaultDemoPassword && (
                    <p className="text-[11px] text-[var(--ink-muted)]">
                      {tr(lang, 'Uses Owner password', 'मालिक पासवर्ड उपयोग होता है')}
                    </p>
                  )}
                </label>
              ) : (
                <p className="text-[11px] text-[var(--ink-muted)]">
                  {role === 'farmer'
                    ? tr(
                        lang,
                        'No password needed — enter mobile number or pick from list.',
                        'पासवर्ड की आवश्यकता नहीं — नंबर डालें या सूची से चुनें।'
                      )
                    : tr(
                        lang,
                        'No password needed — tap below to open workspace.',
                        'पासवर्ड की आवश्यकता नहीं — कार्यक्षेत्र खोलने हेतु नीचे दबाएं।'
                      )}
                </p>
              )}
            </div>

            {errorText && (
              <p className="text-xs text-[var(--state-crit)] bg-[var(--state-crit-bg)] rounded-lg px-3 py-2">
                {errorText}
              </p>
            )}

            <button type="submit" disabled={submitting} className="btn-primary w-full py-2.5 text-sm">
              {requiresPassword && <Lock className="w-4 h-4" />}
              {submitting
                ? tr(lang, 'Opening…', 'खुल रहा…')
                : requiresPassword
                ? tr(lang, 'Sign In', 'प्रवेश करें')
                : role === 'farmer'
                ? tr(lang, 'View My Account', 'मेरा खाता देखें')
                : tr(lang, 'Open Workspace', 'कार्यक्षेत्र खोलें')}
            </button>

            {role === 'owner' && !authStatus?.envManaged && !authStatus?.usingDefaultDemoPassword && (
              <div className="text-center pt-1">
                <button
                  type="button"
                  disabled={resettingDemo}
                  onClick={handleForgotDemoReset}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--accent-forest)] cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  {resettingDemo
                    ? tr(lang, 'Resetting…', 'रीसेट हो रहा…')
                    : tr(lang, 'Forgot password? Reset to temporary (1234)', 'पासवर्ड भूल गए? 1234 पर रीसेट करें')}
                </button>
              </div>
            )}
          </form>
        )}
      </main>

      {/* Bottom-right Demo Data + Role Guide buttons */}
      <div className="fixed bottom-5 right-5 z-30 pb-[env(safe-area-inset-bottom)] flex items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setDemoPass('');
            setDemoAuthError('');
            setDemoAuthOpen(true);
          }}
          aria-label={tr(lang, 'Edit local demo data', 'स्थानीय डेमो डेटा संपादित करें')}
          className="btn-secondary min-h-[40px] px-3.5 text-xs shadow-sm"
        >
          <Plus className="w-4 h-4 text-[var(--accent-forest)]" />
          <span>{tr(lang, 'Demo Data', 'डेमो डेटा')}</span>
        </button>
        <button
          type="button"
          onClick={() => setGuideOpen(true)}
          aria-label={tr(lang, 'Open role guide', 'भूमिका मार्गदर्शिका खोलें')}
          className="btn-secondary min-h-[40px] px-3.5 text-xs shadow-sm"
        >
          <Info className="w-4 h-4 text-[var(--accent-forest)]" />
          <span>{tr(lang, 'Role Guide', 'भूमिका गाइड')}</span>
        </button>
      </div>

      {demoAuthOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
          onClick={() => setDemoAuthOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label={tr(lang, 'Unlock Demo Data Editor', 'डेमो डेटा संपादक खोलें')}
        >
          <form
            onSubmit={handleOpenDemoEditor}
            onClick={(e) => e.stopPropagation()}
            className="surface-card w-full max-w-xs p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold flex items-center gap-2">
                <Plus className="w-4 h-4 text-[var(--accent-forest)]" />
                {tr(lang, 'Local Demo Data', 'स्थानीय डेमो डेटा')}
              </h2>
              <button
                type="button"
                onClick={() => setDemoAuthOpen(false)}
                className="btn-secondary p-1"
                aria-label={tr(lang, 'Close', 'बंद करें')}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--ink-secondary)]">
                {tr(lang, 'Owner password to edit data', 'डेटा बदलने के लिए मालिक पासवर्ड')}
              </span>
              <input
                type="password"
                autoFocus
                autoComplete="current-password"
                className="field-input text-sm"
                value={demoPass}
                onChange={(e) => setDemoPass(e.target.value)}
                placeholder={authStatus?.usingDefaultDemoPassword ? '1234' : '••••••••'}
                required
              />
            </label>
            {authStatus?.usingDefaultDemoPassword && !authStatus?.envManaged && (
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[var(--accent-forest)] font-medium">
                  {tr(lang, 'Demo password: 1234', 'डेमो पासवर्ड: 1234')}
                </span>
                <button
                  type="button"
                  onClick={() => setDemoPass('1234')}
                  className="text-[var(--accent-forest)] underline font-medium cursor-pointer"
                >
                  {tr(lang, 'Use 1234', '1234 भरें')}
                </button>
              </div>
            )}
            {demoAuthError && (
              <p className="text-xs text-[var(--state-crit)] bg-[var(--state-crit-bg)] rounded-lg px-2.5 py-1.5">
                {demoAuthError}
              </p>
            )}
            <button type="submit" disabled={demoAuthBusy} className="btn-primary w-full py-2 text-xs">
              <Lock className="w-3.5 h-3.5" />
              {demoAuthBusy
                ? tr(lang, 'Opening Editor…', 'खुल रहा…')
                : tr(lang, 'Open Demo Data Editor', 'डेटा संपादक खोलें')}
            </button>
          </form>
        </div>
      )}

      {demoDb && (
        <DemoDataModal
          db={demoDb}
          lang={lang}
          onClose={() => {
            setDemoDb(null);
            setAuthToken(null);
          }}
          onSaved={async () => {
            try {
              const latest = await apiRequest<DatabaseState>('/api/state');
              setDemoDb(latest);
            } catch {}
            await fetchFarmers();
            await onRefreshAuthStatus?.();
          }}
          notify={(tone, text) => notify?.(tone, text)}
        />
      )}

      {guideOpen && (
        <RoleGuideModal
          lang={lang}
          onClose={() => setGuideOpen(false)}
          onSelectRole={(r) => setRole(r)}
        />
      )}

      {/* Searchable Farmer Directory Modal */}
      {farmerPickerOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
          onClick={() => setFarmerPickerOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label={tr(lang, 'Select farmer account', 'किसान खाता चुनें')}
        >
          <div
            className="surface-card w-full max-w-2xl max-h-[82vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 hairline-b flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold">
                  {tr(lang, 'Registered Farmers', 'पंजीकृत किसान सूची')} ({farmersList.length})
                </h2>
                <p className="text-xs text-[var(--ink-muted)]">
                  {tr(
                    lang,
                    'Pick any farmer to fill their mobile number and view bookings & khata.',
                    'बुकिंग व खाता देखने के लिए किसी भी किसान को चुनें।'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFarmerPickerOpen(false)}
                className="btn-secondary p-1.5"
                aria-label={tr(lang, 'Close list', 'सूची बंद करें')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 py-3 hairline-b bg-[var(--bg-subtle)]">
              <div className="relative">
                <Search className="w-4 h-4 text-[var(--ink-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  autoFocus
                  className="field-input pl-9 text-sm"
                  value={farmerQuery}
                  onChange={(e) => setFarmerQuery(e.target.value)}
                  placeholder={tr(
                    lang,
                    'Search by name, village, or mobile number…',
                    'नाम, गाँव या मोबाइल नंबर से खोजें…'
                  )}
                />
              </div>
            </div>

            <div className="overflow-y-auto overflow-x-auto flex-1">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-[var(--bg-surface)] z-10">
                  <tr className="hairline-b text-left text-xs font-medium text-[var(--ink-muted)]">
                    <th className="py-2.5 px-5">{tr(lang, 'Farmer', 'किसान')}</th>
                    <th className="py-2.5 px-3">{tr(lang, 'Village', 'गाँव')}</th>
                    <th className="py-2.5 px-3">{tr(lang, 'Mobile', 'मोबाइल')}</th>
                    <th className="py-2.5 px-5 text-right">{tr(lang, 'Select', 'चुनें')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line-hairline)]">
                  {filteredFarmers.map((f) => {
                    const isSelected =
                      phone.replace(/\D/g, '').slice(-10) === f.phone.replace(/\D/g, '').slice(-10);
                    return (
                      <tr
                        key={f.id}
                        onClick={() => {
                          setPhone(f.phone);
                          setErrorText('');
                          setFarmerPickerOpen(false);
                        }}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-[var(--accent-forest-soft)]'
                            : 'hover:bg-[var(--bg-subtle)]'
                        }`}
                      >
                        <td className="py-2.5 px-5">
                          <div className="font-medium text-[var(--ink-primary)]">{f.name}</div>
                          <div className="text-[11px] text-[var(--ink-muted)]">
                            {f.fields_count} {tr(lang, f.fields_count === 1 ? 'field' : 'fields', 'खेत')}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-xs text-[var(--ink-secondary)]">
                          {lang === 'hi' ? f.village_hi : f.village}
                        </td>
                        <td className="py-2.5 px-3 font-mono-num text-xs text-[var(--ink-primary)] whitespace-nowrap">
                          {f.phone}
                        </td>
                        <td className="py-2.5 px-5 text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setPhone(f.phone);
                              setErrorText('');
                              setFarmerPickerOpen(false);
                            }}
                            className={`text-xs font-medium px-2.5 py-1 rounded-md border cursor-pointer ${
                              isSelected
                                ? 'border-[var(--accent-forest)] bg-[var(--accent-forest)] text-[var(--accent-ink)]'
                                : 'border-[var(--line-strong)] text-[var(--ink-primary)] hover:border-[var(--accent-forest)]'
                            }`}
                          >
                            {isSelected ? tr(lang, 'Chosen', 'चयनित') : tr(lang, 'Select', 'चुनें')}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredFarmers.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-xs text-[var(--ink-muted)]">
                        {tr(lang, 'No matching farmers found.', 'कोई मेल खाने वाला किसान नहीं मिला।')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
