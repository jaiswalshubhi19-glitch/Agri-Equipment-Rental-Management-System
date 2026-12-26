import assert from 'node:assert/strict';
import { FARMERS } from '../src/data/farmers.ts';
import { FIELDS } from '../src/data/fields.ts';
import { BOOKINGS } from '../src/data/bookings.ts';
import { JOB_CARDS } from '../src/data/jobCards.ts';
import { INVOICES } from '../src/data/invoices.ts';
import { PAYMENTS } from '../src/data/payments.ts';
import { LEDGER_ENTRIES } from '../src/data/ledgerEntries.ts';
import { ENQUIRIES } from '../src/data/enquiries.ts';
import { TOOL_CHECKOUTS } from '../src/data/toolCheckouts.ts';
import { SPARE_PARTS } from '../src/data/spareParts.ts';
import { LOAN_EMIS } from '../src/data/loanEmis.ts';

const UPI_REGEX = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/;
const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const PINCODE_REGEX = /^\d{6}$/;
const PHONE_REGEX = /^\d{10}$/;
const UPI_REF_12_REGEX = /^\d{12}$/;

function assertUniqueIds(label: string, items: Array<{ id: string }>) {
  const seen = new Set<string>();
  for (const item of items) {
    assert.ok(item.id, `${label}: empty id`);
    assert.ok(!seen.has(item.id), `${label}: duplicate id "${item.id}"`);
    seen.add(item.id);
  }
}

// 1. Unique IDs across every generated entity
assertUniqueIds('farmers', FARMERS);
assertUniqueIds('fields', FIELDS);
assertUniqueIds('bookings', BOOKINGS);
assertUniqueIds('jobCards', JOB_CARDS);
assertUniqueIds('invoices', INVOICES);
assertUniqueIds('payments', PAYMENTS);
assertUniqueIds('ledgerEntries', LEDGER_ENTRIES);
assertUniqueIds('enquiries', ENQUIRIES);
assertUniqueIds('toolCheckouts', TOOL_CHECKOUTS);
assertUniqueIds('spareParts', SPARE_PARTS);
assertUniqueIds('loanEmis', LOAN_EMIS);

// 2. Farmer field formats & uniqueness
const phoneSet = new Set<string>();
const upiSet = new Set<string>();
for (const f of FARMERS) {
  assert.match(f.phone, PHONE_REGEX, `Invalid phone for ${f.id}: ${f.phone}`);
  assert.ok(!phoneSet.has(f.phone), `Duplicate phone: ${f.phone}`);
  phoneSet.add(f.phone);

  const upi = f.upiId || f.upi_id || '';
  assert.match(upi, UPI_REGEX, `Invalid UPI for ${f.id}: ${upi}`);
  assert.ok(!upiSet.has(upi), `Duplicate UPI: ${upi}`);
  upiSet.add(upi);

  if (f.ifsc) assert.match(f.ifsc, IFSC_REGEX, `Invalid IFSC for ${f.id}: ${f.ifsc}`);
  if (f.pincode) assert.match(f.pincode, PINCODE_REGEX, `Invalid pincode for ${f.id}: ${f.pincode}`);
}

// 3. Referential integrity: farmer_id / farmerId & invoice_id / invoiceId
const farmerIds = new Set(FARMERS.map((f) => f.id));
const invoiceIds = new Set(INVOICES.map((i) => i.id));

for (const x of FIELDS) assert.ok(farmerIds.has(x.farmer_id), `Orphan field farmer_id: ${x.farmer_id}`);
for (const x of BOOKINGS) assert.ok(farmerIds.has(x.farmer_id), `Orphan booking farmer_id: ${x.farmer_id}`);
for (const x of JOB_CARDS) assert.ok(farmerIds.has(x.farmer_id), `Orphan jobCard farmer_id: ${x.farmer_id}`);
for (const x of INVOICES) assert.ok(farmerIds.has(x.farmer_id), `Orphan invoice farmer_id: ${x.farmer_id}`);
for (const x of ENQUIRIES) if (x.farmer_id) assert.ok(farmerIds.has(x.farmer_id), `Orphan enquiry farmer_id: ${x.farmer_id}`);
for (const x of TOOL_CHECKOUTS) assert.ok(farmerIds.has(x.farmer_id), `Orphan toolCheckout farmer_id: ${x.farmer_id}`);
for (const x of LEDGER_ENTRIES) {
  assert.ok(farmerIds.has(x.farmer_id), `Orphan ledger farmer_id: ${x.farmer_id}`);
  if (x.invoice_id) assert.ok(invoiceIds.has(x.invoice_id), `Orphan ledger invoice_id: ${x.invoice_id}`);
}

// 4. Payments: invoiceId, farmerId, and 12-digit UPI reference
for (const p of PAYMENTS) {
  assert.ok(farmerIds.has(p.farmerId), `Orphan payment farmerId: ${p.farmerId}`);
  assert.ok(invoiceIds.has(p.invoiceId), `Orphan payment invoiceId: ${p.invoiceId}`);
  if (p.mode === 'upi') {
    assert.match(p.reference || '', UPI_REF_12_REGEX, `Invalid 12-digit UPI ref for ${p.id}: ${p.reference}`);
  }
}

// 5. Invoice math: total === sum(lines.amount) and balance === total - paid_amount
for (const inv of INVOICES) {
  const sumLines = inv.lines.reduce((s, l) => s + l.amount, 0);
  assert.equal(inv.total, sumLines, `Invoice ${inv.id} total ${inv.total} !== sum(lines) ${sumLines}`);
  assert.equal(inv.subtotal, sumLines, `Invoice ${inv.id} subtotal ${inv.subtotal} !== sum(lines) ${sumLines}`);
  assert.equal(inv.balance, inv.total - inv.paid_amount, `Invoice ${inv.id} balance mismatch`);
}

console.log('ALL DATA INTEGRITY TESTS PASSED.');
console.log(
  JSON.stringify(
    {
      farmers: FARMERS.length,
      fields: FIELDS.length,
      bookings: BOOKINGS.length,
      jobCards: JOB_CARDS.length,
      invoices: INVOICES.length,
      payments: PAYMENTS.length,
      ledgerEntries: LEDGER_ENTRIES.length,
      enquiries: ENQUIRIES.length,
      toolCheckouts: TOOL_CHECKOUTS.length,
      spareParts: SPARE_PARTS.length,
      loanEmis: LOAN_EMIS.length,
    },
    null,
    2
  )
);
