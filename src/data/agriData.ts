import type {
  AuditLog,
  Booking,
  BreakdownTicket,
  CropType,
  DatabaseState,
  DieselLog,
  EnquiryChannel,
  EnquiryRequest,
  Farmer,
  FarmerGroup,
  Field,
  Invoice,
  IrrigationType,
  JobCard,
  LedgerEntry,
  LoanEMI,
  Machine,
  MachineType,
  MessageLog,
  Operator,
  OperatorPay,
  SeasonType,
  ServiceLog,
  ServiceType,
  SoilType,
  SparePart,
  SubsidyClaim,
  ToolCheckout,
  ToolItem,
  ToolWaitlistEntry,
  Village,
} from '../shared/types.ts';

import { FARMERS } from './farmers.ts';
import { FIELDS } from './fields.ts';
import { BOOKINGS } from './bookings.ts';
import { JOB_CARDS } from './jobCards.ts';
import { INVOICES } from './invoices.ts';
import { LEDGER_ENTRIES } from './ledgerEntries.ts';
import { ENQUIRIES } from './enquiries.ts';
import { TOOL_CHECKOUTS } from './toolCheckouts.ts';
import { SPARE_PARTS } from './spareParts.ts';
import { LOAN_EMIS } from './loanEmis.ts';

const EXTRA_COUNT = 250;

function isoOnDay(dayOffset: number, hour: number, minute = 0): string {
  const d = new Date();
  d.setHours(hour, minute, 0, 0);
  d.setDate(d.getDate() + dayOffset);
  return d.toISOString();
}

function dateOnly(dayOffset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + dayOffset);
  return d.toISOString().slice(0, 10);
}

function haversineKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

const RAW_VILLAGES: Array<{
  id: string;
  name: string;
  name_hi: string;
  taluka: string;
  district: string;
  lat: number;
  lng: number;
}> = [
  { id: 'v-sanwer', name: 'Sanwer', name_hi: 'सांवेर', taluka: 'Sanwer', district: 'Indore', lat: 22.976, lng: 75.829 },
  { id: 'v-depalpur', name: 'Depalpur', name_hi: 'देपालपुर', taluka: 'Depalpur', district: 'Indore', lat: 22.851, lng: 75.545 },
  { id: 'v-hatod', name: 'Hatod', name_hi: 'हातोद', taluka: 'Hatod', district: 'Indore', lat: 22.796, lng: 75.736 },
  { id: 'v-kampel', name: 'Kampel', name_hi: 'कम्पेल', taluka: 'Indore', district: 'Indore', lat: 22.655, lng: 76.028 },
  { id: 'v-rau', name: 'Rau', name_hi: 'राऊ', taluka: 'Indore', district: 'Indore', lat: 22.633, lng: 75.805 },
  { id: 'v-mhow', name: 'Mhow', name_hi: 'महू', taluka: 'Mhow', district: 'Indore', lat: 22.552, lng: 75.756 },
  { id: 'v-simrol', name: 'Simrol', name_hi: 'सिमरोल', taluka: 'Mhow', district: 'Indore', lat: 22.536, lng: 75.908 },
  { id: 'v-gautampura', name: 'Gautampura', name_hi: 'गौतमपुरा', taluka: 'Depalpur', district: 'Indore', lat: 22.989, lng: 75.515 },
  { id: 'v-betma', name: 'Betma', name_hi: 'बेतमा', taluka: 'Depalpur', district: 'Indore', lat: 22.687, lng: 75.612 },
  { id: 'v-mangliya', name: 'Mangliya', name_hi: 'मांगलिया', taluka: 'Sanwer', district: 'Indore', lat: 22.828, lng: 75.918 },
  { id: 'v-barlai', name: 'Barlai', name_hi: 'बरलाई', taluka: 'Sanwer', district: 'Indore', lat: 22.912, lng: 75.941 },
  { id: 'v-dakachiya', name: 'Dakachiya', name_hi: 'डकाचिया', taluka: 'Sanwer', district: 'Indore', lat: 22.879, lng: 75.925 },
  { id: 'v-shipra', name: 'Shipra', name_hi: 'शिप्रा', taluka: 'Sanwer', district: 'Indore', lat: 22.932, lng: 75.978 },
  { id: 'v-kshipra', name: 'Kshipra', name_hi: 'क्षिप्रा', taluka: 'Dewas', district: 'Dewas', lat: 22.952, lng: 75.986 },
  { id: 'v-palda', name: 'Palda', name_hi: 'पालदा', taluka: 'Indore', district: 'Indore', lat: 22.677, lng: 75.899 },
  { id: 'v-pithampur', name: 'Pithampur', name_hi: 'पीथमपुर', taluka: 'Dhar', district: 'Dhar', lat: 22.601, lng: 75.696 },
  { id: 'v-badnawar', name: 'Badnawar', name_hi: 'बदनावर', taluka: 'Badnawar', district: 'Dhar', lat: 23.024, lng: 75.239 },
  { id: 'v-tarana', name: 'Tarana', name_hi: 'तराना', taluka: 'Tarana', district: 'Ujjain', lat: 23.334, lng: 76.038 },
  { id: 'v-nagda', name: 'Nagda', name_hi: 'नागदा', taluka: 'Nagda', district: 'Ujjain', lat: 23.458, lng: 75.418 },
  { id: 'v-ghatia', name: 'Ghatia', name_hi: 'घट्टिया', taluka: 'Ghatia', district: 'Ujjain', lat: 23.271, lng: 75.821 },
];

