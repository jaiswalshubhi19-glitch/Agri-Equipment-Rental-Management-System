import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const OUT_FILE = path.join(ROOT, 'src', 'data', 'farmers.ts');

const TOTAL_FARMERS = 250;
const SEED = 20261226;

// Deterministic Mulberry32 seeded PRNG (no external dependencies)
function createRng(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

const rng = createRng(SEED);
const pick = (arr) => arr[Math.floor(rng() * arr.length)];
const randInt = (min, max) => min + Math.floor(rng() * (max - min + 1));

// Regional Indian name pools (all fake)
const REGIONAL_NAMES = [
  // Madhya Pradesh / Central
  { first: ['Rameshwar', 'Harishankar', 'Govind', 'Mahesh', 'Kamlesh', 'Devendra', 'Babulal', 'Sunita', 'Omprakash', 'Santosh', 'Kavita', 'Narendra', 'Rajendra', 'Prakash', 'Suresh', 'Mohanlal', 'Pankaj', 'Rekha', 'Gajendra', 'Laxmi'], last: ['Patel', 'Patidar', 'Verma', 'Chouhan', 'Sharma', 'Malviya', 'Parmar', 'Yadav', 'Tiwari', 'Jat', 'Solanki', 'Tomar', 'Dubey'] },
  // Maharashtra / West
  { first: ['Vitthal', 'Tukaram', 'Sandeep', 'Ganesh', 'Prashant', 'Suvarna', 'Milind', 'Shankar', 'Ankita', 'Dattatray', 'Vilas', 'Ashwini', 'Nilesh', 'Sachin', 'Usha'], last: ['Deshmukh', 'Kulkarni', 'Jadhav', 'Shinde', 'Pawar', 'Kadam', 'More', 'Gaikwad', 'Bhosale', 'Chavan'] },
  // Punjab / Haryana / North
  { first: ['Gurpreet', 'Harpreet', 'Kuldeep', 'Jaswinder', 'Manpreet', 'Balwinder', 'Rajinder', 'Sukhwinder', 'Amarjit', 'Simran', 'Satish', 'Virender', 'Dharamveer', 'Sunil', 'Suman'], last: ['Gill', 'Sandhu', 'Dhillon', 'Brar', 'Sidhu', 'Mann', 'Kahlon', 'Hooda', 'Dahiya', 'Malik'] },
  // Gujarat / Rajasthan
  { first: ['Bhavesh', 'Kishore', 'Hitesh', 'Mahendra', 'Karan', 'Bhanwar', 'Hemlata', 'Jayesh', 'Pravin', 'Ratan', 'Meena', 'Chandan', 'Jagdish', 'Poonam'], last: ['Prajapati', 'Rathore', 'Sisodia', 'Gehlot', 'Shekhawat', 'Bhatt', 'Mehta', 'Shah', 'Jain', 'Chaudhary'] },
  // Uttar Pradesh / Bihar / East
  { first: ['Awadhesh', 'Brijesh', 'Dinesh', 'Shailendra', 'Arvind', 'Savitri', 'Upendra', 'Ramakant', 'Renu', 'Manoj', 'Sudhir', 'Pramod', 'Alok', 'Anjali'], last: ['Mishra', 'Pandey', 'Tripathi', 'Singh', 'Yadav', 'Chauhan', 'Srivastava', 'Prasad', 'Thakur', 'Kumar'] },
  // South (Karnataka / Telangana / Andhra / Tamil Nadu)
  { first: ['Venkatesh', 'Srinivas', 'Nagaraj', 'Raghavendra', 'Lakshmi', 'Subramani', 'Karthik', 'Padma', 'Ravi', 'Murugan', 'Anitha', 'Murali', 'Prabhakar', 'Kavya'], last: ['Reddy', 'Rao', 'Naidu', 'Gowda', 'Patil', 'Nair', 'Iyer', 'Krishnan', 'Shetty', 'Murthy'] },
];

// Existing 20 villages (keep IDs aligned with src/data/agriData.ts and server/seed.ts)
const VILLAGES = [
  { id: 'v-sanwer', village: 'Sanwer', taluka: 'Sanwer', district: 'Indore', state: 'Madhya Pradesh', pincode: '453551' },
  { id: 'v-depalpur', village: 'Depalpur', taluka: 'Depalpur', district: 'Indore', state: 'Madhya Pradesh', pincode: '453115' },
  { id: 'v-hatod', village: 'Hatod', taluka: 'Hatod', district: 'Indore', state: 'Madhya Pradesh', pincode: '453111' },
  { id: 'v-kampel', village: 'Kampel', taluka: 'Indore', district: 'Indore', state: 'Madhya Pradesh', pincode: '452020' },
  { id: 'v-rau', village: 'Rau', taluka: 'Indore', district: 'Indore', state: 'Madhya Pradesh', pincode: '453331' },
  { id: 'v-mhow', village: 'Mhow', taluka: 'Mhow', district: 'Indore', state: 'Madhya Pradesh', pincode: '453441' },
  { id: 'v-simrol', village: 'Simrol', taluka: 'Mhow', district: 'Indore', state: 'Madhya Pradesh', pincode: '452020' },
  { id: 'v-gautampura', village: 'Gautampura', taluka: 'Depalpur', district: 'Indore', state: 'Madhya Pradesh', pincode: '453220' },
  { id: 'v-betma', village: 'Betma', taluka: 'Depalpur', district: 'Indore', state: 'Madhya Pradesh', pincode: '453001' },
  { id: 'v-mangliya', village: 'Mangliya', taluka: 'Sanwer', district: 'Indore', state: 'Madhya Pradesh', pincode: '453771' },
  { id: 'v-barlai', village: 'Barlai', taluka: 'Sanwer', district: 'Indore', state: 'Madhya Pradesh', pincode: '453771' },
  { id: 'v-dakachiya', village: 'Dakachiya', taluka: 'Sanwer', district: 'Indore', state: 'Madhya Pradesh', pincode: '453771' },
  { id: 'v-shipra', village: 'Shipra', taluka: 'Sanwer', district: 'Indore', state: 'Madhya Pradesh', pincode: '453771' },
  { id: 'v-kshipra', village: 'Kshipra', taluka: 'Dewas', district: 'Dewas', state: 'Madhya Pradesh', pincode: '455001' },
  { id: 'v-palda', village: 'Palda', taluka: 'Indore', district: 'Indore', state: 'Madhya Pradesh', pincode: '452020' },
  { id: 'v-pithampur', village: 'Pithampur', taluka: 'Dhar', district: 'Dhar', state: 'Madhya Pradesh', pincode: '454775' },
  { id: 'v-badnawar', village: 'Badnawar', taluka: 'Badnawar', district: 'Dhar', state: 'Madhya Pradesh', pincode: '454660' },
  { id: 'v-tarana', village: 'Tarana', taluka: 'Tarana', district: 'Ujjain', state: 'Madhya Pradesh', pincode: '456665' },
  { id: 'v-nagda', village: 'Nagda', taluka: 'Nagda', district: 'Ujjain', state: 'Madhya Pradesh', pincode: '456335' },
  { id: 'v-ghatia', village: 'Ghatia', taluka: 'Ghatia', district: 'Ujjain', state: 'Madhya Pradesh', pincode: '456550' },
];

const GROUPS = ['grp-sanwer', 'grp-depalpur', 'grp-hatod', 'grp-ujjain', 'grp-dewas'];
const SOIL_TYPES = ['Black Cotton', 'Alluvial', 'Loamy', 'Clay', 'Red Soil'];
const IRRIGATION_SOURCES = ['Canal', 'Borewell', 'Drip', 'Sprinkler', 'Rainfed'];
const KCC_STATUSES = ['Active', 'Active', 'Pending', 'Expired', 'Not Applied'];
const PM_KISAN_STATUSES = ['Active', 'Active', 'Active', 'Pending Verification', 'Inactive'];
const UPI_HANDLES = ['okicici', 'ybl', 'oksbi', 'okhdfcbank', 'paytm', 'okaxis'];
const BANKS = [
  { name: 'State Bank of India', prefix: 'SBIN' },
  { name: 'Bank of Baroda', prefix: 'BARB' },
  { name: 'Punjab National Bank', prefix: 'PUNB' },
  { name: 'HDFC Bank', prefix: 'HDFC' },
  { name: 'ICICI Bank', prefix: 'ICIC' },
  { name: 'Axis Bank', prefix: 'UTIB' },
  { name: 'Central Bank of India', prefix: 'CBIN' },
  { name: 'MP Gramin Bank', prefix: 'BKID' },
];
const ROADS = [
  'Mandi Gate Road', 'Canal Road', 'Panchayat Bhawan Lane', 'Station Road',
  'AB Highway Bypass', 'Mandir Chowk', 'Chambal Colony', 'Krishi Upaj Lane',
  'Bada Mohalla', 'Talab Road', 'School Marg', 'Narmada Link Road',
];

function categoryFromAcres(acres) {
  if (acres < 2.5) return 'Marginal';
  if (acres < 5) return 'Small';
  if (acres < 10) return 'Semi-Medium';
  if (acres < 25) return 'Medium';
  return 'Large';
}

function makeFakeIfsc(prefix) {
  const digits = String(randInt(1000, 999999)).padStart(6, '0');
  return `${prefix}0${digits}`;
}

function makeDateOffset(daysAgo) {
  // Fixed anchor date so output is 100% deterministic across runs
  const base = new Date('2026-12-26T09:00:00.000Z');
  base.setUTCDate(base.getUTCDate() - daysAgo);
  return base.toISOString();
}

function slug(s) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '');
}

