import assert from 'node:assert/strict';
import {
  computeJobBill,
  computePolygonAcres,
  computeToolSettlement,
  convertToAcres,
  evaluateServiceDue,
  intervalsOverlap,
} from '../src/shared/business.ts';

// 1. Bigha -> Acre canonical conversion
assert.equal(convertToAcres(12, 'bigha', 0.625), 7.5, '12 Indore bigha must equal 7.5 acres');
assert.equal(convertToAcres(10, 'bigha', 0.6), 6.0, '10 Dewas bigha must equal 6.0 acres');
assert.equal(convertToAcres(5, 'acre', 0.625), 5.0, 'Acres remain unchanged');

// 2. Zero-GST billing: Tractor deducts non-billable stuck time
const tractorBill = computeJobBill({
  serviceType: 'rotavator',
  startHourMeter: 100,
  endHourMeter: 104,
  idleStuckMinutes: 60,
  recordedAcres: 4,
  rateApplied: 1000,
});
assert.equal(tractorBill.billableUnits, 3, '4 hr meter minus 1 hr stuck = 3 billable hrs');
assert.equal(tractorBill.amount, 3000, '3 hrs × ₹1,000 = ₹3,000');
assert.equal(tractorBill.gstAmount, 0, 'Must be zero GST');

// 3. Zero-GST billing: Combine Harvester uses recorded acres
const harvestBill = computeJobBill({
  serviceType: 'combine_harvester',
  startHourMeter: 400,
  endHourMeter: 406,
  idleStuckMinutes: 20,
  recordedAcres: 8.5,
  rateApplied: 2000,
});
assert.equal(harvestBill.amount, 17000, '8.5 acres × ₹2,000 = ₹17,000');
assert.equal(harvestBill.gstAmount, 0, 'Must be zero GST');

// 4. Small tool deposit math (cracked tank + 3 days late)
const lateReturn = computeToolSettlement({
  deposit: 1000,
  dueDate: '2026-08-10',
  returnDate: '2026-08-13',
  dailyLateFee: 300,
  damageDeduction: 400,
});
assert.equal(lateReturn.lateDays, 3);
assert.equal(lateReturn.lateFee, 900);
assert.equal(lateReturn.refundAmount, 0);
assert.equal(lateReturn.excessDueToKhata, 300, '1000 - 900 - 400 = -300 -> ₹300 to khata');

// 5. Overlap check including village travel buffer
const t0 = new Date('2026-06-15T06:00:00Z').getTime();
const t2 = new Date('2026-06-15T08:00:00Z').getTime();
const t215 = new Date('2026-06-15T08:15:00Z').getTime();
const t4 = new Date('2026-06-15T10:00:00Z').getTime();
assert.equal(intervalsOverlap(t0, t2, 30, t215, t4, 20), true, '30m travel buffer causes overlap at +15m');
assert.equal(intervalsOverlap(t0, t2, 10, t215, t4, 20), false, '10m travel buffer allows start at +15m');

// 6. Service-due engine hours logic
assert.equal(evaluateServiceDue({ hour_meter: 680, last_service_hours: 400, service_interval_hours: 200 }, 90).status, 'overdue');
assert.equal(evaluateServiceDue({ hour_meter: 485, last_service_hours: 300, service_interval_hours: 200 }, 90).status, 'warning');
assert.equal(evaluateServiceDue({ hour_meter: 350, last_service_hours: 300, service_interval_hours: 200 }, 90).status, 'ok');

// 7. GPS Polygon Shoelace acres sanity check (~150m x 160m ≈ 5.9 ac)
const ac = computePolygonAcres([
  { lat: 22.976, lng: 75.829 },
  { lat: 22.976, lng: 75.8305 },
  { lat: 22.9746, lng: 75.8305 },
  { lat: 22.9746, lng: 75.829 },
]);
assert.ok(ac > 4.5 && ac < 7.5, `Expected realistic Indore plot area ~5.9 ac, got ${ac}`);

console.log('ALL 7 BUSINESS RULE SUITES PASSED.');