export const EXPANDED_VILLAGES: Village[] = RAW_VILLAGES.map((v) => {
  const travel_minutes: Record<string, number> = {};
  for (const o of RAW_VILLAGES) {
    if (o.id === v.id) {
      travel_minutes[o.id] = 10;
    } else {
      const km = haversineKm(v.lat, v.lng, o.lat, o.lng);
      travel_minutes[o.id] = Math.max(15, Math.min(120, Math.round(km * 3.1 + 5)));
    }
  }
  return { ...v, travel_minutes };
});

export const EXPANDED_FARMER_GROUPS: FarmerGroup[] = [
  { id: 'grp-sanwer', name: 'Sanwer Sarpanch Group', leader_name: 'Rameshwar Patel', leader_phone: '9826010001', village_id: 'v-sanwer', discount_pct: 8, rates: { seed_drill: 820, rotavator: 920 } },
  { id: 'grp-depalpur', name: 'Depalpur Krishi Samiti', leader_name: 'Govind Singh Chouhan', leader_phone: '9826010003', village_id: 'v-depalpur', discount_pct: 5, rates: { combine_harvester: 1880 } },
  { id: 'grp-hatod', name: 'Hatod Kisan Sangh', leader_name: 'Mahesh Patidar', leader_phone: '9826010004', village_id: 'v-hatod', discount_pct: 6, rates: { rotavator: 940 } },
  { id: 'grp-ujjain', name: 'Malwa Soybean Growers FPO', leader_name: 'Rajendra Singh Tomar', leader_phone: '9826010011', village_id: 'v-ghatia', discount_pct: 7, rates: { seed_drill: 830, straw_reaper: 750 } },
  { id: 'grp-dewas', name: 'Kshipra Progressive Farmers', leader_name: 'Narendra Kulkarni', leader_phone: '9826010015', village_id: 'v-kshipra', discount_pct: 5, rates: { combine_harvester: 1900 } },
];

export const FARMER_UPI_MAP: Record<string, string> = {
  'f-01': 'rameshwar.patel@okicici',
  'f-02': 'harishankar.verma@ybl',
  'f-03': 'govind.chouhan@oksbi',
  'f-04': 'mahesh.patidar@okhdfcbank',
  'f-05': 'kamlesh.sharma@paytm',
  'f-06': 'devendra.parmar@okicici',
  'f-07': 'babulal.jat@ybl',
  'f-08': 'sunita.malviya@oksbi',
  'f-09': 'omprakash.yadav@okaxis',
  'f-10': 'santosh.tiwari@okhdfcbank',
};

const FIRST_NAMES = [
  'Rajendra', 'Prakash', 'Kavita', 'Suresh', 'Narendra', 'Mohanlal', 'Anil', 'Bhagwan',
  'Rekha', 'Dineshwar', 'Gajendra', 'Ashok', 'Laxmi', 'Pankaj', 'Savita', 'Jitendra',
  'Ramsingh', 'Hemant', 'Vikram', 'Sunil', 'Mukesh', 'Geeta', 'Ramesh', 'Deepak',
  'Sanjay', 'Vijay', 'Kamla', 'Manoj', 'Rakesh', 'Santosh', 'Kailash', 'Harish',
  'Bharat', 'Shankar', 'Devendra', 'Pushpa', 'Arjun', 'Gopal', 'Dilip', 'Mahendra',
];

const LAST_NAMES = [
  'Patel', 'Patidar', 'Verma', 'Chouhan', 'Sharma', 'Yadav', 'Tiwari', 'Malviya',
  'Parmar', 'Rathore', 'Jat', 'Solanki', 'Tomar', 'Joshi', 'Kulkarni', 'Prajapati',
  'Deshmukh', 'Rajput', 'Pawar', 'Dubey', 'Sisodia', 'Jain', 'Choudhary', 'Barela',
  'Gurjar', 'Meena', 'Mandloi', 'Banwari', 'Vishwakarma', 'Tiwari',
];

const UPI_HANDLES = ['okicici', 'ybl', 'oksbi', 'okhdfcbank', 'paytm', 'okaxis'];

const ROAD_NAMES = [
  'Mandi Gate Road', 'Canal Road', 'Panchayat Bhawan Lane', 'Station Road',
  'AB Highway Bypass', 'Mandir Chowk', 'Chambal Colony', 'Krishi Upaj Lane',
  'Bada Mohalla', 'Talab Road', 'School Marg', 'Narmada Link Road',
];

const CROP_POOL: CropType[] = ['soybean', 'wheat', 'gram', 'maize', 'cotton', 'rice', 'sugarcane', 'onion', 'mustard'];
const SEASON_POOL: SeasonType[] = ['Kharif', 'Rabi', 'Zaid'];
const SOIL_POOL: SoilType[] = ['Black Cotton', 'Alluvial', 'Loamy', 'Clay', 'Red Soil'];
const IRRIGATION_POOL: IrrigationType[] = ['Canal', 'Borewell', 'Drip', 'Sprinkler', 'Rainfed'];
const PLOT_NAMES = [
  'Narmada Canal Plot', 'Kali Mitti North', 'Borewell East Field', 'Mandi Road Chak',
  'Panchayat Well Plot', 'Highway Front Farm', 'Pipal Tree Block', 'Talab Kinare Khet',
  'Mandir Chowk Plot', 'Ring Road Patch', 'Ghatia Slope Field', 'Chambal Bank Plot',
];