// Preserve the 10 existing farmers referenced by server/seed.ts so nothing breaks
const EXISTING_FARMERS = [
  { id: 'f-01', name: 'Rameshwar Patel', phone: '5550100001', upi: 'rameshwar.patel@okicici', village_id: 'v-sanwer', group_id: 'grp-sanwer', credit_limit: 40000, trust_score: 94, preferred_language: 'hi', status: 'vip', landAcres: 7.5, notes: 'Sarpanch — coordinates 20-family sowing group', daysAgo: 120 },
  { id: 'f-02', name: 'Harishankar Verma', phone: '5550100002', upi: 'harishankar.verma@ybl', village_id: 'v-sanwer', group_id: 'grp-sanwer', credit_limit: 20000, trust_score: 82, preferred_language: 'hi', status: 'active', landAcres: 7.5, notes: 'Black cotton soil near canal; gets soggy after rain', daysAgo: 110 },
  { id: 'f-03', name: 'Govind Singh Chouhan', phone: '5550100003', upi: 'govind.chouhan@oksbi', village_id: 'v-depalpur', group_id: 'grp-depalpur', credit_limit: 50000, trust_score: 91, preferred_language: 'hi', status: 'vip', landAcres: 10.0, notes: 'Pays immediately after mandi auction', daysAgo: 100 },
  { id: 'f-04', name: 'Mahesh Patidar', phone: '5550100004', upi: 'mahesh.patidar@okhdfcbank', village_id: 'v-hatod', group_id: 'grp-hatod', credit_limit: 25000, trust_score: 76, preferred_language: 'hi', status: 'active', landAcres: 5.0, notes: 'Sarpanch cousin — verify fair queue before priority override', daysAgo: 95 },
  { id: 'f-05', name: 'Kamlesh Sharma', phone: '5550100005', upi: 'kamlesh.sharma@paytm', village_id: 'v-kampel', credit_limit: 15000, trust_score: 64, preferred_language: 'hi', status: 'active', landAcres: 3.75, notes: 'Late payer last rabi season — keep under Rs 15k khata', daysAgo: 90 },
  { id: 'f-06', name: 'Devendra Parmar', phone: '5550100006', upi: 'devendra.parmar@okicici', village_id: 'v-rau', credit_limit: 30000, trust_score: 89, preferred_language: 'en', status: 'active', landAcres: 6.0, notes: 'Prefers WhatsApp invoice & UPI link', daysAgo: 80 },
  { id: 'f-07', name: 'Babulal Jat', phone: '5550100007', upi: 'babulal.jat@ybl', village_id: 'v-mhow', credit_limit: 18000, trust_score: 71, preferred_language: 'hi', status: 'active', landAcres: 4.5, notes: 'Water pump overdue follow-up pending', daysAgo: 75 },
  { id: 'f-08', name: 'Sunita Bai Malviya', phone: '5550100008', upi: 'sunita.malviya@oksbi', village_id: 'v-simrol', credit_limit: 22000, trust_score: 96, preferred_language: 'hi', status: 'vip', landAcres: 5.0, notes: 'Zero overdue history, early booker', daysAgo: 70 },
  { id: 'f-09', name: 'Omprakash Yadav', phone: '5550100009', upi: 'omprakash.yadav@okaxis', village_id: 'v-gautampura', credit_limit: 28000, trust_score: 80, preferred_language: 'hi', status: 'active', landAcres: 11.25, notes: 'Large wheat acreage, asks for harvester + reaper', daysAgo: 60 },
  { id: 'f-10', name: 'Santosh Tiwari', phone: '5550100010', upi: 'santosh.tiwari@okhdfcbank', village_id: 'v-hatod', group_id: 'grp-sanwer', credit_limit: 20000, trust_score: 85, preferred_language: 'hi', status: 'active', landAcres: 3.13, notes: 'Needs early morning slot due to narrow approach road', daysAgo: 55 },
];

