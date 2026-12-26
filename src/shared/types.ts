export type Language = 'en' | 'hi';

export type UserRole =
  | 'owner'
  | 'manager'
  | 'operator'
  | 'mechanic'
  | 'storekeeper'
  | 'farmer';

export type ServiceType =
  | 'rotavator'
  | 'seed_drill'
  | 'combine_harvester'
  | 'straw_reaper';

export type CropType = 'soybean' | 'wheat' | 'gram' | 'maize' | 'other';

export type MachineType = 'tractor' | 'seed_drill' | 'combine_harvester' | 'straw_reaper';

export type MachineStatus = 'available' | 'in_use' | 'maintenance' | 'breakdown';

export type BookingStatus = 'requested' | 'confirmed' | 'in_progress' | 'done' | 'cancelled';

export type EnquiryChannel = 'call' | 'missed_call' | 'whatsapp_text' | 'whatsapp_voice';

export interface BighaFactor {
  id: string;
  district: string;
  acres_per_bigha: number;
  note: string;
}

export interface Village {
  id: string;
  name: string;
  name_hi: string;
  taluka: string;
  district: string;
  lat: number;
  lng: number;
  /** Map of destination villageId -> travel time in minutes */
  travel_minutes: Record<string, number>;
}

export interface FarmerGroup {
  id: string;
  name: string;
  leader_name: string;
  leader_phone: string;
  village_id: string;
  discount_pct: number;
  rates: Partial<Record<ServiceType, number>>;
}

export interface Farmer {
  id: string;
  name: string;
  phone: string;
  alt_phone?: string;
  village_id: string;
  group_id?: string;
  credit_limit: number;
  trust_score: number; // 1–100 derived from payment timeliness
  preferred_language: Language;
  notes?: string;
  created_at: string;
}

export interface GpsPoint {
  lat: number;
  lng: number;
}

export interface Field {
  id: string;
  farmer_id: string;
  village_id: string;
  name: string;
  area_acres: number; // Canonical single source of truth
  original_unit: 'acre' | 'bigha';
  original_value: number;
  district: string;
  bigha_factor_used: number;
  usual_crop: CropType;
  polygon?: GpsPoint[];
}

export interface Machine {
  id: string;
  code: string;
  name: string;
  type: MachineType;
  brand: string;
  registration: string;
  status: MachineStatus;
  hour_meter: number;
  last_service_hours: number;
  service_interval_hours: number;
  diesel_norm_per_unit: number; // L/hr for tractor, L/acre for harvester/seed drill
  purchase_cost: number;
  monthly_emi: number;
  subsidy_pct: number;
  telematics_id?: string;
  attached_implement_id?: string;
  notes?: string;
}

export interface Operator {
  id: string;
  name: string;
  phone: string;
  pin?: string;
  hourly_rate: number;
  on_leave: boolean;
  leave_reason?: string;
  skills: ServiceType[];
}

export interface EnquiryRequest {
  id: string;
  channel: EnquiryChannel;
  phone: string;
  farmer_id?: string;
  farmer_name?: string;
  raw_text: string;
  audio_filename?: string;
  transcript?: string;
  extracted?: {
    village_name?: string;
    service_type?: ServiceType;
    crop?: CropType;
    area_value?: number;
    area_unit?: 'acre' | 'bigha';
    preferred_date?: string;
    families_count?: number;
  };
  status: 'new' | 'draft_ready' | 'converted' | 'lost';
  created_at: string;
}

export interface Booking {
  id: string;
  queue_number: number;
  farmer_id: string;
  field_id: string;
  village_id: string;
  service_type: ServiceType;
  crop: CropType;
  requested_window: string;
  estimate_units: number; // hours for rotavator, acres for others
  rate_applied: number;
  price_list_label: string;
  machine_id?: string;
  operator_id?: string;
  start_time?: string; // ISO datetime string
  end_time?: string;   // ISO datetime string
  travel_buffer_min: number;
  status: BookingStatus;
  priority_override?: {
    reason: string;
    approver: string;
    timestamp: string;
  };
  enquiry_id?: string;
  parent_harvest_booking_id?: string;
  group_batch_id?: string;
  notes?: string;
  created_at: string;
  updated_at: string;
}

export interface JobCard {
  id: string;
  idempotency_key: string;
  booking_id: string;
  farmer_id: string;
  machine_id: string;
  operator_id: string;
  service_type: ServiceType;
  start_hour_meter: number;
  end_hour_meter: number;
  idle_stuck_minutes: number;
  claimed_acres: number;
  recorded_acres: number;
  gps_polygon?: GpsPoint[];
  gps_verified_acres?: number;
  photo_data_url?: string;
  photo_timestamp?: string;
  photo_gps?: GpsPoint;
  farmer_signoff_method?: 'tap' | 'otp';
  farmer_signoff_otp?: string;
  farmer_signed_at?: string;
  billable_units: number;
  rate_applied: number;
  computed_amount: number; // Zero GST
  synced_from_offline?: boolean;
  status: 'in_progress' | 'locked';
  created_at: string;
}

export interface DieselLog {
  id: string;
  idempotency_key?: string;
  machine_id: string;
  job_card_id?: string;
  litres: number;
  price_per_litre: number;
  amount: number;
  filled_by: string;
  timestamp: string;
  notes?: string;
  norm_expected_litres?: number;
  anomaly: boolean;
  anomaly_pct?: number;
}

export interface ToolItem {
  id: string;
  code: string;
  name: string;
  type: 'battery_sprayer' | 'water_pump';
  condition: 'good' | 'fair' | 'damaged';
  status: 'in_store' | 'out' | 'repair';
  daily_rate: number;
  deposit_amount: number;
}

