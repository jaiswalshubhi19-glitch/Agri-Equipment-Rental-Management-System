import { useEffect, useState } from 'react';
import { X, Save, Plus, Trash2, AlertTriangle } from 'lucide-react';
import { HoldToConfirmButton } from './HoldToConfirmButton.tsx';
import { apiRequest } from '../lib/api.ts';
import { tr } from '../lib/i18n.ts';
import type {
  BookingStatus,
  DatabaseState,
  Language,
  MachineStatus,
} from '../shared/types.ts';

type EditorTab = 'farmers' | 'machines' | 'operators' | 'tools' | 'bookings' | 'invoices' | 'raw';

const TABS: Array<{ id: EditorTab; en: string; hi: string }> = [
  { id: 'farmers', en: 'Farmers', hi: 'किसान' },
  { id: 'machines', en: 'Machines', hi: 'मशीनें' },
  { id: 'operators', en: 'Operators', hi: 'ऑपरेटर' },
  { id: 'tools', en: 'Tools', hi: 'उपकरण' },
  { id: 'bookings', en: 'Bookings', hi: 'बुकिंग' },
  { id: 'invoices', en: 'Invoices', hi: 'बिल' },
  { id: 'raw', en: 'Raw JSON', hi: 'JSON' },
];

function cloneDb(source: DatabaseState): DatabaseState {
  return JSON.parse(JSON.stringify(source)) as DatabaseState;
}