const SERVICES: ServiceType[] = ['rotavator', 'seed_drill', 'combine_harvester', 'straw_reaper'];
const CHANNELS: EnquiryChannel[] = ['whatsapp_voice', 'whatsapp_text', 'call', 'missed_call'];
const RATE_MAP: Record<ServiceType, number> = {
  rotavator: 1000,
  seed_drill: 900,
  combine_harvester: 2000,
  straw_reaper: 800,
};

// Use deterministic generated farmers (f-011..f-250) from src/data/farmers.ts
export const EXPANDED_FARMERS: Farmer[] = FARMERS.slice(10);

// 250 additional fields -> total 260 fields
export const EXPANDED_FIELDS: Field[] = EXPANDED_FARMERS.map((farmer, idx) => {
  const village = EXPANDED_VILLAGES.find((v) => v.id === farmer.village_id);
  const district = village?.district || 'Indore';
  const factor = district === 'Dewas' ? 0.6 : district === 'Dhar' ? 0.58 : 0.625;
  const isBigha = idx % 3 !== 0;
  const origVal = isBigha ? 4 + (idx % 16) : 2.5 + (idx % 12);
  const acres = Math.round((isBigha ? origVal * factor : origVal) * 100) / 100;
  return {
    id: `fld-${String(11 + idx).padStart(3, '0')}`,
    farmer_id: farmer.id,
    village_id: farmer.village_id,
    name: `${PLOT_NAMES[idx % PLOT_NAMES.length]} #${(idx % 9) + 1}`,
    area_acres: acres,
    original_unit: isBigha ? 'bigha' : 'acre',
    original_value: origVal,
    district,
    bigha_factor_used: factor,
    usual_crop: CROP_POOL[idx % CROP_POOL.length],
    season: SEASON_POOL[idx % SEASON_POOL.length],
    soil_type: SOIL_POOL[idx % SOIL_POOL.length],
    irrigation_type: IRRIGATION_POOL[idx % IRRIGATION_POOL.length],
  };
});

const MACHINE_BRANDS: Record<MachineType, string[]> = {
  tractor: ['Mahindra', 'John Deere', 'Swaraj', 'Sonalika', 'New Holland', 'Kubota', 'Eicher', 'Farmtrac'],
  seed_drill: ['Fieldking', 'Shaktiman', 'Dasmesh', 'Garud', 'National', 'Mahima'],
  combine_harvester: ['Kartar', 'Preet', 'CLAAS', 'Dasmesh', 'Vishal'],
  straw_reaper: ['Vishwakarma', 'Dasmesh', 'Fieldking', 'Jagatjit'],
};

const MACHINE_TYPES: MachineType[] = ['tractor', 'seed_drill', 'combine_harvester', 'straw_reaper'];

// 215 additional machines -> total 232 machines
export const EXTRA_MACHINES: Machine[] = Array.from({ length: 215 }, (_, idx) => {
  const type = MACHINE_TYPES[idx % MACHINE_TYPES.length];
  const brands = MACHINE_BRANDS[type];
  const brand = brands[idx % brands.length];
  const prefix = type === 'tractor' ? 'TR' : type === 'seed_drill' ? 'SD' : type === 'combine_harvester' ? 'CH' : 'SR';
  const num = 10 + idx;
  const hourMeter = 120 + ((idx * 37) % 1800);
  const interval = type === 'tractor' ? 250 : type === 'combine_harvester' ? 200 : 150;
  const purchaseCost = type === 'combine_harvester' ? 2350000 : type === 'tractor' ? 790000 : type === 'straw_reaper' ? 350000 : 115000;
  const monthlyEmi = type === 'seed_drill' ? 0 : Math.round(purchaseCost * 0.022);
  const statuses: Machine['status'][] = ['available', 'available', 'available', 'in_use', 'maintenance', 'breakdown'];
  return {
    id: `m-ext-${num}`,
    code: `${prefix}-${num}`,
    name: `${brand} ${type.replace('_', ' ')} ${num}`,
    type,
    brand,
    registration: `MP-09-${prefix}-${1000 + num}`,
    status: statuses[idx % statuses.length],
    hour_meter: hourMeter,
    last_service_hours: Math.max(0, hourMeter - (idx % (interval + 60))),
    service_interval_hours: interval,
    diesel_norm_per_unit: type === 'combine_harvester' ? 7.5 : type === 'tractor' ? 4.2 : 3.4,
    purchase_cost: purchaseCost,
    monthly_emi: monthlyEmi,
    subsidy_pct: type === 'combine_harvester' ? 40 : type === 'seed_drill' && idx % 3 === 0 ? 50 : 0,
  };
});

