import { useState } from 'react';
import { Wrench, AlertTriangle, Plus, Minus, CheckCircle2 } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { evaluateServiceDue, formatINR } from '../shared/business.ts';
import type { DatabaseState, Language } from '../shared/types.ts';
import { tr } from '../lib/i18n.ts';

export function MaintenanceView({
  db,
  lang,
  onRefresh,
  notify,
}: {
  db: DatabaseState;
  lang: Language;
  onRefresh: () => Promise<void>;
  notify: (tone: 'ok' | 'error', text: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [svcTarget, setSvcTarget] = useState<{ id: string; code: string } | null>(null);
  const [svcMechanic, setSvcMechanic] = useState('Rakesh Mistri');
  const [svcCost, setSvcCost] = useState(4500);
  const [svcParts, setSvcParts] = useState('Engine oil, filter kit, grease, belt tension check');

  const [bdMachineId, setBdMachineId] = useState(db.machines[0]?.id || '');
  const [bdDesc, setBdDesc] = useState('');

  const handleCompleteService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!svcTarget) return;
    setBusy(true);
    try {
      await apiRequest('/api/maintenance/service', {
        method: 'POST',
        body: JSON.stringify({
          machine_id: svcTarget.id,
          cost: Number(svcCost) || 0,
          mechanic_name: svcMechanic.trim() || 'Rakesh Mistri',
          parts_used: svcParts.trim() || 'Standard service',
        }),
      });
      setSvcTarget(null);
      await onRefresh();
      notify('ok', tr(lang, `Completed service for ${svcTarget.code}. Hour-meter interval reset.`, `${svcTarget.code} की सर्विस पूरी हुई और मीटर अंतराल रीसेट हुआ।`));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Service update failed');
    } finally {
      setBusy(false);
    }
  };

  const handleReportBreakdown = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bdMachineId || !bdDesc.trim()) return;
    setBusy(true);
    try {
      const res = await apiRequest<{ requeued_count: number }>('/api/breakdowns', {
        method: 'POST',
        body: JSON.stringify({
          machine_id: bdMachineId,
          reported_by: 'Workshop',
          description: bdDesc.trim(),
        }),
      });
      setBdDesc('');
      await onRefresh();
      notify('ok', tr(lang, `Breakdown logged. ${res.requeued_count} booking(s) re-queued.`, `खराबी दर्ज हुई; ${res.requeued_count} बुकिंग पुनः कतार में रखी गईं।`));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to log breakdown');
    } finally {
      setBusy(false);
    }
  };

  const handleResolveBreakdown = async (id: string) => {
    setBusy(true);
    try {
      await apiRequest(`/api/breakdowns/${id}/resolve`, {
        method: 'PATCH',
        body: JSON.stringify({ repair_cost: 3600, downtime_hours: 6 }),
      });
      await onRefresh();
      notify('ok', tr(lang, 'Breakdown ticket resolved. Machine marked available.', 'खराबी ठीक हुई, मशीन अब उपलब्ध है।'));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to resolve breakdown');
    } finally {
      setBusy(false);
    }
  };

  const handleAdjustSpare = async (id: string, delta: number) => {
    setBusy(true);
    try {
      await apiRequest(`/api/spares/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ delta }),
      });
      await onRefresh();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to update spare stock');
    } finally {
      setBusy(false);
    }
  };

  const lowStock = db.spare_parts.filter((p) => p.stock_qty <= p.min_qty);

  return (
    <div className="view-enter space-y-6">
      <div className="pb-5 hairline-b">
        <h1 className="font-display text-2xl sm:text-3xl font-semibold">
          {tr(lang, 'Engine-Hour Maintenance, Spares & Breakdowns', 'मशीन सर्विस, स्पेयर पार्ट्स व खराबी')}
        </h1>
        <p className="text-sm text-[var(--ink-secondary)] mt-1">
          {tr(
            lang,
            'Alerts trigger at 90% of engine-hour service interval and red when overdue. Keep critical belts and blades stocked before harvest.',
            'इंजन घंटे के 90% पर चेतावनी और समय निकलने पर लाल अलर्ट। कटाई से पहले ज़रूरी बेल्ट व ब्लेड स्टॉक में रखें।'
          )}
        </p>
      </div>

      {/* Active Breakdowns */}
      {db.breakdowns.some((b) => b.status !== 'resolved') && (
        <section className="surface-card overflow-hidden">
          <div className="px-5 py-3.5 hairline-b bg-[var(--state-crit-bg)] flex items-center gap-2 text-sm font-semibold text-[var(--state-crit)]">
            <AlertTriangle className="w-4 h-4" />
            {tr(lang, 'Open Breakdown Tickets', 'सक्रिय खराबी टिकट')}
          </div>
          <div className="divide-y divide-[var(--line-hairline)]">
            {db.breakdowns
              .filter((b) => b.status !== 'resolved')
              .map((t) => {
                const m = db.machines.find((x) => x.id === t.machine_id);
                return (
                  <div key={t.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="font-semibold text-sm">
                        <span className="font-mono-num">{m?.code}</span> · {m?.name}
                      </div>
                      <p className="text-sm text-[var(--ink-secondary)]">{t.description}</p>
                      <p className="text-xs text-[var(--ink-muted)]">
                        Reported by {t.reported_by} · Mechanic: {t.mechanic_assigned} · {t.requeued_booking_ids.length} booking(s) re-queued
                      </p>
                    </div>
                    <button onClick={() => handleResolveBreakdown(t.id)} disabled={busy} className="btn-primary shrink-0">
                      <CheckCircle2 className="w-4 h-4" />
                      {tr(lang, 'Mark Repaired', 'मरम्मत पूर्ण')}
                    </button>
                  </div>
                );
              })}
          </div>
        </section>
      )}

      {/* Log Service Custom Panel */}
      {svcTarget && (
        <form onSubmit={handleCompleteService} className="surface-card panel-reveal p-5 space-y-4">
          <div className="flex items-center justify-between hairline-b pb-3">
            <h2 className="font-display text-lg font-semibold">
              {tr(lang, `Log Engine-Hour Service — ${svcTarget.code}`, `सर्विस दर्ज करें — ${svcTarget.code}`)}
            </h2>
            <button type="button" onClick={() => setSvcTarget(null)} className="text-xs text-[var(--ink-muted)] cursor-pointer">
              {tr(lang, 'Cancel', 'रद्द')}
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Mechanic Name', 'मैकेनिक नाम')}</span>
              <input className="field-input mt-1 text-sm" value={svcMechanic} onChange={(e) => setSvcMechanic(e.target.value)} required />
            </label>
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Service Cost (₹)', 'सर्विस खर्च (₹)')}</span>
              <input type="number" min="0" className="field-input mt-1 text-sm font-mono-num" value={svcCost} onChange={(e) => setSvcCost(Number(e.target.value))} required />
            </label>
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Parts / Work Done', 'उपयोग पार्ट्स / कार्य')}</span>
              <input className="field-input mt-1 text-sm" value={svcParts} onChange={(e) => setSvcParts(e.target.value)} required />
            </label>
          </div>
          <button type="submit" disabled={busy} className="btn-primary text-xs">
            <Wrench className="w-3.5 h-3.5" />
            {tr(lang, 'Save Service & Reset Interval', 'सर्विस सेव करें')}
          </button>
        </form>
      )}

      {/* Fleet Service Schedule */}
      <section className="surface-card overflow-hidden">
        <div className="px-5 py-3.5 hairline-b bg-[var(--bg-subtle)] text-xs font-medium text-[var(--ink-secondary)]">
          {tr(lang, 'Fleet Service Status by Engine Hours', 'इंजन घंटे अनुसार सर्विस स्थिति')} ({db.machines.length} units)
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="hairline-b text-left text-xs font-medium text-[var(--ink-muted)]">
                <th className="py-2.5 px-5">{tr(lang, 'Machine', 'मशीन')}</th>
                <th className="py-2.5 px-3 text-right">{tr(lang, 'Hour Meter', 'मीटर रीडिंग')}</th>
                <th className="py-2.5 px-3 text-right">{tr(lang, 'Since Service', 'पिछली सर्विस से')}</th>
                <th className="py-2.5 px-3">{tr(lang, 'Interval Health', 'स्थिति')}</th>
                <th className="py-2.5 px-5 text-right">{tr(lang, 'Action', 'कार्रवाई')}</th>
              </tr>
            </thead>
            <tbody>
              {db.machines.map((m) => {
                const due = evaluateServiceDue(m, db.settings.service_warning_pct);
                return (
                  <tr key={m.id} className="hairline-b last:border-b-0 hover:bg-[var(--bg-subtle)]">
                    <td className="py-2.5 px-5">
                      <span className="font-mono-num font-semibold text-xs mr-2">{m.code}</span>
                      <span className="text-[var(--ink-primary)]">{m.name}</span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-xs">{m.hour_meter} hr</td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-xs">
                      {due.hoursSinceService} / {m.service_interval_hours} hr
                    </td>
                    <td className="py-2.5 px-3 text-xs font-medium whitespace-nowrap">
                      {due.status === 'overdue' ? (
                        <span className="text-[var(--state-crit)]">
                          Overdue by {Math.abs(due.hoursRemaining)} hr
                        </span>
                      ) : due.status === 'warning' ? (
                        <span className="text-[var(--state-warn)]">
                          Due soon ({due.pctUsed}%)
                        </span>
                      ) : (
                        <span className="text-[var(--state-ok)]">OK ({due.pctUsed}%)</span>
                      )}
                    </td>
                    <td className="py-2.5 px-5 text-right whitespace-nowrap">
                      <button
                        onClick={() => setSvcTarget({ id: m.id, code: m.code })}
                        disabled={busy}
                        className="text-xs font-semibold text-[var(--accent-forest)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Wrench className="w-3.5 h-3.5" />
                        {tr(lang, 'Log Service', 'सर्विस दर्ज')}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Spare Parts Stock & Pre-Season Report */}
      <section className="surface-card overflow-hidden">
        <div className="px-5 py-3.5 hairline-b flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-subtle)]">
          <span className="text-xs font-medium text-[var(--ink-secondary)]">
            {tr(lang, 'Spare Parts Inventory & Pre-Season Stock', 'स्पेयर पार्ट्स स्टॉक')}
          </span>
          <span className="text-xs font-medium text-[var(--state-crit)]">
            {lowStock.length} {tr(lang, 'below minimum stock', 'पार्ट्स न्यूनतम से कम')}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="hairline-b text-left text-xs font-medium text-[var(--ink-muted)]">
                <th className="py-2.5 px-5">{tr(lang, 'Part', 'पार्ट')}</th>
                <th className="py-2.5 px-3">{tr(lang, 'Season', 'सीज़न')}</th>
                <th className="py-2.5 px-3">{tr(lang, 'Supplier', 'सप्लायर')}</th>
                <th className="py-2.5 px-3 text-right">{tr(lang, 'Unit Cost', 'कीमत')}</th>
                <th className="py-2.5 px-5 text-right">{tr(lang, 'Stock / Min', 'स्टॉक / न्यूनतम')}</th>
              </tr>
            </thead>
            <tbody>
              {db.spare_parts.map((p) => {
                const isLow = p.stock_qty <= p.min_qty;
                return (
                  <tr key={p.id} className="hairline-b last:border-b-0">
                    <td className="py-3 px-5">
                      <div className="font-medium">{p.name}</div>
                      <div className="text-xs font-mono-num text-[var(--ink-muted)]">{p.sku}</div>
                    </td>
                    <td className="py-3 px-3 text-xs text-[var(--ink-secondary)]">{p.season_tag.replace('_', ' ')}</td>
                    <td className="py-3 px-3 text-xs text-[var(--ink-secondary)]">{p.supplier}</td>
                    <td className="py-3 px-3 text-right font-mono-num text-xs">{formatINR(p.unit_cost)}</td>
                    <td className="py-3 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button onClick={() => handleAdjustSpare(p.id, -1)} className="p-1 rounded border border-[var(--line-hairline)] hover:bg-[var(--bg-subtle)] cursor-pointer" aria-label="Decrease stock">
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className={`font-mono-num text-xs font-semibold min-w-[44px] text-center ${isLow ? 'text-[var(--state-crit)]' : 'text-[var(--ink-primary)]'}`}>
                          {p.stock_qty} / {p.min_qty}
                        </span>
                        <button onClick={() => handleAdjustSpare(p.id, 1)} className="p-1 rounded border border-[var(--line-hairline)] hover:bg-[var(--bg-subtle)] cursor-pointer" aria-label="Increase stock">
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Report New Breakdown + Completed Service History */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <form onSubmit={handleReportBreakdown} className="surface-card p-5 space-y-3">
          <h2 className="font-display text-base font-semibold flex items-center gap-2 hairline-b pb-2.5">
            <AlertTriangle className="w-4 h-4 text-[var(--state-crit)]" />
            {tr(lang, 'Log Workshop Breakdown Ticket', 'नई मशीन खराबी दर्ज करें')}
          </h2>
          <select className="field-input text-xs" value={bdMachineId} onChange={(e) => setBdMachineId(e.target.value)}>
            {db.machines.map((m) => (
              <option key={m.id} value={m.id}>{m.code} · {m.name} ({m.status})</option>
            ))}
          </select>
          <textarea
            required
            placeholder={tr(lang, 'Describe fault (affected bookings will re-queue automatically)…', 'खराबी का विवरण लिखें…')}
            className="field-input text-xs min-h-[76px]"
            value={bdDesc}
            onChange={(e) => setBdDesc(e.target.value)}
          />
          <button type="submit" disabled={busy || !bdDesc.trim()} className="btn-secondary text-xs text-[var(--state-crit)]">
            {tr(lang, 'Create Breakdown & Re-queue Bookings', 'खराबी दर्ज करें')}
          </button>
        </form>

        <section className="surface-card overflow-hidden">
          <div className="px-5 py-3 hairline-b bg-[var(--bg-subtle)] text-xs font-medium text-[var(--ink-secondary)]">
            {tr(lang, 'Recent Completed Services', 'हाल की पूर्ण सर्विस')} ({db.service_logs.length})
          </div>
          <div className="divide-y divide-[var(--line-hairline)] max-h-[240px] overflow-y-auto text-xs">
            {db.service_logs.map((sl) => {
              const m = db.machines.find((x) => x.id === sl.machine_id);
              return (
                <div key={sl.id} className="px-5 py-3 flex items-start justify-between gap-3">
                  <div>
                    <div className="font-semibold"><span className="font-mono-num">{m?.code || sl.machine_id}</span> · {sl.mechanic_name}</div>
                    <div className="text-[var(--ink-secondary)]">{sl.parts_used}</div>
                    <div className="font-mono-num text-[var(--ink-muted)]">{sl.service_date} · at {sl.done_at_hours} hr</div>
                  </div>
                  <span className="font-mono-num font-semibold shrink-0">{formatINR(sl.cost)}</span>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