const usedIds = new Set();
const usedPhones = new Set();
const usedUpis = new Set();

function buildFarmerRecord(base, idx) {
  const villageObj = VILLAGES.find((v) => v.id === base.village_id) || VILLAGES[0];
  const bank = pick(BANKS);
  const createdAt = makeDateOffset(base.daysAgo);
  const acctLast4 = String(randInt(1000, 9999));
  const aadhaarLast4 = String(randInt(1000, 9999));
  const landAcres = Number(base.landAcres.toFixed(2));

  usedIds.add(base.id);
  usedPhones.add(base.phone);
  usedUpis.add(base.upi);

  return {
    id: base.id,
    name: base.name,
    phone: base.phone,
    upi_id: base.upi,
    upiId: base.upi,
    village_id: villageObj.id,
    ...(base.group_id ? { group_id: base.group_id } : {}),
    credit_limit: base.credit_limit,
    trust_score: base.trust_score,
    preferred_language: base.preferred_language,
    status: base.status,
    village: villageObj.village,
    taluka: villageObj.taluka,
    district: villageObj.district,
    state: villageObj.state,
    pincode: villageObj.pincode,
    address: `${ROADS[idx % ROADS.length]}, ${villageObj.village}, ${villageObj.district}`,
    landAcres,
    soilType: pick(SOIL_TYPES),
    irrigationSource: pick(IRRIGATION_SOURCES),
    category: categoryFromAcres(landAcres),
    bankName: bank.name,
    ifsc: makeFakeIfsc(bank.prefix),
    maskedAccountNumber: `XXXXXX${acctLast4}`,
    aadhaarLast4,
    kccStatus: pick(KCC_STATUSES),
    pmKisanStatus: pick(PM_KISAN_STATUSES),
    joinedDate: createdAt.slice(0, 10),
    notes: base.notes,
    created_at: createdAt,
  };
}