// 215 additional operators -> total 225 operators
export const EXTRA_OPERATORS: Operator[] = Array.from({ length: 215 }, (_, idx) => {
  const num = 11 + idx;
  const first = FIRST_NAMES[(idx + 5) % FIRST_NAMES.length];
  const last = LAST_NAMES[(idx * 3 + 2) % LAST_NAMES.length];
  const skills: ServiceType[] = [
    SERVICES[idx % SERVICES.length],
    SERVICES[(idx + 1) % SERVICES.length],
  ];
  return {
    id: `op-${String(num).padStart(3, '0')}`,
    name: `${first} ${last}`,
    phone: `9826${String(200000 + num).slice(-6)}`,
    hourly_rate: 115 + (idx % 8) * 6,
    on_leave: idx % 15 === 0,
    leave_reason: idx % 15 === 0 ? 'Family farm sowing / personal leave' : undefined,
    skills,
  };
});

// 250 enquiries -> total 254 enquiries
export const EXTRA_ENQUIRIES: EnquiryRequest[] = Array.from({ length: EXTRA_COUNT }, (_, idx) => {
  const farmer = EXPANDED_FARMERS[idx % EXPANDED_FARMERS.length];
  const service = SERVICES[idx % SERVICES.length];
  const crop = CROP_POOL[idx % CROP_POOL.length];
  const channel = CHANNELS[idx % CHANNELS.length];
  const village = EXPANDED_VILLAGES.find((v) => v.id === farmer.village_id);
  const statuses: EnquiryRequest['status'][] = ['new', 'draft_ready', 'converted', 'lost'];
  return {
    id: `enq-${String(5 + idx).padStart(3, '0')}`,
    channel,
    phone: farmer.phone,
    farmer_id: farmer.id,
    farmer_name: farmer.name,
    raw_text: `${village?.name || 'Indore'} se ${farmer.name} — ${5 + (idx % 14)} bigha ${crop} ke liye ${service.replace('_', ' ')} chahiye.`,
    extracted: {
      village_name: village?.name,
      service_type: service,
      crop,
      area_value: 5 + (idx % 14),
      area_unit: 'bigha',
      preferred_date: dateOnly((idx % 14) - 5),
    },
    status: statuses[idx % statuses.length],
    created_at: isoOnDay(-(idx % 60), 6 + (idx % 12), (idx * 9) % 60),
  };
});

// 250 bookings -> total 260 bookings
export const EXTRA_BOOKINGS: Booking[] = Array.from({ length: EXTRA_COUNT }, (_, idx) => {
  const farmer = EXPANDED_FARMERS[idx % EXPANDED_FARMERS.length];
  const fld = EXPANDED_FIELDS[idx % EXPANDED_FIELDS.length];
  const service = SERVICES[idx % SERVICES.length];
  const dayOffset = (idx % 90) - 65;
  const statusPool: Booking['status'][] = ['confirmed', 'in_progress', 'done', 'requested', 'cancelled'];
  const status = statusPool[idx % statusPool.length];
  const rate = RATE_MAP[service];
  const pickedMachine = EXTRA_MACHINES[idx % EXTRA_MACHINES.length];
  const pickedOp = EXTRA_OPERATORS[idx % EXTRA_OPERATORS.length];
  return {
    id: `bk-${String(11 + idx).padStart(3, '0')}`,
    queue_number: (idx % 10) + 1,
    farmer_id: farmer.id,
    field_id: fld.id,
    village_id: farmer.village_id,
    service_type: service,
    crop: fld.usual_crop,
    requested_window: `${dateOnly(dayOffset)} ${idx % 2 === 0 ? 'Morning' : 'Afternoon'}`,
    estimate_units: service === 'rotavator' ? 2 + (idx % 5) * 0.5 : Math.max(2, Math.round(fld.area_acres)),
    rate_applied: rate,
    price_list_label: farmer.group_id ? 'Group discount rate' : 'Standard rate',
    machine_id: status === 'requested' ? undefined : pickedMachine.id,
    operator_id: status === 'requested' ? undefined : pickedOp.id,
    start_time: status === 'requested' ? undefined : isoOnDay(dayOffset, 6 + (idx % 7), 0),
    end_time: status === 'requested' ? undefined : isoOnDay(dayOffset, 9 + (idx % 7), 30),
    travel_buffer_min: 15 + (idx % 5) * 5,
    status,
    notes: `${fld.season || 'Kharif'} season ${fld.usual_crop} — ${fld.irrigation_type || 'Borewell'} plot`,
    created_at: isoOnDay(dayOffset - 2, 8, 30),
    updated_at: isoOnDay(dayOffset, 7, 15),
  };
});

// 250 job cards -> total 252 job cards
export const EXTRA_JOB_CARDS: JobCard[] = EXTRA_BOOKINGS.map((bk, idx) => {
  const startHr = 100 + idx * 7;
  const duration = 2 + (idx % 5) * 0.5;
  const stuckMin = idx % 4 === 0 ? 20 : 0;
  const billable = bk.service_type === 'rotavator' ? Math.max(1, duration - stuckMin / 60) : bk.estimate_units;
  const amount = Math.round(billable * bk.rate_applied);
  return {
    id: `jc-${String(3 + idx).padStart(3, '0')}`,
    idempotency_key: `seed-jc-ext-${idx}`,
    booking_id: bk.id,
    farmer_id: bk.farmer_id,
    machine_id: bk.machine_id || EXTRA_MACHINES[idx % EXTRA_MACHINES.length].id,
    operator_id: bk.operator_id || EXTRA_OPERATORS[idx % EXTRA_OPERATORS.length].id,
    service_type: bk.service_type,
    start_hour_meter: startHr,
    end_hour_meter: startHr + duration,
    idle_stuck_minutes: stuckMin,
    claimed_acres: bk.estimate_units,
    recorded_acres: bk.estimate_units,
    gps_verified_acres: Math.round(Math.max(0.5, bk.estimate_units - 0.08) * 100) / 100,
    farmer_signoff_method: idx % 2 === 0 ? 'otp' : 'tap',
    farmer_signed_at: isoOnDay(-(idx % 60), 14, 20),
    billable_units: Math.round(billable * 100) / 100,
    rate_applied: bk.rate_applied,
    computed_amount: amount,
    status: idx < 230 ? 'locked' : 'in_progress',
    created_at: isoOnDay(-(idx % 60), 14, 25),
  };
});