export function DemoDataModal({
  db,
  lang,
  onClose,
  onSaved,
  notify,
}: {
  db: DatabaseState;
  lang: Language;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
  notify: (tone: 'ok' | 'error' | 'info', text: string) => void;
}) {
  const [tab, setTab] = useState<EditorTab>('farmers');
  const [draft, setDraft] = useState<DatabaseState>(() => cloneDb(db));
  const [rawText, setRawText] = useState<string>(() => JSON.stringify(db, null, 2));
  const [rawError, setRawError] = useState<string>('');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);

  // Close on Escape key
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const updateDraft = (updater: (next: DatabaseState) => void) => {
    setDraft((prev) => {
      const next = cloneDb(prev);
      updater(next);
      return next;
    });
    setDirty(true);
  };

  const handleSwitchTab = (nextTab: EditorTab) => {
    if (nextTab === 'raw') {
      setRawText(JSON.stringify(draft, null, 2));
      setRawError('');
    } else if (tab === 'raw' && rawText.trim()) {
      try {
        const parsed = JSON.parse(rawText) as DatabaseState;
        setDraft(parsed);
        setRawError('');
      } catch (err) {
        setRawError(err instanceof Error ? err.message : 'Invalid JSON');
        return;
      }
    }
    setTab(nextTab);
  };

  const handleSave = async () => {
    let payload: DatabaseState = draft;
    if (tab === 'raw') {
      try {
        payload = JSON.parse(rawText) as DatabaseState;
        setRawError('');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Invalid JSON syntax';
        setRawError(msg);
        notify('error', tr(lang, `Invalid JSON: ${msg}`, `अमान्य JSON: ${msg}`));
        return;
      }
    }

    setSaving(true);
    try {
      const updated = await apiRequest<DatabaseState>('/api/admin/demo-data', {
        method: 'PUT',
        body: JSON.stringify({ data: payload }),
      });
      setDraft(cloneDb(updated));
      setRawText(JSON.stringify(updated, null, 2));
      setDirty(false);
      await onSaved();
      notify('ok', tr(lang, 'Demo data saved.', 'डेमो डेटा सेव हो गया।'));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save demo data.');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setResetting(true);
    try {
      const fresh = await apiRequest<DatabaseState>('/api/admin/reset-seed', {
        method: 'POST',
      });
      setDraft(cloneDb(fresh));
      setRawText(JSON.stringify(fresh, null, 2));
      setRawError('');
      setDirty(false);
      await onSaved();
      notify('ok', tr(lang, 'Demo data reset to defaults.', 'डेमो डेटा मूल स्थिति में रीसेट हो गया।'));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to reset demo data.');
    } finally {
      setResetting(false);
    }
  };

  const addFarmer = () => {
    const defaultVillage = draft.villages[0]?.id || '';
    updateDraft((next) => {
      next.farmers.unshift({
        id: `f-demo-${Date.now().toString(36)}`,
        name: 'New Farmer',
        phone: '9800000000',
        village_id: defaultVillage,
        credit_limit: 20000,
        trust_score: 80,
        preferred_language: 'hi',
        created_at: new Date().toISOString(),
      });
    });
  };

  const villageName = (id: string) => draft.villages.find((v) => v.id === id)?.name || id;
  const farmerName = (id: string) => draft.farmers.find((f) => f.id === id)?.name || id;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={tr(lang, 'Demo Data Editor', 'डेमो डेटा संपादक')}
    >
      <div
        className="fixed inset-0 bg-black/45 backdrop-blur-[2px]"
        onClick={onClose}
      />

      <div className="relative z-10 w-full max-w-5xl max-h-[88vh] flex flex-col bg-[var(--bg-surface)] border border-[var(--line-hairline)] rounded-2xl shadow-2xl panel-reveal overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-5 py-4 hairline-b shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-xl font-semibold text-[var(--ink-primary)]">
              {tr(lang, 'Demo Data Editor', 'डेमो डेटा संपादक')}
            </h2>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
              {tr(
                lang,
                'Inspect or edit the preloaded Indore fleet dataset, or reset back to defaults.',
                'प्रीलोडेड डेमो डेटा देखें, संपादित करें या मूल स्थिति में रीसेट करें।'
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] cursor-pointer transition-colors"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto px-5 py-2.5 bg-[var(--bg-sidebar)] hairline-b shrink-0">
          {TABS.map((t) => {
            const active = tab === t.id;
            const count =
              t.id === 'raw' ? null : (draft[t.id] as unknown[]).length;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => handleSwitchTab(t.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? 'bg-[var(--accent-forest)] text-[var(--accent-ink)]'
                    : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {lang === 'hi' ? t.hi : t.en}
                {count !== null && (
                  <span className={`ml-1.5 font-mono-num text-[11px] ${active ? 'opacity-80' : 'text-[var(--ink-muted)]'}`}>
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-5 py-4 bg-[var(--bg-canvas)]">
          {tab === 'farmers' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-[var(--ink-muted)]">
                  {tr(lang, 'Edit farmer details directly.', 'किसानों की जानकारी सीधे बदलें।')}
                </p>
                <button type="button" onClick={addFarmer} className="btn-secondary py-1 px-2.5 text-xs">
                  <Plus className="w-3.5 h-3.5" />
                  {tr(lang, 'Add Farmer', 'किसान जोड़ें')}
                </button>
              </div>
              <div className="overflow-x-auto hairline-t">
                <table className="w-full text-xs border-collapse min-w-[680px]">
                  <thead>
                    <tr className="hairline-b text-left text-[var(--ink-muted)]">
                      <th className="py-2 pr-3 font-medium">{tr(lang, 'Name', 'नाम')}</th>
                      <th className="py-2 pr-3 font-medium">{tr(lang, 'Phone', 'फ़ोन')}</th>
                      <th className="py-2 pr-3 font-medium">{tr(lang, 'Village', 'गाँव')}</th>
                      <th className="py-2 pr-3 font-medium w-28">{tr(lang, 'Credit (₹)', 'क्रेडिट (₹)')}</th>
                      <th className="py-2 pr-3 font-medium w-24">{tr(lang, 'Trust', 'स्कोर')}</th>
                      <th className="py-2 w-10" />
                    </tr>
                  </thead>
                  <tbody>
                    {draft.farmers.map((f, idx) => (
                      <tr key={f.id} className="hairline-b">
                        <td className="py-2 pr-3">
                          <input
                            className="field-input py-1 px-2 text-xs"
                            value={f.name}
                            onChange={(e) =>
                              updateDraft((next) => {
                                next.farmers[idx].name = e.target.value;
                              })
                            }
                          />
                        </td>
                        <td className="py-2 pr-3">
                          <input
                            className="field-input py-1 px-2 text-xs font-mono-num"
                            value={f.phone}
                            onChange={(e) =>
                              updateDraft((next) => {
                                next.farmers[idx].phone = e.target.value;
                              })
                            }
                          />
                        </td>
                        <td className="py-2 pr-3">
                          <select
                            className="field-input py-1 px-2 text-xs"
                            value={f.village_id}
                            onChange={(e) =>
                              updateDraft((next) => {
                                next.farmers[idx].village_id = e.target.value;
                              })
                            }
                          >
                            {draft.villages.map((v) => (
                              <option key={v.id} value={v.id}>
                                {lang === 'hi' ? v.name_hi : v.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2 pr-3">
                          <input
                            type="number"
                            className="field-input py-1 px-2 text-xs font-mono-num"
                            value={f.credit_limit}
                            onChange={(e) =>
                              updateDraft((next) => {
                                next.farmers[idx].credit_limit = Number(e.target.value) || 0;
                              })
                            }
                          />
                        </td>
                        <td className="py-2 pr-3">
                          <input
                            type="number"
                            min={1}
                            max={100}
                            className="field-input py-1 px-2 text-xs font-mono-num"
                            value={f.trust_score}
                            onChange={(e) =>
                              updateDraft((next) => {
                                next.farmers[idx].trust_score = Math.max(1, Math.min(100, Number(e.target.value) || 1));
                              })
                            }
                          />
                        </td>
                        <td className="py-2 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              updateDraft((next) => {
                                next.farmers.splice(idx, 1);
                              })
                            }
                            className="p-1.5 rounded-md text-[var(--ink-muted)] hover:text-[var(--state-crit)] hover:bg-[var(--state-crit-bg)] cursor-pointer transition-colors"
                            aria-label="Delete farmer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'machines' && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse min-w-[760px]">
                <thead>
                  <tr className="hairline-b text-left text-[var(--ink-muted)]">
                    <th className="py-2 pr-3 font-medium w-24">{tr(lang, 'Code', 'कोड')}</th>
                    <th className="py-2 pr-3 font-medium">{tr(lang, 'Name', 'नाम')}</th>
                    <th className="py-2 pr-3 font-medium w-32">{tr(lang, 'Status', 'स्थिति')}</th>
                    <th className="py-2 pr-3 font-medium w-28">{tr(lang, 'Hour Meter', 'घंटे')}</th>
                    <th className="py-2 pr-3 font-medium w-28">{tr(lang, 'Diesel Norm', 'डीज़ल मानक')}</th>
                    <th className="py-2 pr-3 font-medium w-28">{tr(lang, 'EMI (₹)', 'EMI (₹)')}</th>
                  </tr>
                </thead>
                <tbody>
                  {draft.machines.map((m, idx) => (
                    <tr key={m.id} className="hairline-b">
                      <td className="py-2 pr-3">
                        <input
                          className="field-input py-1 px-2 text-xs font-mono-num"
                          value={m.code}
                          onChange={(e) =>
                            updateDraft((next) => {
                              next.machines[idx].code = e.target.value;
                            })
                          }
                        />
                      </td>
                      <td className="py-2 pr-3">
                        <input
                          className="field-input py-1 px-2 text-xs"
                          value={m.name}
                          onChange={(e) =>
                            updateDraft((next) => {
                              next.machines[idx].name = e.target.value;
                            })
                          }
                        />
                      </td>
                      <td className="py-2 pr-3">
                        <select
                          className="field-input py-1 px-2 text-xs"
                          value={m.status}
                          onChange={(e) =>
                            updateDraft((next) => {
                              next.machines[idx].status = e.target.value as MachineStatus;
                            })
                          }
                        >
                          <option value="available">available</option>
                          <option value="in_use">in_use</option>
                          <option value="maintenance">maintenance</option>
                          <option value="breakdown">breakdown</option>
                        </select>
                      </td>
                      <td className="py-2 pr-3">
                        <input
                          type="number"
                          className="field-input py-1 px-2 text-xs font-mono-num"
                          value={m.hour_meter}
                          onChange={(e) =>
                            updateDraft((next) => {
                              next.machines[idx].hour_meter = Number(e.target.value) || 0;
                            })
                          }
                        />
                      </td>
                      <td className="py-2 pr-3">
                        <input
                          type="number"
                          step="0.1"
                          className="field-input py-1 px-2 text-xs font-mono-num"
                          value={m.diesel_norm_per_unit}
                          onChange={(e) =>
                            updateDraft((next) => {
                              next.machines[idx].diesel_norm_per_unit = Number(e.target.value) || 0;
                            })
                          }
                        />
                      </td>
                      <td className="py-2 pr-3">
                        <input
                          type="number"
                          className="field-input py-1 px-2 text-xs font-mono-num"
                          value={m.monthly_emi}
                          onChange={(e) =>
                            updateDraft((next) => {
                              next.machines[idx].monthly_emi = Number(e.target.value) || 0;
                            })
                          }
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'operators' && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse min-w-[600px]">
                <thead>
                  <tr className="hairline-b text-left text-[var(--ink-muted)]">
                    <th className="py-2 pr-3 font-medium">{tr(lang, 'Name', 'नाम')}</th>
                    <th className="py-2 pr-3 font-medium">{tr(lang, 'Phone', 'फ़ोन')}</th>
                    <th className="py-2 pr-3 font-medium w-28">{tr(lang, 'Rate (₹/hr)', 'दर (₹/घंटा)')}</th>
                    <th className="py-2 pr-3 font-medium w-28">{tr(lang, 'On Leave', 'छुट्टी पर')}</th>
                  </tr>
                </thead>
                <tbody>
                  {draft.operators.map((op, idx) => (
                    <tr key={op.id} className="hairline-b">
                      <td className="py-2 pr-3">
                        <input
                          className="field-input py-1 px-2 text-xs"
                          value={op.name}
                          onChange={(e) =>
                            updateDraft((next) => {
                              next.operators[idx].name = e.target.value;
                            })
                          }
                        />
                      </td>
                      <td className="py-2 pr-3">
                        <input
                          className="field-input py-1 px-2 text-xs font-mono-num"
                          value={op.phone}
                          onChange={(e) =>
                            updateDraft((next) => {
                              next.operators[idx].phone = e.target.value;
                            })
                          }
                        />
                      </td>
                      <td className="py-2 pr-3">
                        <input
                          type="number"
                          className="field-input py-1 px-2 text-xs font-mono-num"
                          value={op.hourly_rate}
                          onChange={(e) =>
                            updateDraft((next) => {
                              next.operators[idx].hourly_rate = Number(e.target.value) || 0;
                            })
                          }
                        />
                      </td>
                      <td className="py-2 pr-3">
                        <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={op.on_leave}
                            onChange={(e) =>
                              updateDraft((next) => {
                                next.operators[idx].on_leave = e.target.checked;
                              })
                            }
                            className="accent-[var(--accent-forest)]"
                          />
                          <span className="text-[var(--ink-secondary)]">
                            {op.on_leave ? tr(lang, 'Leave', 'छुट्टी') : tr(lang, 'Active', 'सक्रिय')}
                          </span>
                        </label>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'tools' && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse min-w-[660px]">
                <thead>
                  <tr className="hairline-b text-left text-[var(--ink-muted)]">
                    <th className="py-2 pr-3 font-medium w-24">{tr(lang, 'Code', 'कोड')}</th>
                    <th className="py-2 pr-3 font-medium">{tr(lang, 'Name', 'नाम')}</th>
                    <th className="py-2 pr-3 font-medium w-28">{tr(lang, 'Status', 'स्थिति')}</th>
                    <th className="py-2 pr-3 font-medium w-28">{tr(lang, 'Daily Rate (₹)', 'दैनिक दर (₹)')}</th>
                    <th className="py-2 pr-3 font-medium w-28">{tr(lang, 'Deposit (₹)', 'जमा (₹)')}</th>
                  </tr>
                </thead>
                <tbody>
                  {draft.tools.map((tool, idx) => (
                    <tr key={tool.id} className="hairline-b">
                      <td className="py-2 pr-3">
                        <input
                          className="field-input py-1 px-2 text-xs font-mono-num"
                          value={tool.code}
                          onChange={(e) =>
                            updateDraft((next) => {
                              next.tools[idx].code = e.target.value;
                            })
                          }
                        />
                      </td>
                      <td className="py-2 pr-3">
                        <input
                          className="field-input py-1 px-2 text-xs"
                          value={tool.name}
                          onChange={(e) =>
                            updateDraft((next) => {
                              next.tools[idx].name = e.target.value;
                            })
                          }
                        />
                      </td>
                      <td className="py-2 pr-3">
                        <select
                          className="field-input py-1 px-2 text-xs"
                          value={tool.status}
                          onChange={(e) =>
                            updateDraft((next) => {
                              next.tools[idx].status = e.target.value as 'in_store' | 'out' | 'repair';
                            })
                          }
                        >
                          <option value="in_store">in_store</option>
                          <option value="out">out</option>
                          <option value="repair">repair</option>
                        </select>
                      </td>
                      <td className="py-2 pr-3">
                        <input
                          type="number"
                          className="field-input py-1 px-2 text-xs font-mono-num"
                          value={tool.daily_rate}
                          onChange={(e) =>
                            updateDraft((next) => {
                              next.tools[idx].daily_rate = Number(e.target.value) || 0;
                            })
                          }
                        />
                      </td>
                      <td className="py-2 pr-3">
                        <input
                          type="number"
                          className="field-input py-1 px-2 text-xs font-mono-num"
                          value={tool.deposit_amount}
                          onChange={(e) =>
                            updateDraft((next) => {
                              next.tools[idx].deposit_amount = Number(e.target.value) || 0;
                            })
                          }
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'bookings' && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse min-w-[740px]">
                <thead>
                  <tr className="hairline-b text-left text-[var(--ink-muted)]">
                    <th className="py-2 pr-3 font-medium w-16">#Q</th>
                    <th className="py-2 pr-3 font-medium">{tr(lang, 'Farmer', 'किसान')}</th>
                    <th className="py-2 pr-3 font-medium">{tr(lang, 'Village', 'गाँव')}</th>
                    <th className="py-2 pr-3 font-medium">{tr(lang, 'Service', 'सेवा')}</th>
                    <th className="py-2 pr-3 font-medium w-32">{tr(lang, 'Status', 'स्थिति')}</th>
                    <th className="py-2 pr-3 font-medium w-24">{tr(lang, 'Units', 'इकाई')}</th>
                    <th className="py-2 pr-3 font-medium w-24">{tr(lang, 'Rate (₹)', 'दर (₹)')}</th>
                  </tr>
                </thead>
                <tbody>
                  {draft.bookings.map((bk, idx) => (
                    <tr key={bk.id} className="hairline-b">
                      <td className="py-2 pr-3">
                        <input
                          type="number"
                          className="field-input py-1 px-2 text-xs font-mono-num"
                          value={bk.queue_number}
                          onChange={(e) =>
                            updateDraft((next) => {
                              next.bookings[idx].queue_number = Math.max(1, Number(e.target.value) || 1);
                            })
                          }
                        />
                      </td>
                      <td className="py-2 pr-3 text-[var(--ink-primary)] truncate max-w-[140px]">
                        {farmerName(bk.farmer_id)}
                      </td>
                      <td className="py-2 pr-3 text-[var(--ink-secondary)]">
                        {villageName(bk.village_id)}
                      </td>
                      <td className="py-2 pr-3 text-[var(--ink-secondary)]">
                        {bk.service_type}
                      </td>
                      <td className="py-2 pr-3">
                        <select
                          className="field-input py-1 px-2 text-xs"
                          value={bk.status}
                          onChange={(e) =>
                            updateDraft((next) => {
                              next.bookings[idx].status = e.target.value as BookingStatus;
                            })
                          }
                        >
                          <option value="requested">requested</option>
                          <option value="confirmed">confirmed</option>
                          <option value="in_progress">in_progress</option>
                          <option value="done">done</option>
                          <option value="cancelled">cancelled</option>
                        </select>
                      </td>
                      <td className="py-2 pr-3">
                        <input
                          type="number"
                          step="0.1"
                          className="field-input py-1 px-2 text-xs font-mono-num"
                          value={bk.estimate_units}
                          onChange={(e) =>
                            updateDraft((next) => {
                              next.bookings[idx].estimate_units = Number(e.target.value) || 0;
                            })
                          }
                        />
                      </td>
                      <td className="py-2 pr-3">
                        <input
                          type="number"
                          className="field-input py-1 px-2 text-xs font-mono-num"
                          value={bk.rate_applied}
                          onChange={(e) =>
                            updateDraft((next) => {
                              next.bookings[idx].rate_applied = Number(e.target.value) || 0;
                            })
                          }
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'invoices' && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse min-w-[680px]">
                <thead>
                  <tr className="hairline-b text-left text-[var(--ink-muted)]">
                    <th className="py-2 pr-3 font-medium">{tr(lang, 'Invoice #', 'बिल क्र.')}</th>
                    <th className="py-2 pr-3 font-medium">{tr(lang, 'Farmer', 'किसान')}</th>
                    <th className="py-2 pr-3 font-medium w-28">{tr(lang, 'Total (₹)', 'कुल (₹)')}</th>
                    <th className="py-2 pr-3 font-medium w-28">{tr(lang, 'Paid (₹)', 'जमा (₹)')}</th>
                    <th className="py-2 pr-3 font-medium w-28">{tr(lang, 'Balance (₹)', 'बकाया (₹)')}</th>
                    <th className="py-2 pr-3 font-medium w-28">{tr(lang, 'Status', 'स्थिति')}</th>
                  </tr>
                </thead>
                <tbody>
                  {draft.invoices.map((inv, idx) => (
                    <tr key={inv.id} className="hairline-b">
                      <td className="py-2 pr-3 font-mono-num text-[var(--ink-primary)]">
                        {inv.invoice_number}
                      </td>
                      <td className="py-2 pr-3 text-[var(--ink-secondary)]">
                        {farmerName(inv.farmer_id)}
                      </td>
                      <td className="py-2 pr-3">
                        <input
                          type="number"
                          className="field-input py-1 px-2 text-xs font-mono-num"
                          value={inv.total}
                          onChange={(e) => {
                            const total = Math.max(0, Number(e.target.value) || 0);
                            updateDraft((next) => {
                              const row = next.invoices[idx];
                              row.total = total;
                              row.subtotal = total;
                              row.balance = Math.max(0, total - row.paid_amount);
                              row.status = row.balance === 0 ? 'paid' : row.paid_amount > 0 ? 'partial' : 'unpaid';
                            });
                          }}
                        />
                      </td>
                      <td className="py-2 pr-3">
                        <input
                          type="number"
                          className="field-input py-1 px-2 text-xs font-mono-num"
                          value={inv.paid_amount}
                          onChange={(e) => {
                            const paid = Math.max(0, Number(e.target.value) || 0);
                            updateDraft((next) => {
                              const row = next.invoices[idx];
                              row.paid_amount = paid;
                              row.balance = Math.max(0, row.total - paid);
                              row.status = row.balance === 0 ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
                            });
                          }}
                        />
                      </td>
                      <td className="py-2 pr-3 font-mono-num text-[var(--ink-primary)]">
                        ₹{inv.balance.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 pr-3 text-[var(--ink-secondary)] capitalize">
                        {inv.status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'raw' && (
            <div className="space-y-2 h-full flex flex-col">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-[var(--ink-muted)]">
                  {tr(lang, 'Edit the complete JSON snapshot directly.', 'संपूर्ण JSON डेटा सीधे संपादित करें।')}
                </p>
                {rawError && (
                  <span className="inline-flex items-center gap-1 text-xs text-[var(--state-crit)]">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    {rawError}
                  </span>
                )}
              </div>
              <textarea
                value={rawText}
                onChange={(e) => {
                  setRawText(e.target.value);
                  setDirty(true);
                  setRawError('');
                }}
                spellCheck={false}
                className="field-input font-mono-num text-[11px] leading-relaxed min-h-[380px] flex-1 resize-y"
              />
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-[var(--bg-surface)] hairline-t shrink-0">
          <div className="flex items-center gap-2">
            <HoldToConfirmButton
              label={
                resetting
                  ? tr(lang, 'Resetting…', 'रीसेट हो रहा…')
                  : tr(lang, 'Hold to Reset Demo Data', 'रीसेट हेतु दबाए रखें')
              }
              holdingLabel={tr(lang, 'Keep holding…', 'दबाए रखें…')}
              disabled={resetting || saving}
              onConfirm={handleReset}
            />
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="btn-secondary py-1.5 px-3 text-xs"
            >
              {tr(lang, 'Close', 'बंद करें')}
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving || resetting}
              className="btn-primary py-1.5 px-4 text-xs"
            >
              <Save className="w-3.5 h-3.5" />
              {saving
                ? tr(lang, 'Saving…', 'सेव हो रहा…')
                : dirty
                ? tr(lang, 'Save Changes', 'बदलाव सेव करें')
                : tr(lang, 'Saved', 'सेव है')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
