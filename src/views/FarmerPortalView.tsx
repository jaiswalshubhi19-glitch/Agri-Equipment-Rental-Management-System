import { useState } from 'react';
import { buildDemoQrPayload, formatDateShort, formatINR, SERVICE_META } from '../shared/business.ts';
import { QrCodeSvg } from '../components/QrCodeSvg.tsx';
import type { DatabaseState, Language } from '../shared/types.ts';
import { tr } from '../lib/i18n.ts';

export function FarmerPortalView({
  db,
  lang,
  lockedFarmerId,
}: {
  db: DatabaseState;
  lang: Language;
  lockedFarmerId?: string;
}) {
  const [pickedId, setPickedId] = useState(lockedFarmerId || db.farmers[2]?.id || db.farmers[0]?.id || '');
  const [tab, setTab] = useState<'queue' | 'proofs' | 'bills'>('queue');

  const farmerId = lockedFarmerId || pickedId;
  const farmer = lockedFarmerId
    ? db.farmers.find((f) => f.id === lockedFarmerId)
    : db.farmers.find((f) => f.id === farmerId) || db.farmers[0];
  const village = db.villages.find((v) => v.id === farmer?.village_id);
  const bookings = farmer ? db.bookings.filter((b) => b.farmer_id === farmer.id) : [];
  const jobCards = farmer ? db.job_cards.filter((j) => j.farmer_id === farmer.id) : [];
  const invoices = farmer ? db.invoices.filter((i) => i.farmer_id === farmer.id) : [];
  const ledger = farmer ? db.ledger_entries.filter((l) => l.farmer_id === farmer.id) : [];
  const ledgerDue = ledger.reduce((acc, e) => acc + (e.type === 'debit' ? e.amount : -e.amount), 0);
  const invoiceDue = invoices.reduce((s, i) => s + i.balance, 0);
  const totalDue = ledger.length > 0 ? Math.max(0, Math.round(ledgerDue)) : invoiceDue;

  const demoQrPayload = buildDemoQrPayload({
    upiId: db.settings.upi_id,
    payeeName: db.settings.business_name,
    amount: totalDue,
    note: `Khata dues ${farmer?.name || ''}`,
  });

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 hairline-b">
        <div>
          <p className="text-xs text-[var(--ink-muted)]">
            {tr(lang, 'Read-Only Farmer Portal', 'किसान खाता (केवल देखने हेतु)')}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold mt-0.5">
            {farmer?.name}
          </h1>
          <p className="text-sm text-[var(--ink-secondary)]">
            {lang === 'hi' ? village?.name_hi : village?.name} ·{' '}
            <span className="font-mono-num">{farmer?.phone}</span>
          </p>
        </div>

        {!lockedFarmerId && (
          <label className="block sm:w-60">
            <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Select farmer', 'किसान चुनें')}</span>
            <select className="field-input mt-1 text-sm" value={pickedId} onChange={(e) => setPickedId(e.target.value)}>
              {db.farmers.map((f) => (
                <option key={f.id} value={f.id}>{f.name}</option>
              ))}
            </select>
          </label>
        )}
      </div>

      {/* Focused Tabs: My Queue vs Work Proofs vs My Bills */}
      <div className="flex items-center gap-1 p-1 bg-[var(--bg-subtle)] rounded-lg w-fit max-w-full overflow-x-auto">
        <button
          onClick={() => setTab('queue')}
          className={`px-4 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer transition-all ${
            tab === 'queue' ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs' : 'text-[var(--ink-secondary)]'
          }`}
        >
          {tr(lang, `My Bookings (${bookings.length})`, `मेरी बुकिंग (${bookings.length})`)}
        </button>
        <button
          onClick={() => setTab('proofs')}
          className={`px-4 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer transition-all ${
            tab === 'proofs' ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs' : 'text-[var(--ink-secondary)]'
          }`}
        >
          {tr(lang, `Work Proofs (${jobCards.length})`, `कार्य प्रमाण (${jobCards.length})`)}
        </button>
        <button
          onClick={() => setTab('bills')}
          className={`px-4 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer transition-all ${
            tab === 'bills' ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs' : 'text-[var(--ink-secondary)]'
          }`}
        >
          {tr(lang, 'My Bills & Khata', 'मेरे बिल व खाता')}
        </button>
      </div>

      {tab === 'queue' && (
        <section className="panel-reveal surface-card overflow-hidden">
          <div className="divide-y divide-[var(--line-hairline)]">
            {bookings.map((b) => (
              <div key={b.id} className="px-5 py-4 flex items-center justify-between gap-3 text-sm">
                <div>
                  <div className="font-semibold">
                    {lang === 'hi' ? SERVICE_META[b.service_type].labelHi : SERVICE_META[b.service_type].label}
                  </div>
                  <div className="text-xs text-[var(--ink-muted)] mt-0.5">
                    Queue #{b.queue_number} · {b.start_time ? formatDateShort(b.start_time) : b.requested_window}
                  </div>
                </div>
                <div className="text-right font-mono-num text-xs">
                  <div className="font-semibold">₹{b.rate_applied}/{SERVICE_META[b.service_type].unit}</div>
                  <div className="text-[var(--ink-muted)] capitalize">{b.status.replace('_', ' ')}</div>
                </div>
              </div>
            ))}
            {bookings.length === 0 && (
              <p className="p-8 text-center text-sm text-[var(--ink-muted)]">
                {tr(lang, 'No bookings on your account yet.', 'आपके खाते में अभी कोई बुकिंग नहीं है।')}
              </p>
            )}
          </div>
        </section>
      )}

      {tab === 'proofs' && (
        <section className="panel-reveal surface-card overflow-hidden">
          <div className="divide-y divide-[var(--line-hairline)]">
            {jobCards.map((jc) => (
              <div key={jc.id} className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm">
                <div className="space-y-1">
                  <div className="font-semibold">
                    {lang === 'hi' ? SERVICE_META[jc.service_type].labelHi : SERVICE_META[jc.service_type].label}
                  </div>
                  <div className="text-xs font-mono-num text-[var(--ink-muted)]">
                    Meter: {jc.start_hour_meter} → {jc.end_hour_meter} hr
                    {jc.idle_stuck_minutes > 0 ? ` · ${jc.idle_stuck_minutes}m stuck excluded` : ''}
                    {jc.gps_verified_acres ? ` · GPS ${jc.gps_verified_acres} ac` : ''}
                  </div>
                  <div className="text-xs text-[var(--ink-secondary)]">
                    {tr(lang, 'Confirmed:', 'पुष्ट:')} {jc.billable_units} {SERVICE_META[jc.service_type].unit} ·{' '}
                    {jc.farmer_signoff_method ? `Sign-off: ${jc.farmer_signoff_method.toUpperCase()}` : 'Locked'}
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  {jc.photo_data_url && (
                    <img src={jc.photo_data_url} alt="Field work proof" className="w-12 h-12 rounded-lg object-cover border border-[var(--line-hairline)]" />
                  )}
                  <div className="text-right font-mono-num">
                    <div className="font-semibold">{formatINR(jc.computed_amount)}</div>
                    <div className="text-[11px] text-[var(--state-ok)]">0% GST</div>
                  </div>
                </div>
              </div>
            ))}
            {jobCards.length === 0 && (
              <p className="p-8 text-center text-sm text-[var(--ink-muted)]">
                {tr(lang, 'No completed job cards yet.', 'अभी कोई पूर्ण कार्य प्रमाण नहीं है।')}
              </p>
            )}
          </div>
        </section>
      )}

      {tab === 'bills' && (
        <div className="panel-reveal space-y-5">
          <div className="surface-card p-6 flex flex-col sm:flex-row items-center justify-between gap-6">
            <div className="space-y-1 text-center sm:text-left">
              <p className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Total Khata Balance (Zero GST)', 'कुल बकाया खाता (0% GST)')}</p>
              <p className="font-mono-num text-4xl font-semibold">{formatINR(totalDue)}</p>
              <p className="text-xs text-[var(--ink-secondary)]">Demo Handle: {db.settings.upi_id}</p>
            </div>
            {totalDue > 0 && (
              <div className="flex flex-col items-center gap-1.5 shrink-0">
                <QrCodeSvg value={demoQrPayload} size={132} label="Demo QR preview (opens nothing)" />
                <span className="text-[11px] text-[var(--ink-muted)]">
                  {tr(lang, 'Demo QR (opens nothing)', 'डेमो QR (केवल प्रीव्यू)')}
                </span>
              </div>
            )}
          </div>

          <section className="surface-card overflow-hidden">
            <div className="divide-y divide-[var(--line-hairline)]">
              {invoices.map((inv) => (
                <div key={inv.id} className="px-5 py-3.5 space-y-2 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="font-mono-num font-semibold text-xs">{inv.invoice_number}</div>
                      <div className="text-xs text-[var(--ink-muted)]">
                        {inv.created_at.slice(0, 10)} · Zero GST
                        {inv.promise_date ? ` · Promise: ${inv.promise_date}` : ''}
                      </div>
                    </div>
                    <div className="text-right font-mono-num text-xs">
                      <div className="font-semibold">{formatINR(inv.total)}</div>
                      <div className={inv.balance > 0 ? 'text-[var(--state-warn)]' : 'text-[var(--state-ok)]'}>
                        {inv.balance > 0 ? `Due ${formatINR(inv.balance)}` : 'Paid'}
                      </div>
                    </div>
                  </div>
                  {inv.payments.length > 0 && (
                    <div className="text-[11px] text-[var(--ink-muted)] bg-[var(--bg-subtle)] rounded px-2.5 py-1.5 font-mono-num">
                      {inv.payments.map((p) => `${p.date} · ${p.mode.toUpperCase()} ${formatINR(p.amount)}`).join(' | ')}
                    </div>
                  )}
                </div>
              ))}
              {invoices.length === 0 && (
                <p className="p-8 text-center text-sm text-[var(--ink-muted)]">
                  {tr(lang, 'No bills yet.', 'अभी कोई बिल नहीं है।')}
                </p>
              )}
            </div>
          </section>

          {ledger.length > 0 && (
            <section className="surface-card overflow-hidden">
              <div className="px-5 py-3 hairline-b bg-[var(--bg-subtle)] text-xs font-medium text-[var(--ink-secondary)]">
                {tr(lang, 'Khata Passbook Entries', 'खाता पासबुक विवरण')} ({ledger.length})
              </div>
              <div className="divide-y divide-[var(--line-hairline)] text-xs">
                {ledger.map((le) => (
                  <div key={le.id} className="px-5 py-2.5 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-[var(--ink-primary)]">{le.description}</div>
                      <div className="font-mono-num text-[11px] text-[var(--ink-muted)]">{le.date}</div>
                    </div>
                    <span className={`font-mono-num font-semibold shrink-0 ${le.type === 'debit' ? 'text-[var(--state-warn)]' : 'text-[var(--state-ok)]'}`}>
                      {le.type === 'debit' ? `+${formatINR(le.amount)}` : `-${formatINR(le.amount)}`}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
