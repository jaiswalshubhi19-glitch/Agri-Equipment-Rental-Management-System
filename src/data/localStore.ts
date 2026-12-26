import type { DatabaseState, Farmer, Invoice, PaymentRecord } from '../shared/types.ts';
import { enrichWithExpandedData } from './agriData.ts';

const LOCAL_PATCH_KEY = 'dharti_agri_local_patch_v1';
const LOCAL_DATA_VERSION_KEY = 'dharti_agri_data_version';
export const LOCAL_DATA_VERSION = '2026-12-26-v2';

export interface LocalPatch {
  /** Farmers added or edited purely in localStorage */
  farmerUpserts: Record<string, Farmer>;
  /** Farmer IDs deleted locally */
  farmerDeletes: string[];
  /** Extra payment records keyed by invoice id */
  invoicePayments: Record<string, PaymentRecord[]>;
  /** Custom UPI IDs saved per farmer */
  farmerUpiIds: Record<string, string>;
  /** Invoice deletions */
  invoiceDeletes: string[];
  /** Booking deletions */
  bookingDeletes: string[];
  /** Custom invoice edits (status / promise_date) */
  invoiceOverrides: Record<string, Partial<Pick<Invoice, 'status' | 'promise_date'>>>;
}

const EMPTY_PATCH: LocalPatch = {
  farmerUpserts: {},
  farmerDeletes: [],
  invoicePayments: {},
  farmerUpiIds: {},
  invoiceDeletes: [],
  bookingDeletes: [],
  invoiceOverrides: {},
};

function ensureDataVersion(): void {
  try {
    const current = localStorage.getItem(LOCAL_DATA_VERSION_KEY);
    if (current !== LOCAL_DATA_VERSION) {
      localStorage.removeItem(LOCAL_PATCH_KEY);
      localStorage.setItem(LOCAL_DATA_VERSION_KEY, LOCAL_DATA_VERSION);
    }
  } catch {
    // ignore storage errors
  }
}

export function loadLocalPatch(): LocalPatch {
  ensureDataVersion();
  try {
    const raw = localStorage.getItem(LOCAL_PATCH_KEY);
    if (!raw) return { ...EMPTY_PATCH };
    const parsed = JSON.parse(raw) as Partial<LocalPatch>;
    return {
      farmerUpserts: parsed.farmerUpserts || {},
      farmerDeletes: Array.isArray(parsed.farmerDeletes) ? parsed.farmerDeletes : [],
      invoicePayments: parsed.invoicePayments || {},
      farmerUpiIds: parsed.farmerUpiIds || {},
      invoiceDeletes: Array.isArray(parsed.invoiceDeletes) ? parsed.invoiceDeletes : [],
      bookingDeletes: Array.isArray(parsed.bookingDeletes) ? parsed.bookingDeletes : [],
      invoiceOverrides: parsed.invoiceOverrides || {},
    };
  } catch {
    return { ...EMPTY_PATCH };
  }
}

export function saveLocalPatch(patch: LocalPatch): void {
  try {
    localStorage.setItem(LOCAL_PATCH_KEY, JSON.stringify(patch));
  } catch {
    // ignore storage quota errors
  }
}

export function updateLocalPatch(updater: (prev: LocalPatch) => LocalPatch): LocalPatch {
  const next = updater(loadLocalPatch());
  saveLocalPatch(next);
  return next;
}

export function clearLocalPatch(): void {
  try {
    localStorage.removeItem(LOCAL_PATCH_KEY);
  } catch {
    // ignore
  }
}

/**
 * Merges live backend state + expanded centralized seed data + localStorage CRUD patch.
 * Preserves all existing backend data while ensuring 25-30+ records per feature,
 * UPI IDs on all farmers, and local CRUD persistence.
 */
export function hydrateDatabaseState(base: DatabaseState): DatabaseState {
  const expanded = enrichWithExpandedData(base);
  const patch = loadLocalPatch();
  const deletedFarmers = new Set(patch.farmerDeletes);
  const deletedInvoices = new Set(patch.invoiceDeletes);
  const deletedBookings = new Set(patch.bookingDeletes);

  // Merge farmer upserts & UPI IDs
  const farmersMap = new Map<string, Farmer>();
  for (const f of expanded.farmers) {
    if (deletedFarmers.has(f.id)) continue;
    const upiOverride = patch.farmerUpiIds[f.id];
    const upsert = patch.farmerUpserts[f.id];
    farmersMap.set(f.id, {
      ...f,
      ...(upsert || {}),
      upi_id: upsert?.upi_id || upiOverride || f.upi_id,
    });
  }
  for (const [id, f] of Object.entries(patch.farmerUpserts)) {
    if (!deletedFarmers.has(id) && !farmersMap.has(id)) {
      farmersMap.set(id, {
        ...f,
        upi_id: f.upi_id || patch.farmerUpiIds[id],
      });
    }
  }

  const farmers = Array.from(farmersMap.values());
  const validFarmerIds = new Set(farmers.map((f) => f.id));

  // Filter dependent tables only if their farmer was explicitly deleted locally
  const keepIfValid = <T extends { farmer_id?: string }>(list: T[]) =>
    list.filter((item) => !item.farmer_id || validFarmerIds.has(item.farmer_id));

  const invoices = keepIfValid(expanded.invoices)
    .filter((inv) => !deletedInvoices.has(inv.id))
    .map((inv) => {
      const extraPayments = patch.invoicePayments[inv.id] || [];
      const override = patch.invoiceOverrides[inv.id];
      if (extraPayments.length === 0 && !override) return inv;
      const seenPay = new Set(inv.payments.map((p) => p.id));
      const mergedPayments = [
        ...inv.payments,
        ...extraPayments.filter((p) => !seenPay.has(p.id)),
      ];
      const paidAmount = mergedPayments.reduce((s, p) => s + p.amount, 0);
      const balance = Math.max(0, inv.total - paidAmount);
      const status: Invoice['status'] =
        override?.status || (balance === 0 ? 'paid' : paidAmount > 0 ? 'partial' : 'unpaid');
      return {
        ...inv,
        payments: mergedPayments,
        paid_amount: paidAmount,
        balance,
        status,
        promise_date: override?.promise_date ?? inv.promise_date,
      };
    });

  return {
    ...expanded,
    farmers,
    fields: keepIfValid(expanded.fields),
    enquiries: keepIfValid(expanded.enquiries),
    bookings: keepIfValid(expanded.bookings).filter((b) => !deletedBookings.has(b.id)),
    job_cards: keepIfValid(expanded.job_cards),
    tool_checkouts: keepIfValid(expanded.tool_checkouts),
    tool_waitlist: keepIfValid(expanded.tool_waitlist),
    invoices,
    ledger_entries: keepIfValid(expanded.ledger_entries),
  };
}