// 250 diesel logs -> total 253 diesel logs
export const EXTRA_DIESEL_LOGS: DieselLog[] = EXTRA_JOB_CARDS.map((jc, idx) => {
  const expected = Math.round((10 + (idx % 8) * 6) * 10) / 10;
  const anomaly = idx % 8 === 0;
  const litres = anomaly ? Math.round(expected * 1.29) : Math.round(expected * 1.02);
  const price = 92;
  const op = EXTRA_OPERATORS[idx % EXTRA_OPERATORS.length];
  return {
    id: `dl-${String(4 + idx).padStart(3, '0')}`,
    machine_id: jc.machine_id,
    job_card_id: jc.id,
    litres,
    price_per_litre: price,
    amount: litres * price,
    filled_by: op.name,
    timestamp: isoOnDay(-(idx % 75), 9 + (idx % 9), 15),
    notes: anomaly ? 'Higher consumption flagged — inspect injector/filter' : 'Normal pump refill at Sanwer highway depot',
    norm_expected_litres: expected,
    anomaly,
    anomaly_pct: anomaly ? 29 : 2,
  };
});

// 220 additional tools -> total 229 tools
export const EXTRA_TOOLS: ToolItem[] = Array.from({ length: 220 }, (_, idx) => {
  const isSprayer = idx % 2 === 0;
  const num = 7 + idx;
  return {
    id: `t-ext-${num}`,
    code: isSprayer ? `SP-${String(num).padStart(3, '0')}` : `WP-${String(num).padStart(3, '0')}`,
    name: isSprayer ? `Battery Sprayer 16L #${num}` : `Diesel Water Pump 5HP #${num}`,
    type: isSprayer ? 'battery_sprayer' : 'water_pump',
    condition: idx % 11 === 0 ? 'damaged' : idx % 5 === 0 ? 'fair' : 'good',
    status: idx % 4 === 0 ? 'out' : idx % 9 === 0 ? 'repair' : 'in_store',
    daily_rate: isSprayer ? 300 : 400,
    deposit_amount: 1000,
  };
});

// 250 tool checkouts -> total 253 checkouts
export const EXTRA_TOOL_CHECKOUTS: ToolCheckout[] = Array.from({ length: EXTRA_COUNT }, (_, idx) => {
  const farmer = EXPANDED_FARMERS[idx % EXPANDED_FARMERS.length];
  const tool = EXTRA_TOOLS[idx % EXTRA_TOOLS.length];
  const outOffset = -(idx % 80);
  const dueOffset = outOffset + 2;
  const returned = idx % 3 !== 0;
  const lateDays = idx % 6 === 0 ? 1 + (idx % 4) : 0;
  const lateFee = lateDays * 300;
  return {
    id: `tc-${String(4 + idx).padStart(3, '0')}`,
    tool_id: tool.id,
    farmer_id: farmer.id,
    out_date: dateOnly(outOffset),
    due_date: dateOnly(dueOffset),
    return_date: returned ? dateOnly(dueOffset + lateDays) : undefined,
    condition_out: 'Checked & tested before issue',
    condition_in: returned ? 'Returned clean and working' : undefined,
    deposit_collected: 1000,
    late_days: lateDays,
    late_fee: lateFee,
    damage_deduction: 0,
    refund_amount: Math.max(0, 1000 - lateFee),
    excess_due_to_khata: Math.max(0, lateFee - 1000),
    status: returned ? 'returned' : 'out',
  };
});

// 240 tool waitlist entries -> total 243 entries
export const EXTRA_TOOL_WAITLIST: ToolWaitlistEntry[] = Array.from({ length: 240 }, (_, idx) => {
  const farmer = EXPANDED_FARMERS[(idx + 7) % EXPANDED_FARMERS.length];
  return {
    id: `wl-${String(4 + idx).padStart(3, '0')}`,
    farmer_id: farmer.id,
    tool_type: idx % 2 === 0 ? 'battery_sprayer' : 'water_pump',
    requested_at: isoOnDay(-(idx % 30), 7 + (idx % 10), (idx * 5) % 60),
    qty: 1 + (idx % 3),
    note: idx % 2 === 0 ? 'Pest spray urgent requirement' : 'Irrigation support needed',
    status: idx % 4 === 0 ? 'fulfilled' : idx % 7 === 0 ? 'cancelled' : 'waiting',
  };
});

