import { useState } from 'react';
import { CloudRain, CalendarCheck2, ShieldAlert, CalendarClock, Search } from 'lucide-react';
import { ApiError, apiRequest } from '../lib/api.ts';
import { useDebouncedValue } from '../lib/hooks.ts';
import { EmptyState } from '../components/EmptyState.tsx';
import { formatTimeShort, getLocalDateString, SERVICE_META } from '../shared/business.ts';
import type { Booking, DatabaseState, Language, ServiceType } from '../shared/types.ts';
import { tr } from '../lib/i18n.ts';

const START_HR = 6;
const END_HR = 20;
const TOTAL_HRS = END_HR - START_HR;

export function ScheduleView({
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
  const [selectedDate, setSelectedDate] = useState(() => getLocalDateString());
  const [axis, setAxis] = useState<'machine' | 'operator'>('machine');
  const [queueFilter, setQueueFilter] = useState<'all' | ServiceType>('all');
  const [busy, setBusy] = useState(false);

  // Assign slot modal/inline state
  const [assigning, setAssigning] = useState<Booking | null>(null);
  const [assignMachine, setAssignMachine] = useState('');
  const [assignOp, setAssignOp] = useState('');
  const [assignStart, setAssignStart] = useState('09:00');
  const [assignEnd, setAssignEnd] = useState('12:00');
  const [suggestedSlot, setSuggestedSlot] = useState<{ startIso: string; endIso: string } | null>(null);

  // Override modal state
  const [overrideTarget, setOverrideTarget] = useState<Booking | null>(null);
  const [overrideReason, setOverrideReason] = useState('');
  const [overrideApprover, setOverrideApprover] = useState('Owner');
  const [farmerFilter, setFarmerFilter] = useState<string>('all');
  const [queueSearch, setQueueSearch] = useState('');
  const debouncedQueueSearch = useDebouncedValue(queueSearch, 180);

  const activeBookings = db.bookings.filter((b) => b.status !== 'cancelled' && b.status !== 'done');
  const filteredQueue = activeBookings
    .filter((b) => {
      if (queueFilter !== 'all' && b.service_type !== queueFilter) return false;
      if (farmerFilter !== 'all' && b.farmer_id !== farmerFilter) return false;
      const q = debouncedQueueSearch.trim().toLowerCase();
      if (!q) return true;
      const fm = db.farmers.find((f) => f.id === b.farmer_id);
      const vl = db.villages.find((v) => v.id === b.village_id);
      return (
        (fm?.name || '').toLowerCase().includes(q) ||
        (vl?.name || '').toLowerCase().includes(q) ||
        b.crop.toLowerCase().includes(q) ||
        `#q${b.queue_number}`.includes(q) ||
        String(b.queue_number).includes(q)
      );
    })
    .sort((a, b) => a.service_type.localeCompare(b.service_type) || a.queue_number - b.queue_number);

  const toLocalDateKey = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  const dayBookings = db.bookings.filter(
    (b) => b.status !== 'cancelled' && b.start_time && toLocalDateKey(b.start_time) === selectedDate
  );

  const toTimeInput = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '10:00';
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  const openAssign = (bk: Booking) => {
    setAssigning(bk);
    setSuggestedSlot(null);
    const neededType = SERVICE_META[bk.service_type].machineType;
    const defaultM = db.machines.find((m) => m.type === neededType && m.status !== 'breakdown')?.id || '';
    const defaultOp = db.operators.find((o) => !o.on_leave && o.skills.includes(bk.service_type))?.id || '';
    setAssignMachine(bk.machine_id || defaultM);
    setAssignOp(bk.operator_id || defaultOp);
    if (bk.start_time && bk.end_time) {
      setSelectedDate(toLocalDateKey(bk.start_time));
      setAssignStart(toTimeInput(bk.start_time));
      setAssignEnd(toTimeInput(bk.end_time));
    } else {
      setAssignStart('10:00');
      setAssignEnd('13:00');
    }
  };

  const handleCancelBooking = async (bk: Booking) => {
    setBusy(true);
    try {
      await apiRequest(`/api/bookings/${bk.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'cancelled' }),
      });
      if (assigning?.id === bk.id) setAssigning(null);
      await onRefresh();
      notify('ok', tr(lang, `Booking #Q${bk.queue_number} cancelled.`, `बुकिंग #Q${bk.queue_number} रद्द की गई।`));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to cancel booking');
    } finally {
      setBusy(false);
    }
  };

  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assigning) return;
    setBusy(true);
    setSuggestedSlot(null);
    try {
      const startIso = new Date(`${selectedDate}T${assignStart}:00`).toISOString();
      const endIso = new Date(`${selectedDate}T${assignEnd}:00`).toISOString();
      await apiRequest(`/api/bookings/${assigning.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          machine_id: assignMachine,
          operator_id: assignOp,
          start_time: startIso,
          end_time: endIso,
        }),
      });
      setAssigning(null);
      await onRefresh();
      notify('ok', tr(lang, 'Booking slot assigned with travel buffer verified.', 'बुकिंग स्लॉट और यात्रा समय सुरक्षित रूप से आवंटित हो गया।'));
    } catch (err) {
      if (err instanceof ApiError && err.payload?.suggested_slot) {
        const s = err.payload.suggested_slot as { startIso: string; endIso: string };
        setSuggestedSlot(s);
      }
      notify('error', err instanceof Error ? err.message : 'Overlap detected');
    } finally {
      setBusy(false);
    }
  };

  const handleUseSuggested = async () => {
    if (!assigning || !suggestedSlot) return;
    setBusy(true);
    try {
      await apiRequest(`/api/bookings/${assigning.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          machine_id: assignMachine,
          operator_id: assignOp,
          start_time: suggestedSlot.startIso,
          end_time: suggestedSlot.endIso,
        }),
      });
      setAssigning(null);
      setSuggestedSlot(null);
      await onRefresh();
      notify('ok', tr(lang, 'Moved to next conflict-free slot.', 'अगले खाली स्लॉट में आवंटित किया गया।'));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not apply slot');
    } finally {
      setBusy(false);
    }
  };

  const handleRainDelay = async () => {
    setBusy(true);
    try {
      const res = await apiRequest<{ shifted_count: number }>('/api/schedule/rain-delay', {
        method: 'POST',
        body: JSON.stringify({ date: selectedDate, shift_days: 1 }),
      });
      await onRefresh();
      notify(
        'ok',
        tr(
          lang,
          `Rain delay applied: shifted ${res.shifted_count} booking(s) to next day & sent Hindi notices.`,
          `वर्षा देरी लागू: ${res.shifted_count} बुकिंग अगले दिन आगे बढ़ाई गईं व हिंदी संदेश भेजे गए।`
        )
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Rain delay failed');
    } finally {
      setBusy(false);
    }
  };

  const handleAutoSchedule = async () => {
    setBusy(true);
    try {
      const res = await apiRequest<{ suggestions: unknown[] }>('/api/schedule/auto-suggest', {
        method: 'POST',
        body: JSON.stringify({ apply: true }),
      });
      await onRefresh();
      notify(
        'ok',
        tr(
          lang,
          `Smart village-clustered schedule assigned ${res.suggestions.length} pending booking(s).`,
          `गाँव दूरी कम करते हुए ${res.suggestions.length} बुकिंग आवंटित की गईं।`
        )
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Auto-schedule failed');
    } finally {
      setBusy(false);
    }
  };

  const handleOverrideSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!overrideTarget) return;
    setBusy(true);
    try {
      await apiRequest(`/api/bookings/${overrideTarget.id}/override-queue`, {
        method: 'POST',
        body: JSON.stringify({ reason: overrideReason, approver: overrideApprover }),
      });
      setOverrideTarget(null);
      setOverrideReason('');
      await onRefresh();
      notify('ok', tr(lang, 'Queue override logged permanently in AuditLog.', 'कतार प्राथमिकता परिवर्तन ऑडिट लॉग में दर्ज हुआ।'));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Override failed');
    } finally {
      setBusy(false);
    }
  };

  const toggleOperatorLeave = async (opId: string, currentLeave: boolean) => {
    setBusy(true);
    try {
      await apiRequest(`/api/operators/${opId}/leave`, {
        method: 'PATCH',
        body: JSON.stringify({ on_leave: !currentLeave, leave_reason: 'Home sowing leave' }),
      });
      await onRefresh();
      notify('ok', tr(lang, 'Operator availability updated.', 'ऑपरेटर उपलब्धता अपडेट हुई।'));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed');
    } finally {
      setBusy(false);
    }
  };

  const rows =
    axis === 'machine'
      ? db.machines.slice(0, 12).map((m) => ({
          id: m.id,
          label: `${m.code} · ${m.name}`,
          sub: m.status === 'breakdown' ? 'Breakdown' : m.status === 'maintenance' ? 'Service' : `${m.hour_meter} hr`,
          flagged: m.status === 'breakdown' || m.status === 'maintenance',
          bookings: dayBookings.filter((b) => b.machine_id === m.id),
        }))
      : db.operators.map((o) => ({
          id: o.id,
          label: o.name,
          sub: o.on_leave ? `On leave` : `₹${o.hourly_rate}/hr`,
          flagged: o.on_leave,
          bookings: dayBookings.filter((b) => b.operator_id === o.id),
        }));

  return (
    <div className="view-enter space-y-6">
      {/* Header + Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 hairline-b">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold">
            {tr(lang, 'Overlap-Proof Scheduler & Fair Queue', 'मशीन शेड्यूलर व पारदर्शी कतार')}
          </h1>
          <p className="text-sm text-[var(--ink-secondary)] mt-1">
            {tr(
              lang,
              'Hard conflict protection with village-to-village travel buffers. Every priority override requires a reason and approver.',
              'गाँव से गाँव यात्रा समय सहित दोहरी बुकिंग पर सख्त रोक। कतार बदलाव हेतु कारण व स्वीकर्ता आवश्यक।'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="field-input w-auto font-mono-num text-xs py-1.5"
          />
          <button onClick={handleAutoSchedule} disabled={busy} className="btn-secondary">
            <CalendarCheck2 className="w-3.5 h-3.5" />
            {tr(lang, 'Auto-Suggest', 'स्मार्ट आवंटन')}
          </button>
          <button onClick={handleRainDelay} disabled={busy} className="btn-primary">
            <CloudRain className="w-3.5 h-3.5" />
            {tr(lang, 'Rain Delay (+1 Day)', 'वर्षा देरी (+1 दिन)')}
          </button>
        </div>
      </div>

      {/* Gantt / Timeline Grid */}
      <section className="surface-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 hairline-b bg-[var(--bg-subtle)]">
          <div className="flex items-center gap-1 p-0.5 bg-[var(--bg-surface)] border border-[var(--line-hairline)] rounded-md">
            <button
              onClick={() => setAxis('machine')}
              className={`px-3 py-1 text-xs font-medium rounded cursor-pointer transition-colors ${
                axis === 'machine' ? 'bg-[var(--accent-forest)] text-[var(--accent-ink)]' : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              {tr(lang, 'By Machine', 'मशीन अनुसार')}
            </button>
            <button
              onClick={() => setAxis('operator')}
              className={`px-3 py-1 text-xs font-medium rounded cursor-pointer transition-colors ${
                axis === 'operator' ? 'bg-[var(--accent-forest)] text-[var(--accent-ink)]' : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              {tr(lang, 'By Operator', 'ऑपरेटर अनुसार')}
            </button>
          </div>
          <div className="text-xs text-[var(--ink-muted)] flex flex-wrap items-center gap-4">
            <span>{tr(lang, 'Solid bar: active job', 'गहरा रंग: सक्रिय बुकिंग')}</span>
            <span>{tr(lang, 'Faded bar: completed', 'हल्का रंग: पूर्ण कार्य')}</span>
            <span>{tr(lang, 'Hatched tail: village travel buffer', 'धारियाँ: यात्रा समय')}</span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <div className="min-w-[820px]">
            {/* Hour Header */}
            <div className="flex hairline-b bg-[var(--bg-surface)]">
              <div className="w-36 sm:w-52 shrink-0 px-3 sm:px-4 py-2 text-xs font-medium text-[var(--ink-muted)] hairline-r sticky left-0 bg-[var(--bg-surface)] z-10">
                {axis === 'machine' ? tr(lang, 'Machine', 'मशीन') : tr(lang, 'Operator', 'ऑपरेटर')}
              </div>
              <div className="flex-1 grid grid-cols-14">
                {Array.from({ length: TOTAL_HRS }).map((_, idx) => (
                  <div
                    key={idx}
                    className="text-[11px] font-mono-num text-[var(--ink-muted)] py-2 pl-1.5 border-l border-[var(--line-hairline)] first:border-l-0"
                  >
                    {String(START_HR + idx).padStart(2, '0')}
                  </div>
                ))}
              </div>
            </div>

            {/* Rows */}
            <div className="divide-y divide-[var(--line-hairline)]">
              {rows.map((row) => (
                <div key={row.id} className="flex items-stretch min-h-[48px]">
                  <div className="w-36 sm:w-52 shrink-0 px-3 sm:px-4 py-2 hairline-r sticky left-0 bg-[var(--bg-surface)] z-10 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[var(--ink-primary)] truncate">{row.label}</div>
                      <div
                        className={`text-[11px] font-mono-num truncate ${
                          row.flagged ? 'text-[var(--state-crit)]' : 'text-[var(--ink-muted)]'
                        }`}
                      >
                        {row.sub}
                      </div>
                    </div>
                    {axis === 'operator' && (
                      <button
                        onClick={() => toggleOperatorLeave(row.id, row.flagged)}
                        className="text-[10px] font-medium text-[var(--accent-forest)] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {row.flagged ? tr(lang, 'Return', 'वापस') : tr(lang, 'Leave', 'छुट्टी')}
                      </button>
                    )}
                  </div>
                  <div className="flex-1 relative bg-[var(--bg-surface)]">
                    {/* Subtle hourly guide lines */}
                    <div className="absolute inset-0 grid grid-cols-14 pointer-events-none">
                      {Array.from({ length: TOTAL_HRS }).map((_, idx) => (
                        <div key={idx} className="border-l border-[var(--line-hairline)]/60 first:border-l-0" />
                      ))}
                    </div>

                    {row.bookings.map((bk) => {
                      const s = new Date(bk.start_time!);
                      const e = new Date(bk.end_time!);
                      const sHr = s.getHours() + s.getMinutes() / 60;
                      const eHr = e.getHours() + e.getMinutes() / 60;
                      const leftPct = Math.max(0, ((sHr - START_HR) / TOTAL_HRS) * 100);
                      const widthPct = Math.max(4, ((Math.min(END_HR, eHr) - Math.max(START_HR, sHr)) / TOTAL_HRS) * 100);
                      const bufferPct = ((bk.travel_buffer_min || 0) / 60 / TOTAL_HRS) * 100;
                      const village = db.villages.find((v) => v.id === bk.village_id)?.name || '';
                      const farmer = db.farmers.find((f) => f.id === bk.farmer_id)?.name || '';
                      const isDone = bk.status === 'done';

                      return (
                        <div
                          key={bk.id}
                          style={{ left: `${leftPct}%`, width: `${Math.min(100 - leftPct, widthPct + bufferPct)}%` }}
                          className="absolute top-1.5 bottom-1.5 flex rounded-md overflow-hidden z-1"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              if (isDone) {
                                notify('ok', tr(lang, `Booking #Q${bk.queue_number} is already completed.`, `बुकिंग #Q${bk.queue_number} पूर्ण हो चुकी है।`));
                                return;
                              }
                              openAssign(bk);
                            }}
                            title={`${farmer} · ${village} · ${formatTimeShort(bk.start_time)}–${formatTimeShort(bk.end_time)}${isDone ? ' (Done)' : ` (+${bk.travel_buffer_min}m travel)`}`}
                            style={{ width: `${(widthPct / (widthPct + bufferPct)) * 100}%` }}
                            className={`h-full px-2 text-left text-[11px] leading-tight flex flex-col justify-center overflow-hidden cursor-pointer transition-colors ${
                              isDone
                                ? 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)] border border-[var(--line-strong)] opacity-80'
                                : 'bg-[var(--accent-forest)] text-[var(--accent-ink)] hover:bg-[var(--accent-forest-hover)]'
                            }`}
                          >
                            <span className="font-semibold truncate">
                              {isDone ? '✓ ' : ''}#Q{bk.queue_number} {village}
                            </span>
                            <span className="opacity-90 truncate text-[10px]">{farmer}</span>
                          </button>
                          {bufferPct > 0 && (
                            <div
                              style={{
                                width: `${(bufferPct / (widthPct + bufferPct)) * 100}%`,
                                backgroundImage: 'var(--travel-stripe)',
                              }}
                              title={`Travel buffer: ${bk.travel_buffer_min} min`}
                              className="h-full shrink-0"
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Assign Slot Inline Panel */}
      {assigning && (
        <form onSubmit={handleAssignSubmit} className="surface-card p-5 space-y-4">
          <div className="flex items-center justify-between hairline-b pb-3">
            <div className="flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-[var(--accent-forest)]" />
              <h2 className="font-display text-lg font-semibold">
                {tr(lang, `Assign Slot — Queue #${assigning.queue_number}`, `स्लॉट आवंटन — कतार #${assigning.queue_number}`)}
              </h2>
            </div>
            <button type="button" onClick={() => setAssigning(null)} className="text-xs text-[var(--ink-muted)] cursor-pointer">
              {tr(lang, 'Close', 'बंद')}
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Machine', 'मशीन')}</span>
              <select className="field-input mt-1" value={assignMachine} onChange={(e) => setAssignMachine(e.target.value)}>
                {db.machines.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.code} — {m.name} ({m.status})
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Operator', 'ऑपरेटर')}</span>
              <select className="field-input mt-1" value={assignOp} onChange={(e) => setAssignOp(e.target.value)}>
                {db.operators.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name} {o.on_leave ? '(On leave)' : ''}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Start Time', 'शुरू समय')}</span>
              <input type="time" className="field-input mt-1 font-mono-num" value={assignStart} onChange={(e) => setAssignStart(e.target.value)} />
            </label>
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'End Time', 'समाप्ति समय')}</span>
              <input type="time" className="field-input mt-1 font-mono-num" value={assignEnd} onChange={(e) => setAssignEnd(e.target.value)} />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={busy} className="btn-primary">
              {tr(lang, 'Save Slot (Check Overlap)', 'स्लॉट सेव करें')}
            </button>
            {suggestedSlot && (
              <button type="button" onClick={handleUseSuggested} className="btn-secondary">
                {tr(
                  lang,
                  `Use Next Free Slot: ${formatTimeShort(suggestedSlot.startIso)} – ${formatTimeShort(suggestedSlot.endIso)}`,
                  `अगला खाली समय लें: ${formatTimeShort(suggestedSlot.startIso)}`
                )}
              </button>
            )}
          </div>
        </form>
      )}

      {/* Override Modal / Drawer */}
      {overrideTarget && (
        <form onSubmit={handleOverrideSubmit} className="surface-card p-5 space-y-4">
          <div className="flex items-center justify-between hairline-b pb-3">
            <div className="flex items-center gap-2 text-[var(--state-warn)]">
              <ShieldAlert className="w-4 h-4" />
              <h2 className="font-display text-lg font-semibold text-[var(--ink-primary)]">
                {tr(lang, 'Audited Fair Queue Override', 'ऑडिटेड कतार प्राथमिकता बदलाव')}
              </h2>
            </div>
            <button type="button" onClick={() => setOverrideTarget(null)} className="text-xs text-[var(--ink-muted)] cursor-pointer">
              {tr(lang, 'Cancel', 'रद्द')}
            </button>
          </div>
          <p className="text-xs text-[var(--ink-secondary)]">
            {tr(
              lang,
              'Moving this booking to Queue #1 will permanently record the reason and approver name in the AuditLog visible to staff.',
              'इस बुकिंग को कतार #1 पर लाने का कारण व स्वीकर्ता का नाम ऑडिट लॉग में स्थायी रूप से दर्ज होगा।'
            )}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Reason (required)', 'कारण (अनिवार्य)')}</span>
              <input
                required
                placeholder="e.g., Seed moisture window / medical urgency"
                className="field-input mt-1"
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
              />
            </label>
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Approver (required)', 'स्वीकर्ता (अनिवार्य)')}</span>
              <input
                required
                className="field-input mt-1"
                value={overrideApprover}
                onChange={(e) => setOverrideApprover(e.target.value)}
              />
            </label>
          </div>
          <button type="submit" disabled={busy} className="btn-primary">
            {tr(lang, 'Confirm Override & Write Audit', 'बदलाव दर्ज करें')}
          </button>
        </form>
      )}

      {/* Transparent Fair Queue Table */}
      <section className="surface-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 hairline-b">
          <h2 className="font-display text-lg font-semibold">
            {tr(lang, 'Fair FIFO Queue Ledger', 'पारदर्शी FIFO बुकिंग कतार')}
          </h2>
          <div className="flex flex-wrap items-center gap-2 max-w-full min-w-0">
            <div className="relative w-full sm:w-auto">
              <Search className="w-3.5 h-3.5 text-[var(--ink-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={queueSearch}
                onChange={(e) => setQueueSearch(e.target.value)}
                placeholder={tr(lang, 'Search queue, village…', 'कतार या गाँव खोजें…')}
                className="field-input pl-8 py-1 text-xs w-full sm:w-44"
              />
            </div>
            <select
              className="field-input w-auto text-xs py-1"
              value={farmerFilter}
              onChange={(e) => setFarmerFilter(e.target.value)}
            >
              <option value="all">{tr(lang, 'All farmers', 'सभी किसान')}</option>
              {db.farmers.map((f) => (
                <option key={f.id} value={f.id}>{f.name}</option>
              ))}
            </select>
            <div className="flex items-center gap-1 p-1 bg-[var(--bg-subtle)] rounded-lg max-w-full overflow-x-auto">
            {(['all', 'rotavator', 'seed_drill', 'combine_harvester', 'straw_reaper'] as const).map((st) => (
              <button
                key={st}
                onClick={() => setQueueFilter(st)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                  queueFilter === st ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs' : 'text-[var(--ink-secondary)]'
                }`}
              >
                {st === 'all' ? tr(lang, 'All', 'सभी') : lang === 'hi' ? SERVICE_META[st].labelHi : SERVICE_META[st].label}
              </button>
            ))}
            </div>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="hairline-b text-left text-xs font-medium text-[var(--ink-muted)] bg-[var(--bg-subtle)]">
                <th className="py-2.5 px-5">{tr(lang, 'Queue', 'कतार')}</th>
                <th className="py-2.5 px-3">{tr(lang, 'Farmer & Village', 'किसान व गाँव')}</th>
                <th className="py-2.5 px-3">{tr(lang, 'Service & Est.', 'सेवा व अनुमान')}</th>
                <th className="py-2.5 px-3">{tr(lang, 'Assigned', 'आवंटन')}</th>
                <th className="py-2.5 px-3">{tr(lang, 'Price List', 'दर सूची')}</th>
                <th className="py-2.5 px-5 text-right">{tr(lang, 'Actions', 'कार्रवाई')}</th>
              </tr>
            </thead>
            <tbody>
              {filteredQueue.map((bk) => {
                const farmer = db.farmers.find((f) => f.id === bk.farmer_id);
                const village = db.villages.find((v) => v.id === bk.village_id);
                const machine = db.machines.find((m) => m.id === bk.machine_id);
                const op = db.operators.find((o) => o.id === bk.operator_id);
                const meta = SERVICE_META[bk.service_type];
                return (
                  <tr key={bk.id} className="hairline-b last:border-b-0 hover:bg-[var(--bg-subtle)]">
                    <td className="py-3 px-5 font-mono-num text-xs font-semibold">
                      #{bk.queue_number}
                      {bk.priority_override && (
                        <div className="text-[11px] font-normal text-[var(--state-warn)] mt-0.5 max-w-[180px] truncate" title={bk.priority_override.reason}>
                          {tr(lang, 'Override:', 'प्राथमिकता:')} {bk.priority_override.approver}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-medium">{farmer?.name || '—'}</div>
                      <div className="text-xs text-[var(--ink-muted)]">
                        {lang === 'hi' ? village?.name_hi || village?.name : village?.name} · {bk.crop}
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="text-[var(--ink-primary)]">{lang === 'hi' ? meta.labelHi : meta.label}</div>
                      <div className="text-xs font-mono-num text-[var(--ink-muted)]">
                        {bk.estimate_units} {meta.unit}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-xs whitespace-nowrap">
                      {machine ? (
                        <>
                          <div className="font-mono-num font-medium">{machine.code}</div>
                          <div className="text-[var(--ink-muted)]">{op?.name || '—'}</div>
                        </>
                      ) : (
                        <span className="text-[var(--state-warn)]">{tr(lang, 'Unassigned', 'आवंटन बाकी')}</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-xs">
                      <div className="font-mono-num font-medium">₹{bk.rate_applied}/{meta.unit}</div>
                      <div className="text-[var(--ink-muted)] truncate max-w-[160px]">{bk.price_list_label}</div>
                    </td>
                    <td className="py-3 px-5 text-right whitespace-nowrap space-x-2">
                      <button
                        onClick={() => openAssign(bk)}
                        className="text-xs font-semibold text-[var(--accent-forest)] hover:underline cursor-pointer"
                      >
                        {tr(lang, 'Assign', 'स्लॉट')}
                      </button>
                      {bk.queue_number > 1 && (
                        <button
                          onClick={() => setOverrideTarget(bk)}
                          className="text-xs font-medium text-[var(--state-warn)] hover:underline cursor-pointer"
                        >
                          {tr(lang, 'Override', 'बदलें')}
                        </button>
                      )}
                      {bk.status !== 'in_progress' && (
                        <button
                          onClick={() => handleCancelBooking(bk)}
                          disabled={busy}
                          className="text-xs font-medium text-[var(--state-crit)] hover:underline cursor-pointer"
                        >
                          {tr(lang, 'Cancel', 'रद्द')}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {filteredQueue.length === 0 && (
            <EmptyState
              icon={Search}
              title={tr(lang, 'No matching bookings in queue', 'कतार में कोई मिलती बुकिंग नहीं')}
              description={tr(lang, 'Clear the search or service filter to view all queued bookings.', 'सभी बुकिंग देखने हेतु फ़िल्टर साफ़ करें।')}
            />
          )}
        </div>
      </section>
    </div>
  );
}
