import type {
  AppSettings,
  Booking,
  FarmerGroup,
  GpsPoint,
  Machine,
  ServiceType,
} from './types.ts';

export const SERVICE_META: Record<
  ServiceType,
  { label: string; labelHi: string; unit: 'hr' | 'acre'; unitHi: string; machineType: Machine['type'] }
> = {
  rotavator: {
    label: 'Tractor + Rotavator',
    labelHi: 'ट्रैक्टर + रोटावेटर',
    unit: 'hr',
    unitHi: 'घंटा',
    machineType: 'tractor',
  },
  seed_drill: {
    label: 'Seed Drill',
    labelHi: 'सीड ड्रिल',
    unit: 'acre',
    unitHi: 'एकड़',
    machineType: 'seed_drill',
  },
  combine_harvester: {
    label: 'Combine Harvester',
    labelHi: 'कम्बाइन हार्वेस्टर',
    unit: 'acre',
    unitHi: 'एकड़',
    machineType: 'combine_harvester',
  },
  straw_reaper: {
    label: 'Straw Reaper',
    labelHi: 'स्ट्रॉ रीपर',
    unit: 'acre',
    unitHi: 'एकड़',
    machineType: 'straw_reaper',
  },
};

export function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

/**
 * Converts input area to canonical acres using district bigha factor.
 */
export function convertToAcres(
  value: number,
  unit: 'acre' | 'bigha',
  acresPerBigha: number
): number {
  const safeVal = Math.max(0, Number(value) || 0);
  if (unit === 'acre') return round2(safeVal);
  return round2(safeVal * Math.max(0.05, acresPerBigha));
}

/**
 * Computes effective rate for a farmer given base settings and optional farmer group price list.
 */
export function resolveServiceRate(
  serviceType: ServiceType,
  settings: AppSettings,
  group?: FarmerGroup
): { rate: number; label: string } {
  if (group) {
    const groupOverride = group.rates?.[serviceType];
    if (typeof groupOverride === 'number' && groupOverride > 0) {
      return { rate: groupOverride, label: `${group.name} rate` };
    }
    if (group.discount_pct > 0) {
      const discounted = Math.round(settings.rates[serviceType] * (1 - group.discount_pct / 100));
      return { rate: discounted, label: `${group.name} (-${group.discount_pct}%)` };
    }
  }
  return { rate: settings.rates[serviceType], label: 'Standard rate' };
}

/**
 * Computes zero-GST billable units and amount for a job card.
 * Rotavator uses engine hour meter difference minus non-billable stuck/idle time.
 * Acre services use farmer-confirmed recorded acres.
 */
export function computeJobBill(params: {
  serviceType: ServiceType;
  startHourMeter: number;
  endHourMeter: number;
  idleStuckMinutes: number;
  recordedAcres: number;
  rateApplied: number;
}): { billableUnits: number; rawHours: number; stuckHours: number; amount: number; gstAmount: 0 } {
  const { serviceType, startHourMeter, endHourMeter, idleStuckMinutes, recordedAcres, rateApplied } =
    params;

  if (serviceType === 'rotavator') {
    const rawHours = Math.max(0, (Number(endHourMeter) || 0) - (Number(startHourMeter) || 0));
    const stuckHours = Math.max(0, (Number(idleStuckMinutes) || 0) / 60);
    const billableUnits = round2(Math.max(0, rawHours - stuckHours));
    return {
      billableUnits,
      rawHours: round2(rawHours),
      stuckHours: round2(stuckHours),
      amount: Math.round(billableUnits * rateApplied),
      gstAmount: 0,
    };
  }

  const billableUnits = round2(Math.max(0, Number(recordedAcres) || 0));
  return {
    billableUnits,
    rawHours: round2(Math.max(0, (Number(endHourMeter) || 0) - (Number(startHourMeter) || 0))),
    stuckHours: round2(Math.max(0, (Number(idleStuckMinutes) || 0) / 60)),
    amount: Math.round(billableUnits * rateApplied),
    gstAmount: 0,
  };
}

/**
 * Small-tool return settlement math.
 * refund = deposit - late_fee - damage_deduction (excess beyond deposit goes to farmer khata).
 */
export function computeToolSettlement(params: {
  deposit: number;
  dueDate: string;
  returnDate: string;
  dailyLateFee: number;
  damageDeduction: number;
}): {
  lateDays: number;
  lateFee: number;
  damageDeduction: number;
  refundAmount: number;
  excessDueToKhata: number;
} {
  const due = new Date(`${params.dueDate}T00:00:00`).getTime();
  const ret = new Date(`${params.returnDate}T00:00:00`).getTime();
  const diffDays = Number.isFinite(due) && Number.isFinite(ret) ? Math.floor((ret - due) / 86400000) : 0;
  const lateDays = Math.max(0, diffDays);
  const lateFee = Math.round(lateDays * Math.max(0, params.dailyLateFee));
  const damageDeduction = Math.round(Math.max(0, params.damageDeduction));
  const net = Math.round(params.deposit) - lateFee - damageDeduction;
  return {
    lateDays,
    lateFee,
    damageDeduction,
    refundAmount: net > 0 ? net : 0,
    excessDueToKhata: net < 0 ? Math.abs(net) : 0,
  };
}