const SPARE_NAMES = [
  'Dry Air Filter Element', 'Harvester Elevator Chain', 'Rotavator Blades Set',
  'Hydraulic Pump Seal Kit', 'Heavy Duty Ball Bearing', 'Seed Drill Tyne Tip',
  'Straw Reaper V-Belt', 'Engine Oil 15W-40 Drum', 'Dual Diesel Filter',
  'Cutter Bar Finger Guard', 'PTO Drive Shaft Joint', 'Seed Metering Roller',
  'Tractor Battery 12V', 'Combine Clutch Plate', 'Multi-Purpose EP2 Grease',
];
const SUPPLIERS = ['Indore Krishi Spares', 'Malwa Agri Hardware', 'Dewas Agro Parts', 'Ujjain Farm Supply'];
const SEASON_TAGS: SparePart['season_tag'][] = ['kharif_soybean', 'rabi_wheat', 'all_year'];

// 220 spare parts -> total 225 spare parts
export const EXTRA_SPARE_PARTS: SparePart[] = Array.from({ length: 220 }, (_, idx) => {
  const num = 6 + idx;
  const mType = MACHINE_TYPES[idx % MACHINE_TYPES.length];
  return {
    id: `sp-${num}`,
    sku: `SKU-${mType.slice(0, 2).toUpperCase()}-${String(num).padStart(3, '0')}`,
    name: `${SPARE_NAMES[idx % SPARE_NAMES.length]} #${num}`,
    machine_type: mType,
    stock_qty: idx % 7 === 0 ? 1 : 3 + (idx % 22),
    min_qty: 3 + (idx % 8),
    unit_cost: 190 + (idx % 20) * 280,
    supplier: SUPPLIERS[idx % SUPPLIERS.length],
    season_tag: SEASON_TAGS[idx % SEASON_TAGS.length],
  };
});

// 240 service logs -> total 242 service logs
export const EXTRA_SERVICE_LOGS: ServiceLog[] = Array.from({ length: 240 }, (_, idx) => {
  const m = EXTRA_MACHINES[idx % EXTRA_MACHINES.length];
  return {
    id: `sl-${String(3 + idx).padStart(3, '0')}`,
    machine_id: m.id,
    done_at_hours: Math.max(50, m.hour_meter - (idx % 12) * 15),
    service_date: dateOnly(-(idx % 180)),
    mechanic_name: idx % 2 === 0 ? 'Rakesh Mistri' : 'Sohan Vishwakarma',
    cost: 2800 + (idx % 8) * 1250,
    parts_used: idx % 2 === 0 ? 'Engine oil, oil filter, diesel filter' : 'Bearings, grease, belt tensioner',
    notes: 'Scheduled preventive maintenance completed cleanly',
  };
});

// 220 breakdowns -> total 221 breakdowns
export const EXTRA_BREAKDOWNS: BreakdownTicket[] = Array.from({ length: 220 }, (_, idx) => {
  const m = EXTRA_MACHINES[idx % EXTRA_MACHINES.length];
  const resolved = idx % 3 !== 0;
  return {
    id: `bd-${String(2 + idx).padStart(3, '0')}`,
    machine_id: m.id,
    reported_by: EXTRA_OPERATORS[idx % EXTRA_OPERATORS.length].name,
    description: [
      'Hydraulic lift slow response during ploughing',
      'Rear tyre puncture near canal road',
      'Seed metering shaft jammed with damp soil',
      'Alternator charging warning light on dashboard',
      'Drive belt slipped under heavy load',
    ][idx % 5],
    status: resolved ? 'resolved' : idx % 2 === 0 ? 'open' : 'in_repair',
    mechanic_assigned: idx % 2 === 0 ? 'Rakesh Mistri' : 'Sohan Vishwakarma',
    downtime_hours: 1 + (idx % 10),
    repair_cost: resolved ? 900 + (idx % 7) * 850 : 0,
    requeued_booking_ids: [],
    created_at: isoOnDay(-(idx % 90), 8 + (idx % 9), 0),
    resolved_at: resolved ? isoOnDay(-(idx % 90) + 1, 16, 0) : undefined,
  };
});

// 250 invoices -> total 254 invoices
export const EXTRA_INVOICES: Invoice[] = EXTRA_JOB_CARDS.map((jc, idx) => {
  const farmer = EXPANDED_FARMERS[idx % EXPANDED_FARMERS.length];
  const total = jc.computed_amount;
  const statusRoll = idx % 4;
  const paid = statusRoll === 0 || statusRoll === 1 ? total : statusRoll === 2 ? Math.round(total * 0.45) : 0;
  const balance = Math.max(0, total - paid);
  const status: Invoice['status'] = balance === 0 ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
  const payDate = dateOnly(-(idx % 75));
  const invId = `inv-${String(5 + idx).padStart(3, '0')}`;
  return {
    id: invId,
    invoice_number: `DAR-2026-${String(105 + idx).padStart(4, '0')}`,
    farmer_id: farmer.id,
    lines: [
      {
        id: `il-ext-${idx}`,
        job_card_id: jc.id,
        date: payDate,
        description: `${jc.service_type.replace('_', ' ')} — ${farmer.name} (GPS ${jc.gps_verified_acres} ac)`,
        service_type: jc.service_type,
        units: jc.billable_units,
        unit_label: jc.service_type === 'rotavator' ? 'hr' : 'acre',
        rate: jc.rate_applied,
        amount: total,
      },
    ],
    subtotal: total,
    gst_rate: 0,
    gst_amount: 0,
    total,
    paid_amount: paid,
    balance,
    payments:
      paid > 0
        ? [
            {
              id: `p-ext-${idx}`,
              date: payDate,
              mode: idx % 2 === 0 ? 'upi' : 'cash',
              amount: paid,
              reference: idx % 2 === 0 ? `UPI/${612400000 + idx * 137}` : `CASH-REC-${200 + idx}`,
              upi_id: idx % 2 === 0 ? farmer.upi_id : undefined,
              recorded_by: 'Manager',
            },
          ]
        : [],
    promise_date: balance > 0 ? dateOnly(3 + (idx % 20)) : undefined,
    status,
    created_at: isoOnDay(-(idx % 75), 15, 0),
  };
});