const farmers = EXISTING_FARMERS.map((f, i) => buildFarmerRecord(f, i));

for (let i = EXISTING_FARMERS.length; i < TOTAL_FARMERS; i++) {
  const num = i + 1;
  const id = `f-${String(num).padStart(3, '0')}`;
  const region = REGIONAL_NAMES[i % REGIONAL_NAMES.length];
  const first = pick(region.first);
  const last = pick(region.last);
  const name = `${first} ${last}`;

  // Unique fake phone (Indian 10-digit format starting with 9)
  let phone = '';
  let phoneSeq = 100000 + num;
  do {
    phone = `9826${String(phoneSeq).slice(-6)}`;
    phoneSeq++;
  } while (usedPhones.has(phone));

  // Unique fake UPI ID
  const handle = pick(UPI_HANDLES);
  let upi = `${slug(first)}.${slug(last)}.${num}@${handle}`;
  let suffix = 1;
  while (usedUpis.has(upi)) {
    upi = `${slug(first)}.${slug(last)}.${num}${suffix}@${handle}`;
    suffix++;
  }

  const villageObj = pick(VILLAGES);
  const groupId = rng() < 0.38 ? pick(GROUPS) : undefined;
  const landAcres = Number((1.2 + rng() * 24).toFixed(2));
  const statusRoll = rng();
  const status = statusRoll < 0.12 ? 'vip' : statusRoll < 0.2 ? 'inactive' : 'active';
  const daysAgo = randInt(10, 720);

  farmers.push(
    buildFarmerRecord(
      {
        id,
        name,
        phone,
        upi,
        village_id: villageObj.id,
        group_id: groupId,
        credit_limit: randInt(3, 12) * 5000,
        trust_score: randInt(58, 99),
        preferred_language: rng() < 0.25 ? 'en' : 'hi',
        status,
        landAcres,
        notes: `${categoryFromAcres(landAcres)} landholding farmer in ${villageObj.district} belt.`,
        daysAgo,
      },
      i
    )
  );
}

// Sanity assertions
if (farmers.length !== TOTAL_FARMERS) {
  throw new Error(`Expected ${TOTAL_FARMERS} farmers, got ${farmers.length}`);
}
if (usedIds.size !== TOTAL_FARMERS || usedPhones.size !== TOTAL_FARMERS || usedUpis.size !== TOTAL_FARMERS) {
  throw new Error('Duplicate id, phone, or UPI ID detected in generated farmers!');
}

const argEntity = process.argv.find((a) => a.startsWith('--entity='))?.split('=')[1] || 'all';
const DATA_DIR = path.join(ROOT, 'src', 'data');

function writeTsFile(filename, typeImports, exportDecl, data) {
  const outPath = path.join(DATA_DIR, filename);
  const content = `// AUTO-GENERATED by scripts/generateData.mjs (seed: ${SEED}) — do not edit manually.
// Contains ${data.length} fake records for local development/demo only.
${typeImports}

${exportDecl} = ${JSON.stringify(data, null, 2)};
`;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(outPath, content, 'utf8');
  console.log(`Generated ${data.length} records -> ${path.relative(ROOT, outPath)}`);
}

if (argEntity === 'farmers' || argEntity === 'all') {
  const header = `// AUTO-GENERATED by scripts/generateData.mjs (seed: ${SEED}) — do not edit manually.
// Contains ${farmers.length} fake farmer records for local development/demo only.
import type { Farmer } from '../shared/types.ts';

export const FARMERS: Farmer[] = ${JSON.stringify(farmers, null, 2)};
`;
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, header, 'utf8');
  console.log(`Generated ${farmers.length} unique farmers -> ${path.relative(ROOT, OUT_FILE)}`);
}

// Helper for 12-18 month dates (deterministic from fixed anchor 2026-12-26)
const makeRecentIso = (daysAgo, hour = 9, minute = 0) => {
  const d = new Date('2026-12-26T00:00:00.000Z');
  d.setUTCDate(d.getUTCDate() - daysAgo);
  d.setUTCHours(hour, minute, 0, 0);
  return d.toISOString();
};
const makeRecentDate = (daysAgo) => makeRecentIso(daysAgo).slice(0, 10);

const CROPS = ['soybean', 'wheat', 'gram', 'maize', 'cotton', 'rice', 'sugarcane', 'onion', 'mustard'];
const SEASONS = ['Kharif', 'Rabi', 'Zaid'];
const SERVICES = ['rotavator', 'seed_drill', 'combine_harvester', 'straw_reaper'];
const RATES = { rotavator: 1000, seed_drill: 900, combine_harvester: 2000, straw_reaper: 800 };
const PLOT_NAMES = [
  'Narmada Canal Plot', 'Kali Mitti North', 'Borewell East Field', 'Mandi Road Chak',
  'Panchayat Well Plot', 'Highway Front Farm', 'Pipal Tree Block', 'Talab Kinare Khet',
  'Mandir Chowk Plot', 'Ring Road Patch', 'Ghatia Slope Field', 'Chambal Bank Plot',
];
const MACHINE_IDS = Array.from({ length: 215 }, (_, i) => `m-ext-${10 + i}`);
const OPERATOR_IDS = Array.from({ length: 215 }, (_, i) => `op-${String(11 + i).padStart(3, '0')}`);
const TOOL_IDS = Array.from({ length: 220 }, (_, i) => `t-ext-${7 + i}`);