export interface ToolCheckout {
  id: string;
  tool_id: string;
  farmer_id: string;
  out_date: string;
  due_date: string;
  return_date?: string;
  condition_out: string;
  condition_in?: string;
  photo_out_url?: string;
  photo_in_url?: string;
  deposit_collected: number;
  late_days: number;
  late_fee: number;
  damage_deduction: number;
  refund_amount: number;
  excess_due_to_khata: number;
  status: 'out' | 'returned';
}

export interface ToolWaitlistEntry {
  id: string;
  farmer_id: string;
  tool_type: 'battery_sprayer' | 'water_pump';
  requested_at: string;
  qty: number;
  note?: string;
  status: 'waiting' | 'fulfilled' | 'cancelled';
}

export interface SparePart {
  id: string;
  sku: string;
  name: string;
  machine_type: MachineType;
  stock_qty: number;
  min_qty: number;
  unit_cost: number;
  supplier: string;
  season_tag: 'kharif_soybean' | 'rabi_wheat' | 'all_year';
}

export interface ServiceLog {
  id: string;
  machine_id: string;
  done_at_hours: number;
  service_date: string;
  mechanic_name: string;
  cost: number;
  parts_used: string;
  notes?: string;
}

export interface BreakdownTicket {
  id: string;
  machine_id: string;
  booking_id?: string;
  reported_by: string;
  description: string;
  status: 'open' | 'in_repair' | 'resolved';
  mechanic_assigned: string;
  downtime_hours: number;
  repair_cost: number;
  requeued_booking_ids: string[];
  created_at: string;
  resolved_at?: string;
}

export interface InvoiceLine {
  id: string;
  job_card_id?: string;
  date: string;
  description: string;
  service_type: ServiceType | 'tool_fee';
  units: number;
  unit_label: 'hr' | 'acre' | 'day';
  rate: number;
  amount: number;
}

export interface PaymentRecord {
  id: string;
  date: string;
  mode: 'cash' | 'upi' | 'credit_khata';
  amount: number;
  reference?: string;
  recorded_by: string;
}

export interface Invoice {
  id: string;
  invoice_number: string;
  farmer_id: string;
  lines: InvoiceLine[];
  subtotal: number;
  gst_rate: 0;
  gst_amount: 0;
  total: number;
  paid_amount: number;
  balance: number;
  payments: PaymentRecord[];
  promise_date?: string;
  status: 'unpaid' | 'partial' | 'paid';
  created_at: string;
}

export interface LedgerEntry {
  id: string;
  farmer_id: string;
  date: string;
  type: 'debit' | 'credit';
  amount: number;
  category: 'invoice' | 'payment' | 'tool_excess' | 'opening_balance' | 'adjustment';
  description: string;
  invoice_id?: string;
  promise_date?: string;
  mode?: 'cash' | 'upi';
}

export interface SubsidyClaim {
  id: string;
  machine_id: string;
  scheme_name: string;
  subsidy_pct: number;
  claim_amount: number;
  received_amount: number;
  stage: 'documents_pending' | 'submitted' | 'field_inspection' | 'approved' | 'disbursed';
  docs_checklist: { label: string; done: boolean }[];
  reference_no: string;
  updated_at: string;
}

export interface LoanEMI {
  id: string;
  machine_id: string;
  lender: string;
  amount: number;
  due_date: string;
  paid: boolean;
  paid_date?: string;
}

export interface OperatorPay {
  id: string;
  operator_id: string;
  period_label: string;
  job_hours: number;
  hourly_rate: number;
  computed_pay: number;
  paid: boolean;
  paid_date?: string;
}

export interface MessageLog {
  id: string;
  recipient_phone: string;
  recipient_name: string;
  channel: 'whatsapp' | 'sms';
  language: Language;
  template: string;
  body: string;
  status: 'queued' | 'delivered' | 'fallback_sms' | 'console_dev';
  related_entity?: string;
  created_at: string;
}

export interface AuditLog {
  id: string;
  actor: string;
  role: string;
  action: string;
  entity_type: string;
  entity_id: string;
  details: string;
  timestamp: string;
}

export interface AppSettings {
  business_name: string;
  location: string;
  upi_id: string;
  rates: Record<ServiceType, number>;
  tool_daily_rate: number;
  tool_deposit_amount: number;
  tool_late_fee_per_day: number;
  diesel_price_per_litre: number;
  diesel_anomaly_threshold_pct: number;
  service_warning_pct: number;
  block_overdue_machine_booking: boolean;
  working_hours_start: number; // e.g., 6
  working_hours_end: number;   // e.g., 20
  rain_alert_mm_threshold: number;
  current_rainfall_mm: number;
}

export interface DatabaseState {
  settings: AppSettings;
  bigha_factors: BighaFactor[];
  villages: Village[];
  farmer_groups: FarmerGroup[];
  farmers: Farmer[];
  fields: Field[];
  machines: Machine[];
  operators: Operator[];
  enquiries: EnquiryRequest[];
  bookings: Booking[];
  job_cards: JobCard[];
  diesel_logs: DieselLog[];
  tools: ToolItem[];
  tool_checkouts: ToolCheckout[];
  tool_waitlist: ToolWaitlistEntry[];
  spare_parts: SparePart[];
  service_logs: ServiceLog[];
  breakdowns: BreakdownTicket[];
  invoices: Invoice[];
  ledger_entries: LedgerEntry[];
  subsidy_claims: SubsidyClaim[];
  loan_emis: LoanEMI[];
  operator_pays: OperatorPay[];
  messages: MessageLog[];
  audit_logs: AuditLog[];
  whatsapp_live?: boolean;
}