// ~430 ledger entries -> linked to invoices and farmers
export const EXTRA_LEDGER_ENTRIES: LedgerEntry[] = EXTRA_INVOICES.flatMap((inv, idx) => {
  const entries: LedgerEntry[] = [
    {
      id: `le-d-${idx}`,
      farmer_id: inv.farmer_id,
      date: inv.created_at.slice(0, 10),
      type: 'debit',
      amount: inv.total,
      category: 'invoice',
      description: `Invoice ${inv.invoice_number} (No GST)`,
      invoice_id: inv.id,
      promise_date: inv.promise_date,
    },
  ];
  if (inv.paid_amount > 0) {
    const mode = inv.payments[0]?.mode === 'cash' ? 'cash' : 'upi';
    entries.push({
      id: `le-c-${idx}`,
      farmer_id: inv.farmer_id,
      date: inv.payments[0]?.date || inv.created_at.slice(0, 10),
      type: 'credit',
      amount: inv.paid_amount,
      category: 'payment',
      description: mode === 'upi' ? `UPI payment ${inv.payments[0]?.reference}` : `Cash receipt ${inv.payments[0]?.reference}`,
      invoice_id: inv.id,
      mode,
    });
  }
  return entries;
});

// 215 subsidy claims -> total 217 subsidy claims
export const EXTRA_SUBSIDY_CLAIMS: SubsidyClaim[] = EXTRA_MACHINES.map((m, idx) => {
  const pct = m.subsidy_pct || 40;
  const claimAmt = Math.round(m.purchase_cost * (pct / 100));
  const stages: SubsidyClaim['stage'][] = ['documents_pending', 'submitted', 'field_inspection', 'approved', 'disbursed'];
  const stage = stages[idx % stages.length];
  return {
    id: `sub-${String(3 + idx).padStart(3, '0')}`,
    machine_id: m.id,
    scheme_name: `SMAM MP — ${m.type.replace('_', ' ')} (${pct}%)`,
    subsidy_pct: pct,
    claim_amount: claimAmt,
    received_amount: stage === 'disbursed' ? claimAmt : 0,
    stage,
    reference_no: `MP-SMAM-IND-2026-${String(5000 + idx).padStart(4, '0')}`,
    docs_checklist: [
      { label: 'Tax Invoice & Chassis Photo', done: true },
      { label: 'RC Book & Insurance Copy', done: idx % 5 !== 0 },
      { label: 'Bank Passbook & Cancelled Cheque', done: idx % 4 !== 0 },
      { label: 'District Agri Officer Field Verification', done: stage === 'approved' || stage === 'disbursed' },
    ],
    updated_at: dateOnly(-(idx % 90)),
  };
});

// 220 loan EMIs -> total 225 loan EMIs
export const EXTRA_LOAN_EMIS: LoanEMI[] = Array.from({ length: 220 }, (_, idx) => {
  const m = EXTRA_MACHINES[idx % EXTRA_MACHINES.length];
  return {
    id: `emi-ext-${idx}`,
    machine_id: m.id,
    lender: ['HDFC Agri Finance', 'SBI Tractor Loan', 'ICICI Farm Equipment', 'Mahindra Finance'][idx % 4],
    amount: m.monthly_emi || 15500,
    due_date: dateOnly((idx % 60) - 25),
    paid: idx % 2 === 0,
    paid_date: idx % 2 === 0 ? dateOnly((idx % 60) - 26) : undefined,
  };
});

// 240 operator pays -> total 242 operator pays
export const EXTRA_OPERATOR_PAYS: OperatorPay[] = Array.from({ length: 240 }, (_, idx) => {
  const op = EXTRA_OPERATORS[idx % EXTRA_OPERATORS.length];
  const hrs = 8 + (idx % 20) * 2;
  return {
    id: `opy-ext-${idx}`,
    operator_id: op.id,
    period_label: ['Current Month', 'Last Month', 'Rabi Season', 'Kharif Season'][idx % 4],
    job_hours: hrs,
    hourly_rate: op.hourly_rate,
    computed_pay: hrs * op.hourly_rate,
    paid: idx % 2 === 1,
    paid_date: idx % 2 === 1 ? dateOnly(-(idx % 45)) : undefined,
  };
});