// Deterministic independent PRNG per entity so running one entity never shifts another
function entityRng(offset) {
  return createRng(SEED + offset * 7919);
}

// 1. FIELDS (250 records, linked to farmers f-011..f-250 + extra plots for f-01..f-10)
function buildFields() {
  const er = entityRng(1);
  const ePick = (arr) => arr[Math.floor(er() * arr.length)];
  const eInt = (min, max) => min + Math.floor(er() * (max - min + 1));
  return farmers.map((farmer, idx) => {
    const isBigha = idx % 3 !== 0;
    const factor = farmer.district === 'Dewas' ? 0.6 : farmer.district === 'Dhar' ? 0.58 : 0.625;
    const origVal = isBigha ? eInt(3, 18) : Number((2 + er() * 14).toFixed(1));
    const area_acres = Number((isBigha ? origVal * factor : origVal).toFixed(2));
    return {
      id: `fld-g-${String(idx + 1).padStart(3, '0')}`,
      farmer_id: farmer.id,
      village_id: farmer.village_id,
      name: `${PLOT_NAMES[idx % PLOT_NAMES.length]} #${(idx % 6) + 1}`,
      area_acres,
      original_unit: isBigha ? 'bigha' : 'acre',
      original_value: origVal,
      district: farmer.district || 'Indore',
      bigha_factor_used: factor,
      usual_crop: ePick(CROPS),
      season: ePick(SEASONS),
      soil_type: farmer.soilType || ePick(SOIL_TYPES),
      irrigation_type: farmer.irrigationSource || ePick(IRRIGATION_SOURCES),
    };
  });
}

// 2. BOOKINGS / ORDERS (260 records, 12-18 months)
function buildBookings(fields) {
  const er = entityRng(2);
  const ePick = (arr) => arr[Math.floor(er() * arr.length)];
  const eInt = (min, max) => min + Math.floor(er() * (max - min + 1));
  const statuses = ['done', 'done', 'confirmed', 'in_progress', 'requested', 'cancelled'];
  return Array.from({ length: 260 }, (_, idx) => {
    const farmer = farmers[idx % farmers.length];
    const fld = fields[idx % fields.length];
    const service = ePick(SERVICES);
    const status = statuses[idx % statuses.length];
    const daysAgo = eInt(1, 520); // ~17 months
    const startHour = eInt(6, 13);
    const estimateUnits = service === 'rotavator'
      ? Number((2 + er() * 5).toFixed(1))
      : Number(Math.max(1.5, Math.min(20, fld.area_acres)).toFixed(2));
    return {
      id: `bk-g-${String(idx + 1).padStart(3, '0')}`,
      queue_number: (idx % 12) + 1,
      farmer_id: farmer.id,
      field_id: fld.id,
      village_id: farmer.village_id,
      service_type: service,
      crop: fld.usual_crop,
      requested_window: `${makeRecentDate(daysAgo)} ${idx % 2 === 0 ? 'Morning' : 'Afternoon'}`,
      estimate_units: estimateUnits,
      rate_applied: RATES[service],
      price_list_label: farmer.group_id ? 'Group discount rate' : 'Standard rate',
      ...(status !== 'requested' ? {
        machine_id: ePick(MACHINE_IDS),
        operator_id: ePick(OPERATOR_IDS),
        start_time: makeRecentIso(daysAgo, startHour, 0),
        end_time: makeRecentIso(daysAgo, startHour + 3, 30),
      } : {}),
      travel_buffer_min: eInt(15, 40),
      status,
      notes: `${fld.season || 'Kharif'} season ${fld.usual_crop} operation — ₹${RATES[service]}/${service === 'rotavator' ? 'hr' : 'ac'}`,
      created_at: makeRecentIso(daysAgo + 2, 8, 30),
      updated_at: makeRecentIso(daysAgo, 7, 15),
    };
  });
}

