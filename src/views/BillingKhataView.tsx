import { useEffect, useState } from 'react';
import { Printer, MessageSquare, IndianRupee, CheckCircle2 } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { buildDemoQrPayload, formatINR, getLocalDateString } from '../shared/business.ts';
import { QrCodeSvg } from '../components/QrCodeSvg.tsx';
import type { DatabaseState, Invoice, Language } from '../shared/types.ts';
import { tr } from '../lib/i18n.ts';

export function BillingKhataView({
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
  const [selectedInvId, setSelectedInvId] = useState(db.invoices[1]?.id || db.invoices[0]?.id || '');
  const [farmerFilter, setFarmerFilter] = useState('all');
  const [payMode, setPayMode] = useState<'cash' | 'upi' | 'credit_khata'>('upi');
  const [promiseDate, setPromiseDate] = useState(() => getLocalDateString(new Date(Date.now() + 7 * 86400000)));
  const [busy, setBusy] = useState(false);

  const visibleInvoices = db.invoices.filter((i) => farmerFilter === 'all' || i.farmer_id === farmerFilter);
  const selectedInv: Invoice | undefined =
    visibleInvoices.find((i) => i.id === selectedInvId) || visibleInvoices[0];
  const selectedFarmer = db.farmers.find((f) => f.id === selectedInv?.farmer_id);
  const [payAmount, setPayAmount] = useState(() => Math.max(0, selectedInv?.balance ?? 0));

  useEffect(() => {
    setPayAmount(Math.max(0, selectedInv?.balance ?? 0));
  }, [selectedInv?.id, selectedInv?.balance]);

  const farmerLedgerEntries = db.ledger_entries.filter(
    (e) => farmerFilter === 'all' || e.farmer_id === farmerFilter
  );
  const farmerNetBalance = (fId: string) =>
    db.ledger_entries
      .filter((e) => e.farmer_id === fId)
      .reduce((acc, e) => acc + (e.type === 'debit' ? e.amount : -e.amount), 0);

  const demoQrPayload = selectedInv
    ? buildDemoQrPayload({
        upiId: db.settings.upi_id,
        payeeName: db.settings.business_name,
        amount: selectedInv.balance || selectedInv.total,
        note: `Bill ${selectedInv.invoice_number} No GST`,
      })
    : '';

  const handlePay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInv) return;
    setBusy(true);
    try {
      await apiRequest(`/api/invoices/${selectedInv.id}/pay`, {
        method: 'POST',
        body: JSON.stringify({
          amount: payMode === 'credit_khata' ? 0 : Number(payAmount),
          mode: payMode,
          promise_date: payMode === 'credit_khata' ? promiseDate : undefined,
        }),
      });
      await onRefresh();
      notify(
        'ok',
        payMode === 'credit_khata'
          ? tr(lang, `Promise date updated to ${promiseDate}.`, `वादा तिथि ${promiseDate} अपडेट हुई।`)
          : tr(lang, `Recorded ${payMode.toUpperCase()} payment of ${formatINR(payAmount)}.`, `भुगतान ${formatINR(payAmount)} दर्ज किया गया।`)
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Payment failed');
    } finally {
      setBusy(false);
    }
  };

  const handleRemind = async (invId: string) => {
    setBusy(true);
    try {
      await apiRequest(`/api/invoices/${invId}/remind`, { method: 'POST' });
      await onRefresh();
      notify('ok', tr(lang, 'Hindi UPI payment reminder queued on WhatsApp.', 'हिंदी भुगतान रिमाइंडर भेजा गया।'));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to send reminder');
    } finally {
      setBusy(false);
    }
  };

  const handlePayOperator = async (payId: string) => {
    setBusy(true);
    try {
      await apiRequest(`/api/operator-pays/${payId}/pay`, { method: 'PATCH' });
      await onRefresh();
      notify('ok', tr(lang, 'Operator payroll marked paid.', 'ऑपरेटर वेतन भुगतान दर्ज।'));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to mark payroll paid');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="view-enter space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 hairline-b no-print">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold">
            {tr(lang, 'Zero-GST Billing, UPI QR & Digital Khata', 'बिल (0% GST), UPI QR व डिजिटल खाता')}
          </h1>
          <p className="text-sm text-[var(--ink-secondary)] mt-1">
            {tr(
              lang,
              'Agricultural machinery hire carries zero GST. Record cash, UPI, or khata promise dates after mandi sale, and pay operators by job-card hours.',
              'कृषि मशीन किराए पर कोई GST नहीं। नकद, UPI या मंडी बिक्री के बाद भुगतान वादा तिथि दर्ज करें।'
            )}
          </p>
        </div>
        <button onClick={() => window.print()} className="btn-secondary shrink-0">
          <Printer className="w-4 h-4" />
          {tr(lang, 'Print Active Bill', 'बिल प्रिंट करें')}
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-6 items-start">
        {/* Invoice List */}
        <section className="xl:col-span-2 surface-card overflow-hidden no-print">
          <div className="px-4 py-3 hairline-b bg-[var(--bg-subtle)] flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--ink-secondary)] whitespace-nowrap">
              {tr(lang, 'Invoices', 'बिल सूची')} ({visibleInvoices.length})
            </span>
            <select
              className="field-input w-auto max-w-[160px] text-xs py-1"
              value={farmerFilter}
              onChange={(e) => setFarmerFilter(e.target.value)}
            >
              <option value="all">{tr(lang, 'All farmers', 'सभी किसान')}</option>
              {db.farmers.map((f) => (
                <option key={f.id} value={f.id}>{f.name}</option>
              ))}
            </select>
          </div>
          <div className="divide-y divide-[var(--line-hairline)]">
            {visibleInvoices.map((inv) => {
              const farmer = db.farmers.find((f) => f.id === inv.farmer_id);
              const active = inv.id === selectedInv?.id;
              return (
                <button
                  key={inv.id}
                  onClick={() => {
                    setSelectedInvId(inv.id);
                    setPayAmount(Math.max(0, inv.balance));
                  }}
                  className={`w-full text-left px-5 py-3.5 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                    active ? 'bg-[var(--accent-forest-soft)]' : 'hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-mono-num text-xs font-semibold text-[var(--ink-primary)]">
                      {inv.invoice_number}
                    </div>
                    <div className="text-sm font-medium truncate">{farmer?.name || '—'}</div>
                    <div className="text-xs text-[var(--ink-muted)]">
                      {inv.promise_date ? `Promise: ${inv.promise_date}` : inv.created_at.slice(0, 10)}
                    </div>
                  </div>
                  <div className="text-right font-mono-num shrink-0">
                    <div className="text-sm font-semibold">{formatINR(inv.total)}</div>
                    <div
                      className={`text-xs ${
                        inv.balance === 0
                          ? 'text-[var(--state-ok)]'
                          : inv.status === 'partial'
                          ? 'text-[var(--state-warn)]'
                          : 'text-[var(--state-crit)]'
                      }`}
                    >
                      {inv.balance === 0 ? 'Paid' : `Due ${formatINR(inv.balance)}`}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Active Zero-GST Printable Invoice + UPI QR */}
        {selectedInv && (
          <section className="xl:col-span-3 surface-card p-6 print-only-full space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4 hairline-b pb-4">
              <div>
                <p className="text-xs text-[var(--ink-muted)]">{db.settings.business_name} · Indore, MP</p>
                <h2 className="font-display text-2xl font-semibold mt-0.5">{selectedInv.invoice_number}</h2>
                <p className="text-sm text-[var(--ink-secondary)] mt-1">
                  {selectedFarmer?.name} · <span className="font-mono-num">{selectedFarmer?.phone}</span>
                </p>
              </div>
              <div className="text-right">
                <div className="text-xs font-semibold text-[var(--state-ok)]">GST Exempt (0% Tax)</div>
                <div className="font-mono-num text-2xl font-semibold mt-1">{formatINR(selectedInv.balance)} due</div>
                <div className="text-xs text-[var(--ink-muted)]">
                  of {formatINR(selectedInv.total)} total
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="hairline-b text-left text-xs text-[var(--ink-muted)]">
                  <th className="py-2">{tr(lang, 'Work Item', 'कार्य विवरण')}</th>
                  <th className="py-2 text-right">{tr(lang, 'Units', 'मात्रा')}</th>
                  <th className="py-2 text-right">{tr(lang, 'Rate', 'दर')}</th>
                  <th className="py-2 text-right">{tr(lang, 'Amount', 'राशि')}</th>
                </tr>
              </thead>
              <tbody>
                {selectedInv.lines.map((line) => (
                  <tr key={line.id} className="hairline-b">
                    <td className="py-2.5 pr-3">{line.description}</td>
                    <td className="py-2.5 text-right font-mono-num whitespace-nowrap">
                      {line.units} {line.unit_label}
                    </td>
                    <td className="py-2.5 text-right font-mono-num whitespace-nowrap">₹{line.rate}</td>
                    <td className="py-2.5 text-right font-mono-num font-semibold whitespace-nowrap">
                      {formatINR(line.amount)}
                    </td>
                  </tr>
                ))}
                <tr>
                  <td colSpan={3} className="py-2 text-right text-xs text-[var(--ink-muted)]">
                    GST (Agricultural Hire Exempt)
                  </td>
                  <td className="py-2 text-right font-mono-num text-xs">₹0</td>
                </tr>
                <tr>
                  <td colSpan={3} className="py-1.5 text-right font-semibold">Total</td>
                  <td className="py-1.5 text-right font-mono-num font-semibold text-base">
                    {formatINR(selectedInv.total)}
                  </td>
                </tr>
              </tbody>
            </table>
            </div>

            {/* Demo QR + Payment Form */}
            <div className="flex flex-col sm:flex-row gap-6 pt-4 hairline-t items-start">
              <div className="flex flex-col items-center gap-1.5 shrink-0">
                <QrCodeSvg value={demoQrPayload} size={132} label={`Demo QR for ${selectedInv.invoice_number} (opens nothing)`} />
                <span className="text-xs font-mono-num text-[var(--ink-secondary)]">
                  {db.settings.upi_id}
                </span>
                <span className="text-[11px] text-[var(--ink-muted)]">
                  {tr(lang, 'Demo QR (opens nothing)', 'डेमो QR (केवल प्रीव्यू)')}
                </span>
              </div>

              <form onSubmit={handlePay} className="flex-1 w-full space-y-3 no-print">
                <div className="text-xs font-semibold text-[var(--ink-primary)]">
                  {tr(lang, 'Record Payment or Promise Date', 'भुगतान या वादा तिथि दर्ज करें')}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <select className="field-input" value={payMode} onChange={(e) => setPayMode(e.target.value as 'cash' | 'upi' | 'credit_khata')}>
                    <option value="upi">UPI Transfer</option>
                    <option value="cash">Cash in Field</option>
                    <option value="credit_khata">Khata Promise Date</option>
                  </select>
                  {payMode === 'credit_khata' ? (
                    <input type="date" className="field-input font-mono-num" value={promiseDate} onChange={(e) => setPromiseDate(e.target.value)} />
                  ) : (
                    <input type="number" min="1" className="field-input font-mono-num" value={payAmount} onChange={(e) => setPayAmount(Number(e.target.value))} />
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="submit" disabled={busy || (payMode !== 'credit_khata' && selectedInv.balance === 0)} className="btn-primary">
                    <IndianRupee className="w-3.5 h-3.5" />
                    {payMode === 'credit_khata' ? tr(lang, 'Save Promise Date', 'वादा तिथि सहेजें') : tr(lang, 'Record Payment', 'भुगतान दर्ज करें')}
                  </button>
                  {selectedInv.balance > 0 && (
                    <button type="button" onClick={() => handleRemind(selectedInv.id)} className="btn-secondary">
                      <MessageSquare className="w-3.5 h-3.5" />
                      {tr(lang, 'WhatsApp Reminder (HI)', 'हिंदी रिमाइंडर')}
                    </button>
                  )}
                </div>
              </form>
            </div>

            {/* Payment Receipt History on Selected Invoice */}
            {selectedInv.payments.length > 0 && (
              <div className="pt-4 hairline-t space-y-2">
                <div className="text-xs font-medium text-[var(--ink-secondary)]">
                  {tr(lang, 'Recorded Payments', 'दर्ज भुगतान')} ({selectedInv.payments.length})
                </div>
                <div className="divide-y divide-[var(--line-hairline)] text-xs">
                  {selectedInv.payments.map((p) => (
                    <div key={p.id} className="py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-semibold uppercase">{p.mode}</span>
                        {p.reference && <span className="text-[var(--ink-muted)] ml-2 font-mono-num">{p.reference}</span>}
                        <span className="text-[var(--ink-muted)] ml-2">· {p.date} · {p.recorded_by}</span>
                      </div>
                      <span className="font-mono-num font-semibold text-[var(--state-ok)] shrink-0">
                        {formatINR(p.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}
      </div>

      {/* Digital Khata Ledger (includes tool excess & opening balances) */}
      <section className="surface-card overflow-hidden no-print">
        <div className="px-5 py-3.5 hairline-b bg-[var(--bg-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-medium text-[var(--ink-secondary)]">
            {tr(lang, 'Digital Khata Ledger (All Debits, Tool Excess & Credits)', 'डिजिटल खाता बही (बिल, टूल अतिरिक्त व भुगतान)')} ({farmerLedgerEntries.length})
          </span>
          {farmerFilter !== 'all' && (
            <span className="font-mono-num font-semibold text-[var(--ink-primary)]">
              {tr(lang, 'Net Khata Balance:', 'कुल बकाया खाता:')} {formatINR(farmerNetBalance(farmerFilter))}
            </span>
          )}
        </div>
        <div className="overflow-x-auto max-h-[320px] overflow-y-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="hairline-b text-left text-xs text-[var(--ink-muted)]">
                <th className="py-2.5 px-5">{tr(lang, 'Date', 'तिथि')}</th>
                <th className="py-2.5 px-3">{tr(lang, 'Farmer', 'किसान')}</th>
                <th className="py-2.5 px-3">{tr(lang, 'Description', 'विवरण')}</th>
                <th className="py-2.5 px-5 text-right">{tr(lang, 'Amount', 'राशि')}</th>
              </tr>
            </thead>
            <tbody>
              {farmerLedgerEntries.map((le) => {
                const fm = db.farmers.find((f) => f.id === le.farmer_id);
                return (
                  <tr key={le.id} className="hairline-b last:border-b-0">
                    <td className="py-2.5 px-5 font-mono-num text-xs whitespace-nowrap">{le.date}</td>
                    <td className="py-2.5 px-3 text-xs font-medium">{fm?.name || le.farmer_id}</td>
                    <td className="py-2.5 px-3 text-xs text-[var(--ink-secondary)]">{le.description}</td>
                    <td className={`py-2.5 px-5 text-right font-mono-num text-xs font-semibold whitespace-nowrap ${le.type === 'debit' ? 'text-[var(--state-warn)]' : 'text-[var(--state-ok)]'}`}>
                      {le.type === 'debit' ? `+${formatINR(le.amount)}` : `-${formatINR(le.amount)}`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Operator Pay from Job-Card Hours */}
      <section className="surface-card overflow-hidden no-print">
        <div className="px-5 py-3.5 hairline-b bg-[var(--bg-subtle)] text-xs font-medium text-[var(--ink-secondary)]">
          {tr(lang, 'Operator Payroll (Computed from Job-Card Hours)', 'ऑपरेटर वेतन (जॉब कार्ड घंटों के अनुसार)')}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="hairline-b text-left text-xs text-[var(--ink-muted)]">
                <th className="py-2.5 px-5">{tr(lang, 'Operator', 'ऑपरेटर')}</th>
                <th className="py-2.5 px-3 text-right">{tr(lang, 'Hours', 'घंटे')}</th>
                <th className="py-2.5 px-3 text-right">{tr(lang, 'Rate/hr', 'दर/घंटा')}</th>
                <th className="py-2.5 px-3 text-right">{tr(lang, 'Pay', 'वेतन')}</th>
                <th className="py-2.5 px-5 text-right">{tr(lang, 'Status', 'स्थिति')}</th>
              </tr>
            </thead>
            <tbody>
              {db.operator_pays.map((p) => {
                const op = db.operators.find((o) => o.id === p.operator_id);
                return (
                  <tr key={p.id} className="hairline-b last:border-b-0">
                    <td className="py-3 px-5 font-medium">{op?.name || p.operator_id}</td>
                    <td className="py-3 px-3 text-right font-mono-num text-xs">{p.job_hours} hr</td>
                    <td className="py-3 px-3 text-right font-mono-num text-xs">₹{p.hourly_rate}</td>
                    <td className="py-3 px-3 text-right font-mono-num font-semibold">{formatINR(p.computed_pay)}</td>
                    <td className="py-3 px-5 text-right">
                      {p.paid ? (
                        <span className="text-xs text-[var(--state-ok)] inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Paid
                        </span>
                      ) : (
                        <button onClick={() => handlePayOperator(p.id)} className="text-xs font-semibold text-[var(--accent-forest)] hover:underline cursor-pointer">
                          Mark Paid
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
