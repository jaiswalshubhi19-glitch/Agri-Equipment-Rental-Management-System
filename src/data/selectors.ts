import type {
  Booking,
  DatabaseState,
  Farmer,
  Field,
  Invoice,
  JobCard,
  LedgerEntry,
  Machine,
  Operator,
  ToolCheckout,
  ToolWaitlistEntry,
  Village,
} from '../shared/types.ts';

export function getFarmerById(db: DatabaseState, farmerId?: string): Farmer | undefined {
  if (!farmerId) return undefined;
  return db.farmers.find((f) => f.id === farmerId);
}

export function getVillageById(db: DatabaseState, villageId?: string): Village | undefined {
  if (!villageId) return undefined;
  return db.villages.find((v) => v.id === villageId);
}

export function getMachineById(db: DatabaseState, machineId?: string): Machine | undefined {
  if (!machineId) return undefined;
  return db.machines.find((m) => m.id === machineId);
}

export function getOperatorById(db: DatabaseState, operatorId?: string): Operator | undefined {
  if (!operatorId) return undefined;
  return db.operators.find((o) => o.id === operatorId);
}

export function getFieldsByFarmer(db: DatabaseState, farmerId: string): Field[] {
  return db.fields.filter((f) => f.farmer_id === farmerId);
}

export function getBookingsByFarmer(db: DatabaseState, farmerId: string): Booking[] {
  return db.bookings.filter((b) => b.farmer_id === farmerId);
}

export function getJobCardsByFarmer(db: DatabaseState, farmerId: string): JobCard[] {
  return db.job_cards.filter((j) => j.farmer_id === farmerId);
}

export function getInvoicesByFarmer(db: DatabaseState, farmerId: string): Invoice[] {
  return db.invoices.filter((i) => i.farmer_id === farmerId);
}

export function getLedgerByFarmer(db: DatabaseState, farmerId: string): LedgerEntry[] {
  return db.ledger_entries.filter((l) => l.farmer_id === farmerId);
}

export function getToolCheckoutsByFarmer(db: DatabaseState, farmerId: string): ToolCheckout[] {
  return db.tool_checkouts.filter((c) => c.farmer_id === farmerId);
}

export function getToolWaitlistByFarmer(db: DatabaseState, farmerId: string): ToolWaitlistEntry[] {
  return db.tool_waitlist.filter((w) => w.farmer_id === farmerId);
}

export interface FarmerSummary {
  totalLandAcres: number;
  plotsCount: number;
  bookingsCount: number;
  jobCardsCount: number;
  invoicesCount: number;
  totalBilled: number;
  totalPaid: number;
  totalDue: number;
  activeToolsOut: number;
  crops: string[];
}

export function getFarmerSummary(db: DatabaseState, farmerId: string): FarmerSummary {
  const fields = getFieldsByFarmer(db, farmerId);
  const bookings = getBookingsByFarmer(db, farmerId);
  const jobCards = getJobCardsByFarmer(db, farmerId);
  const invoices = getInvoicesByFarmer(db, farmerId);
  const ledger = getLedgerByFarmer(db, farmerId);
  const checkouts = getToolCheckoutsByFarmer(db, farmerId);

  const totalLandAcres = Math.round(fields.reduce((s, f) => s + f.area_acres, 0) * 100) / 100;
  const totalBilled = invoices.reduce((s, i) => s + i.total, 0);
  const totalPaid = invoices.reduce((s, i) => s + i.paid_amount, 0);
  const ledgerNet = ledger.reduce((acc, e) => acc + (e.type === 'debit' ? e.amount : -e.amount), 0);
  const invoiceDue = invoices.reduce((s, i) => s + i.balance, 0);
  const totalDue = ledger.length > 0 ? Math.max(0, Math.round(ledgerNet)) : invoiceDue;
  const crops = Array.from(new Set(fields.map((f) => f.usual_crop)));

  return {
    totalLandAcres,
    plotsCount: fields.length,
    bookingsCount: bookings.length,
    jobCardsCount: jobCards.length,
    invoicesCount: invoices.length,
    totalBilled,
    totalPaid,
    totalDue,
    activeToolsOut: checkouts.filter((c) => c.status === 'out').length,
    crops,
  };
}

export interface OrphanReport {
  table: string;
  recordId: string;
  farmerId: string;
}

/**
 * Validates that every farmer_id reference across all collections exists in db.farmers.
 * Returns a list of orphan references (empty when clean).
 */
export function validateFarmerReferences(db: DatabaseState): OrphanReport[] {
  const farmerIds = new Set(db.farmers.map((f) => f.id));
  const orphans: OrphanReport[] = [];

  const check = (table: string, items: Array<{ id: string; farmer_id?: string }>) => {
    for (const item of items) {
      if (item.farmer_id && !farmerIds.has(item.farmer_id)) {
        orphans.push({ table, recordId: item.id, farmerId: item.farmer_id });
      }
    }
  };

  check('fields', db.fields);
  check('enquiries', db.enquiries);
  check('bookings', db.bookings);
  check('job_cards', db.job_cards);
  check('tool_checkouts', db.tool_checkouts);
  check('tool_waitlist', db.tool_waitlist);
  check('invoices', db.invoices);
  check('ledger_entries', db.ledger_entries);

  if (import.meta.env?.DEV) {
    if (orphans.length > 0) {
      console.warn('[DhartiAgri] Orphan farmer_id references detected:', orphans);
    }
  }

  return orphans;
}
