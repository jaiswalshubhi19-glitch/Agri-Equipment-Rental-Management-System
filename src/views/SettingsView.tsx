import { useState } from 'react';
import {
  Palette,
  SlidersHorizontal,
  ScrollText,
  RotateCcw,
  Save,
  Sun,
  Moon,
  Coffee,
  ShieldCheck,
  KeyRound,
  LogOut,
  Database,
  MessageSquare,
  Sparkles,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatTimeShort } from '../shared/business.ts';
import { DemoDataModal } from '../components/DemoDataModal.tsx';
import type { AuthStatus } from './LoginView.tsx';
import type { DatabaseState, Language, UserRole } from '../shared/types.ts';
import type {
  AccentPalette,
  FontChoice,
  MotionPref,
  TextSize,
  ThemeMode,
  UiPreferences,
} from '../lib/preferences.ts';
import { tr } from '../lib/i18n.ts';

const STAFF_ROLES: Array<{ role: Exclude<UserRole, 'owner'>; en: string; hi: string }> = [
  { role: 'manager', en: 'Manager', hi: 'मैनेजर' },
  { role: 'operator', en: 'Operator', hi: 'ऑपरेटर' },
  { role: 'mechanic', en: 'Mechanic', hi: 'मैकेनिक' },
  { role: 'storekeeper', en: 'Store', hi: 'स्टोर' },
  { role: 'farmer', en: 'Farmer Portal', hi: 'किसान पोर्टल' },
];