// 3. JOB CARDS (250 records, linked to bookings & farmers)
function buildJobCards(bookings) {
  const er = entityRng(3);
  const eInt = (min, max) => min + Math.floor(er() * (max - min + 1));
  return bookings.slice(0, 250).map((bk, idx) => {
    const startHr = 100 + idx * 6;
    const duration = Number((1.5 + (idx % 6) * 0.5).toFixed(1));
    const stuckMin = idx % 4 === 0 ? eInt(10, 35) : 0;
    const billable = bk.service_type === 'rotavator'
      ? Number(Math.max(1, duration - stuckMin / 60).toFixed(2))
      : bk.estimate_units;
    const computedAmount = Math.round(billable * bk.rate_applied);
    const daysAgo = eInt(1, 510);
    return {
      id: `jc-g-${String(idx + 1).padStart(3, '0')}`,
      idempotency_key: `gen-jc-${idx + 1}`,
      booking_id: bk.id,
      farmer_id: bk.farmer_id,
      machine_id: bk.machine_id || MACHINE_IDS[idx % MACHINE_IDS.length],
      operator_id: bk.operator_id || OPERATOR_IDS[idx % OPERATOR_IDS.length],
      service_type: bk.service_type,
      start_hour_meter: startHr,
      end_hour_meter: Number((startHr + duration).toFixed(1)),
      idle_stuck_minutes: stuckMin,
      claimed_acres: bk.estimate_units,
      recorded_acres: bk.estimate_units,
      gps_verified_acres: Number(Math.max(0.5, bk.estimate_units - 0.06).toFixed(2)),
      farmer_signoff_method: idx % 2 === 0 ? 'otp' : 'tap',
      farmer_signed_at: makeRecentIso(daysAgo, 14, 15),
      billable_units: billable,
      rate_applied: bk.rate_applied,
      computed_amount: computedAmount,
      status: idx < 235 ? 'locked' : 'in_progress',
      created_at: makeRecentIso(daysAgo, 14, 25),
    };
  });
}

// 4 & 5. INVOICES (250) + STANDALONE PAYMENTS (250+ with 12-digit UPI references)
function buildInvoicesAndPayments(jobCards) {
  const er = entityRng(4);
  const eInt = (min, max) => min + Math.floor(er() * (max - min + 1));
  const farmerById = new Map(farmers.map((f) => [f.id, f]));
  const invoices = [];
  const paymentsList = [];

  for (let idx = 0; idx < jobCards.length; idx++) {
    const jc = jobCards[idx];
    const farmer = farmerById.get(jc.farmer_id) || farmers[0];
    const daysAgo = eInt(1, 520);
    const invDate = makeRecentDate(daysAgo);
    const invId = `inv-g-${String(idx + 1).padStart(3, '0')}`;
    const invNo = `DAR-2026-G${String(idx + 1).padStart(4, '0')}`;

    const line1Amount = jc.computed_amount;
    const lines = [
      {
        id: `il-g-${idx + 1}-1`,
        job_card_id: jc.id,
        date: invDate,
        description: `${jc.service_type.replace('_', ' ')} — ${farmer.name} (GPS ${jc.gps_verified_acres} ac)`,
        service_type: jc.service_type,
        units: jc.billable_units,
        unit_label: jc.service_type === 'rotavator' ? 'hr' : 'acre',
        rate: jc.rate_applied,
        amount: line1Amount,
      },
    ];

    // Add second line item on ~30% of invoices to verify sum(lines) === total
    if (idx % 3 === 0) {
      const toolFee = 300 * eInt(1, 3);
      lines.push({
        id: `il-g-${idx + 1}-2`,
        date: invDate,
        description: 'Battery Sprayer rental fee (Zero GST)',
        service_type: 'tool_fee',
        units: toolFee / 300,
        unit_label: 'day',
        rate: 300,
        amount: toolFee,
      });
    }

    const subtotal = lines.reduce((s, l) => s + l.amount, 0);
    const total = subtotal; // Zero GST

    const statusRoll = idx % 5; // 0,1 = paid, 2,3 = partial, 4 = unpaid
    const payments = [];
    let paidAmount = 0;

    if (statusRoll <= 1) {
      paidAmount = total;
      const isUpi = idx % 3 !== 2;
      const upiRef12 = String(400000000000 + Math.floor(er() * 599999999999));
      const pRec = {
        id: `pay-g-${String(paymentsList.length + 1).padStart(3, '0')}`,
        date: makeRecentDate(Math.max(0, daysAgo - eInt(0, 5))),
        mode: isUpi ? 'upi' : 'cash',
        amount: total,
        reference: isUpi ? upiRef12 : `CASH-${1000 + idx}`,
        ...(isUpi ? { upi_id: farmer.upiId } : {}),
        recorded_by: 'Manager',
      };
      payments.push(pRec);
      paymentsList.push({
        ...pRec,
        invoiceId: invId,
        invoiceNumber: invNo,
        farmerId: farmer.id,
        upiReference12: upiRef12,
      });
    } else if (statusRoll <= 3) {
      const part1 = Math.round(total * (0.4 + (idx % 3) * 0.1));
      paidAmount = part1;
      const upiRef12 = String(400000000000 + Math.floor(er() * 599999999999));
      const pRec = {
        id: `pay-g-${String(paymentsList.length + 1).padStart(3, '0')}`,
        date: makeRecentDate(Math.max(0, daysAgo - eInt(0, 7))),
        mode: 'upi',
        amount: part1,
        reference: upiRef12,
        upi_id: farmer.upiId,
        recorded_by: 'Manager',
      };
      payments.push(pRec);
      paymentsList.push({
        ...pRec,
        invoiceId: invId,
        invoiceNumber: invNo,
        farmerId: farmer.id,
        upiReference12: upiRef12,
      });
    }

    const balance = total - paidAmount;
    const status = balance === 0 ? 'paid' : paidAmount > 0 ? 'partial' : 'unpaid';

    invoices.push({
      id: invId,
      invoice_number: invNo,
      farmer_id: farmer.id,
      lines,
      subtotal,
      gst_rate: 0,
      gst_amount: 0,
      total,
      paid_amount: paidAmount,
      balance,
      payments,
      ...(balance > 0 ? { promise_date: makeRecentDate(Math.max(0, daysAgo - eInt(10, 25))) } : {}),
      status,
      created_at: makeRecentIso(daysAgo, 15, 0),
    });
  }

  return { invoices, paymentsList };
}