// 250 messages -> total 253 messages
export const EXTRA_MESSAGES: MessageLog[] = Array.from({ length: EXTRA_COUNT }, (_, idx) => {
  const farmer = EXPANDED_FARMERS[idx % EXPANDED_FARMERS.length];
  return {
    id: `msg-ext-${idx}`,
    recipient_phone: farmer.phone,
    recipient_name: farmer.name,
    channel: idx % 3 === 0 ? 'sms' : 'whatsapp',
    language: farmer.preferred_language,
    template: ['booking_confirmed', 'payment_reminder', 'straw_reaper_nudge', 'tool_overdue'][idx % 4],
    body: `नमस्ते ${farmer.name} जी, धरती एग्री रेंटल्स की ओर से आपकी बुकिंग/खाता सूचना। कोई GST नहीं।`,
    status: idx % 4 === 0 ? 'fallback_sms' : 'delivered',
    created_at: isoOnDay(-(idx % 60), 7 + (idx % 11), (idx * 3) % 60),
  };
});

// 220 audit logs -> total 222 audit logs
export const EXTRA_AUDIT_LOGS: AuditLog[] = Array.from({ length: 220 }, (_, idx) => ({
  id: `aud-ext-${idx}`,
  actor: idx % 2 === 0 ? 'Owner' : 'Manager',
  role: idx % 2 === 0 ? 'owner' : 'manager',
  action: ['upi_profile_updated', 'rate_review', 'booking_assigned', 'payment_recorded', 'service_completed'][idx % 5],
  entity_type: ['farmer', 'settings', 'booking', 'invoice', 'machine'][idx % 5],
  entity_id: idx % 5 === 0 ? EXPANDED_FARMERS[idx % EXPANDED_FARMERS.length].id : `ref-${idx}`,
  details: `Automated audit entry #${idx + 1} recorded locally for operational traceability.`,
  timestamp: isoOnDay(-(idx % 90), 8 + (idx % 10), (idx * 5) % 60),
}));

function mergeById<T extends { id: string }>(base: T[], extra: T[]): T[] {
  const seen = new Set(base.map((item) => item.id));
  const merged = [...base];
  for (const item of extra) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}

/**
 * Enriches the DatabaseState with 220-430+ realistic Indian agriculture seed records
 * per feature and ensures every farmer has a valid UPI ID. Pure local transformation.
 */
export function enrichWithExpandedData(base: DatabaseState): DatabaseState {
  const generatedById = new Map(FARMERS.map((f) => [f.id, f]));
  const farmersWithUpi = base.farmers.map((f) => {
    const gen = generatedById.get(f.id);
    const upi = f.upi_id || f.upiId || gen?.upiId || FARMER_UPI_MAP[f.id] || `${f.name.toLowerCase().replace(/[^a-z0-9]/g, '.').slice(0, 14)}@okicici`;
    return {
      ...(gen || {}),
      ...f,
      upi_id: upi,
      upiId: upi,
      status: f.status || gen?.status || 'active',
      state: f.state || gen?.state || 'Madhya Pradesh',
    };
  });

  const existingVillageIds = new Set(base.villages.map((v) => v.id));
  const villages = [
    ...base.villages,
    ...EXPANDED_VILLAGES.filter((v) => !existingVillageIds.has(v.id)),
  ];

  const enrichedBaseFields = base.fields.map((fld, idx) => ({
    ...fld,
    season: fld.season || SEASON_POOL[idx % SEASON_POOL.length],
    soil_type: fld.soil_type || SOIL_POOL[idx % SOIL_POOL.length],
    irrigation_type: fld.irrigation_type || IRRIGATION_POOL[idx % IRRIGATION_POOL.length],
  }));

  return {
    ...base,
    villages,
    farmer_groups: mergeById(base.farmer_groups, EXPANDED_FARMER_GROUPS),
    farmers: mergeById(farmersWithUpi, EXPANDED_FARMERS),
    fields: mergeById(enrichedBaseFields, FIELDS),
    machines: mergeById(base.machines, EXTRA_MACHINES),
    operators: mergeById(base.operators, EXTRA_OPERATORS),
    enquiries: mergeById(base.enquiries, ENQUIRIES),
    bookings: mergeById(base.bookings, BOOKINGS),
    job_cards: mergeById(base.job_cards, JOB_CARDS),
    diesel_logs: mergeById(base.diesel_logs, EXTRA_DIESEL_LOGS),
    tools: mergeById(base.tools, EXTRA_TOOLS),
    tool_checkouts: mergeById(base.tool_checkouts, TOOL_CHECKOUTS),
    tool_waitlist: mergeById(base.tool_waitlist, EXTRA_TOOL_WAITLIST),
    spare_parts: mergeById(base.spare_parts, SPARE_PARTS),
    service_logs: mergeById(base.service_logs, EXTRA_SERVICE_LOGS),
    breakdowns: mergeById(base.breakdowns, EXTRA_BREAKDOWNS),
    invoices: mergeById(base.invoices, INVOICES),
    ledger_entries: mergeById(base.ledger_entries, LEDGER_ENTRIES),
    subsidy_claims: mergeById(base.subsidy_claims, EXTRA_SUBSIDY_CLAIMS),
    loan_emis: mergeById(base.loan_emis, LOAN_EMIS),
    operator_pays: mergeById(base.operator_pays, EXTRA_OPERATOR_PAYS),
    messages: mergeById(base.messages, EXTRA_MESSAGES),
    audit_logs: mergeById(base.audit_logs, EXTRA_AUDIT_LOGS),
  };
}
