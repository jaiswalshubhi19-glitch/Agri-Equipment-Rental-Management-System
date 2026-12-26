import { useEffect, useState } from 'react';
import { MessageSquare, ArrowDownLeft, ArrowUpRight, Clock, Camera, BellRing } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { computeToolSettlement, formatINR, getLocalDateString } from '../shared/business.ts';
import type { DatabaseState, Farmer, Language, ToolCheckout, ToolWaitlistEntry } from '../shared/types.ts';
import { tr } from '../lib/i18n.ts';

export function ToolsView({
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

  // Checkout state
  const availableTools = db.tools.filter((t) => t.status === 'in_store');
  const [toolId, setToolId] = useState(availableTools[0]?.id || '');

  useEffect(() => {
    if (availableTools.length === 0) {
      if (toolId !== '') setToolId('');
      return;
    }
    if (!availableTools.some((t) => t.id === toolId)) {
      setToolId(availableTools[0].id);
    }
  }, [availableTools, toolId]);
  const [farmerId, setFarmerId] = useState(db.farmers[0]?.id || '');
  const [dueDays, setDueDays] = useState(2);
  const [conditionOut, setConditionOut] = useState('Good working order, tank & nozzle checked');
  const [photoOutUrl, setPhotoOutUrl] = useState('');
  const [fulfillWaitlistId, setFulfillWaitlistId] = useState<string | null>(null);

  // Return settlement modal/panel
  const [returning, setReturning] = useState<ToolCheckout | null>(null);
  const [returnDate, setReturnDate] = useState(() => getLocalDateString());
  const [damageAmount, setDamageAmount] = useState(0);
  const [conditionIn, setConditionIn] = useState('Returned intact');
  const [photoInUrl, setPhotoInUrl] = useState('');

  // Auto-promoted waitlist prompt after returning an intact tool
  const [promoted, setPromoted] = useState<{
    entry: ToolWaitlistEntry;
    farmer: Farmer;
    toolId: string;
  } | null>(null);

  // Waitlist form
  const [wlFarmer, setWlFarmer] = useState(db.farmers[0]?.id || '');
  const [wlType, setWlType] = useState<'battery_sprayer' | 'water_pump'>('battery_sprayer');
  const [wlQty, setWlQty] = useState(1);

  const activeCheckouts = db.tool_checkouts.filter((c) => c.status === 'out');
  const returnedCheckouts = db.tool_checkouts.filter((c) => c.status === 'returned');
  const waitingList = db.tool_waitlist.filter((w) => w.status === 'waiting');
  const sprayersAvail = db.tools.filter((t) => t.type === 'battery_sprayer' && t.status === 'in_store').length;
  const pumpsAvail = db.tools.filter((t) => t.type === 'water_pump' && t.status === 'in_store').length;

  const returnPreview = returning
    ? computeToolSettlement({
        deposit: returning.deposit_collected,
        dueDate: returning.due_date,
        returnDate,
        dailyLateFee: db.settings.tool_late_fee_per_day,
        damageDeduction: damageAmount,
      })
    : null;

  const readPhoto = (e: React.ChangeEvent<HTMLInputElement>, setter: (val: string) => void) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setter(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    const activeToolId = availableTools.some((t) => t.id === toolId)
      ? toolId
      : availableTools[0]?.id || '';
    if (!activeToolId) return;
    setBusy(true);
    try {
      await apiRequest('/api/tools/checkout', {
        method: 'POST',
        body: JSON.stringify({
          tool_id: activeToolId,
          farmer_id: farmerId,
          due_days: dueDays,
          condition_out: conditionOut,
          photo_out_url: photoOutUrl || undefined,
        }),
      });
      if (fulfillWaitlistId) {
        await apiRequest(`/api/tools/waitlist/${fulfillWaitlistId}/fulfill`, { method: 'POST' });
        setFulfillWaitlistId(null);
      }
      setPhotoOutUrl('');
      setPromoted(null);
      await onRefresh();
      notify('ok', tr(lang, 'Tool checked out with refundable deposit recorded.', 'उपकरण जारी किया गया व जमा दर्ज हुई।'));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Checkout failed');
    } finally {
      setBusy(false);
    }
  };

  const handleReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returning) return;
    setBusy(true);
    try {
      const returnedToolId = returning.tool_id;
      const res = await apiRequest<
        ToolCheckout & {
          next_waitlist_entry?: ToolWaitlistEntry | null;
          next_waitlist_farmer?: Farmer | null;
        }
      >(`/api/tools/checkouts/${returning.id}/return`, {
        method: 'POST',
        body: JSON.stringify({
          return_date: returnDate,
          damage_deduction: damageAmount,
          condition_in: conditionIn,
          photo_in_url: photoInUrl || undefined,
        }),
      });
      setReturning(null);
      setDamageAmount(0);
      setPhotoInUrl('');
      if (res.next_waitlist_entry && res.next_waitlist_farmer) {
        setPromoted({
          entry: res.next_waitlist_entry,
          farmer: res.next_waitlist_farmer,
          toolId: returnedToolId,
        });
      }
      await onRefresh();
      notify(
        'ok',
        res.next_waitlist_farmer
          ? tr(
              lang,
              `Returned & refunded ${formatINR(res.refund_amount)}. Waitlisted farmer ${res.next_waitlist_farmer.name} notified in Hindi!`,
              `वापसी पूर्ण (${formatINR(res.refund_amount)})। प्रतीक्षा सूची के ${res.next_waitlist_farmer.name} को हिंदी सूचना भेजी गई!`
            )
          : tr(
              lang,
              `Settled: Refund ${formatINR(res.refund_amount)}${res.excess_due_to_khata > 0 ? ` · Excess ${formatINR(res.excess_due_to_khata)} posted to khata` : ''}.`,
              `वापसी पूर्ण: रिफंड ${formatINR(res.refund_amount)}`
            )
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Return failed');
    } finally {
      setBusy(false);
    }
  };

  const handleRemind = async (id: string) => {
    setBusy(true);
    try {
      await apiRequest(`/api/tools/checkouts/${id}/remind`, { method: 'POST' });
      await onRefresh();
      notify('ok', tr(lang, 'Hindi overdue reminder queued via WhatsApp/SMS.', 'विलंबित उपकरण का हिंदी संदेश भेजा गया।'));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to send reminder');
    } finally {
      setBusy(false);
    }
  };

  const handleWaitlistAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/api/tools/waitlist', {
        method: 'POST',
        body: JSON.stringify({ farmer_id: wlFarmer, tool_type: wlType, qty: wlQty }),
      });
      await onRefresh();
      notify('ok', tr(lang, 'Added farmer to surge waitlist.', 'किसान को प्रतीक्षा सूची में जोड़ा गया।'));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to add to waitlist');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelWaitlist = async (id: string) => {
    setBusy(true);
    try {
      await apiRequest(`/api/tools/waitlist/${id}/cancel`, { method: 'POST' });
      await onRefresh();
      notify('ok', tr(lang, 'Removed from waitlist.', 'प्रतीक्षा सूची से हटाया गया।'));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to cancel waitlist entry');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="view-enter space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 hairline-b">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold">
            {tr(lang, 'Small Tools Desk & Whitefly Surge', 'छोटे उपकरण डेस्क (स्प्रेयर व पंप)')}
          </h1>
          <p className="text-sm text-[var(--ink-secondary)] mt-1">
            {tr(
              lang,
              'Track battery sprayers and water pumps with ₹1,000 deposits, automatic late charges (₹300/day), damage deductions, and waitlists.',
              'बैटरी स्प्रेयर व पानी पंप का लेन-देन, ₹1,000 जमा, ₹300/दिन विलंब शुल्क व प्रतीक्षा सूची।'
            )}
          </p>
        </div>
        <div className="flex gap-6 font-mono-num text-sm shrink-0">
          <div>
            <div className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Sprayers free', 'उपलब्ध स्प्रेयर')}</div>
            <div className="text-xl font-semibold">{sprayersAvail}</div>
          </div>
          <div>
            <div className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Pumps free', 'उपलब्ध पंप')}</div>
            <div className="text-xl font-semibold">{pumpsAvail}</div>
          </div>
        </div>
      </div>

      {/* Waitlist Auto-Promotion Banner */}
      {promoted && (
        <div className="surface-card panel-reveal p-4 bg-[var(--accent-forest-soft)] border-[var(--accent-forest)]/30 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sm">
            <BellRing className="w-4 h-4 text-[var(--accent-forest)] shrink-0" />
            <span>
              <strong>{promoted.farmer.name}</strong>{' '}
              {tr(
                lang,
                'is next on the waitlist and was notified in Hindi.',
                'प्रतीक्षा सूची में अगले हैं और उन्हें हिंदी सूचना भेजी गई है।'
              )}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setToolId(promoted.toolId);
                setFarmerId(promoted.farmer.id);
                setFulfillWaitlistId(promoted.entry.id);
                setPromoted(null);
              }}
              className="btn-primary text-xs py-1.5 px-3"
            >
              {tr(lang, 'Pre-fill Checkout', 'जारी फॉर्म भरें')}
            </button>
            <button type="button" onClick={() => setPromoted(null)} className="text-xs text-[var(--ink-muted)] cursor-pointer">
              {tr(lang, 'Dismiss', 'हटाएं')}
            </button>
          </div>
        </div>
      )}

      {/* Return Settlement Calculator Panel */}
      {returning && returnPreview && (
        <form onSubmit={handleReturn} className="surface-card p-5 space-y-4">
          <div className="flex items-center justify-between hairline-b pb-3">
            <h2 className="font-display text-lg font-semibold">
              {tr(lang, 'Settle Tool Return & Deposit', 'उपकरण वापसी व जमा निपटारा')}
            </h2>
            <button type="button" onClick={() => setReturning(null)} className="text-xs text-[var(--ink-muted)] cursor-pointer">
              {tr(lang, 'Cancel', 'रद्द')}
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Return Date', 'वापसी तारीख')}</span>
              <input type="date" className="field-input mt-1 font-mono-num" value={returnDate} onChange={(e) => setReturnDate(e.target.value)} />
            </label>
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Damage Deduction (₹)', 'क्षति कटौती (₹)')}</span>
              <input type="number" min="0" className="field-input mt-1 font-mono-num" value={damageAmount} onChange={(e) => setDamageAmount(Number(e.target.value))} />
            </label>
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Return Condition', 'स्थिति टिप्पणी')}</span>
              <input className="field-input mt-1" value={conditionIn} onChange={(e) => setConditionIn(e.target.value)} />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="btn-secondary text-xs py-1.5 px-3 cursor-pointer">
              <Camera className="w-3.5 h-3.5" />
              {photoInUrl ? tr(lang, 'Return Photo Attached', 'वापसी फोटो संलग्न') : tr(lang, 'Attach Return Condition Photo', 'वापसी फोटो जोड़ें')}
              <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => readPhoto(e, setPhotoInUrl)} />
            </label>
            {photoInUrl && (
              <img src={photoInUrl} alt="Return condition" className="w-10 h-10 rounded-md object-cover border border-[var(--line-hairline)]" />
            )}
          </div>
          <div className="bg-[var(--bg-subtle)] rounded-lg p-4 grid grid-cols-2 sm:grid-cols-5 gap-3 font-mono-num text-sm">
            <div><span className="block text-xs text-[var(--ink-muted)]">Deposit</span>₹{returning.deposit_collected}</div>
            <div><span className="block text-xs text-[var(--ink-muted)]">Late ({returnPreview.lateDays}d)</span>−₹{returnPreview.lateFee}</div>
            <div><span className="block text-xs text-[var(--ink-muted)]">Damage</span>−₹{returnPreview.damageDeduction}</div>
            <div className="text-[var(--state-ok)] font-semibold"><span className="block text-xs font-normal text-[var(--ink-muted)]">Refund</span>₹{returnPreview.refundAmount}</div>
            <div className="text-[var(--state-crit)] font-semibold"><span className="block text-xs font-normal text-[var(--ink-muted)]">To Khata</span>₹{returnPreview.excessDueToKhata}</div>
          </div>
          <button type="submit" disabled={busy} className="btn-primary">
            <ArrowDownLeft className="w-4 h-4" />
            {tr(lang, 'Complete Return & Send Hindi Receipt', 'वापसी पूर्ण करें व रसीद भेजें')}
          </button>
        </form>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
        {/* Out / Overdue Board */}
        <section className="xl:col-span-2 surface-card overflow-hidden">
          <div className="px-5 py-3.5 hairline-b bg-[var(--bg-subtle)] text-xs font-medium text-[var(--ink-secondary)]">
            {tr(lang, 'Checked-Out & Overdue Board', 'बाहर गए व विलंबित उपकरण')} ({activeCheckouts.length})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="hairline-b text-left text-xs font-medium text-[var(--ink-muted)]">
                  <th className="py-2.5 px-5">{tr(lang, 'Tool', 'उपकरण')}</th>
                  <th className="py-2.5 px-3">{tr(lang, 'Farmer', 'किसान')}</th>
                  <th className="py-2.5 px-3">{tr(lang, 'Due Date', 'वापसी तिथि')}</th>
                  <th className="py-2.5 px-3 text-right">{tr(lang, 'Late Days', 'देरी')}</th>
                  <th className="py-2.5 px-5 text-right">{tr(lang, 'Actions', 'कार्रवाई')}</th>
                </tr>
              </thead>
              <tbody>
                {activeCheckouts.map((c) => {
                  const tool = db.tools.find((t) => t.id === c.tool_id);
                  const farmer = db.farmers.find((f) => f.id === c.farmer_id);
                  const calc = computeToolSettlement({
                    deposit: c.deposit_collected,
                    dueDate: c.due_date,
                    returnDate: getLocalDateString(),
                    dailyLateFee: db.settings.tool_late_fee_per_day,
                    damageDeduction: 0,
                  });
                  return (
                    <tr key={c.id} className="hairline-b last:border-b-0">
                      <td className="py-3 px-5">
                        <div className="font-mono-num font-semibold text-xs">{tool?.code}</div>
                        <div className="text-xs text-[var(--ink-muted)]">{tool?.name}</div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-medium">{farmer?.name}</div>
                        <div className="text-xs font-mono-num text-[var(--ink-muted)]">{farmer?.phone}</div>
                      </td>
                      <td className="py-3 px-3 font-mono-num text-xs whitespace-nowrap">{c.due_date}</td>
                      <td className="py-3 px-3 text-right font-mono-num text-xs whitespace-nowrap">
                        {calc.lateDays > 0 ? (
                          <span className="text-[var(--state-crit)] font-semibold">
                            {calc.lateDays}d (₹{calc.lateFee})
                          </span>
                        ) : (
                          <span className="text-[var(--state-ok)]">{tr(lang, 'On time', 'समय पर')}</span>
                        )}
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap space-x-3">
                        {calc.lateDays > 0 && (
                          <button
                            onClick={() => handleRemind(c.id)}
                            className="text-xs font-medium text-[var(--state-warn)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            {tr(lang, 'Remind', 'संदेश')}
                          </button>
                        )}
                        <button
                          onClick={() => setReturning(c)}
                          className="text-xs font-semibold text-[var(--accent-forest)] hover:underline cursor-pointer"
                        >
                          {tr(lang, 'Check-in', 'वापसी लें')}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Check-Out & Waitlist Forms */}
        <div className="space-y-6">
          <form onSubmit={handleCheckout} className="surface-card p-5 space-y-3">
            <h2 className="font-display text-lg font-semibold flex items-center gap-2 hairline-b pb-2.5">
              <ArrowUpRight className="w-4 h-4 text-[var(--accent-forest)]" />
              {tr(lang, 'Check Out Tool', 'उपकरण जारी करें')}
            </h2>
            <select className="field-input" value={toolId} onChange={(e) => setToolId(e.target.value)} disabled={availableTools.length === 0}>
              {availableTools.length === 0 ? (
                <option value="">{tr(lang, 'No tools available in store', 'स्टोर में कोई उपकरण उपलब्ध नहीं')}</option>
              ) : (
                availableTools.map((t) => (
                  <option key={t.id} value={t.id}>{t.code} · {t.name}</option>
                ))
              )}
            </select>
            <select className="field-input" value={farmerId} onChange={(e) => setFarmerId(e.target.value)}>
              {db.farmers.map((f) => (
                <option key={f.id} value={f.id}>{f.name} ({f.phone})</option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input type="number" min="1" className="field-input font-mono-num" value={dueDays} onChange={(e) => setDueDays(Number(e.target.value))} />
              <div className="text-xs flex items-center text-[var(--ink-secondary)]">
                days · ₹{db.settings.tool_deposit_amount} deposit
              </div>
            </div>
            <input className="field-input text-xs" value={conditionOut} onChange={(e) => setConditionOut(e.target.value)} />
            <div className="flex items-center gap-2">
              <label className="btn-secondary text-xs py-1.5 px-2.5 flex-1 cursor-pointer">
                <Camera className="w-3.5 h-3.5" />
                {photoOutUrl ? tr(lang, 'Photo Attached', 'फोटो संलग्न') : tr(lang, 'Handover Photo', 'जारी फोटो')}
                <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => readPhoto(e, setPhotoOutUrl)} />
              </label>
              {photoOutUrl && (
                <img src={photoOutUrl} alt="Handover condition" className="w-8 h-8 rounded object-cover border border-[var(--line-hairline)] shrink-0" />
              )}
            </div>
            <button type="submit" disabled={busy || availableTools.length === 0} className="btn-primary w-full">
              {tr(lang, 'Issue Tool & Record Deposit', 'जारी करें')}
            </button>
          </form>

          <form onSubmit={handleWaitlistAdd} className="surface-card p-5 space-y-3">
            <h2 className="font-display text-base font-semibold flex items-center gap-2 hairline-b pb-2">
              <Clock className="w-4 h-4 text-[var(--state-warn)]" />
              {tr(lang, 'Surge Waitlist', 'प्रतीक्षा सूची')} ({waitingList.length})
            </h2>
            <div className="divide-y divide-[var(--line-hairline)] text-xs">
              {waitingList.map((w) => {
                const f = db.farmers.find((x) => x.id === w.farmer_id);
                return (
                  <div key={w.id} className="py-2 flex items-center justify-between gap-2">
                    <span className="font-medium">{f?.name}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono-num text-[var(--ink-muted)]">
                        {w.qty}× {w.tool_type === 'battery_sprayer' ? 'Sprayer' : 'Pump'}
                      </span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleCancelWaitlist(w.id)}
                        className="text-[11px] text-[var(--state-crit)] hover:underline cursor-pointer"
                      >
                        {tr(lang, 'Cancel', 'हटाएं')}
                      </button>
                    </div>
                  </div>
                );
              })}
              {waitingList.length === 0 && (
                <p className="py-3 text-center text-[var(--ink-muted)]">
                  {tr(lang, 'No farmers waiting.', 'प्रतीक्षा सूची खाली है।')}
                </p>
              )}
            </div>
            <div className="grid grid-cols-3 gap-2 pt-1">
              <select className="field-input col-span-2 text-xs" value={wlFarmer} onChange={(e) => setWlFarmer(e.target.value)}>
                {db.farmers.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
              <input type="number" min="1" className="field-input text-xs font-mono-num" value={wlQty} onChange={(e) => setWlQty(Number(e.target.value))} />
            </div>
            <select className="field-input text-xs" value={wlType} onChange={(e) => setWlType(e.target.value as 'battery_sprayer' | 'water_pump')}>
              <option value="battery_sprayer">Battery Sprayer</option>
              <option value="water_pump">Water Pump</option>
            </select>
            <button type="submit" disabled={busy} className="btn-secondary w-full text-xs">
              {tr(lang, 'Add to Waitlist', 'प्रतीक्षा में जोड़ें')}
            </button>
          </form>
        </div>
      </div>

      {/* Returned Tool Settlement History */}
      {returnedCheckouts.length > 0 && (
        <section className="surface-card overflow-hidden">
          <div className="px-5 py-3 hairline-b bg-[var(--bg-subtle)] text-xs font-medium text-[var(--ink-secondary)]">
            {tr(lang, 'Settled Return History', 'वापस आए उपकरणों का हिसाब')} ({returnedCheckouts.length})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="hairline-b text-left text-[var(--ink-muted)]">
                  <th className="py-2.5 px-5">{tr(lang, 'Tool', 'उपकरण')}</th>
                  <th className="py-2.5 px-3">{tr(lang, 'Farmer', 'किसान')}</th>
                  <th className="py-2.5 px-3">{tr(lang, 'Returned', 'वापसी तिथि')}</th>
                  <th className="py-2.5 px-3 text-right">{tr(lang, 'Late / Damage', 'विलंब / क्षति')}</th>
                  <th className="py-2.5 px-5 text-right">{tr(lang, 'Refund / Khata', 'रिफंड / खाता')}</th>
                </tr>
              </thead>
              <tbody>
                {returnedCheckouts.map((c) => {
                  const tool = db.tools.find((t) => t.id === c.tool_id);
                  const farmer = db.farmers.find((f) => f.id === c.farmer_id);
                  return (
                    <tr key={c.id} className="hairline-b last:border-b-0">
                      <td className="py-2.5 px-5 font-mono-num font-semibold">{tool?.code || c.tool_id}</td>
                      <td className="py-2.5 px-3">{farmer?.name || c.farmer_id}</td>
                      <td className="py-2.5 px-3 font-mono-num">{c.return_date || '—'}</td>
                      <td className="py-2.5 px-3 text-right font-mono-num">
                        ₹{c.late_fee} ({c.late_days}d) + ₹{c.damage_deduction}
                      </td>
                      <td className="py-2.5 px-5 text-right font-mono-num font-semibold">
                        <span className="text-[var(--state-ok)]">Refund ₹{c.refund_amount}</span>
                        {c.excess_due_to_khata > 0 && (
                          <span className="text-[var(--state-crit)] ml-2">Khata +₹{c.excess_due_to_khata}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