// 6. LEDGER ENTRIES (derived strictly from invoices & payments)
function buildLedgerEntries(invoices) {
  const entries = [];
  let seq = 1;
  for (const inv of invoices) {
    entries.push({
      id: `le-g-${String(seq++).padStart(4, '0')}`,
      farmer_id: inv.farmer_id,
      date: inv.created_at.slice(0, 10),
      type: 'debit',
      amount: inv.total,
      category: 'invoice',
      description: `Invoice ${inv.invoice_number} (No GST)`,
      invoice_id: inv.id,
      ...(inv.promise_date ? { promise_date: inv.promise_date } : {}),
    });
    for (const p of inv.payments) {
      entries.push({
        id: `le-g-${String(seq++).padStart(4, '0')}`,
        farmer_id: inv.farmer_id,
        date: p.date,
        type: 'credit',
        amount: p.amount,
        category: 'payment',
        description: p.mode === 'upi' ? `UPI payment Ref ${p.reference}` : `Cash receipt ${p.reference}`,
        invoice_id: inv.id,
        mode: p.mode === 'cash' ? 'cash' : 'upi',
      });
    }
  }
  return entries;
}

// 7. ENQUIRIES (250 records)
function buildEnquiries() {
  const er = entityRng(7);
  const ePick = (arr) => arr[Math.floor(er() * arr.length)];
  const eInt = (min, max) => min + Math.floor(er() * (max - min + 1));
  const channels = ['whatsapp_voice', 'whatsapp_text', 'call', 'missed_call'];
  const statuses = ['new', 'draft_ready', 'converted', 'lost'];
  return Array.from({ length: 250 }, (_, idx) => {
    const farmer = farmers[idx % farmers.length];
    const service = ePick(SERVICES);
    const crop = ePick(CROPS);
    const daysAgo = eInt(0, 500);
    return {
      id: `enq-g-${String(idx + 1).padStart(3, '0')}`,
      channel: ePick(channels),
      phone: farmer.phone,
      farmer_id: farmer.id,
      farmer_name: farmer.name,
      raw_text: `${farmer.village} se ${farmer.name} — ${eInt(3, 18)} bigha ${crop} (${ePick(SEASONS)}) ke liye ${service.replace('_', ' ')} chahiye.`,
      extracted: {
        village_name: farmer.village,
        service_type: service,
        crop,
        area_value: eInt(3, 18),
        area_unit: 'bigha',
        preferred_date: makeRecentDate(Math.max(0, daysAgo - 2)),
      },
      status: statuses[idx % statuses.length],
      created_at: makeRecentIso(daysAgo, eInt(6, 18), eInt(0, 59)),
    };
  });
}

// 8. TOOL CHECKOUTS (250 records)
function buildToolCheckouts() {
  const er = entityRng(8);
  const eInt = (min, max) => min + Math.floor(er() * (max - min + 1));
  return Array.from({ length: 250 }, (_, idx) => {
    const farmer = farmers[idx % farmers.length];
    const outDaysAgo = eInt(2, 500);
    const dueDaysAgo = Math.max(0, outDaysAgo - 2);
    const returned = idx % 3 !== 0;
    const lateDays = idx % 6 === 0 ? eInt(1, 5) : 0;
    const lateFee = lateDays * 300;
    return {
      id: `tc-g-${String(idx + 1).padStart(3, '0')}`,
      tool_id: TOOL_IDS[idx % TOOL_IDS.length],
      farmer_id: farmer.id,
      out_date: makeRecentDate(outDaysAgo),
      due_date: makeRecentDate(dueDaysAgo),
      ...(returned ? { return_date: makeRecentDate(Math.max(0, dueDaysAgo - lateDays)) } : {}),
      condition_out: 'Checked & tested before issue',
      ...(returned ? { condition_in: 'Returned clean and working' } : {}),
      deposit_collected: 1000,
      late_days: lateDays,
      late_fee: lateFee,
      damage_deduction: 0,
      refund_amount: Math.max(0, 1000 - lateFee),
      excess_due_to_khata: Math.max(0, lateFee - 1000),
      status: returned ? 'returned' : 'out',
    };
  });
}