export function SettingsView({
  db,
  lang,
  role,
  prefs,
  authStatus,
  onUpdatePrefs,
  onRefresh,
  onRefreshAuthStatus,
  onTokenRotated,
  notify,
}: {
  db: DatabaseState;
  lang: Language;
  role: UserRole;
  prefs: UiPreferences;
  authStatus: AuthStatus | null;
  onUpdatePrefs: (next: UiPreferences) => void;
  onRefresh: () => Promise<void>;
  onRefreshAuthStatus: () => Promise<void>;
  onTokenRotated: (token: string) => void;
  notify: (tone: 'ok' | 'error' | 'info', text: string) => void;
}) {
  const canEditBusiness = role === 'owner' || role === 'manager';
  const isOwner = role === 'owner';
  const [tab, setTab] = useState<'appearance' | 'business' | 'logs' | 'security'>('appearance');
  const [demoOpen, setDemoOpen] = useState(false);
  const [currentOwnerPass, setCurrentOwnerPass] = useState('');
  const [newOwnerPass, setNewOwnerPass] = useState('');
  const [confirmOwnerPass, setConfirmOwnerPass] = useState('');
  const [roleDrafts, setRoleDrafts] = useState<Partial<Record<Exclude<UserRole, 'owner'>, string>>>({});
  const [secBusy, setSecBusy] = useState(false);
  const [whatsappTokenDraft, setWhatsappTokenDraft] = useState('');
  const [waBusy, setWaBusy] = useState(false);
  const [geminiKeyDraft, setGeminiKeyDraft] = useState('');
  const [geminiBusy, setGeminiBusy] = useState(false);

  const [form, setForm] = useState({
    rotavator: db.settings.rates.rotavator,
    seed_drill: db.settings.rates.seed_drill,
    combine_harvester: db.settings.rates.combine_harvester,
    straw_reaper: db.settings.rates.straw_reaper,
    tool_deposit_amount: db.settings.tool_deposit_amount,
    tool_late_fee_per_day: db.settings.tool_late_fee_per_day,
    diesel_price_per_litre: db.settings.diesel_price_per_litre,
    diesel_anomaly_threshold_pct: db.settings.diesel_anomaly_threshold_pct,
    service_warning_pct: db.settings.service_warning_pct,
    current_rainfall_mm: db.settings.current_rainfall_mm,
    rain_alert_mm_threshold: db.settings.rain_alert_mm_threshold,
    block_overdue_machine_booking: db.settings.block_overdue_machine_booking,
    upi_id: db.settings.upi_id,
  });
  const [busy, setBusy] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          rates: {
            rotavator: Number(form.rotavator),
            seed_drill: Number(form.seed_drill),
            combine_harvester: Number(form.combine_harvester),
            straw_reaper: Number(form.straw_reaper),
          },
          tool_deposit_amount: Number(form.tool_deposit_amount),
          tool_late_fee_per_day: Number(form.tool_late_fee_per_day),
          diesel_price_per_litre: Number(form.diesel_price_per_litre),
          diesel_anomaly_threshold_pct: Number(form.diesel_anomaly_threshold_pct),
          service_warning_pct: Number(form.service_warning_pct),
          current_rainfall_mm: Number(form.current_rainfall_mm),
          rain_alert_mm_threshold: Number(form.rain_alert_mm_threshold),
          block_overdue_machine_booking: form.block_overdue_machine_booking,
          upi_id: form.upi_id,
        }),
      });
      await onRefresh();
      notify('ok', tr(lang, 'Business settings saved & audited.', 'सेटिंग्स सेव और ऑडिट में दर्ज हुईं।'));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    setBusy(true);
    try {
      await apiRequest('/api/admin/reset-seed', { method: 'POST' });
      await onRefresh();
      notify('ok', tr(lang, 'Workspace reset to clean baseline dataset.', 'डेटाबेस प्रारंभिक स्थिति में रीसेट हुआ।'));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Reset failed');
    } finally {
      setBusy(false);
    }
  };

  const handleChangeOwnerPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newOwnerPass.length < 4) {
      notify('error', tr(lang, 'New password must be at least 4 characters.', 'नया पासवर्ड कम से कम 4 अक्षर का होना चाहिए।'));
      return;
    }
    if (newOwnerPass !== confirmOwnerPass) {
      notify('error', tr(lang, 'New passwords do not match.', 'नए पासवर्ड मेल नहीं खाते।'));
      return;
    }
    setSecBusy(true);
    try {
      const res = await apiRequest<{ ok: boolean; token: string }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: currentOwnerPass,
          newPassword: newOwnerPass,
        }),
      });
      onTokenRotated(res.token);
      setCurrentOwnerPass('');
      setNewOwnerPass('');
      setConfirmOwnerPass('');
      await onRefreshAuthStatus();
      await onRefresh();
      notify('ok', tr(lang, 'Owner password updated. Other sessions signed out.', 'मालिक पासवर्ड बदल गया और अन्य सत्र बंद किए गए।'));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Password update failed');
    } finally {
      setSecBusy(false);
    }
  };

  const handleResetDemoPassword = async () => {
    setSecBusy(true);
    try {
      const res = await apiRequest<{ ok: boolean; token: string }>('/api/auth/reset-demo-password', {
        method: 'POST',
      });
      onTokenRotated(res.token);
      setCurrentOwnerPass('');
      setNewOwnerPass('');
      setConfirmOwnerPass('');
      await onRefreshAuthStatus();
      await onRefresh();
      notify('ok', tr(lang, 'Owner password reset to temporary demo password (1234).', 'मालिक पासवर्ड अस्थायी डेमो पासवर्ड (1234) पर रीसेट हो गया।'));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not reset password');
    } finally {
      setSecBusy(false);
    }
  };

  const handleSaveWhatsAppToken = async (tokenValue: string) => {
    setWaBusy(true);
    try {
      const res = await apiRequest<{ ok: boolean; whatsapp_live: boolean }>('/api/settings/whatsapp-token', {
        method: 'PUT',
        body: JSON.stringify({ token: tokenValue }),
      });
      setWhatsappTokenDraft('');
      await onRefreshAuthStatus();
      await onRefresh();
      notify(
        'ok',
        res.whatsapp_live
          ? tr(lang, 'WhatsApp API token saved for testing (Under Development).', 'परीक्षण हेतु WhatsApp टोकन सेव हो गया।')
          : tr(lang, 'WhatsApp token cleared. Reverted to simulated log.', 'WhatsApp टोकन हटाया गया।')
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to update WhatsApp token');
    } finally {
      setWaBusy(false);
    }
  };

  const handleSaveGeminiKey = async (keyValue: string) => {
    setGeminiBusy(true);
    try {
      const res = await apiRequest<{ ok: boolean; gemini_configured: boolean }>('/api/settings/gemini-key', {
        method: 'PUT',
        body: JSON.stringify({ apiKey: keyValue }),
      });
      setGeminiKeyDraft('');
      await onRefreshAuthStatus();
      await onRefresh();
      notify(
        'ok',
        res.gemini_configured
          ? tr(lang, 'Your Gemini API key has been saved privately on the server.', 'आपकी Gemini API कुंजी सर्वर पर सुरक्षित रूप से सेव हो गई।')
          : tr(lang, 'Gemini API key cleared from server settings.', 'Gemini API कुंजी हटा दी गई।')
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save Gemini API key');
    } finally {
      setGeminiBusy(false);
    }
  };

  const handleSaveRolePasscode = async (targetRole: Exclude<UserRole, 'owner'>) => {
    const pw = roleDrafts[targetRole] || '';
    if (pw.length < 6) {
      notify('error', tr(lang, 'Role passcode must be at least 6 characters.', 'भूमिका पासकोड कम से कम 6 अक्षर का होना चाहिए।'));
      return;
    }
    setSecBusy(true);
    try {
      await apiRequest('/api/auth/role-passcode', {
        method: 'POST',
        body: JSON.stringify({ role: targetRole, password: pw }),
      });
      setRoleDrafts((prev) => ({ ...prev, [targetRole]: '' }));
      await onRefreshAuthStatus();
      await onRefresh();
      notify('ok', tr(lang, `Passcode saved for ${targetRole}.`, `${targetRole} के लिए पासकोड सेव हो गया।`));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not update role passcode');
    } finally {
      setSecBusy(false);
    }
  };

  const handleClearRolePasscode = async (targetRole: Exclude<UserRole, 'owner'>) => {
    setSecBusy(true);
    try {
      await apiRequest(`/api/auth/role-passcode/${targetRole}`, {
        method: 'DELETE',
      });
      setRoleDrafts((prev) => ({ ...prev, [targetRole]: '' }));
      await onRefreshAuthStatus();
      await onRefresh();
      notify('ok', tr(lang, `Cleared custom passcode for ${targetRole}.`, `${targetRole} का पासकोड हटाया गया।`));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not clear role passcode');
    } finally {
      setSecBusy(false);
    }
  };

  const handleRevokeAll = async () => {
    setSecBusy(true);
    try {
      const res = await apiRequest<{ ok: boolean; token: string }>('/api/auth/revoke-all', {
        method: 'POST',
      });
      onTokenRotated(res.token);
      await onRefresh();
      notify('ok', tr(lang, 'All other active sessions signed out.', 'बाकी सभी डिवाइस लॉग आउट किए गए।'));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not revoke sessions');
    } finally {
      setSecBusy(false);
    }
  };

  const THEME_OPTIONS: Array<{ id: ThemeMode; label: string; desc: string; icon: typeof Sun }> = [
    { id: 'light', label: tr(lang, 'Light Paper', 'लाइट पेपर'), desc: 'Crisp sunlit neutral canvas', icon: Sun },
    { id: 'warm', label: tr(lang, 'Warm Field', 'वॉर्म फील्ड'), desc: 'Soft parchment comfort tone', icon: Coffee },
    { id: 'dark', label: tr(lang, 'Dark Slate', 'डार्क स्लेट'), desc: 'Calm low-glare night mode', icon: Moon },
  ];

  const ACCENTS: Array<{ id: AccentPalette; label: string; swatch: string }> = [
    { id: 'forest', label: 'Forest Green', swatch: 'bg-[#1e4d38]' },
    { id: 'indigo', label: 'Indigo Ink', swatch: 'bg-[#324691]' },
    { id: 'ochre', label: 'Harvest Ochre', swatch: 'bg-[#94621d]' },
    { id: 'terracotta', label: 'Soil Terracotta', swatch: 'bg-[#913d2e]' },
  ];

  const FONTS: Array<{ id: FontChoice; label: string; sample: string }> = [
    { id: 'editorial', label: 'Editorial (Fraunces + Jakarta)', sample: 'Warm serif titles, crisp body' },
    { id: 'modern', label: 'Modern Clean (DM Sans)', sample: 'Uniform smooth geometric sans' },
    { id: 'classic', label: 'Classic Serif (Fraunces)', sample: 'Traditional readable print feel' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 hairline-b">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold">
            {tr(lang, 'Settings & Appearance', 'सेटिंग्स व रूप-रंग')}
          </h1>
          <p className="text-sm text-[var(--ink-secondary)] mt-1">
            {tr(
              lang,
              'Customize theme, accent color, font family, text size, and animation smoothness. Changes apply gently right away.',
              'थीम, रंग, फ़ॉन्ट, टेक्स्ट साइज़ और एनिमेशन तुरंत बदलें।'
            )}
          </p>
        </div>

        {/* Clean segmented tabs */}
        <div className="flex items-center gap-1 p-1 bg-[var(--bg-subtle)] rounded-lg shrink-0 max-w-full overflow-x-auto">
          <button
            onClick={() => setTab('appearance')}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer transition-all ${
              tab === 'appearance' ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs' : 'text-[var(--ink-secondary)]'
            }`}
          >
            <Palette className="w-3.5 h-3.5" />
            {tr(lang, 'Appearance', 'दिखावट')}
          </button>
          {canEditBusiness && (
            <>
              <button
                onClick={() => setTab('business')}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer transition-all ${
                  tab === 'business' ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs' : 'text-[var(--ink-secondary)]'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                {tr(lang, 'Rates & Rules', 'दरें व नियम')}
              </button>
              <button
                onClick={() => setTab('logs')}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer transition-all ${
                  tab === 'logs' ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs' : 'text-[var(--ink-secondary)]'
                }`}
              >
                <ScrollText className="w-3.5 h-3.5" />
                {tr(lang, 'Audit & Messages', 'ऑडिट व संदेश')}
              </button>
            </>
          )}
          {isOwner && (
            <button
              onClick={() => setTab('security')}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer transition-all ${
                tab === 'security' ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs' : 'text-[var(--ink-secondary)]'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {tr(lang, 'Security', 'सुरक्षा')}
            </button>
          )}
        </div>
      </div>

      {/* Appearance Tab (Themes, Accent, Fonts, Text Size, Motion) */}
      {tab === 'appearance' && (
        <div className="panel-reveal grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="surface-card p-6 space-y-5">
            <h2 className="font-display text-lg font-semibold hairline-b pb-2.5">
              {tr(lang, 'Theme & Accent Color', 'थीम और मुख्य रंग')}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {THEME_OPTIONS.map((t) => {
                const Icon = t.icon;
                const active = prefs.theme === t.id;
                return (
                  <button
                    key={t.id}
                    onClick={() => onUpdatePrefs({ ...prefs, theme: t.id })}
                    className={`p-3.5 rounded-xl border text-left cursor-pointer transition-all ${
                      active
                        ? 'border-[var(--accent-forest)] bg-[var(--accent-forest-soft)]'
                        : 'border-[var(--line-hairline)] hover:border-[var(--line-strong)]'
                    }`}
                  >
                    <Icon className="w-4 h-4 text-[var(--accent-forest)] mb-2" />
                    <div className="text-sm font-semibold">{t.label}</div>
                    <div className="text-[11px] text-[var(--ink-muted)] mt-0.5">{t.desc}</div>
                  </button>
                );
              })}
            </div>

            <div className="space-y-2.5 pt-2">
              <span className="text-xs font-medium text-[var(--ink-muted)]">
                {tr(lang, 'Accent Palette', 'प्रमुख रंग')}
              </span>
              <div className="grid grid-cols-2 gap-2.5">
                {ACCENTS.map((a) => {
                  const active = prefs.accent === a.id;
                  return (
                    <button
                      key={a.id}
                      onClick={() => onUpdatePrefs({ ...prefs, accent: a.id })}
                      className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg border text-sm font-medium cursor-pointer transition-all ${
                        active
                          ? 'border-[var(--accent-forest)] bg-[var(--accent-forest-soft)]'
                          : 'border-[var(--line-hairline)] hover:border-[var(--line-strong)]'
                      }`}
                    >
                      <span className={`w-4 h-4 rounded-full shrink-0 ${a.swatch}`} />
                      <span className="truncate">{a.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          <section className="surface-card p-6 space-y-5">
            <h2 className="font-display text-lg font-semibold hairline-b pb-2.5">
              {tr(lang, 'Font, Size & Animations', 'फ़ॉन्ट, साइज़ और एनिमेशन')}
            </h2>

            <div className="space-y-2">
              <span className="text-xs font-medium text-[var(--ink-muted)]">{tr(lang, 'Font Style', 'फ़ॉन्ट शैली')}</span>
              <div className="space-y-2">
                {FONTS.map((f) => {
                  const active = prefs.font === f.id;
                  return (
                    <button
                      key={f.id}
                      onClick={() => onUpdatePrefs({ ...prefs, font: f.id })}
                      className={`w-full text-left px-3.5 py-2.5 rounded-lg border cursor-pointer transition-all ${
                        active
                          ? 'border-[var(--accent-forest)] bg-[var(--accent-forest-soft)]'
                          : 'border-[var(--line-hairline)] hover:border-[var(--line-strong)]'
                      }`}
                    >
                      <div className="text-sm font-semibold">{f.label}</div>
                      <div className="text-xs text-[var(--ink-muted)]">{f.sample}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 pt-1">
              <div className="space-y-2">
                <span className="text-xs font-medium text-[var(--ink-muted)]">{tr(lang, 'Text Size', 'टेक्स्ट आकार')}</span>
                <div className="flex gap-1 p-1 bg-[var(--bg-subtle)] rounded-lg">
                  {(['compact', 'default', 'large'] as TextSize[]).map((sz) => (
                    <button
                      key={sz}
                      onClick={() => onUpdatePrefs({ ...prefs, textSize: sz })}
                      className={`flex-1 py-1.5 text-xs font-medium rounded-md capitalize cursor-pointer transition-all ${
                        prefs.textSize === sz
                          ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs'
                          : 'text-[var(--ink-secondary)]'
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <span className="text-xs font-medium text-[var(--ink-muted)]">{tr(lang, 'Motion', 'एनिमेशन')}</span>
                <div className="flex gap-1 p-1 bg-[var(--bg-subtle)] rounded-lg">
                  {(['smooth', 'reduced'] as MotionPref[]).map((m) => (
                    <button
                      key={m}
                      onClick={() => onUpdatePrefs({ ...prefs, motion: m })}
                      className={`flex-1 py-1.5 text-xs font-medium rounded-md capitalize cursor-pointer transition-all ${
                        prefs.motion === m
                          ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs'
                          : 'text-[var(--ink-secondary)]'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* Business Rates & Policy Rules Tab */}
      {tab === 'business' && canEditBusiness && (
        <div className="panel-reveal space-y-6 max-w-2xl">
        <form onSubmit={handleSave} className="surface-card p-6 space-y-5">
          <div className="flex items-center justify-between hairline-b pb-3">
            <h2 className="font-display text-lg font-semibold">
              {tr(lang, 'Pricing & Policy Rules', 'दरें व संचालन नियम')}
            </h2>
            {isOwner && (
              <button type="button" onClick={handleReset} disabled={busy} className="btn-secondary text-xs py-1.5 px-3">
                <RotateCcw className="w-3.5 h-3.5" />
                {tr(lang, 'Reset Data', 'डेटा रीसेट')}
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-sm">
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">Tractor + Rotavator (₹/hr)</span>
              <input type="number" className="field-input mt-1 font-mono-num" value={form.rotavator} onChange={(e) => setForm({ ...form, rotavator: Number(e.target.value) })} />
            </label>
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">Seed Drill (₹/acre)</span>
              <input type="number" className="field-input mt-1 font-mono-num" value={form.seed_drill} onChange={(e) => setForm({ ...form, seed_drill: Number(e.target.value) })} />
            </label>
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">Combine Harvester (₹/acre)</span>
              <input type="number" className="field-input mt-1 font-mono-num" value={form.combine_harvester} onChange={(e) => setForm({ ...form, combine_harvester: Number(e.target.value) })} />
            </label>
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">Straw Reaper (₹/acre)</span>
              <input type="number" className="field-input mt-1 font-mono-num" value={form.straw_reaper} onChange={(e) => setForm({ ...form, straw_reaper: Number(e.target.value) })} />
            </label>
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">Tool Deposit (₹)</span>
              <input type="number" className="field-input mt-1 font-mono-num" value={form.tool_deposit_amount} onChange={(e) => setForm({ ...form, tool_deposit_amount: Number(e.target.value) })} />
            </label>
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">Tool Late Fee (₹/day)</span>
              <input type="number" className="field-input mt-1 font-mono-num" value={form.tool_late_fee_per_day} onChange={(e) => setForm({ ...form, tool_late_fee_per_day: Number(e.target.value) })} />
            </label>
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">Diesel Price (₹/L)</span>
              <input type="number" className="field-input mt-1 font-mono-num" value={form.diesel_price_per_litre} onChange={(e) => setForm({ ...form, diesel_price_per_litre: Number(e.target.value) })} />
            </label>
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">Diesel Anomaly Alert (% over norm)</span>
              <input type="number" className="field-input mt-1 font-mono-num" value={form.diesel_anomaly_threshold_pct} onChange={(e) => setForm({ ...form, diesel_anomaly_threshold_pct: Number(e.target.value) })} />
            </label>
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">Current Rainfall (mm)</span>
              <input type="number" className="field-input mt-1 font-mono-num" value={form.current_rainfall_mm} onChange={(e) => setForm({ ...form, current_rainfall_mm: Number(e.target.value) })} />
            </label>
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">Rain Alert Threshold (mm)</span>
              <input type="number" className="field-input mt-1 font-mono-num" value={form.rain_alert_mm_threshold} onChange={(e) => setForm({ ...form, rain_alert_mm_threshold: Number(e.target.value) })} />
            </label>
            <label className="block sm:col-span-2">
              <span className="text-xs text-[var(--ink-muted)]">Demo Handle / UPI Preview Label</span>
              <input className="field-input mt-1 font-mono-num" value={form.upi_id} onChange={(e) => setForm({ ...form, upi_id: e.target.value })} />
            </label>
          </div>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={form.block_overdue_machine_booking}
              onChange={(e) => setForm({ ...form, block_overdue_machine_booking: e.target.checked })}
            />
            {tr(lang, 'Hard-block booking of machines past engine-hour service interval', 'सर्विस समय पार हो चुकी मशीनों की बुकिंग रोकें')}
          </label>
          <button type="submit" disabled={busy} className="btn-primary">
            <Save className="w-4 h-4" />
            {tr(lang, 'Save Business Rules', 'नियम सेव करें')}
          </button>
        </form>

        {/* Optional Gemini AI API Key */}
        <section className="surface-card p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 hairline-b pb-3">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[var(--accent-forest)]" />
              <h2 className="font-display text-lg font-semibold">
                {tr(lang, 'Gemini AI Key (Optional)', 'Gemini AI कुंजी (वैकल्पिक)')}
              </h2>
            </div>
            <span
              className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${
                authStatus?.geminiConfigured
                  ? 'bg-[var(--state-ok-bg)] text-[var(--state-ok)]'
                  : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)]'
              }`}
            >
              {authStatus?.geminiConfigured
                ? tr(lang, 'Configured', 'सेट है')
                : tr(lang, 'Not Configured', 'सेट नहीं')}
            </span>
          </div>
          <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
            {tr(
              lang,
              'If you want to use AI features (voice booking extraction, audio note transcription & morning brief), add your own Gemini API key below. Your key stays privately on this server only and is never included in code exports, ZIPs, or GitHub uploads.',
              'यदि आप AI सुविधाएं (वॉयस बुकिंग, ऑडियो ट्रांसक्रिप्शन और दैनिक ब्रीफ) उपयोग करना चाहते हैं, तो अपनी Gemini API कुंजी नीचे जोड़ें। यह कुंजी केवल इसी सर्वर पर सुरक्षित रहती है और कोड/ZIP/GitHub में साझा नहीं होती।'
            )}
          </p>
          {isOwner ? (
            authStatus?.geminiEnvManaged ? (
              <p className="text-xs text-[var(--state-ok)] bg-[var(--bg-subtle)] rounded-lg p-3">
                {tr(
                  lang,
                  'GEMINI_API_KEY is configured via server environment variables.',
                  'GEMINI_API_KEY सर्वर एनवायरनमेंट वेरिएबल से सेट है।'
                )}
              </p>
            ) : (
              <div className="space-y-3">
                <div className="text-xs font-medium">
                  {tr(lang, 'Status:', 'स्थिति:')}{' '}
                  <span className={authStatus?.geminiConfigured ? 'text-[var(--state-ok)]' : 'text-[var(--ink-muted)]'}>
                    {authStatus?.geminiConfigured
                      ? tr(lang, 'Your personal Gemini API key is active on this server', 'आपकी निजी Gemini API कुंजी सक्रिय है')
                      : tr(lang, 'No API key added (local rules parser works offline without a key)', 'कोई API कुंजी नहीं (बिना कुंजी के भी लोकल नियम कार्य करते हैं)')}
                  </span>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="password"
                    autoComplete="off"
                    className="field-input flex-1 text-xs font-mono-num"
                    placeholder={tr(lang, 'Paste your Gemini API key (e.g. AIza…) to enable AI…', 'AI चालू करने के लिए अपनी Gemini API कुंजी दर्ज करें…')}
                    value={geminiKeyDraft}
                    onChange={(e) => setGeminiKeyDraft(e.target.value)}
                  />
                  <div className="flex gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={geminiBusy || !geminiKeyDraft.trim()}
                      onClick={() => handleSaveGeminiKey(geminiKeyDraft)}
                      className="btn-secondary text-xs py-1.5 px-3"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {tr(lang, 'Save Key', 'कुंजी सेव')}
                    </button>
                    {authStatus?.geminiConfigured && (
                      <button
                        type="button"
                        disabled={geminiBusy}
                        onClick={() => handleSaveGeminiKey('')}
                        className="btn-secondary text-xs py-1.5 px-3 text-[var(--state-crit)]"
                      >
                        {tr(lang, 'Clear', 'हटाएं')}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )
          ) : (
            <p className="text-xs text-[var(--ink-muted)]">
              {tr(
                lang,
                'Only the Owner can add or clear a Gemini API key in Settings.',
                'केवल मालिक सेटिंग्स में Gemini API कुंजी जोड़ या हटा सकता है।'
              )}
            </p>
          )}
        </section>

        {/* Optional WhatsApp Token (Under Development) */}
        <section className="surface-card p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 hairline-b pb-3">
            <div className="flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-[var(--accent-forest)]" />
              <h2 className="font-display text-lg font-semibold">
                {tr(lang, 'WhatsApp Integration', 'व्हाट्सएप एकीकरण')}
              </h2>
            </div>
            <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[var(--state-warn-bg)] text-[var(--state-warn)]">
              {tr(lang, 'Under Development', 'निर्माणाधीन (Under Development)')}
            </span>
          </div>
          <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
            {tr(
              lang,
              'WhatsApp delivery is under development and currently logs messages locally in demo mode. If you want to test with your own WhatsApp API token, you can add it below.',
              'व्हाट्सएप सुविधा अभी निर्माणाधीन है और डेमो में संदेश स्थानीय लॉग में दिखते हैं। यदि आप अपना टोकन देकर आज़माना चाहते हैं, तो नीचे जोड़ सकते हैं।'
            )}
          </p>
          {isOwner ? (
            authStatus?.whatsappEnvManaged ? (
              <p className="text-xs text-[var(--state-ok)] bg-[var(--bg-subtle)] rounded-lg p-3">
                {tr(lang, 'WHATSAPP_API_TOKEN is configured via server environment.', 'WHATSAPP_API_TOKEN सर्वर एनवायरनमेंट से सेट है।')}
              </p>
            ) : (
              <div className="space-y-3">
                <div className="text-xs font-medium">
                  {tr(lang, 'Status:', 'स्थिति:')}{' '}
                  <span className={db.whatsapp_live ? 'text-[var(--state-ok)]' : 'text-[var(--ink-muted)]'}>
                    {db.whatsapp_live
                      ? tr(lang, 'Optional token configured (test mode)', 'परीक्षण टोकन सेट है')
                      : tr(lang, 'Demo simulated log (no token set)', 'डेमो सिमुलेटेड लॉग (कोई टोकन नहीं)')}
                  </span>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="password"
                    autoComplete="off"
                    className="field-input flex-1 text-xs font-mono-num"
                    placeholder={tr(lang, 'Paste optional WHATSAPP_API_TOKEN to try…', 'परीक्षण हेतु WHATSAPP_API_TOKEN दर्ज करें…')}
                    value={whatsappTokenDraft}
                    onChange={(e) => setWhatsappTokenDraft(e.target.value)}
                  />
                  <div className="flex gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={waBusy || !whatsappTokenDraft.trim()}
                      onClick={() => handleSaveWhatsAppToken(whatsappTokenDraft)}
                      className="btn-secondary text-xs py-1.5 px-3"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {tr(lang, 'Save Token', 'टोकन सेव')}
                    </button>
                    {db.whatsapp_live && (
                      <button
                        type="button"
                        disabled={waBusy}
                        onClick={() => handleSaveWhatsAppToken('')}
                        className="btn-secondary text-xs py-1.5 px-3 text-[var(--state-crit)]"
                      >
                        {tr(lang, 'Clear', 'हटाएं')}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )
          ) : (
            <p className="text-xs text-[var(--ink-muted)]">
              {tr(lang, 'Only the Owner can configure an optional WhatsApp test token.', 'केवल मालिक वैकल्पिक WhatsApp टोकन जोड़ सकता है।')}
            </p>
          )}
        </section>
        </div>
      )}

      {/* Logs & Audit Tab */}
      {tab === 'logs' && canEditBusiness && (
        <div className="panel-reveal grid grid-cols-1 xl:grid-cols-2 gap-6">
          <section className="surface-card overflow-hidden">
            <div className="px-5 py-3.5 hairline-b bg-[var(--bg-subtle)] text-xs font-medium text-[var(--ink-secondary)]">
              {tr(lang, 'Immutable Audit Log', 'ऑडिट लॉग')} ({db.audit_logs.length})
            </div>
            <div className="divide-y divide-[var(--line-hairline)] max-h-[420px] overflow-y-auto">
              {db.audit_logs.map((a) => (
                <div key={a.id} className="px-5 py-3 text-xs space-y-1">
                  <div className="flex justify-between gap-2">
                    <span className="font-semibold text-[var(--ink-primary)]">{a.action.replace(/_/g, ' ')}</span>
                    <span className="font-mono-num text-[var(--ink-muted)]">{formatTimeShort(a.timestamp)}</span>
                  </div>
                  <p className="text-[var(--ink-secondary)]">{a.details}</p>
                  <p className="text-[var(--ink-muted)]">By {a.actor} ({a.role})</p>
                </div>
              ))}
            </div>
          </section>

          <section className="surface-card overflow-hidden">
            <div className="px-5 py-3.5 hairline-b bg-[var(--bg-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-[var(--ink-secondary)]">
                {tr(lang, 'Hindi WhatsApp / SMS Log', 'भेजे गए हिंदी संदेश')} ({db.messages.length})
              </span>
              {!db.whatsapp_live && (
                <span className="text-[11px] text-[var(--state-warn)] font-medium">
                  {tr(
                    lang,
                    'Under Development · Simulated log (add optional token in Rates & Rules)',
                    'निर्माणाधीन · सिमुलेटेड लॉग (दरें व नियम में टोकन जोड़ें)'
                  )}
                </span>
              )}
            </div>
            <div className="divide-y divide-[var(--line-hairline)] max-h-[420px] overflow-y-auto">
              {db.messages.map((m) => (
                <div key={m.id} className="px-5 py-3 space-y-1 text-sm">
                  <div className="flex flex-wrap justify-between gap-2 text-xs">
                    <span className="font-semibold">{m.recipient_name}</span>
                    <span className="text-[var(--ink-muted)]">{m.channel.toUpperCase()} · {m.template}</span>
                  </div>
                  <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">{m.body}</p>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* Security & Access Controls Tab (Owner only) */}
      {tab === 'security' && isOwner && (
        <div className="panel-reveal grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form onSubmit={handleChangeOwnerPassword} className="surface-card p-6 space-y-4">
            <div className="flex items-center gap-2 hairline-b pb-2.5">
              <KeyRound className="w-4 h-4 text-[var(--accent-forest)]" />
              <h2 className="font-display text-lg font-semibold">
                {tr(lang, 'Owner Password', 'मालिक पासवर्ड')}
              </h2>
            </div>

            {authStatus?.envManaged ? (
              <p className="text-xs text-[var(--state-warn)] bg-[var(--bg-subtle)] rounded-lg p-3">
                {tr(
                  lang,
                  'Owner password is controlled by the server environment setting (OWNER_ADMIN_PASSCODE). Update it there to rotate.',
                  'मालिक पासवर्ड सर्वर एनवायरनमेंट सेटिंग (OWNER_ADMIN_PASSCODE) से नियंत्रित है।'
                )}
              </p>
            ) : (
              <>
                <div className="text-xs rounded-lg bg-[var(--bg-subtle)] px-3 py-2 text-[var(--ink-secondary)]">
                  {authStatus?.usingDefaultDemoPassword
                    ? tr(
                        lang,
                        'Currently using temporary demo password: 1234',
                        'वर्तमान में अस्थायी डेमो पासवर्ड सक्रिय है: 1234'
                      )
                    : tr(
                        lang,
                        'Custom Owner password is active. You can reset back to 1234 anytime below.',
                        'कस्टम मालिक पासवर्ड सक्रिय है। आप नीचे से कभी भी 1234 पर रीसेट कर सकते हैं।'
                      )}
                </div>
                <label className="block space-y-1 text-sm">
                  <span className="text-xs text-[var(--ink-muted)]">
                    {tr(
                      lang,
                      authStatus?.usingDefaultDemoPassword ? 'Current password (1234)' : 'Current password',
                      authStatus?.usingDefaultDemoPassword ? 'वर्तमान पासवर्ड (1234)' : 'वर्तमान पासवर्ड'
                    )}
                  </span>
                  <input
                    type="password"
                    autoComplete="current-password"
                    className="field-input"
                    value={currentOwnerPass}
                    onChange={(e) => setCurrentOwnerPass(e.target.value)}
                    required
                  />
                </label>
                <label className="block space-y-1 text-sm">
                  <span className="text-xs text-[var(--ink-muted)]">
                    {tr(lang, 'New password (min 4 characters)', 'नया पासवर्ड (न्यूनतम 4 अक्षर)')}
                  </span>
                  <input
                    type="password"
                    autoComplete="new-password"
                    className="field-input"
                    value={newOwnerPass}
                    onChange={(e) => setNewOwnerPass(e.target.value)}
                    required
                  />
                </label>
                <label className="block space-y-1 text-sm">
                  <span className="text-xs text-[var(--ink-muted)]">
                    {tr(lang, 'Confirm new password', 'नए पासवर्ड की पुष्टि करें')}
                  </span>
                  <input
                    type="password"
                    autoComplete="new-password"
                    className="field-input"
                    value={confirmOwnerPass}
                    onChange={(e) => setConfirmOwnerPass(e.target.value)}
                    required
                  />
                </label>
                <div className="flex flex-wrap gap-2">
                  <button type="submit" disabled={secBusy} className="btn-primary text-xs">
                    <Save className="w-3.5 h-3.5" />
                    {tr(lang, 'Update Owner Password', 'पासवर्ड अपडेट करें')}
                  </button>
                  <button
                    type="button"
                    disabled={secBusy || Boolean(authStatus?.usingDefaultDemoPassword)}
                    onClick={handleResetDemoPassword}
                    className="btn-secondary text-xs"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    {tr(lang, 'Reset to Temporary (1234)', 'अस्थायी पासवर्ड (1234) पर रीसेट')}
                  </button>
                </div>
              </>
            )}

            <div className="pt-4 hairline-t space-y-2.5">
              <p className="text-xs text-[var(--ink-muted)]">
                {tr(
                  lang,
                  'Immediately invalidate all active tokens on other phones or browsers.',
                  'अन्य सभी फ़ोन व ब्राउज़र पर सक्रिय लॉग इन तुरंत बंद करें।'
                )}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={secBusy}
                  onClick={handleRevokeAll}
                  className="btn-secondary text-xs"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  {tr(lang, 'Sign out all other devices', 'अन्य सभी डिवाइस लॉग आउट करें')}
                </button>
                <button
                  type="button"
                  onClick={() => setDemoOpen(true)}
                  className="btn-secondary text-xs"
                >
                  <Database className="w-3.5 h-3.5" />
                  {tr(lang, 'Open Data Editor', 'डेटा संपादक खोलें')}
                </button>
              </div>
            </div>
          </form>

          <section className="surface-card p-6 space-y-4">
            <div className="hairline-b pb-2.5">
              <h2 className="font-display text-lg font-semibold">
                {tr(lang, 'Role Passcodes', 'भूमिका पासकोड')}
              </h2>
              <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                {tr(
                  lang,
                  'Owner & Manager always require a password. Operator, Mechanic, Store & Farmer are quick-access unless you lock them with a passcode below.',
                  'मालिक व मैनेजर के लिए पासवर्ड अनिवार्य है। अन्य भूमिकाएं त्वरित प्रवेश पर हैं जब तक आप पासकोड सेट न करें।'
                )}
              </p>
            </div>

            <div className="divide-y divide-[var(--line-hairline)]">
              {STAFF_ROLES.map((sr) => {
                const configured = Boolean(authStatus?.staffConfigured[sr.role]);
                return (
                  <div key={sr.role} className="py-3 flex flex-col sm:flex-row sm:items-center gap-2.5">
                    <div className="sm:w-36 shrink-0">
                      <div className="text-sm font-medium">{lang === 'hi' ? sr.hi : sr.en}</div>
                      <div className={`text-[11px] ${configured ? 'text-[var(--state-ok)]' : 'text-[var(--ink-muted)]'}`}>
                        {configured
                          ? tr(lang, 'Passcode locked', 'पासकोड लॉक')
                          : sr.role === 'manager'
                          ? tr(lang, 'Uses Owner pass', 'मालिक पासवर्ड')
                          : tr(lang, 'Quick access (no pass)', 'त्वरित प्रवेश')}
                      </div>
                    </div>
                    <input
                      type="password"
                      autoComplete="new-password"
                      className="field-input flex-1 text-xs py-1.5"
                      placeholder={tr(lang, 'New passcode (6+ chars)', 'नया पासकोड (6+ अक्षर)')}
                      value={roleDrafts[sr.role] || ''}
                      onChange={(e) =>
                        setRoleDrafts((prev) => ({ ...prev, [sr.role]: e.target.value }))
                      }
                    />
                    <div className="flex gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={secBusy || (roleDrafts[sr.role] || '').length < 6}
                        onClick={() => handleSaveRolePasscode(sr.role)}
                        className="btn-secondary text-xs py-1.5 px-3"
                      >
                        {tr(lang, 'Save', 'सेव')}
                      </button>
                      {configured && (
                        <button
                          type="button"
                          disabled={secBusy}
                          onClick={() => handleClearRolePasscode(sr.role)}
                          className="btn-secondary text-xs py-1.5 px-2.5 text-[var(--state-crit)]"
                        >
                          {tr(lang, 'Clear', 'हटाएं')}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {demoOpen && isOwner && (
        <DemoDataModal
          db={db}
          lang={lang}
          onClose={() => setDemoOpen(false)}
          onSaved={onRefresh}
          notify={notify}
        />
      )}
    </div>
  );
}