/**
 * Service-due health check by engine hours.
 */
export function evaluateServiceDue(
  machine: Pick<Machine, 'hour_meter' | 'last_service_hours' | 'service_interval_hours'>,
  warningPct = 90
): {
  hoursSinceService: number;
  hoursRemaining: number;
  pctUsed: number;
  status: 'ok' | 'warning' | 'overdue';
} {
  const interval = Math.max(1, machine.service_interval_hours || 250);
  const hoursSinceService = round2(Math.max(0, machine.hour_meter - machine.last_service_hours));
  const hoursRemaining = round2(interval - hoursSinceService);
  const pctUsed = Math.round((hoursSinceService / interval) * 100);
  let status: 'ok' | 'warning' | 'overdue' = 'ok';
  if (hoursSinceService >= interval) status = 'overdue';
  else if (pctUsed >= warningPct) status = 'warning';
  return { hoursSinceService, hoursRemaining, pctUsed, status };
}

/**
 * Checks if two time intervals overlap, accounting for a travel-time buffer after each booking.
 */
export function intervalsOverlap(
  aStartMs: number,
  aEndMs: number,
  aBufferMin: number,
  bStartMs: number,
  bEndMs: number,
  bBufferMin: number
): boolean {
  const aStop = aEndMs + Math.max(0, aBufferMin) * 60000;
  const bStop = bEndMs + Math.max(0, bBufferMin) * 60000;
  return aStartMs < bStop && bStartMs < aStop;
}

/**
 * Finds the next free start ISO timestamp on or after candidateStartMs for a given resource booking list.
 */
export function suggestNextFreeSlot(
  existingBookings: Booking[],
  candidateStartMs: number,
  durationMin: number,
  travelBufferMin: number
): { startIso: string; endIso: string } {
  let cursor = candidateStartMs;
  const sorted = existingBookings
    .filter((b) => b.start_time && b.end_time && b.status !== 'cancelled' && b.status !== 'done')
    .map((b) => ({
      start: new Date(b.start_time!).getTime(),
      end: new Date(b.end_time!).getTime(),
      buffer: b.travel_buffer_min || 0,
    }))
    .sort((x, y) => x.start - y.start);

  for (const slot of sorted) {
    const candidateEnd = cursor + durationMin * 60000;
    if (intervalsOverlap(cursor, candidateEnd, travelBufferMin, slot.start, slot.end, slot.buffer)) {
      cursor = slot.end + Math.max(slot.buffer, 15) * 60000;
    }
  }
  return {
    startIso: new Date(cursor).toISOString(),
    endIso: new Date(cursor + durationMin * 60000).toISOString(),
  };
}

/**
 * Shoelace polygon area calculation from GPS lat/lng vertices -> acres.
 * Accurate for field-scale polygons near Indore (~22.7° N).
 */
export function computePolygonAcres(points: GpsPoint[]): number {
  if (points.length < 3) return 0;
  const refLat = points[0].lat;
  const rad = Math.PI / 180;
  const metersPerLat = 111132.92;
  const metersPerLng = 111412.84 * Math.cos(refLat * rad);

  const xy = points.map((p) => ({
    x: (p.lng - points[0].lng) * metersPerLng,
    y: (p.lat - points[0].lat) * metersPerLat,
  }));

  let sum = 0;
  for (let i = 0; i < xy.length; i++) {
    const j = (i + 1) % xy.length;
    sum += xy[i].x * xy[j].y - xy[j].x * xy[i].y;
  }
  const sqMeters = Math.abs(sum) / 2;
  return round2(sqMeters / 4046.8564224);
}

/**
 * Builds an inert demo QR payload that opens no payment app or URL when scanned.
 */
export function buildDemoQrPayload(params: {
  upiId: string;
  payeeName: string;
  amount: number;
  note: string;
}): string {
  const amt = Math.max(0, round2(params.amount));
  return `DEMO-QR-PREVIEW-ONLY | ${params.payeeName} (${params.upiId}) | INR ${amt} | ${params.note.slice(0, 40)} | OPENS-NOTHING`;
}

export function getLocalDateString(d: Date = new Date()): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatINR(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Math.round(amount || 0));
}

export function formatDateShort(isoOrDate?: string): string {
  if (!isoOrDate) return '—';
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return isoOrDate;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

export function formatTimeShort(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
}