// 9. SPARE PARTS / INVENTORY (220 records)
function buildSpareParts() {
  const er = entityRng(9);
  const ePick = (arr) => arr[Math.floor(er() * arr.length)];
  const eInt = (min, max) => min + Math.floor(er() * (max - min + 1));
  const names = [
    'Dry Air Filter Element', 'Harvester Elevator Chain', 'Rotavator Blades Set',
    'Hydraulic Pump Seal Kit', 'Heavy Duty Ball Bearing', 'Seed Drill Tyne Tip',
    'Straw Reaper V-Belt', 'Engine Oil 15W-40 Drum', 'Dual Diesel Filter',
    'Cutter Bar Finger Guard', 'PTO Drive Shaft Joint', 'Seed Metering Roller',
    'Tractor Battery 12V', 'Combine Clutch Plate', 'Multi-Purpose EP2 Grease',
  ];
  const mTypes = ['tractor', 'seed_drill', 'combine_harvester', 'straw_reaper'];
  const suppliers = ['Indore Krishi Spares', 'Malwa Agri Hardware', 'Dewas Agro Parts', 'Ujjain Farm Supply'];
  const tags = ['kharif_soybean', 'rabi_wheat', 'all_year'];
  return Array.from({ length: 220 }, (_, idx) => {
    const mType = ePick(mTypes);
    return {
      id: `sp-g-${String(idx + 1).padStart(3, '0')}`,
      sku: `SKU-${mType.slice(0, 2).toUpperCase()}-${String(idx + 1).padStart(3, '0')}`,
      name: `${names[idx % names.length]} #${idx + 1}`,
      machine_type: mType,
      stock_qty: idx % 7 === 0 ? 1 : eInt(3, 28),
      min_qty: eInt(3, 10),
      unit_cost: eInt(2, 65) * 100,
      supplier: ePick(suppliers),
      season_tag: ePick(tags),
    };
  });
}

// 10. LOAN EMIS (220 records)
function buildLoanEmis() {
  const er = entityRng(10);
  const ePick = (arr) => arr[Math.floor(er() * arr.length)];
  const eInt = (min, max) => min + Math.floor(er() * (max - min + 1));
  const lenders = ['HDFC Agri Finance', 'SBI Tractor Loan', 'ICICI Farm Equipment', 'Mahindra Finance', 'Axis Agri Lending'];
  return Array.from({ length: 220 }, (_, idx) => {
    const daysAgo = eInt(0, 500);
    const paid = idx % 3 !== 0;
    return {
      id: `emi-g-${String(idx + 1).padStart(3, '0')}`,
      machine_id: MACHINE_IDS[idx % MACHINE_IDS.length],
      lender: ePick(lenders),
      amount: eInt(12, 52) * 1000,
      due_date: makeRecentDate(daysAgo),
      paid,
      ...(paid ? { paid_date: makeRecentDate(Math.max(0, daysAgo - 1)) } : {}),
    };
  });
}

const need = (name) => argEntity === 'all' || argEntity === name;

const fieldsData = need('fields') || need('bookings') || need('jobCards') || need('invoices') || need('payments') || need('ledgerEntries') ? buildFields() : [];
const bookingsData = need('bookings') || need('jobCards') || need('invoices') || need('payments') || need('ledgerEntries') ? buildBookings(fieldsData) : [];
const jobCardsData = need('jobCards') || need('invoices') || need('payments') || need('ledgerEntries') ? buildJobCards(bookingsData) : [];
const { invoices: invoicesData, paymentsList } = need('invoices') || need('payments') || need('ledgerEntries') ? buildInvoicesAndPayments(jobCardsData) : { invoices: [], paymentsList: [] };

if (need('fields')) writeTsFile('fields.ts', "import type { Field } from '../shared/types.ts';", 'export const FIELDS: Field[]', fieldsData);
if (need('bookings')) writeTsFile('bookings.ts', "import type { Booking } from '../shared/types.ts';", 'export const BOOKINGS: Booking[]', bookingsData);
if (need('jobCards')) writeTsFile('jobCards.ts', "import type { JobCard } from '../shared/types.ts';", 'export const JOB_CARDS: JobCard[]', jobCardsData);
if (need('invoices')) writeTsFile('invoices.ts', "import type { Invoice } from '../shared/types.ts';", 'export const INVOICES: Invoice[]', invoicesData);
if (need('payments')) writeTsFile('payments.ts', "import type { PaymentRecord } from '../shared/types.ts';\nexport interface LinkedPaymentRecord extends PaymentRecord { invoiceId: string; invoiceNumber: string; farmerId: string; upiReference12: string; }", 'export const PAYMENTS: LinkedPaymentRecord[]', paymentsList);
if (need('ledgerEntries')) writeTsFile('ledgerEntries.ts', "import type { LedgerEntry } from '../shared/types.ts';", 'export const LEDGER_ENTRIES: LedgerEntry[]', buildLedgerEntries(invoicesData));
if (need('enquiries')) writeTsFile('enquiries.ts', "import type { EnquiryRequest } from '../shared/types.ts';", 'export const ENQUIRIES: EnquiryRequest[]', buildEnquiries());
if (need('toolCheckouts')) writeTsFile('toolCheckouts.ts', "import type { ToolCheckout } from '../shared/types.ts';", 'export const TOOL_CHECKOUTS: ToolCheckout[]', buildToolCheckouts());
if (need('spareParts')) writeTsFile('spareParts.ts', "import type { SparePart } from '../shared/types.ts';", 'export const SPARE_PARTS: SparePart[]', buildSpareParts());
if (need('loanEmis')) writeTsFile('loanEmis.ts', "import type { LoanEMI } from '../shared/types.ts';", 'export const LOAN_EMIS: LoanEMI[]', buildLoanEmis());

