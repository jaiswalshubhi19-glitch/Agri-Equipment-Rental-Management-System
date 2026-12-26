import dotenv from 'dotenv';
dotenv.config({ path: '.env.local', quiet: true });
dotenv.config({ quiet: true });
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import crypto from 'node:crypto';
import { appendAudit, loadDb, logMessage, makeId, replaceDb, resetDb, saveDb } from './server/db.ts';
import {
  changeOwnerPassword,
  claimInitialOwnerPassword,
  clearRolePassword,
  csvSafeCell,
  getAuthStatusSummary,
  getEffectiveWhatsAppToken,
  getOrCreateSessionSecret,
  getTokenVersion,
  isSafeImageDataUrl,
  normalizePhoneDigits,
  resetOwnerPasswordToDemo,
  revokeAllTokens,
  setGeminiApiKey,
  setRolePassword,
  setWhatsAppToken,
  stripUnsafeKeys,
  verifyRolePassword,
  type NonOwnerRole,
} from './server/auth.ts';
import {
  extractVoiceWithGemini,
  generateMorningBriefWithGemini,
  parseTranscriptLocally,
  transcribeAndExtractAudioWithGemini,
} from './server/ai.ts';
import {
  computeJobBill,
  computeToolSettlement,
  convertToAcres,
  evaluateServiceDue,
  intervalsOverlap,
  resolveServiceRate,
  round2,
  SERVICE_META,
  suggestNextFreeSlot,
} from './src/shared/business.ts';
import type {
  Booking,
  BookingStatus,
  CropType,
  DatabaseState,
  EnquiryChannel,
  Farmer,
  Field,
  Invoice,
  JobCard,
  ServiceType,
  SubsidyClaim,
  UserRole,
} from './src/shared/types.ts';

type SessionRole = UserRole;
const VALID_ROLES = new Set<UserRole>(['owner', 'manager', 'operator', 'mechanic', 'storekeeper', 'farmer']);
const NON_OWNER_ROLES = new Set<NonOwnerRole>(['manager', 'operator', 'mechanic', 'storekeeper', 'farmer']);
const VALID_BOOKING_STATUSES = new Set<BookingStatus>(['requested', 'confirmed', 'in_progress', 'done', 'cancelled']);
const VALID_CROPS = new Set<CropType>(['soybean', 'wheat', 'gram', 'maize', 'other']);
const VALID_ENQUIRY_CHANNELS = new Set<EnquiryChannel>(['call', 'missed_call', 'whatsapp_text', 'whatsapp_voice']);
const VALID_PAYMENT_MODES = new Set<'cash' | 'upi' | 'credit_khata'>(['cash', 'upi', 'credit_khata']);
const VALID_SUBSIDY_STAGES = new Set<SubsidyClaim['stage']>([
  'documents_pending',
  'submitted',
  'field_inspection',
  'approved',
  'disbursed',
]);

const MAX_TRANSCRIPT_LEN = 5000;
const MAX_CSV_BYTES = 200 * 1024;
const MAX_CSV_ROWS = 500;
const MAX_BULK_FAMILIES = 50;

let cachedSessionSecret: string | null = null;
function getSessionSecret(): string {
  if (process.env.SESSION_SECRET?.trim()) {
    return process.env.SESSION_SECRET.trim();
  }
  if (!cachedSessionSecret) {
    cachedSessionSecret = getOrCreateSessionSecret();
  }
  return cachedSessionSecret;
}
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

interface TokenPayload {
  role: SessionRole;
  displayName: string;
  tv: number;
  farmerId?: string;
  exp: number;
}

declare global {
  namespace Express {
    interface Request {
      sessionUser?: TokenPayload;
    }
  }
}

function signSessionToken(
  role: SessionRole,
  displayName: string,
  options?: { tokenVersion?: number; farmerId?: string }
): string {
  const payload: TokenPayload = {
    role,
    displayName: displayName.slice(0, 60),
    tv: options?.tokenVersion ?? getTokenVersion(),
    farmerId: options?.farmerId,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifySessionToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = crypto.createHmac('sha256', getSessionSecret()).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) return null;
    if (!VALID_ROLES.has(parsed.role)) return null;
    if (typeof parsed.tv !== 'number' || parsed.tv !== getTokenVersion()) return null;
    return parsed;
  } catch {
    return null;
  }
}

function requireRole(...allowedRoles: SessionRole[]): express.RequestHandler {
  return (req, res, next) => {
    const header = req.headers.authorization || '';
    const match = header.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      return res.status(401).json({ error: 'Authentication required. Please sign in again.' });
    }
    const payload = verifySessionToken(match[1].trim());
    if (!payload) {
      return res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    }
    if (!allowedRoles.includes(payload.role)) {
      return res.status(403).json({
        error: `Access denied for role "${payload.role}".`,
      });
    }
    req.sessionUser = payload;
    next();
  };
}

function toLocalDateKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function toYearMonthKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 7);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

// Ephemeral in-memory OTP store (booking_id -> { code, expiresAt, attempts, lastSentAt })
interface OtpRecord {
  code: string;
  expiresAt: number;
  attempts: number;
  lastSentAt: number;
}
const otpStore = new Map<string, OtpRecord>();
const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 30 * 1000;
const OTP_MAX_ATTEMPTS = 5;

// Strict failed-login rate limiter (10 failed attempts / 15 min / IP)
const authFailures = new Map<string, number[]>();
const AUTH_WINDOW_MS = 15 * 60 * 1000;
const AUTH_MAX_FAILURES = 10;

function getClientIp(req: express.Request): string {
  return req.ip || req.socket.remoteAddress || 'local';
}

function isAuthRateLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (authFailures.get(ip) || []).filter((t) => now - t < AUTH_WINDOW_MS);
  if (recent.length === 0) {
    authFailures.delete(ip);
    return false;
  }
  authFailures.set(ip, recent);
  return recent.length >= AUTH_MAX_FAILURES;
}

function recordAuthFailure(ip: string): void {
  const now = Date.now();
  const recent = (authFailures.get(ip) || []).filter((t) => now - t < AUTH_WINDOW_MS);
  recent.push(now);
  authFailures.set(ip, recent);
}

function clearAuthFailures(ip: string): void {
  authFailures.delete(ip);
}

function safeEqualText(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

function sanitizeJobCardForClient(jc: JobCard): JobCard {
  const copy = { ...jc };
  delete copy.farmer_signoff_otp;
  return copy;
}

function scopeStateForSession(db: DatabaseState, user: TokenPayload): DatabaseState {
  const operatorsSafe = db.operators.map(({ pin: _pin, ...rest }) => rest);
  const jobCardsSafe = db.job_cards.map(sanitizeJobCardForClient);
  const whatsappLive = Boolean(getEffectiveWhatsAppToken());

  if (user.role === 'owner' || user.role === 'manager') {
    return {
      ...db,
      operators: operatorsSafe,
      job_cards: jobCardsSafe,
      whatsapp_live: whatsappLive,
    };
  }

  if (user.role === 'farmer') {
    const fId = user.farmerId || '';
    const myFarmers = db.farmers.filter((f) => f.id === fId).map((f) => ({
      ...f,
      notes: undefined,
    }));
    const villageIds = new Set(myFarmers.map((f) => f.village_id));
    return {
      settings: db.settings,
      bigha_factors: [],
      villages: db.villages.filter((v) => villageIds.has(v.id)),
      farmer_groups: [],
      farmers: myFarmers,
      fields: db.fields.filter((fl) => fl.farmer_id === fId),
      machines: [],
      operators: [],
      enquiries: [],
      bookings: db.bookings.filter((b) => b.farmer_id === fId),
      job_cards: jobCardsSafe.filter((j) => j.farmer_id === fId),
      diesel_logs: [],
      tools: [],
      tool_checkouts: [],
      tool_waitlist: [],
      spare_parts: [],
      service_logs: [],
      breakdowns: [],
      invoices: db.invoices.filter((i) => i.farmer_id === fId),
      ledger_entries: db.ledger_entries.filter((l) => l.farmer_id === fId),
      subsidy_claims: [],
      loan_emis: [],
      operator_pays: [],
      messages: [],
      audit_logs: [],
      whatsapp_live: whatsappLive,
    };
  }

  if (user.role === 'operator') {
    return {
      ...db,
      operators: operatorsSafe,
      farmers: db.farmers.map((f) => ({ ...f, notes: undefined })),
      enquiries: [],
      job_cards: jobCardsSafe,
      tools: [],
      tool_checkouts: [],
      tool_waitlist: [],
      spare_parts: [],
      service_logs: [],
      invoices: [],
      ledger_entries: [],
      subsidy_claims: [],
      loan_emis: [],
      operator_pays: [],
      messages: [],
      audit_logs: [],
      whatsapp_live: whatsappLive,
    };
  }

  if (user.role === 'mechanic') {
    return {
      ...db,
      operators: operatorsSafe.map((o) => ({ ...o, phone: '' })),
      farmers: [],
      fields: [],
      farmer_groups: [],
      enquiries: [],
      bookings: db.bookings.map((b) => ({ ...b, notes: undefined })),
      job_cards: [],
      tools: [],
      tool_checkouts: [],
      tool_waitlist: [],
      invoices: [],
      ledger_entries: [],
      subsidy_claims: [],
      loan_emis: [],
      operator_pays: [],
      messages: [],
      audit_logs: [],
      whatsapp_live: whatsappLive,
    };
  }

  // storekeeper
  return {
    ...db,
    operators: [],
    farmers: db.farmers.map((f) => ({
      ...f,
      phone: f.phone.slice(-4).padStart(f.phone.length, '•'),
      alt_phone: undefined,
      notes: undefined,
    })),
    fields: [],
    farmer_groups: [],
    enquiries: [],
    bookings: [],
    job_cards: [],
    diesel_logs: [],
    spare_parts: [],
    service_logs: [],
    breakdowns: [],
    invoices: [],
    ledger_entries: [],
    subsidy_claims: [],
    loan_emis: [],
    operator_pays: [],
    messages: [],
    audit_logs: [],
    whatsapp_live: whatsappLive,
  };
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Security headers (compatible with Vite dev, inline Tailwind, Google Fonts, & media capture)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (req.secure || req.hostname === 'localhost' || req.hostname === '127.0.0.1') {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  }
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' data: https://fonts.gstatic.com",
      "img-src 'self' data: blob:",
      "media-src 'self' data: blob:",
      "connect-src 'self' ws: wss:",
      "object-src 'none'",
      "base-uri 'self'",
    ].join('; ')
  );
  next();
});

// Lightweight in-memory rate limiter for /api/* (180 req/min per IP)
const apiHits = new Map<string, number[]>();
const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [k, hits] of apiHits.entries()) {
    const kept = hits.filter((t) => now - t < 60_000);
    if (kept.length === 0) apiHits.delete(k);
    else apiHits.set(k, kept);
  }
  for (const [k, hits] of authFailures.entries()) {
    const kept = hits.filter((t) => now - t < AUTH_WINDOW_MS);
    if (kept.length === 0) authFailures.delete(k);
    else authFailures.set(k, kept);
  }
  for (const [k, rec] of otpStore.entries()) {
    if (rec.expiresAt < now && now - rec.lastSentAt >= OTP_RESEND_COOLDOWN_MS) {
      otpStore.delete(k);
    }
  }
}, 5 * 60 * 1000);
cleanupTimer.unref?.();

app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  const ip = getClientIp(req);
  const now = Date.now();
  const windowMs = 60_000;
  const recent = (apiHits.get(ip) || []).filter((t) => now - t < windowMs);
  if (recent.length >= 180) {
    return res.status(429).json({ error: 'Too many requests. Please slow down and try again.' });
  }
  recent.push(now);
  apiHits.set(ip, recent);

  const started = Date.now();
  res.on('finish', () => {
    const ms = Date.now() - started;
    if (ms > 500) {
      console.warn(JSON.stringify({ level: 'warn', type: 'slow_api', method: req.method, path: req.originalUrl, status: res.statusCode, ms }));
    }
  });
  next();
});

app.use(express.json({ limit: '10mb' }));

const PORT = Number(process.env.PORT) || 3000;

function nextQueueNumber(db: DatabaseState, serviceType: ServiceType): number {
  const existing = db.bookings.filter(
    (b) => b.service_type === serviceType && b.status !== 'cancelled' && b.status !== 'done'
  );
  return existing.reduce((max, b) => Math.max(max, b.queue_number || 0), 0) + 1;
}

function getTravelBuffer(db: DatabaseState, fromVillageId?: string, toVillageId?: string): number {
  if (!fromVillageId || !toVillageId) return 20;
  const from = db.villages.find((v) => v.id === fromVillageId);
  return from?.travel_minutes?.[toVillageId] ?? 25;
}

function computeFarmerBalance(db: DatabaseState, farmerId: string): number {
  let balance = 0;
  for (const e of db.ledger_entries) {
    if (e.farmer_id !== farmerId) continue;
    balance += e.type === 'debit' ? e.amount : -e.amount;
  }
  return Math.round(balance);
}

function syncOperatorPay(db: DatabaseState): void {
  // Remove legacy unpaid placeholder entries named 'Current Month' so real YYYY-MM periods don't double-count
  db.operator_pays = db.operator_pays.filter(
    (p) => !(p.period_label === 'Current Month' && !p.paid)
  );

  const hoursByOpMonth = new Map<string, number>();
  for (const jc of db.job_cards) {
    if (jc.status !== 'locked') continue;
    const hrs = Math.max(0, jc.end_hour_meter - jc.start_hour_meter);
    if (hrs <= 0) continue;
    const month = toYearMonthKey(jc.created_at);
    const key = `${jc.operator_id}::${month}`;
    hoursByOpMonth.set(key, (hoursByOpMonth.get(key) || 0) + hrs);
  }

  for (const [key, totalHrs] of hoursByOpMonth.entries()) {
    const [opId, month] = key.split('::');
    const op = db.operators.find((o) => o.id === opId);
    if (!op) continue;
    const hrs = round2(totalHrs);
    const existing = db.operator_pays.find(
      (p) => p.operator_id === op.id && p.period_label === month && !p.paid
    );
    if (existing) {
      existing.job_hours = hrs;
      existing.hourly_rate = op.hourly_rate;
      existing.computed_pay = Math.round(hrs * op.hourly_rate);
    } else {
      const alreadyPaid = db.operator_pays.some(
        (p) => p.operator_id === op.id && p.period_label === month && p.paid
      );
      if (!alreadyPaid) {
        db.operator_pays.push({
          id: makeId('opy'),
          operator_id: op.id,
          period_label: month,
          job_hours: hrs,
          hourly_rate: op.hourly_rate,
          computed_pay: Math.round(hrs * op.hourly_rate),
          paid: false,
        });
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Health, Auth & Bootstrap
// ---------------------------------------------------------------------------
app.get('/api/health', (_req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.json({ status: 'ok', time: new Date().toISOString() });
});

app.get('/api/auth/status', (_req, res) => {
  const db = loadDb();
  res.json(getAuthStatusSummary(db.settings.business_name));
});

// Public non-sensitive farmer directory for Farmer mobile sign-in picker
app.get('/api/auth/farmers', (_req, res) => {
  const db = loadDb();
  const villageMap = new Map(db.villages.map((v) => [v.id, v]));
  const fieldCounts = new Map<string, number>();
  for (const field of db.fields) {
    fieldCounts.set(field.farmer_id, (fieldCounts.get(field.farmer_id) || 0) + 1);
  }
  const farmers = [...db.farmers]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((f) => {
      const village = villageMap.get(f.village_id);
      return {
        id: f.id,
        name: f.name,
        phone: f.phone,
        village: village?.name || '',
        village_hi: village?.name_hi || village?.name || '',
        fields_count: fieldCounts.get(f.id) || 0,
      };
    });
  res.json({ farmers });
});

app.post('/api/auth/setup', (req, res) => {
  const ip = getClientIp(req);
  if (isAuthRateLimited(ip)) {
    return res.status(429).json({ error: 'Too many attempts. Please wait 15 minutes.' });
  }
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const result = claimInitialOwnerPassword(password);
  if (!result.ok) {
    recordAuthFailure(ip);
    return res.status(result.status).json({ error: result.error });
  }
  clearAuthFailures(ip);
  const displayName = 'Owner';
  const token = signSessionToken('owner', displayName, { tokenVersion: result.tokenVersion });
  appendAudit({
    actor: displayName,
    role: 'owner',
    action: 'owner_password_initialized',
    entity_type: 'security',
    entity_id: 'auth',
    details: 'Initial workspace owner password configured.',
  });
  saveDb();
  res.status(201).json({ token, role: 'owner', displayName });
});

app.post('/api/auth/login', (req, res) => {
  const ip = getClientIp(req);
  if (isAuthRateLimited(ip)) {
    return res.status(429).json({ error: 'Too many failed sign-in attempts. Please wait 15 minutes.' });
  }

  const db = loadDb();
  const status = getAuthStatusSummary(db.settings.business_name);
  if (!status.ownerConfigured) {
    return res.status(428).json({
      error: 'Workspace owner password is not set up yet. Complete first-time setup first.',
    });
  }

  const role = String(req.body?.role || '') as UserRole;
  if (!VALID_ROLES.has(role)) {
    recordAuthFailure(ip);
    return res.status(400).json({ error: 'Invalid role selected.' });
  }

  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const requiresPassword =
    role === 'owner' || role === 'manager' || Boolean(status.staffConfigured[role]);
  if (requiresPassword && !password) {
    recordAuthFailure(ip);
    return res.status(401).json({ error: 'Password is required.' });
  }

  if (!verifyRolePassword(role, password)) {
    recordAuthFailure(ip);
    return res.status(401).json({ error: 'Incorrect password for the selected role.' });
  }

  let farmerId: string | undefined;
  let displayName = String(req.body?.displayName || role).trim().slice(0, 60) || role;

  if (role === 'farmer') {
    const rawPhone = String(req.body?.phone || '');
    const digits = normalizePhoneDigits(rawPhone);
    if (digits.length < 10) {
      recordAuthFailure(ip);
      return res.status(400).json({ error: 'Enter your registered 10-digit mobile number.' });
    }
    const last10 = digits.slice(-10);
    const matched = db.farmers.find((f) => normalizePhoneDigits(f.phone).endsWith(last10));
    if (!matched) {
      recordAuthFailure(ip);
      return res.status(401).json({ error: 'Invalid mobile number or passcode.' });
    }
    farmerId = matched.id;
    displayName = matched.name;
  }

  clearAuthFailures(ip);
  const token = signSessionToken(role, displayName, { farmerId });
  res.json({ token, role, displayName, ...(farmerId ? { farmerId } : {}) });
});

app.post('/api/auth/role-passcode', requireRole('owner'), (req, res) => {
  const role = String(req.body?.role || '') as NonOwnerRole;
  if (!NON_OWNER_ROLES.has(role)) {
    return res.status(400).json({ error: 'Unsupported role.' });
  }
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const result = setRolePassword(role, password);
  if (!result.ok) {
    return res.status(result.status).json({ error: result.error });
  }
  const db = loadDb();
  appendAudit({
    actor: req.sessionUser!.displayName,
    role: req.sessionUser!.role,
    action: 'role_passcode_updated',
    entity_type: 'security',
    entity_id: role,
    details: `Updated passcode for role "${role}".`,
  });
  saveDb();
  res.json({ ok: true, status: getAuthStatusSummary(db.settings.business_name) });
});

app.delete('/api/auth/role-passcode/:role', requireRole('owner'), (req, res) => {
  const role = String(req.params.role || '') as NonOwnerRole;
  if (!NON_OWNER_ROLES.has(role)) {
    return res.status(400).json({ error: 'Unsupported role.' });
  }
  const result = clearRolePassword(role);
  if (!result.ok) {
    return res.status(result.status).json({ error: result.error });
  }
  const db = loadDb();
  appendAudit({
    actor: req.sessionUser!.displayName,
    role: req.sessionUser!.role,
    action: 'role_passcode_cleared',
    entity_type: 'security',
    entity_id: role,
    details: `Cleared custom passcode for role "${role}" (quick access enabled).`,
  });
  saveDb();
  res.json({ ok: true, status: getAuthStatusSummary(db.settings.business_name) });
});

app.post('/api/auth/change-password', requireRole('owner'), (req, res) => {
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  const result = changeOwnerPassword(currentPassword, newPassword);
  if (!result.ok) {
    return res.status(result.status).json({ error: result.error });
  }
  appendAudit({
    actor: req.sessionUser!.displayName,
    role: req.sessionUser!.role,
    action: 'owner_password_changed',
    entity_type: 'security',
    entity_id: 'auth',
    details: 'Owner password rotated; previous sessions revoked.',
  });
  saveDb();
  const freshToken = signSessionToken(req.sessionUser!.role, req.sessionUser!.displayName, {
    tokenVersion: result.tokenVersion,
  });
  res.json({ ok: true, token: freshToken });
});

app.post('/api/auth/reset-demo-password', requireRole('owner'), (req, res) => {
  const result = resetOwnerPasswordToDemo();
  if (!result.ok) {
    return res.status(result.status).json({ error: result.error });
  }
  appendAudit({
    actor: req.sessionUser!.displayName,
    role: req.sessionUser!.role,
    action: 'owner_demo_password_restored',
    entity_type: 'security',
    entity_id: 'auth',
    details: 'Owner password reset to temporary demo password (1234).',
  });
  saveDb();
  const freshToken = signSessionToken(req.sessionUser!.role, req.sessionUser!.displayName, {
    tokenVersion: result.tokenVersion,
  });
  res.json({ ok: true, token: freshToken });
});

app.post('/api/auth/forgot-demo-reset', (req, res) => {
  const ip = getClientIp(req);
  if (isAuthRateLimited(ip)) {
    return res.status(429).json({ error: 'Too many attempts. Please wait 15 minutes.' });
  }
  const result = resetOwnerPasswordToDemo();
  if (!result.ok) {
    return res.status(result.status).json({ error: result.error });
  }
  appendAudit({
    actor: 'Demo Recovery',
    role: 'owner',
    action: 'owner_demo_password_restored',
    entity_type: 'security',
    entity_id: 'auth',
    details: 'Forgot-password reset restored temporary demo owner password (1234).',
  });
  saveDb();
  res.json({ ok: true });
});

app.put('/api/settings/whatsapp-token', requireRole('owner'), (req, res) => {
  const token = typeof req.body?.token === 'string' ? req.body.token : '';
  const result = setWhatsAppToken(token);
  if (!result.ok) {
    return res.status(result.status).json({ error: result.error });
  }
  const db = loadDb();
  appendAudit({
    actor: req.sessionUser!.displayName,
    role: req.sessionUser!.role,
    action: 'whatsapp_token_updated',
    entity_type: 'settings',
    entity_id: 'whatsapp',
    details: result.configured
      ? 'Configured optional WhatsApp API token for testing (Under Development).'
      : 'Cleared optional WhatsApp API token; reverted to simulated local log.',
  });
  saveDb();
  res.json({
    ok: true,
    whatsapp_live: result.configured,
    status: getAuthStatusSummary(db.settings.business_name),
  });
});

app.put('/api/settings/gemini-key', requireRole('owner'), (req, res) => {
  const apiKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey : '';
  const result = setGeminiApiKey(apiKey);
  if (!result.ok) {
    return res.status(result.status).json({ error: result.error });
  }
  const db = loadDb();
  appendAudit({
    actor: req.sessionUser!.displayName,
    role: req.sessionUser!.role,
    action: 'gemini_api_key_updated',
    entity_type: 'settings',
    entity_id: 'gemini',
    details: result.configured
      ? 'Saved personal Gemini API key on server for AI features (key value not logged).'
      : 'Cleared saved Gemini API key from server settings.',
  });
  saveDb();
  res.json({
    ok: true,
    gemini_configured: result.configured,
    status: getAuthStatusSummary(db.settings.business_name),
  });
});

app.post('/api/auth/revoke-all', requireRole('owner'), (req, res) => {
  const nextVersion = revokeAllTokens();
  appendAudit({
    actor: req.sessionUser!.displayName,
    role: req.sessionUser!.role,
    action: 'sessions_revoked',
    entity_type: 'security',
    entity_id: 'auth',
    details: 'Signed out all other devices by rotating session version.',
  });
  saveDb();
  const freshToken = signSessionToken(req.sessionUser!.role, req.sessionUser!.displayName, {
    tokenVersion: nextVersion,
  });
  res.json({ ok: true, token: freshToken });
});

app.get(
  '/api/state',
  requireRole('owner', 'manager', 'operator', 'mechanic', 'storekeeper', 'farmer'),
  (req, res) => {
    const db = loadDb();
    syncOperatorPay(db);
    res.json(scopeStateForSession(db, req.sessionUser!));
  }
);

app.post('/api/admin/reset-seed', requireRole('owner'), (req, res) => {
  const db = resetDb();
  appendAudit({
    actor: req.sessionUser!.displayName,
    role: req.sessionUser!.role,
    action: 'reset_seed_data',
    entity_type: 'system',
    entity_id: 'db',
    details: 'Reset workspace to baseline Indore fleet dataset',
  });
  saveDb();
  res.json(scopeStateForSession(db, req.sessionUser!));
});

const REQUIRED_DB_ARRAYS: Array<keyof DatabaseState> = [
  'bigha_factors',
  'villages',
  'farmer_groups',
  'farmers',
  'fields',
  'machines',
  'operators',
  'enquiries',
  'bookings',
  'job_cards',
  'diesel_logs',
  'tools',
  'tool_checkouts',
  'tool_waitlist',
  'spare_parts',
  'service_logs',
  'breakdowns',
  'invoices',
  'ledger_entries',
  'subsidy_claims',
  'loan_emis',
  'operator_pays',
  'messages',
  'audit_logs',
];

function sanitizeSettingsPatch(
  current: DatabaseState['settings'],
  raw: unknown
): { ok: true; next: DatabaseState['settings'] } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Invalid settings object.' };
  }
  const input = stripUnsafeKeys(raw as Record<string, unknown>);
  const next: DatabaseState['settings'] = {
    ...current,
    rates: { ...current.rates },
  };

  if (typeof input.business_name === 'string' && input.business_name.trim()) {
    next.business_name = input.business_name.trim().slice(0, 80);
  }
  if (typeof input.location === 'string' && input.location.trim()) {
    next.location = input.location.trim().slice(0, 120);
  }
  if (typeof input.upi_id === 'string' && input.upi_id.trim()) {
    const upi = input.upi_id.trim().slice(0, 80);
    if (!/^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+$/.test(upi)) {
      return { ok: false, error: 'Enter a valid UPI ID (example: name@bank).' };
    }
    next.upi_id = upi;
  }

  const numRangeCheck = (
    val: unknown,
    label: string,
    min: number,
    max: number
  ): { ok: true; num: number } | { ok: false; error: string } => {
    const n = Number(val);
    if (!Number.isFinite(n) || n < min || n > max) {
      return { ok: false, error: `${label} must be between ${min} and ${max}.` };
    }
    return { ok: true, num: round2(n) };
  };

  if (input.rates && typeof input.rates === 'object' && !Array.isArray(input.rates)) {
    const ratesIn = input.rates as Record<string, unknown>;
    for (const key of ['rotavator', 'seed_drill', 'combine_harvester', 'straw_reaper'] as ServiceType[]) {
      if (ratesIn[key] !== undefined) {
        const check = numRangeCheck(ratesIn[key], `Rate for ${key}`, 50, 50000);
        if (!check.ok) return check;
        next.rates[key] = check.num;
      }
    }
  }

  const numericRules: Array<[keyof DatabaseState['settings'], string, number, number]> = [
    ['tool_daily_rate', 'Tool daily rate', 0, 50000],
    ['tool_deposit_amount', 'Tool deposit amount', 0, 100000],
    ['tool_late_fee_per_day', 'Tool late fee per day', 0, 20000],
    ['diesel_price_per_litre', 'Diesel price per litre', 10, 500],
    ['diesel_anomaly_threshold_pct', 'Diesel anomaly threshold (%)', 1, 200],
    ['service_warning_pct', 'Service warning (%)', 10, 100],
    ['working_hours_start', 'Working hours start', 0, 23],
    ['working_hours_end', 'Working hours end', 1, 24],
    ['rain_alert_mm_threshold', 'Rain alert threshold (mm)', 1, 500],
    ['current_rainfall_mm', 'Current rainfall (mm)', 0, 1000],
  ];
  for (const [key, label, min, max] of numericRules) {
    if (input[key] !== undefined) {
      const check = numRangeCheck(input[key], label, min, max);
      if (!check.ok) return check;
      (next as unknown as Record<string, unknown>)[key] = check.num;
    }
  }

  if (typeof input.block_overdue_machine_booking === 'boolean') {
    next.block_overdue_machine_booking = input.block_overdue_machine_booking;
  }
  return { ok: true, next };
}

app.put('/api/admin/demo-data', requireRole('owner'), (req, res) => {
  const incoming = req.body?.data;
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
    return res.status(400).json({ error: 'Invalid demo data payload.' });
  }
  const current = loadDb();
  const next = stripUnsafeKeys(incoming as Partial<DatabaseState>);

  if (!next.settings || typeof next.settings !== 'object' || Array.isArray(next.settings)) {
    return res.status(400).json({ error: 'Missing valid settings object.' });
  }
  for (const key of REQUIRED_DB_ARRAYS) {
    if (!Array.isArray(next[key])) {
      return res.status(400).json({ error: `Missing valid array for "${String(key)}".` });
    }
  }

  const settingsRes = sanitizeSettingsPatch(current.settings, next.settings);
  if (!settingsRes.ok) {
    return res.status(400).json({ error: settingsRes.error });
  }

  // Never allow demo-data edits to wipe or forge the immutable audit trail
  const sanitized: DatabaseState = {
    ...(next as DatabaseState),
    settings: settingsRes.next,
    audit_logs: current.audit_logs,
  };

  replaceDb(sanitized);
  appendAudit({
    actor: req.sessionUser!.displayName,
    role: req.sessionUser!.role,
    action: 'demo_data_edited',
    entity_type: 'system',
    entity_id: 'db',
    details: 'Edited dataset from the Owner Demo Data Editor (audit trail preserved).',
  });
  saveDb();
  res.json(scopeStateForSession(loadDb(), req.sessionUser!));
});

// ---------------------------------------------------------------------------
// Settings & Bigha Factors
// ---------------------------------------------------------------------------
app.put('/api/settings', requireRole('owner', 'manager'), (req, res) => {
  const db = loadDb();
  const prev = { ...db.settings, rates: { ...db.settings.rates } };
  const result = sanitizeSettingsPatch(db.settings, req.body);
  if (!result.ok) {
    return res.status(400).json({ error: result.error });
  }
  db.settings = result.next;
  appendAudit({
    actor: req.sessionUser!.displayName,
    role: req.sessionUser!.role,
    action: 'settings_updated',
    entity_type: 'settings',
    entity_id: 'global',
    details: `Updated rates/settings. Rotavator ₹${prev.rates.rotavator}→₹${db.settings.rates.rotavator}, Seed Drill ₹${prev.rates.seed_drill}→₹${db.settings.rates.seed_drill}, Harvester ₹${prev.rates.combine_harvester}→₹${db.settings.rates.combine_harvester}, Reaper ₹${prev.rates.straw_reaper}→₹${db.settings.rates.straw_reaper}`,
  });
  saveDb();
  res.json(db.settings);
});

app.post('/api/bigha-factors', requireRole('owner', 'manager'), (req, res) => {
  const db = loadDb();
  const { district, acres_per_bigha, note } = req.body || {};
  if (!district || !Number(acres_per_bigha) || Number(acres_per_bigha) <= 0) {
    return res.status(400).json({ error: 'Valid district and acres_per_bigha required.' });
  }
  const existing = db.bigha_factors.find(
    (b) => b.district.toLowerCase() === String(district).trim().toLowerCase()
  );
  if (existing) {
    existing.acres_per_bigha = Number(acres_per_bigha);
    existing.note = String(note || existing.note);
  } else {
    db.bigha_factors.push({
      id: makeId('bf'),
      district: String(district).trim(),
      acres_per_bigha: Number(acres_per_bigha),
      note: String(note || 'Custom district factor'),
    });
  }
  saveDb();
  res.json(db.bigha_factors);
});

// ---------------------------------------------------------------------------
// Farmers & Fields (area stored canonically in acres ONCE)
// ---------------------------------------------------------------------------
app.post('/api/farmers', requireRole('owner', 'manager'), (req, res) => {
  const db = loadDb();
  const {
    name,
    phone,
    village_id,
    group_id,
    credit_limit = 20000,
    preferred_language = 'hi',
    notes,
    field,
  } = req.body || {};

  if (!name || !phone || !village_id) {
    return res.status(400).json({ error: 'Farmer name, phone, and village are required.' });
  }

  const farmer: Farmer = {
    id: makeId('f'),
    name: String(name).trim(),
    phone: String(phone).trim(),
    village_id: String(village_id),
    group_id: group_id || undefined,
    credit_limit: Math.max(0, Number(credit_limit) || 0),
    trust_score: 80,
    preferred_language: preferred_language === 'en' ? 'en' : 'hi',
    notes: notes ? String(notes) : undefined,
    created_at: new Date().toISOString(),
  };
  db.farmers.push(farmer);

  let createdField: Field | undefined;
  if (field && Number(field.value) > 0) {
    const village = db.villages.find((v) => v.id === farmer.village_id);
    const district = field.district || village?.district || 'Indore';
    const bf = db.bigha_factors.find((b) => b.district.toLowerCase() === district.toLowerCase());
    const factor = bf?.acres_per_bigha ?? 0.625;
    const unit: 'acre' | 'bigha' = field.unit === 'acre' ? 'acre' : 'bigha';
    createdField = {
      id: makeId('fld'),
      farmer_id: farmer.id,
      village_id: farmer.village_id,
      name: String(field.name || 'Main Field').trim(),
      area_acres: convertToAcres(Number(field.value), unit, factor),
      original_unit: unit,
      original_value: Number(field.value),
      district,
      bigha_factor_used: factor,
      usual_crop: field.usual_crop || 'soybean',
    };
    db.fields.push(createdField);
  }

  appendAudit({
    actor: req.sessionUser!.displayName,
    role: req.sessionUser!.role,
    action: 'farmer_created',
    entity_type: 'farmer',
    entity_id: farmer.id,
    details: `Added farmer ${farmer.name} (${farmer.phone})${createdField ? ` with ${createdField.area_acres} ac field` : ''}`,
  });
  saveDb();
  res.status(201).json({ farmer, field: createdField });
});

app.post('/api/fields', requireRole('owner', 'manager'), (req, res) => {
  const db = loadDb();
  const { farmer_id, village_id, name, value, unit = 'bigha', district, usual_crop = 'soybean' } =
    req.body || {};
  const farmer = db.farmers.find((f) => f.id === farmer_id);
  if (!farmer || !Number(value) || Number(value) <= 0) {
    return res.status(400).json({ error: 'Valid farmer and positive area value required.' });
  }
  const vId = village_id || farmer.village_id;
  const village = db.villages.find((v) => v.id === vId);
  const dist = String(district || village?.district || 'Indore');
  const bf = db.bigha_factors.find((b) => b.district.toLowerCase() === dist.toLowerCase());
  const factor = bf?.acres_per_bigha ?? 0.625;
  const normUnit: 'acre' | 'bigha' = unit === 'acre' ? 'acre' : 'bigha';
  const field: Field = {
    id: makeId('fld'),
    farmer_id: farmer.id,
    village_id: vId,
    name: String(name || 'Field Plot').trim(),
    area_acres: convertToAcres(Number(value), normUnit, factor),
    original_unit: normUnit,
    original_value: Number(value),
    district: dist,
    bigha_factor_used: factor,
    usual_crop,
  };
  db.fields.push(field);
  saveDb();
  res.status(201).json(field);
});

// ---------------------------------------------------------------------------
// Enquiries (call, missed call auto-log, WhatsApp text, voice note)
// ---------------------------------------------------------------------------
app.post('/api/enquiries', requireRole('owner', 'manager'), (req, res) => {
  const db = loadDb();
  const { channel = 'call', phone, raw_text, transcript, audio_filename } = req.body || {};
  if (!VALID_ENQUIRY_CHANNELS.has(channel as EnquiryChannel)) {
    return res.status(400).json({ error: 'Invalid enquiry channel.' });
  }
  if (!phone) {
    return res.status(400).json({ error: 'Phone number is required so no enquiry is lost.' });
  }
  const cleanPhone = String(phone).trim().slice(0, 24);
  const matchedFarmer = db.farmers.find((f) => normalizePhoneDigits(f.phone) === normalizePhoneDigits(cleanPhone));
  const villageNames = db.villages.map((v) => v.name);
  const sourceText = String(transcript || raw_text || '').slice(0, MAX_TRANSCRIPT_LEN);
  const extracted =
    sourceText.length > 5 && channel !== 'missed_call'
      ? parseTranscriptLocally(sourceText, villageNames)
      : undefined;

  const enquiry = {
    id: makeId('enq'),
    channel: channel as EnquiryChannel,
    phone: cleanPhone,
    farmer_id: matchedFarmer?.id,
    farmer_name: matchedFarmer?.name || (req.body?.farmer_name ? String(req.body.farmer_name).slice(0, 80) : undefined),
    raw_text: String(raw_text || (channel === 'missed_call' ? 'Auto-logged missed call' : sourceText)).slice(0, MAX_TRANSCRIPT_LEN),
    audio_filename: audio_filename ? String(audio_filename).slice(0, 120) : undefined,
    transcript: transcript ? String(transcript).slice(0, MAX_TRANSCRIPT_LEN) : undefined,
    extracted: extracted
      ? {
          village_name: extracted.village_name,
          service_type: extracted.service_type,
          crop: extracted.crop,
          area_value: extracted.area_value,
          area_unit: extracted.area_unit,
          preferred_date: extracted.preferred_date,
          families_count: extracted.families_count,
        }
      : undefined,
    status: (extracted && (extracted.service_type || extracted.village_name) ? 'draft_ready' : 'new') as
      | 'new'
      | 'draft_ready',
    created_at: new Date().toISOString(),
  };

  db.enquiries.unshift(enquiry);
  saveDb();
  res.status(201).json(enquiry);
});

// Simulated inbound missed call webhook
app.post('/api/webhooks/missed-call', requireRole('owner', 'manager'), (req, res) => {
  const db = loadDb();
  const phone = String(req.body?.phone || '').trim();
  if (!phone) return res.status(400).json({ error: 'phone required' });
  const farmer = db.farmers.find((f) => f.phone.endsWith(phone.slice(-10)));
  const enquiry = {
    id: makeId('enq'),
    channel: 'missed_call' as const,
    phone,
    farmer_id: farmer?.id,
    farmer_name: farmer?.name,
    raw_text: 'Auto-logged missed call webhook (ring stopped before pickup)',
    status: 'new' as const,
    created_at: new Date().toISOString(),
  };
  db.enquiries.unshift(enquiry);
  saveDb();
  res.status(201).json(enquiry);
});

// Voice transcript extraction (Gemini server-side + explicit local fallback route)
app.post('/api/ai/parse-voice', requireRole('owner', 'manager'), async (req, res) => {
  const db = loadDb();
  const transcript = String(req.body?.transcript || '').trim();
  const enquiryId = req.body?.enquiry_id ? String(req.body.enquiry_id) : undefined;
  const mode = req.body?.mode === 'local' ? 'local' : 'gemini';
  if (!transcript) return res.status(400).json({ error: 'Transcript text is required.' });
  if (transcript.length > MAX_TRANSCRIPT_LEN) {
    return res.status(400).json({ error: `Transcript must be ${MAX_TRANSCRIPT_LEN} characters or fewer.` });
  }

  const villageNames = db.villages.map((v) => v.name);
  try {
    const extracted =
      mode === 'gemini'
        ? await extractVoiceWithGemini(transcript, villageNames)
        : parseTranscriptLocally(transcript, villageNames);

    if (enquiryId) {
      const enq = db.enquiries.find((e) => e.id === enquiryId);
      if (enq) {
        enq.transcript = transcript;
        enq.extracted = {
          village_name: extracted.village_name,
          service_type: extracted.service_type,
          crop: extracted.crop,
          area_value: extracted.area_value,
          area_unit: extracted.area_unit,
          preferred_date: extracted.preferred_date,
          families_count: extracted.families_count,
        };
        enq.status = 'draft_ready';
        saveDb();
      }
    }
    res.json(extracted);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Extraction failed';
    res.status(502).json({ error: message });
  }
});

// Audio voice-note transcription & draft booking extraction (Gemini 3.5 Transcribe + Helium)
const MAX_AUDIO_BASE64_LEN = 7 * 1024 * 1024; // ~5MB decoded audio
app.post('/api/ai/parse-audio', requireRole('owner', 'manager'), async (req, res) => {
  const db = loadDb();
  const audioBase64 = String(req.body?.audio_base64 || '').replace(/^data:[^;]+;base64,/, '').trim();
  const mimeType = String(req.body?.mime_type || 'audio/webm').trim();
  const enquiryId = req.body?.enquiry_id ? String(req.body.enquiry_id) : undefined;
  const filename = req.body?.filename ? String(req.body.filename).slice(0, 120) : undefined;

  if (!audioBase64) {
    return res.status(400).json({ error: 'Audio data is required.' });
  }
  if (audioBase64.length > MAX_AUDIO_BASE64_LEN) {
    return res.status(413).json({ error: 'Audio clip is too large (max 5 MB).' });
  }

  try {
    const villageNames = db.villages.map((v) => v.name);
    const { transcript, extracted } = await transcribeAndExtractAudioWithGemini(
      audioBase64,
      mimeType,
      villageNames
    );

    if (enquiryId) {
      const enq = db.enquiries.find((e) => e.id === enquiryId);
      if (enq) {
        enq.transcript = transcript;
        enq.raw_text = transcript;
        if (filename) enq.audio_filename = filename;
        enq.extracted = {
          village_name: extracted.village_name,
          service_type: extracted.service_type,
          crop: extracted.crop,
          area_value: extracted.area_value,
          area_unit: extracted.area_unit,
          preferred_date: extracted.preferred_date,
          families_count: extracted.families_count,
        };
        enq.status = 'draft_ready';
        saveDb();
      }
    }
    res.json({ transcript, extracted });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Audio transcription failed.';
    res.status(502).json({ error: message });
  }
});

// ---------------------------------------------------------------------------
// Bookings & Hard Overlap Prevention + Travel Buffer
// ---------------------------------------------------------------------------
app.post('/api/bookings', requireRole('owner', 'manager'), (req, res) => {
  const db = loadDb();
  const {
    farmer_id,
    field_id,
    service_type,
    crop = 'soybean',
    requested_window,
    estimate_units,
    machine_id,
    operator_id,
    start_time,
    end_time,
    enquiry_id,
    notes,
    override_service_block,
  } = req.body || {};

  const farmer = db.farmers.find((f) => f.id === farmer_id);
  const field = db.fields.find((f) => f.id === field_id);
  if (!farmer || !field || !service_type || !SERVICE_META[service_type as ServiceType]) {
    return res.status(400).json({ error: 'Valid farmer, field, and service_type are required.' });
  }
  if (field.farmer_id !== farmer.id) {
    return res.status(400).json({ error: 'Selected field does not belong to the selected farmer.' });
  }
  if (!VALID_CROPS.has(crop as CropType)) {
    return res.status(400).json({ error: 'Invalid crop type.' });
  }

  const sType = service_type as ServiceType;
  const group = farmer.group_id ? db.farmer_groups.find((g) => g.id === farmer.group_id) : undefined;
  const { rate, label } = resolveServiceRate(sType, db.settings, group);

  // Estimate default units from field acres if omitted
  const estUnits =
    Number(estimate_units) > 0
      ? round2(Number(estimate_units))
      : sType === 'rotavator'
      ? round2(Math.max(1, field.area_acres * 0.5))
      : field.area_acres;

  let travelBufferMin = 20;
  let finalStart = start_time ? String(start_time) : undefined;
  let finalEnd = end_time ? String(end_time) : undefined;

  if (machine_id) {
    const machine = db.machines.find((m) => m.id === machine_id);
    if (!machine) return res.status(404).json({ error: 'Machine not found.' });
    if (machine.status === 'breakdown') {
      return res.status(409).json({
        error: `Machine ${machine.code} is currently marked in breakdown and cannot be booked.`,
      });
    }
    const svc = evaluateServiceDue(machine, db.settings.service_warning_pct);
    if (svc.status === 'overdue' && db.settings.block_overdue_machine_booking && !override_service_block) {
      return res.status(409).json({
        error: `Machine ${machine.code} is overdue for engine-hour service (${svc.hoursSinceService}/${machine.service_interval_hours} hrs).`,
        service_overdue: true,
      });
    }
  }

  if (operator_id) {
    const op = db.operators.find((o) => o.id === operator_id);
    if (!op) return res.status(404).json({ error: 'Operator not found.' });
    if (op.on_leave) {
      const alt = db.operators.find((o) => !o.on_leave && o.skills.includes(sType));
      return res.status(409).json({
        error: `${op.name} is on leave (${op.leave_reason || 'unavailable'}).`,
        suggested_operator: alt ? { id: alt.id, name: alt.name } : undefined,
      });
    }
  }

  if (finalStart && finalEnd) {
    const sMs = new Date(finalStart).getTime();
    const eMs = new Date(finalEnd).getTime();
    if (!Number.isFinite(sMs) || !Number.isFinite(eMs) || eMs <= sMs) {
      return res.status(400).json({ error: 'end_time must be after start_time.' });
    }
    const durationMin = Math.round((eMs - sMs) / 60000);

    // Compute travel buffer from previous booking's village on same machine
    if (machine_id) {
      const sameMachine = db.bookings.filter(
        (b) => b.machine_id === machine_id && b.start_time && b.end_time && b.status !== 'cancelled' && b.status !== 'done'
      );
      const prevBooking = sameMachine
        .filter((b) => new Date(b.end_time!).getTime() <= sMs)
        .sort((a, b) => new Date(b.end_time!).getTime() - new Date(a.end_time!).getTime())[0];
      travelBufferMin = getTravelBuffer(db, prevBooking?.village_id || field.village_id, field.village_id);

      const conflict = sameMachine.find((b) =>
        intervalsOverlap(
          sMs,
          eMs,
          travelBufferMin,
          new Date(b.start_time!).getTime(),
          new Date(b.end_time!).getTime(),
          b.travel_buffer_min || 20
        )
      );
      if (conflict) {
        const nextSlot = suggestNextFreeSlot(sameMachine, sMs, durationMin, travelBufferMin);
        return res.status(409).json({
          error: `Overlap conflict on machine with booking #Q${conflict.queue_number} (including ${travelBufferMin} min travel buffer).`,
          conflict_booking_id: conflict.id,
          suggested_slot: nextSlot,
        });
      }
    }

    if (operator_id) {
      const sameOp = db.bookings.filter(
        (b) => b.operator_id === operator_id && b.start_time && b.end_time && b.status !== 'cancelled' && b.status !== 'done'
      );
      const conflictOp = sameOp.find((b) =>
        intervalsOverlap(
          sMs,
          eMs,
          travelBufferMin,
          new Date(b.start_time!).getTime(),
          new Date(b.end_time!).getTime(),
          b.travel_buffer_min || 20
        )
      );
      if (conflictOp) {
        const nextSlot = suggestNextFreeSlot(sameOp, sMs, durationMin, travelBufferMin);
        return res.status(409).json({
          error: `Operator overlap conflict with booking #Q${conflictOp.queue_number} (including travel buffer).`,
          conflict_booking_id: conflictOp.id,
          suggested_slot: nextSlot,
        });
      }
    }
  }

  const booking: Booking = {
    id: makeId('bk'),
    queue_number: nextQueueNumber(db, sType),
    farmer_id: farmer.id,
    field_id: field.id,
    village_id: field.village_id,
    service_type: sType,
    crop,
    requested_window: requested_window || new Date().toISOString().slice(0, 10),
    estimate_units: estUnits,
    rate_applied: rate,
    price_list_label: label,
    machine_id: machine_id || undefined,
    operator_id: operator_id || undefined,
    start_time: finalStart,
    end_time: finalEnd,
    travel_buffer_min: travelBufferMin,
    status: machine_id && finalStart && finalEnd ? 'confirmed' : 'requested',
    enquiry_id: enquiry_id || undefined,
    notes: notes ? String(notes) : undefined,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  db.bookings.push(booking);

  if (enquiry_id) {
    const enq = db.enquiries.find((e) => e.id === enquiry_id);
    if (enq) enq.status = 'converted';
  }

  const machineCode = machine_id ? db.machines.find((m) => m.id === machine_id)?.code : 'निर्धारण बाकी';
  const meta = SERVICE_META[sType];
  logMessage({
    recipient_phone: farmer.phone,
    recipient_name: farmer.name,
    channel: 'whatsapp',
    language: 'hi',
    template: 'booking_confirmed',
    body: `नमस्ते ${farmer.name} जी, धरती एग्री रेंटल्स में आपकी बुकिंग दर्ज हो गई है। सेवा: ${meta.labelHi}, मशीन: ${machineCode}, कतार क्र.: #${booking.queue_number}, दर: ₹${rate}/${meta.unitHi} (कोई GST नहीं)।`,
    related_entity: booking.id,
  });

  if (override_service_block && machine_id) {
    appendAudit({
      actor: req.sessionUser!.displayName,
      role: req.sessionUser!.role,
      action: 'overdue_service_override',
      entity_type: 'booking',
      entity_id: booking.id,
      details: `Overrode overdue service warning on machine ${machineCode}.`,
    });
  }

  saveDb();
  res.status(201).json(booking);
});

// Bulk Sarpanch / Farmer Group Booking
app.post('/api/bookings/bulk', requireRole('owner', 'manager'), (req, res) => {
  const db = loadDb();
  const { group_id, service_type, crop = 'soybean', requested_window, family_entries } = req.body || {};
  const group = db.farmer_groups.find((g) => g.id === group_id);
  if (!group || !Array.isArray(family_entries) || family_entries.length === 0) {
    return res.status(400).json({ error: 'Valid group_id and family_entries array required.' });
  }
  if (family_entries.length > MAX_BULK_FAMILIES) {
    return res.status(400).json({ error: `Bulk booking is limited to ${MAX_BULK_FAMILIES} families per batch.` });
  }
  if (!service_type || !SERVICE_META[service_type as ServiceType]) {
    return res.status(400).json({ error: 'Valid service_type is required.' });
  }
  if (!VALID_CROPS.has(crop as CropType)) {
    return res.status(400).json({ error: 'Invalid crop type.' });
  }
  const sType = service_type as ServiceType;
  const { rate, label } = resolveServiceRate(sType, db.settings, group);
  const batchId = makeId('grpbatch');
  const created: Booking[] = [];
  const village = db.villages.find((v) => v.id === group.village_id);
  const bf = db.bigha_factors.find((b) => b.district.toLowerCase() === (village?.district || 'Indore').toLowerCase());
  const factor = bf?.acres_per_bigha ?? 0.625;

  for (const entry of family_entries) {
    const name = String(entry.name || '').trim();
    const phone = String(entry.phone || group.leader_phone).trim();
    const areaVal = Math.max(0.5, Number(entry.area_value) || 4);
    const unit: 'bigha' | 'acre' = entry.unit === 'acre' ? 'acre' : 'bigha';
    if (!name) continue;

    let farmer = db.farmers.find((f) => f.phone === phone && f.name.toLowerCase() === name.toLowerCase());
    if (!farmer) {
      farmer = {
        id: makeId('f'),
        name,
        phone,
        village_id: group.village_id,
        group_id: group.id,
        credit_limit: 20000,
        trust_score: 82,
        preferred_language: 'hi',
        notes: `Added via bulk booking (${group.name})`,
        created_at: new Date().toISOString(),
      };
      db.farmers.push(farmer);
    }

    const acres = convertToAcres(areaVal, unit, factor);
    const field: Field = {
      id: makeId('fld'),
      farmer_id: farmer.id,
      village_id: group.village_id,
      name: `${name} Plot`,
      area_acres: acres,
      original_unit: unit,
      original_value: areaVal,
      district: village?.district || 'Indore',
      bigha_factor_used: factor,
      usual_crop: crop,
    };
    db.fields.push(field);

    const bk: Booking = {
      id: makeId('bk'),
      queue_number: nextQueueNumber(db, sType),
      farmer_id: farmer.id,
      field_id: field.id,
      village_id: group.village_id,
      service_type: sType,
      crop,
      requested_window: requested_window || new Date().toISOString().slice(0, 10),
      estimate_units: sType === 'rotavator' ? round2(Math.max(1, acres * 0.5)) : acres,
      rate_applied: rate,
      price_list_label: label,
      travel_buffer_min: 10,
      status: 'requested',
      group_batch_id: batchId,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    db.bookings.push(bk);
    created.push(bk);
  }

  logMessage({
    recipient_phone: group.leader_phone,
    recipient_name: group.leader_name,
    channel: 'whatsapp',
    language: 'hi',
    template: 'bulk_group_confirmed',
    body: `नमस्ते ${group.leader_name} जी, ${group.name} के ${created.length} परिवारों की ${SERVICE_META[sType].labelHi} बुकिंग समूह दर ₹${rate} पर दर्ज कर दी गई है। कोई GST नहीं।`,
    related_entity: batchId,
  });
  appendAudit({
    actor: req.sessionUser!.displayName,
    role: req.sessionUser!.role,
    action: 'bulk_group_booking',
    entity_type: 'farmer_group',
    entity_id: group.id,
    details: `Created ${created.length} bookings for ${group.name} at ₹${rate} (${label}).`,
  });

  saveDb();
  res.status(201).json({ batch_id: batchId, count: created.length, bookings: created });
});

// Update/assign booking slot with strict overlap enforcement
app.patch('/api/bookings/:id', requireRole('owner', 'manager'), (req, res) => {
  const db = loadDb();
  const booking = db.bookings.find((b) => b.id === req.params.id);
  if (!booking) return res.status(404).json({ error: 'Booking not found.' });

  const machineId = req.body.machine_id !== undefined ? req.body.machine_id : booking.machine_id;
  const operatorId = req.body.operator_id !== undefined ? req.body.operator_id : booking.operator_id;
  const startTime = req.body.start_time !== undefined ? req.body.start_time : booking.start_time;
  const endTime = req.body.end_time !== undefined ? req.body.end_time : booking.end_time;

  if (operatorId) {
    const op = db.operators.find((o) => o.id === operatorId);
    if (op?.on_leave) {
      const alt = db.operators.find((o) => !o.on_leave && o.skills.includes(booking.service_type));
      return res.status(409).json({
        error: `${op.name} is on leave (${op.leave_reason || 'unavailable'}).`,
        suggested_operator: alt ? { id: alt.id, name: alt.name } : undefined,
      });
    }
  }

  let bufferMin = booking.travel_buffer_min || 20;
  if (machineId && startTime && endTime) {
    const sMs = new Date(startTime).getTime();
    const eMs = new Date(endTime).getTime();
    if (!Number.isFinite(sMs) || !Number.isFinite(eMs) || eMs <= sMs) {
      return res.status(400).json({ error: 'end_time must be after start_time.' });
    }
    const durMin = Math.round((eMs - sMs) / 60000);
    const sameMachine = db.bookings.filter(
      (b) =>
        b.id !== booking.id &&
        b.machine_id === machineId &&
        b.start_time &&
        b.end_time &&
        b.status !== 'cancelled' &&
        b.status !== 'done'
    );
    const prevBk = sameMachine
      .filter((b) => new Date(b.end_time!).getTime() <= sMs)
      .sort((a, b) => new Date(b.end_time!).getTime() - new Date(a.end_time!).getTime())[0];
    bufferMin = getTravelBuffer(db, prevBk?.village_id || booking.village_id, booking.village_id);

    const conflict = sameMachine.find((b) =>
      intervalsOverlap(
        sMs,
        eMs,
        bufferMin,
        new Date(b.start_time!).getTime(),
        new Date(b.end_time!).getTime(),
        b.travel_buffer_min || 20
      )
    );
    if (conflict) {
      return res.status(409).json({
        error: `Machine overlap conflict with #Q${conflict.queue_number} (incl. ${bufferMin}m travel buffer).`,
        suggested_slot: suggestNextFreeSlot(sameMachine, sMs, durMin, bufferMin),
      });
    }

    if (operatorId) {
      const sameOp = db.bookings.filter(
        (b) =>
          b.id !== booking.id &&
          b.operator_id === operatorId &&
          b.start_time &&
          b.end_time &&
          b.status !== 'cancelled' &&
          b.status !== 'done'
      );
      const conflictOp = sameOp.find((b) =>
        intervalsOverlap(
          sMs,
          eMs,
          bufferMin,
          new Date(b.start_time!).getTime(),
          new Date(b.end_time!).getTime(),
          b.travel_buffer_min || 20
        )
      );
      if (conflictOp) {
        return res.status(409).json({
          error: `Operator overlap conflict with #Q${conflictOp.queue_number}.`,
          suggested_slot: suggestNextFreeSlot(sameOp, sMs, durMin, bufferMin),
        });
      }
    }
  }

  booking.machine_id = machineId || undefined;
  booking.operator_id = operatorId || undefined;
  booking.start_time = startTime || undefined;
  booking.end_time = endTime || undefined;
  booking.travel_buffer_min = bufferMin;
  if (req.body.status !== undefined) {
    if (!VALID_BOOKING_STATUSES.has(req.body.status as BookingStatus)) {
      return res.status(400).json({ error: 'Invalid booking status.' });
    }
    booking.status = req.body.status as BookingStatus;
  } else if (booking.machine_id && booking.start_time && booking.end_time && booking.status === 'requested') {
    booking.status = 'confirmed';
  }
  booking.updated_at = new Date().toISOString();

  saveDb();
  res.json(booking);
});

// Fair queue priority override (requires reason + approver -> AuditLog)
app.post('/api/bookings/:id/override-queue', requireRole('owner', 'manager'), (req, res) => {
  const db = loadDb();
  const booking = db.bookings.find((b) => b.id === req.params.id);
  if (!booking) return res.status(404).json({ error: 'Booking not found.' });

  const reason = String(req.body?.reason || '').trim();
  const approver = String(req.body?.approver || '').trim();
  if (!reason || !approver) {
    return res.status(400).json({ error: 'Both reason and approver name are mandatory for a queue override.' });
  }

  const sameService = db.bookings
    .filter((b) => b.service_type === booking.service_type && b.status !== 'cancelled' && b.status !== 'done')
    .sort((a, b) => a.queue_number - b.queue_number);

  const others = sameService.filter((b) => b.id !== booking.id);
  booking.queue_number = 1;
  booking.priority_override = {
    reason,
    approver,
    timestamp: new Date().toISOString(),
  };
  others.forEach((b, idx) => {
    b.queue_number = idx + 2;
  });

  const farmer = db.farmers.find((f) => f.id === booking.farmer_id);
  appendAudit({
    actor: req.sessionUser!.displayName,
    role: req.sessionUser!.role,
    action: 'queue_override',
    entity_type: 'booking',
    entity_id: booking.id,
    details: `Moved ${farmer?.name || booking.farmer_id} to Queue #1 in ${SERVICE_META[booking.service_type].label}. Approver noted: ${approver}. Reason: ${reason}`,
  });

  saveDb();
  res.json({ booking, queue: db.bookings.filter((b) => b.service_type === booking.service_type) });
});

// One-click Rain Delay (shift selected date's bookings by N days & send Hindi WhatsApp)
app.post('/api/schedule/rain-delay', requireRole('owner', 'manager'), (req, res) => {
  const db = loadDb();
  const { date, shift_days = 1 } = req.body || {};
  const targetDate = String(date || toLocalDateKey(new Date().toISOString()));
  const days = Math.max(1, Math.min(7, Number(shift_days) || 1));

  const affected = db.bookings.filter(
    (b) =>
      b.start_time &&
      toLocalDateKey(b.start_time) === targetDate &&
      (b.status === 'confirmed' || b.status === 'requested')
  );

  for (const b of affected) {
    const s = new Date(b.start_time!);
    const e = new Date(b.end_time!);
    s.setDate(s.getDate() + days);
    e.setDate(e.getDate() + days);
    b.start_time = s.toISOString();
    b.end_time = e.toISOString();
    b.updated_at = new Date().toISOString();
    const farmer = db.farmers.find((f) => f.id === b.farmer_id);
    if (farmer) {
      logMessage({
        recipient_phone: farmer.phone,
        recipient_name: farmer.name,
        channel: 'whatsapp',
        language: 'hi',
        template: 'rain_delay',
        body: `वर्षा सूचना: भारी बारिश के कारण आपकी ${SERVICE_META[b.service_type].labelHi} बुकिंग (${b.queue_number}) ${days} दिन आगे बढ़ा दी गई है। नई तारीख: ${s.toLocaleDateString('hi-IN')}। धन्यवाद — धरती एग्री रेंटल्स।`,
        related_entity: b.id,
      });
    }
  }

  appendAudit({
    actor: req.sessionUser!.displayName,
    role: req.sessionUser!.role,
    action: 'rain_delay',
    entity_type: 'schedule',
    entity_id: targetDate,
    details: `Shifted ${affected.length} bookings from ${targetDate} by +${days} day(s) due to rain delay.`,
  });

  saveDb();
  res.json({ shifted_count: affected.length, target_date: targetDate, shift_days: days });
});

// Smart auto-suggest schedule (greedy clustering by village to minimize travel time)
app.post('/api/schedule/auto-suggest', requireRole('owner', 'manager'), (req, res) => {
  const db = loadDb();
  const pending = db.bookings
    .filter((b) => b.status === 'requested' || !b.machine_id || !b.start_time)
    .sort((a, b) => a.village_id.localeCompare(b.village_id) || a.queue_number - b.queue_number);

  const suggestions: Array<{
    booking_id: string;
    machine_id: string;
    operator_id: string;
    start_time: string;
    end_time: string;
    travel_buffer_min: number;
    village_name: string;
  }> = [];

  // Track virtual allocations during proposal
  const virtualBookings = [...db.bookings];
  const baseStart = new Date();
  baseStart.setMinutes(0, 0, 0);
  if (baseStart.getHours() < db.settings.working_hours_start) {
    baseStart.setHours(db.settings.working_hours_start);
  } else {
    baseStart.setHours(baseStart.getHours() + 1);
  }

  for (const bk of pending) {
    const neededType = SERVICE_META[bk.service_type].machineType;
    const candidateMachines = db.machines.filter(
      (m) => m.type === neededType && m.status !== 'breakdown' && m.status !== 'maintenance'
    );
    const candidateOps = db.operators.filter((o) => !o.on_leave && o.skills.includes(bk.service_type));
    if (candidateMachines.length === 0 || candidateOps.length === 0) continue;

    const durationMin = Math.max(
      90,
      Math.round((bk.service_type === 'rotavator' ? bk.estimate_units : bk.estimate_units * 0.65) * 60)
    );

    let best: {
      machine_id: string;
      operator_id: string;
      startIso: string;
      endIso: string;
      bufferMin: number;
    } | null = null;

    for (const m of candidateMachines) {
      const mBooks = virtualBookings.filter(
        (x) => x.machine_id === m.id && x.start_time && x.end_time && x.status !== 'cancelled' && x.status !== 'done'
      );
      const lastBk = mBooks.sort(
        (a, b) => new Date(b.end_time!).getTime() - new Date(a.end_time!).getTime()
      )[0];
      const bufferMin = getTravelBuffer(db, lastBk?.village_id || bk.village_id, bk.village_id);
      const slot = suggestNextFreeSlot(mBooks, baseStart.getTime(), durationMin, bufferMin);

      if (!best || new Date(slot.startIso).getTime() < new Date(best.startIso).getTime()) {
        const op = candidateOps[suggestions.length % candidateOps.length];
        best = {
          machine_id: m.id,
          operator_id: op.id,
          startIso: slot.startIso,
          endIso: slot.endIso,
          bufferMin,
        };
      }
    }

    if (best) {
      const village = db.villages.find((v) => v.id === bk.village_id);
      suggestions.push({
        booking_id: bk.id,
        machine_id: best.machine_id,
        operator_id: best.operator_id,
        start_time: best.startIso,
        end_time: best.endIso,
        travel_buffer_min: best.bufferMin,
        village_name: village?.name || bk.village_id,
      });
      virtualBookings.push({
        ...bk,
        machine_id: best.machine_id,
        operator_id: best.operator_id,
        start_time: best.startIso,
        end_time: best.endIso,
        travel_buffer_min: best.bufferMin,
        status: 'confirmed',
      });
    }
  }

  if (req.body?.apply && suggestions.length > 0) {
    for (const s of suggestions) {
      const bk = db.bookings.find((b) => b.id === s.booking_id);
      if (!bk) continue;
      bk.machine_id = s.machine_id;
      bk.operator_id = s.operator_id;
      bk.start_time = s.start_time;
      bk.end_time = s.end_time;
      bk.travel_buffer_min = s.travel_buffer_min;
      bk.status = 'confirmed';
      bk.updated_at = new Date().toISOString();
    }
    appendAudit({
      actor: req.sessionUser!.displayName,
      role: req.sessionUser!.role,
      action: 'auto_schedule_applied',
      entity_type: 'schedule',
      entity_id: 'batch',
      details: `Applied village-clustered smart schedule to ${suggestions.length} pending booking(s).`,
    });
    saveDb();
  }

  res.json({ suggestions, applied: Boolean(req.body?.apply) });
});

// ---------------------------------------------------------------------------
// Operator Leave Toggle
// ---------------------------------------------------------------------------
app.patch('/api/operators/:id/leave', requireRole('owner', 'manager'), (req, res) => {
  const db = loadDb();
  const op = db.operators.find((o) => o.id === req.params.id);
  if (!op) return res.status(404).json({ error: 'Operator not found.' });
  op.on_leave = Boolean(req.body?.on_leave);
  op.leave_reason = op.on_leave ? String(req.body?.leave_reason || 'Personal / Home sowing') : undefined;
  const affectedBookings = op.on_leave
    ? db.bookings.filter((b) => b.operator_id === op.id && (b.status === 'confirmed' || b.status === 'requested'))
    : [];
  const replacement = db.operators.find((o) => !o.on_leave && o.id !== op.id);
  saveDb();
  res.json({ operator: op, affected_bookings: affectedBookings, suggested_replacement: replacement });
});

// ---------------------------------------------------------------------------
// Job Cards (Idempotent offline-first sync + auto zero-GST invoice + reaper nudge)
// ---------------------------------------------------------------------------
// Send 4-digit farmer sign-off OTP for a booking (verified strictly on job card lock)
app.post('/api/jobcards/send-otp', requireRole('owner', 'manager', 'operator'), (req, res) => {
  const db = loadDb();
  const bookingId = String(req.body?.booking_id || '').trim();
  const booking = db.bookings.find((b) => b.id === bookingId);
  if (!booking) return res.status(404).json({ error: 'Booking not found.' });
  const farmer = db.farmers.find((f) => f.id === booking.farmer_id);
  if (!farmer) return res.status(404).json({ error: 'Farmer not found for booking.' });

  const existingOtp = otpStore.get(booking.id);
  const now = Date.now();
  if (existingOtp && now - existingOtp.lastSentAt < OTP_RESEND_COOLDOWN_MS) {
    const waitSec = Math.ceil((OTP_RESEND_COOLDOWN_MS - (now - existingOtp.lastSentAt)) / 1000);
    return res.status(429).json({
      error: `Please wait ${waitSec}s before sending another OTP for this booking.`,
    });
  }

  const code = String(crypto.randomInt(1000, 10000));
  otpStore.set(booking.id, {
    code,
    expiresAt: now + OTP_TTL_MS,
    attempts: 0,
    lastSentAt: now,
  });

  logMessage({
    recipient_phone: farmer.phone,
    recipient_name: farmer.name,
    channel: 'sms',
    language: 'hi',
    template: 'jobcard_otp',
    body: `धरती एग्री रेंटल्स: कार्य समाप्ति की पुष्टि के लिए आपका 4-अंक OTP कोड ${code} है (10 मिनट तक वैध)।`,
    related_entity: booking.id,
  });
  saveDb();

  const isLive = Boolean(getEffectiveWhatsAppToken());
  res.json({
    sent: true,
    expires_in_sec: Math.round(OTP_TTL_MS / 1000),
    simulated: !isLive,
    ...(isLive ? {} : { demo_otp: code }),
  });
});

app.post('/api/jobcards', requireRole('owner', 'manager', 'operator'), (req, res) => {
  const db = loadDb();
  const {
    idempotency_key,
    booking_id,
    start_hour_meter,
    end_hour_meter,
    idle_stuck_minutes = 0,
    recorded_acres,
    gps_polygon,
    gps_verified_acres,
    photo_data_url,
    photo_gps,
    farmer_signoff_method = 'tap',
    farmer_signoff_otp,
    synced_from_offline = false,
  } = req.body || {};

  if (!idempotency_key) {
    return res.status(400).json({ error: 'idempotency_key is required for safe offline sync.' });
  }
  const existing = db.job_cards.find((j) => j.idempotency_key === idempotency_key);
  if (existing) {
    return res.json({ job_card: existing, duplicate_ignored: true });
  }

  const booking = db.bookings.find((b) => b.id === booking_id);
  if (!booking) return res.status(404).json({ error: 'Booking not found.' });
  const machine = db.machines.find((m) => m.id === (req.body.machine_id || booking.machine_id));
  const farmer = db.farmers.find((f) => f.id === booking.farmer_id);
  const field = db.fields.find((f) => f.id === booking.field_id);
  if (!machine || !farmer) {
    return res.status(400).json({ error: 'Assigned machine and farmer are required.' });
  }

  const sMeter = Number(start_hour_meter);
  const eMeter = Number(end_hour_meter);
  if (!Number.isFinite(sMeter) || !Number.isFinite(eMeter) || eMeter < sMeter) {
    return res.status(400).json({ error: 'End hour meter must be greater than or equal to start meter.' });
  }

  if (farmer_signoff_method === 'otp') {
    const providedOtp = String(farmer_signoff_otp || '').trim();
    const record = otpStore.get(booking.id);
    if (!providedOtp || !/^\d{4}$/.test(providedOtp)) {
      return res.status(400).json({ error: 'Please send and enter the 4-digit farmer OTP before locking.' });
    }
    if (!record) {
      return res.status(400).json({ error: 'Invalid or expired OTP. Please send a new OTP to the farmer.' });
    }
    if (record.attempts >= OTP_MAX_ATTEMPTS) {
      return res.status(429).json({ error: 'Too many wrong OTP attempts. Please request a new OTP.' });
    }
    if (record.expiresAt < Date.now()) {
      otpStore.delete(booking.id);
      return res.status(400).json({ error: 'Invalid or expired OTP. Please send a new OTP to the farmer.' });
    }
    if (!safeEqualText(record.code, providedOtp)) {
      record.attempts += 1;
      if (record.attempts >= OTP_MAX_ATTEMPTS) {
        otpStore.set(booking.id, { code: '', expiresAt: 0, attempts: OTP_MAX_ATTEMPTS, lastSentAt: record.lastSentAt });
        return res.status(429).json({ error: 'Too many wrong OTP attempts. Please request a new OTP.' });
      }
      return res.status(400).json({
        error: `Incorrect OTP (${OTP_MAX_ATTEMPTS - record.attempts} attempts left).`,
      });
    }
    otpStore.delete(booking.id);
  }

  if (photo_data_url !== undefined && photo_data_url !== null && photo_data_url !== '') {
    if (!isSafeImageDataUrl(photo_data_url)) {
      return res.status(400).json({ error: 'Invalid proof photo format. Upload a PNG, JPEG, WEBP, or GIF image (max 2 MB).' });
    }
  }

  const finalAcres = round2(Number(recorded_acres) || field?.area_acres || booking.estimate_units);
  const bill = computeJobBill({
    serviceType: booking.service_type,
    startHourMeter: sMeter,
    endHourMeter: eMeter,
    idleStuckMinutes: Number(idle_stuck_minutes) || 0,
    recordedAcres: finalAcres,
    rateApplied: booking.rate_applied,
  });

  const jobCard: JobCard = {
    id: makeId('jc'),
    idempotency_key: String(idempotency_key),
    booking_id: booking.id,
    farmer_id: farmer.id,
    machine_id: machine.id,
    operator_id: String(req.body.operator_id || booking.operator_id || 'op-01'),
    service_type: booking.service_type,
    start_hour_meter: sMeter,
    end_hour_meter: eMeter,
    idle_stuck_minutes: Math.max(0, Number(idle_stuck_minutes) || 0),
    claimed_acres: field?.area_acres || finalAcres,
    recorded_acres: finalAcres,
    gps_polygon: Array.isArray(gps_polygon) ? gps_polygon : undefined,
    gps_verified_acres: gps_verified_acres ? round2(Number(gps_verified_acres)) : undefined,
    photo_data_url: photo_data_url ? String(photo_data_url) : undefined,
    photo_timestamp: photo_data_url ? new Date().toISOString() : undefined,
    photo_gps: photo_gps || undefined,
    farmer_signoff_method,
    farmer_signed_at: new Date().toISOString(),
    billable_units: bill.billableUnits,
    rate_applied: booking.rate_applied,
    computed_amount: bill.amount,
    synced_from_offline: Boolean(synced_from_offline),
    status: 'locked',
    created_at: new Date().toISOString(),
  };

  db.job_cards.unshift(jobCard);
  booking.status = 'done';
  booking.updated_at = new Date().toISOString();

  // Monotonic engine hour meter update
  if (eMeter > machine.hour_meter) {
    machine.hour_meter = eMeter;
  }

  // Generate ZERO-GST invoice automatically
  const invNum = `DAR-2026-${String(101 + db.invoices.length).padStart(4, '0')}`;
  const meta = SERVICE_META[booking.service_type];
  const invoice: Invoice = {
    id: makeId('inv'),
    invoice_number: invNum,
    farmer_id: farmer.id,
    lines: [
      {
        id: makeId('il'),
        job_card_id: jobCard.id,
        date: new Date().toISOString().slice(0, 10),
        description: `${meta.label} — ${field?.name || 'Field'}${
          booking.service_type === 'rotavator' && jobCard.idle_stuck_minutes > 0
            ? ` (stuck ${jobCard.idle_stuck_minutes}m excluded)`
            : ''
        }`,
        service_type: booking.service_type,
        units: bill.billableUnits,
        unit_label: meta.unit,
        rate: booking.rate_applied,
        amount: bill.amount,
      },
    ],
    subtotal: bill.amount,
    gst_rate: 0,
    gst_amount: 0,
    total: bill.amount,
    paid_amount: 0,
    balance: bill.amount,
    payments: [],
    status: 'unpaid',
    created_at: new Date().toISOString(),
  };
  db.invoices.unshift(invoice);
  db.ledger_entries.unshift({
    id: makeId('le'),
    farmer_id: farmer.id,
    date: new Date().toISOString().slice(0, 10),
    type: 'debit',
    amount: bill.amount,
    category: 'invoice',
    description: `Invoice ${invNum} (No GST)`,
    invoice_id: invoice.id,
  });

  // Scenario E: Auto-suggest Straw Reaper booking after every Combine Harvester job!
  let suggestedReaperBooking: Booking | undefined;
  if (booking.service_type === 'combine_harvester') {
    const srRate = resolveServiceRate('straw_reaper', db.settings).rate;
    suggestedReaperBooking = {
      id: makeId('bk'),
      queue_number: nextQueueNumber(db, 'straw_reaper'),
      farmer_id: farmer.id,
      field_id: booking.field_id,
      village_id: booking.village_id,
      service_type: 'straw_reaper',
      crop: booking.crop,
      requested_window: 'Suggested post-harvest (anti stubble-burning)',
      estimate_units: finalAcres,
      rate_applied: srRate,
      price_list_label: 'Standard compliance rate',
      travel_buffer_min: 20,
      status: 'requested',
      parent_harvest_booking_id: booking.id,
      notes: 'Auto-created compliance nudge after combine harvest (MP stubble-burning rule).',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    db.bookings.push(suggestedReaperBooking);
    logMessage({
      recipient_phone: farmer.phone,
      recipient_name: farmer.name,
      channel: 'whatsapp',
      language: 'hi',
      template: 'straw_reaper_nudge',
      body: `पराली न जलाएं! म.प्र. नियम अनुसार पराली जलाने पर किसान सम्मान निधि व MSP बिक्री 1 वर्ष के लिए बंद हो सकती है। कटाई के बाद आपके लिए स्ट्रॉ रीपर (₹${srRate}/एकड़) की बुकिंग सुझावित है।`,
      related_entity: suggestedReaperBooking.id,
    });
  }

  syncOperatorPay(db);
  saveDb();
  res.status(201).json({ job_card: jobCard, invoice, suggested_reaper_booking: suggestedReaperBooking });
});

// ---------------------------------------------------------------------------
// Diesel Logs & Anomaly Detection
// ---------------------------------------------------------------------------
app.post('/api/diesel', requireRole('owner', 'manager', 'operator'), (req, res) => {
  const db = loadDb();
  const { machine_id, job_card_id, litres, price_per_litre, filled_by = 'Operator', notes, idempotency_key } =
    req.body || {};

  if (idempotency_key) {
    const dup = db.diesel_logs.find((d) => d.idempotency_key === idempotency_key);
    if (dup) return res.json({ diesel_log: dup, duplicate_ignored: true });
  }

  const machine = db.machines.find((m) => m.id === machine_id);
  const qty = Number(litres);
  if (!machine || !Number.isFinite(qty) || qty <= 0) {
    return res.status(400).json({ error: 'Valid machine and positive litres required.' });
  }

  const ppl = Number(price_per_litre) || db.settings.diesel_price_per_litre;
  const amount = Math.round(qty * ppl);

  let expectedLitres: number | undefined;
  let anomaly = false;
  let anomalyPct = 0;

  if (job_card_id) {
    const jc = db.job_cards.find((j) => j.id === job_card_id);
    if (jc) {
      const units =
        jc.service_type === 'rotavator'
          ? Math.max(0.5, jc.end_hour_meter - jc.start_hour_meter)
          : Math.max(0.5, jc.recorded_acres);
      expectedLitres = round2(units * machine.diesel_norm_per_unit);
      anomalyPct = Math.round(((qty - expectedLitres) / expectedLitres) * 100);
      anomaly = anomalyPct > db.settings.diesel_anomaly_threshold_pct;
    }
  }

  const log = {
    id: makeId('dl'),
    idempotency_key: idempotency_key ? String(idempotency_key) : undefined,
    machine_id: machine.id,
    job_card_id: job_card_id || undefined,
    litres: round2(qty),
    price_per_litre: ppl,
    amount,
    filled_by: String(filled_by),
    timestamp: new Date().toISOString(),
    notes: notes ? String(notes) : undefined,
    norm_expected_litres: expectedLitres,
    anomaly,
    anomaly_pct: expectedLitres ? anomalyPct : undefined,
  };
  db.diesel_logs.unshift(log);
  saveDb();
  res.status(201).json(log);
});

// ---------------------------------------------------------------------------
// Small Tools Desk (checkout, return settlement math, overdue reminders, waitlist)
// ---------------------------------------------------------------------------
app.post('/api/tools/checkout', requireRole('owner', 'manager', 'storekeeper'), (req, res) => {
  const db = loadDb();
  const { tool_id, farmer_id, due_days = 2, condition_out = 'Good, inspected before handover', photo_out_url } =
    req.body || {};
  const tool = db.tools.find((t) => t.id === tool_id);
  const farmer = db.farmers.find((f) => f.id === farmer_id);
  if (!tool || !farmer) return res.status(404).json({ error: 'Tool or farmer not found.' });
  if (tool.status !== 'in_store') {
    return res.status(409).json({ error: `Tool ${tool.code} is not available (status: ${tool.status}).` });
  }
  if (photo_out_url !== undefined && photo_out_url !== null && photo_out_url !== '' && !isSafeImageDataUrl(photo_out_url)) {
    return res.status(400).json({ error: 'Invalid handover photo format. Upload a PNG, JPEG, WEBP, or GIF image (max 2 MB).' });
  }
  const outDate = new Date();
  const dueDate = new Date();
  dueDate.setDate(dueDate.getDate() + Math.max(1, Number(due_days) || 1));

  tool.status = 'out';
  const checkout = {
    id: makeId('tc'),
    tool_id: tool.id,
    farmer_id: farmer.id,
    out_date: outDate.toISOString().slice(0, 10),
    due_date: dueDate.toISOString().slice(0, 10),
    condition_out: String(condition_out).slice(0, 240),
    photo_out_url: photo_out_url ? String(photo_out_url) : undefined,
    deposit_collected: db.settings.tool_deposit_amount,
    late_days: 0,
    late_fee: 0,
    damage_deduction: 0,
    refund_amount: db.settings.tool_deposit_amount,
    excess_due_to_khata: 0,
    status: 'out' as const,
  };
  db.tool_checkouts.unshift(checkout);
  saveDb();
  res.status(201).json(checkout);
});

app.post('/api/tools/checkouts/:id/return', requireRole('owner', 'manager', 'storekeeper'), (req, res) => {
  const db = loadDb();
  const checkout = db.tool_checkouts.find((c) => c.id === req.params.id);
  if (!checkout || checkout.status === 'returned') {
    return res.status(404).json({ error: 'Active checkout not found.' });
  }
  const tool = db.tools.find((t) => t.id === checkout.tool_id);
  const farmer = db.farmers.find((f) => f.id === checkout.farmer_id);
  const returnDate = String(req.body?.return_date || new Date().toISOString().slice(0, 10));
  const damageDeduction = Math.max(0, Number(req.body?.damage_deduction) || 0);
  const conditionIn = String(req.body?.condition_in || 'Returned');
  const photoInUrlRaw = req.body?.photo_in_url;
  if (photoInUrlRaw !== undefined && photoInUrlRaw !== null && photoInUrlRaw !== '' && !isSafeImageDataUrl(photoInUrlRaw)) {
    return res.status(400).json({ error: 'Invalid return photo format. Upload a PNG, JPEG, WEBP, or GIF image (max 2 MB).' });
  }
  const photoInUrl = photoInUrlRaw ? String(photoInUrlRaw) : undefined;

  const math = computeToolSettlement({
    deposit: checkout.deposit_collected,
    dueDate: checkout.due_date,
    returnDate,
    dailyLateFee: db.settings.tool_late_fee_per_day,
    damageDeduction,
  });

  checkout.return_date = returnDate;
  checkout.condition_in = conditionIn;
  if (photoInUrl) checkout.photo_in_url = photoInUrl;
  checkout.late_days = math.lateDays;
  checkout.late_fee = math.lateFee;
  checkout.damage_deduction = math.damageDeduction;
  checkout.refund_amount = math.refundAmount;
  checkout.excess_due_to_khata = math.excessDueToKhata;
  checkout.status = 'returned';

  if (tool) {
    tool.condition = damageDeduction > 0 ? 'damaged' : 'good';
    tool.status = damageDeduction > 0 ? 'repair' : 'in_store';
  }

  if (math.excessDueToKhata > 0 && farmer) {
    db.ledger_entries.unshift({
      id: makeId('le'),
      farmer_id: farmer.id,
      date: returnDate,
      type: 'debit',
      amount: math.excessDueToKhata,
      category: 'tool_excess',
      description: `Tool ${tool?.code || ''} late/damage excess above ₹${checkout.deposit_collected} deposit`,
    });
  }

  if (farmer) {
    logMessage({
      recipient_phone: farmer.phone,
      recipient_name: farmer.name,
      channel: 'whatsapp',
      language: 'hi',
      template: 'tool_return_receipt',
      body: `टूल वापसी रसीद (${tool?.code || ''}): जमा ₹${checkout.deposit_collected} − विलंब शुल्क ₹${math.lateFee} (${math.lateDays} दिन) − क्षति ₹${math.damageDeduction} = वापसी ₹${math.refundAmount}${math.excessDueToKhata > 0 ? ` (बकाया खाते में ₹${math.excessDueToKhata})` : ''}।`,
      related_entity: checkout.id,
    });
  }

  // Waitlist auto-promotion when tool returns in usable condition
  let nextWaitlistEntry: (typeof db.tool_waitlist)[number] | undefined;
  let nextWaitlistFarmer: Farmer | undefined;
  if (tool && tool.status === 'in_store') {
    nextWaitlistEntry = db.tool_waitlist
      .filter((w) => w.status === 'waiting' && w.tool_type === tool.type)
      .sort((a, b) => new Date(a.requested_at).getTime() - new Date(b.requested_at).getTime())[0];
    if (nextWaitlistEntry) {
      nextWaitlistFarmer = db.farmers.find((f) => f.id === nextWaitlistEntry!.farmer_id);
      if (nextWaitlistFarmer) {
        logMessage({
          recipient_phone: nextWaitlistFarmer.phone,
          recipient_name: nextWaitlistFarmer.name,
          channel: 'whatsapp',
          language: 'hi',
          template: 'waitlist_tool_ready',
          body: `नमस्ते ${nextWaitlistFarmer.name} जी, प्रतीक्षा सूची से ${tool.name} (${tool.code}) अब उपलब्ध है। कृपया स्टोर से प्राप्त करें। धन्यवाद — धरती एग्री रेंटल्स।`,
          related_entity: nextWaitlistEntry.id,
        });
      }
    }
  }

  saveDb();
  res.json({
    ...checkout,
    next_waitlist_entry: nextWaitlistEntry || null,
    next_waitlist_farmer: nextWaitlistFarmer || null,
  });
});

app.post('/api/tools/waitlist', requireRole('owner', 'manager', 'storekeeper'), (req, res) => {
  const db = loadDb();
  const { farmer_id, tool_type = 'battery_sprayer', qty = 1, note } = req.body || {};
  if (!farmer_id) return res.status(400).json({ error: 'farmer_id required.' });
  const entry = {
    id: makeId('wl'),
    farmer_id: String(farmer_id),
    tool_type: tool_type === 'water_pump' ? ('water_pump' as const) : ('battery_sprayer' as const),
    requested_at: new Date().toISOString(),
    qty: Math.max(1, Number(qty) || 1),
    note: note ? String(note) : undefined,
    status: 'waiting' as const,
  };
  db.tool_waitlist.push(entry);
  saveDb();
  res.status(201).json(entry);
});

app.post('/api/tools/waitlist/:id/fulfill', requireRole('owner', 'manager', 'storekeeper'), (req, res) => {
  const db = loadDb();
  const entry = db.tool_waitlist.find((w) => w.id === req.params.id);
  if (!entry) return res.status(404).json({ error: 'Waitlist entry not found.' });
  entry.status = 'fulfilled';
  saveDb();
  res.json(entry);
});

app.post('/api/tools/waitlist/:id/cancel', requireRole('owner', 'manager', 'storekeeper'), (req, res) => {
  const db = loadDb();
  const entry = db.tool_waitlist.find((w) => w.id === req.params.id);
  if (!entry) return res.status(404).json({ error: 'Waitlist entry not found.' });
  entry.status = 'cancelled';
  saveDb();
  res.json(entry);
});

app.post('/api/tools/checkouts/:id/remind', requireRole('owner', 'manager', 'storekeeper'), (req, res) => {
  const db = loadDb();
  const c = db.tool_checkouts.find((x) => x.id === req.params.id);
  if (!c) return res.status(404).json({ error: 'Checkout not found.' });
  const farmer = db.farmers.find((f) => f.id === c.farmer_id);
  const tool = db.tools.find((t) => t.id === c.tool_id);
  if (farmer && tool) {
    logMessage({
      recipient_phone: farmer.phone,
      recipient_name: farmer.name,
      channel: 'whatsapp',
      language: 'hi',
      template: 'tool_overdue',
      body: `नमस्ते ${farmer.name} जी, आपका ${tool.name} (${tool.code}) वापसी तारीख ${c.due_date} से लंबित है। विलंब शुल्क ₹${db.settings.tool_late_fee_per_day}/दिन लागू है। कृपया शीघ्र वापस जमा करें।`,
      related_entity: c.id,
    });
    saveDb();
  }
  res.json({ sent: true });
});

// ---------------------------------------------------------------------------
// Maintenance, Spares & Breakdown Cascade
// ---------------------------------------------------------------------------
app.post('/api/maintenance/service', requireRole('owner', 'manager', 'mechanic'), (req, res) => {
  const db = loadDb();
  const { machine_id, cost = 0, mechanic_name = 'Rakesh Mistri', parts_used = 'Standard oil & filter service', notes } =
    req.body || {};
  const machine = db.machines.find((m) => m.id === machine_id);
  if (!machine) return res.status(404).json({ error: 'Machine not found.' });

  machine.last_service_hours = machine.hour_meter;
  if (machine.status === 'maintenance' || machine.status === 'breakdown') {
    machine.status = 'available';
  }
  const log = {
    id: makeId('sl'),
    machine_id: machine.id,
    done_at_hours: machine.hour_meter,
    service_date: new Date().toISOString().slice(0, 10),
    mechanic_name: String(mechanic_name),
    cost: Math.max(0, Number(cost) || 0),
    parts_used: String(parts_used),
    notes: notes ? String(notes) : undefined,
  };
  db.service_logs.unshift(log);
  appendAudit({
    actor: req.sessionUser!.displayName,
    role: req.sessionUser!.role,
    action: 'service_completed',
    entity_type: 'machine',
    entity_id: machine.id,
    details: `Completed engine-hour service on ${machine.code} at ${machine.hour_meter} hrs (mechanic: ${String(mechanic_name).slice(0, 60)}, cost ₹${log.cost}).`,
  });
  saveDb();
  res.status(201).json({ machine, service_log: log });
});

app.post('/api/breakdowns', requireRole('owner', 'manager', 'operator', 'mechanic'), (req, res) => {
  const db = loadDb();
  const { machine_id, reported_by = 'Operator', description, mechanic_assigned = 'Rakesh Mistri' } = req.body || {};
  const machine = db.machines.find((m) => m.id === machine_id);
  if (!machine || !description) {
    return res.status(400).json({ error: 'machine_id and description required.' });
  }
  machine.status = 'breakdown';

  const affected = db.bookings.filter(
    (b) => b.machine_id === machine.id && (b.status === 'confirmed' || b.status === 'in_progress')
  );
  const requeuedIds: string[] = [];

  for (const b of affected) {
    requeuedIds.push(b.id);
    b.status = 'requested';
    b.machine_id = undefined;
    b.notes = `${b.notes ? b.notes + ' · ' : ''}Re-queued due to ${machine.code} breakdown`;
    const farmer = db.farmers.find((f) => f.id === b.farmer_id);
    if (farmer) {
      logMessage({
        recipient_phone: farmer.phone,
        recipient_name: farmer.name,
        channel: 'whatsapp',
        language: 'hi',
        template: 'breakdown_requeue',
        body: `सूचना: मशीन ${machine.code} में तकनीकी खराबी के कारण आपकी बुकिंग (कतार #${b.queue_number}) पुनः कतार में रखी गई है। नई मशीन व समय की सूचना शीघ्र दी जाएगी।`,
        related_entity: b.id,
      });
    }
  }

  const ticket = {
    id: makeId('bd'),
    machine_id: machine.id,
    booking_id: affected[0]?.id,
    reported_by: String(reported_by),
    description: String(description),
    status: 'open' as const,
    mechanic_assigned: String(mechanic_assigned),
    downtime_hours: 0,
    repair_cost: 0,
    requeued_booking_ids: requeuedIds,
    created_at: new Date().toISOString(),
  };
  db.breakdowns.unshift(ticket);
  logMessage({
    recipient_phone: '5550100999',
    recipient_name: String(mechanic_assigned),
    channel: 'whatsapp',
    language: 'hi',
    template: 'mechanic_alert',
    body: `तुरंत मरम्मत अलर्ट: ${machine.code} (${machine.name}) खराब हुई। विवरण: ${description}। प्रभावित बुकिंग: ${requeuedIds.length}।`,
    related_entity: ticket.id,
  });
  appendAudit({
    actor: req.sessionUser!.displayName,
    role: req.sessionUser!.role,
    action: 'breakdown_reported',
    entity_type: 'machine',
    entity_id: machine.id,
    details: `Breakdown on ${machine.code}: ${String(description).slice(0, 240)}. Re-queued ${requeuedIds.length} booking(s).`,
  });
  saveDb();
  res.status(201).json({ ticket, requeued_count: requeuedIds.length });
});

app.patch('/api/breakdowns/:id/resolve', requireRole('owner', 'manager', 'mechanic'), (req, res) => {
  const db = loadDb();
  const ticket = db.breakdowns.find((t) => t.id === req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Ticket not found.' });
  ticket.status = 'resolved';
  ticket.resolved_at = new Date().toISOString();
  ticket.repair_cost = Math.max(0, Number(req.body?.repair_cost) || ticket.repair_cost);
  ticket.downtime_hours = Math.max(0, Number(req.body?.downtime_hours) || 4);
  const machine = db.machines.find((m) => m.id === ticket.machine_id);
  if (machine && machine.status === 'breakdown') machine.status = 'available';
  saveDb();
  res.json(ticket);
});

app.patch('/api/spares/:id', requireRole('owner', 'manager', 'mechanic'), (req, res) => {
  const db = loadDb();
  const part = db.spare_parts.find((p) => p.id === req.params.id);
  if (!part) return res.status(404).json({ error: 'Spare part not found.' });
  const delta = Number(req.body?.delta || 0);
  if (req.body?.stock_qty !== undefined) part.stock_qty = Math.max(0, Number(req.body.stock_qty));
  else part.stock_qty = Math.max(0, part.stock_qty + delta);
  saveDb();
  res.json(part);
});

// ---------------------------------------------------------------------------
// Billing, Payments, Khata, Subsidy & EMIs
// ---------------------------------------------------------------------------
app.post('/api/invoices/:id/pay', requireRole('owner', 'manager'), (req, res) => {
  const db = loadDb();
  const invoice = db.invoices.find((i) => i.id === req.params.id);
  if (!invoice) return res.status(404).json({ error: 'Invoice not found.' });
  const amount = Math.round(Number(req.body?.amount) || 0);
  const modeRaw = req.body?.mode || 'cash';
  if (!VALID_PAYMENT_MODES.has(modeRaw)) {
    return res.status(400).json({ error: 'Invalid payment mode.' });
  }
  const mode = modeRaw as 'cash' | 'upi' | 'credit_khata';
  const promiseDate = req.body?.promise_date ? String(req.body.promise_date) : undefined;
  const reference = req.body?.reference ? String(req.body.reference).slice(0, 100) : undefined;

  if (mode === 'credit_khata' && promiseDate) {
    invoice.promise_date = promiseDate;
    saveDb();
    return res.json(invoice);
  }

  if (amount <= 0) return res.status(400).json({ error: 'Positive payment amount required.' });
  const applied = Math.min(amount, invoice.balance);
  invoice.payments.push({
    id: makeId('pay'),
    date: new Date().toISOString().slice(0, 10),
    mode,
    amount: applied,
    reference: reference || `${mode.toUpperCase()} receipt`,
    recorded_by: req.sessionUser!.displayName,
  });
  invoice.paid_amount += applied;
  invoice.balance = Math.max(0, invoice.total - invoice.paid_amount);
  invoice.status = invoice.balance === 0 ? 'paid' : 'partial';

  db.ledger_entries.unshift({
    id: makeId('le'),
    farmer_id: invoice.farmer_id,
    date: new Date().toISOString().slice(0, 10),
    type: 'credit',
    amount: applied,
    category: 'payment',
    description: `${mode.toUpperCase()} payment for ${invoice.invoice_number}`,
    invoice_id: invoice.id,
    mode: mode === 'upi' ? 'upi' : 'cash',
  });

  // Update farmer trust score gently on payment
  const farmer = db.farmers.find((f) => f.id === invoice.farmer_id);
  if (farmer && invoice.status === 'paid') {
    farmer.trust_score = Math.min(100, farmer.trust_score + 2);
  }

  saveDb();
  res.json(invoice);
});

app.post('/api/invoices/:id/remind', requireRole('owner', 'manager'), (req, res) => {
  const db = loadDb();
  const invoice = db.invoices.find((i) => i.id === req.params.id);
  if (!invoice) return res.status(404).json({ error: 'Invoice not found.' });
  const farmer = db.farmers.find((f) => f.id === invoice.farmer_id);
  if (farmer) {
    logMessage({
      recipient_phone: farmer.phone,
      recipient_name: farmer.name,
      channel: 'whatsapp',
      language: 'hi',
      template: 'payment_reminder',
      body: `नमस्ते ${farmer.name} जी, धरती एग्री रेंटल्स का बिल ${invoice.invoice_number} (कोई GST नहीं) बकाया राशि ₹${invoice.balance} है। UPI ID: ${db.settings.upi_id} पर भुगतान करें।${invoice.promise_date ? ` वादा तिथि: ${invoice.promise_date}` : ''}`,
      related_entity: invoice.id,
    });
    saveDb();
  }
  res.json({ sent: true });
});

app.patch('/api/subsidies/:id', requireRole('owner'), (req, res) => {
  const db = loadDb();
  const claim = db.subsidy_claims.find((s) => s.id === req.params.id);
  if (!claim) return res.status(404).json({ error: 'Subsidy claim not found.' });
  if (req.body.stage !== undefined) {
    if (!VALID_SUBSIDY_STAGES.has(req.body.stage as SubsidyClaim['stage'])) {
      return res.status(400).json({ error: 'Invalid subsidy stage.' });
    }
    claim.stage = req.body.stage as SubsidyClaim['stage'];
  }
  if (Array.isArray(req.body.docs_checklist)) claim.docs_checklist = req.body.docs_checklist;
  if (req.body.received_amount !== undefined) claim.received_amount = Math.max(0, Number(req.body.received_amount) || 0);
  claim.updated_at = new Date().toISOString().slice(0, 10);
  saveDb();
  res.json(claim);
});

app.patch('/api/emis/:id/pay', requireRole('owner'), (req, res) => {
  const db = loadDb();
  const emi = db.loan_emis.find((e) => e.id === req.params.id);
  if (!emi) return res.status(404).json({ error: 'EMI not found.' });
  emi.paid = !emi.paid;
  emi.paid_date = emi.paid ? new Date().toISOString().slice(0, 10) : undefined;
  saveDb();
  res.json(emi);
});

app.patch('/api/operator-pays/:id/pay', requireRole('owner'), (req, res) => {
  const db = loadDb();
  const pay = db.operator_pays.find((p) => p.id === req.params.id);
  if (!pay) return res.status(404).json({ error: 'Payroll record not found.' });
  pay.paid = true;
  pay.paid_date = new Date().toISOString().slice(0, 10);
  saveDb();
  res.json(pay);
});

// ---------------------------------------------------------------------------
// CSV Import (real farmers, fields, opening khata balances) & Exports
// ---------------------------------------------------------------------------
app.post('/api/import/farmers-csv', requireRole('owner', 'manager'), (req, res) => {
  const db = loadDb();
  const csv = String(req.body?.csv || '').trim();
  if (!csv) return res.status(400).json({ error: 'CSV content is empty.' });
  if (Buffer.byteLength(csv, 'utf8') > MAX_CSV_BYTES) {
    return res.status(413).json({ error: 'CSV file is too large (max 200 KB).' });
  }
  const lines = csv.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length > MAX_CSV_ROWS + 1) {
    return res.status(400).json({ error: `CSV import is limited to ${MAX_CSV_ROWS} rows per upload.` });
  }
  const errors: string[] = [];
  let imported = 0;

  const startIdx = lines[0].toLowerCase().includes('name') ? 1 : 0;
  for (let i = startIdx; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    const [name, phone, villageName, areaValStr, unitStr, openingDueStr] = cols;
    if (!name || !phone) {
      errors.push(`Row ${i + 1}: Missing name or phone.`);
      continue;
    }
    const village =
      db.villages.find((v) => v.name.toLowerCase() === (villageName || '').toLowerCase()) ||
      db.villages[0];
    const bf = db.bigha_factors.find((b) => b.district.toLowerCase() === village.district.toLowerCase());
    const factor = bf?.acres_per_bigha ?? 0.625;
    const areaVal = Number(areaValStr) || 0;
    const unit: 'bigha' | 'acre' = (unitStr || '').toLowerCase().startsWith('a') ? 'acre' : 'bigha';
    const openingDue = Math.max(0, Number(openingDueStr) || 0);

    const farmer: Farmer = {
      id: makeId('f'),
      name,
      phone,
      village_id: village.id,
      credit_limit: 20000,
      trust_score: 78,
      preferred_language: 'hi',
      notes: 'Imported via CSV',
      created_at: new Date().toISOString(),
    };
    db.farmers.push(farmer);

    if (areaVal > 0) {
      db.fields.push({
        id: makeId('fld'),
        farmer_id: farmer.id,
        village_id: village.id,
        name: `${name} Field`,
        area_acres: convertToAcres(areaVal, unit, factor),
        original_unit: unit,
        original_value: areaVal,
        district: village.district,
        bigha_factor_used: factor,
        usual_crop: 'soybean',
      });
    }
    if (openingDue > 0) {
      db.ledger_entries.push({
        id: makeId('le'),
        farmer_id: farmer.id,
        date: new Date().toISOString().slice(0, 10),
        type: 'debit',
        amount: openingDue,
        category: 'opening_balance',
        description: 'Imported opening khata due',
      });
    }
    imported++;
  }
  saveDb();
  res.json({ imported, errors });
});

app.get('/api/export/khata.csv', requireRole('owner', 'manager'), (_req, res) => {
  const db = loadDb();
  const rows = [['Farmer', 'Phone', 'Village', 'Balance (INR)', 'Credit Limit (INR)', 'Trust Score'].map(csvSafeCell)];
  for (const f of db.farmers) {
    const village = db.villages.find((v) => v.id === f.village_id)?.name || '';
    rows.push(
      [
        f.name,
        f.phone,
        village,
        computeFarmerBalance(db, f.id),
        f.credit_limit,
        f.trust_score,
      ].map(csvSafeCell)
    );
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="dharti-khata-dues.csv"');
  res.send('\uFEFF' + rows.map((r) => r.join(',')).join('\n'));
});

app.get('/api/export/bookings.csv', requireRole('owner', 'manager'), (_req, res) => {
  const db = loadDb();
  const rows = [['Queue', 'Farmer', 'Village', 'Service', 'Estimate', 'Rate', 'Machine', 'Status', 'Window'].map(csvSafeCell)];
  for (const b of db.bookings) {
    const f = db.farmers.find((x) => x.id === b.farmer_id)?.name || '';
    const v = db.villages.find((x) => x.id === b.village_id)?.name || '';
    const m = db.machines.find((x) => x.id === b.machine_id)?.code || 'Unassigned';
    rows.push(
      [
        b.queue_number,
        f,
        v,
        SERVICE_META[b.service_type].label,
        b.estimate_units,
        b.rate_applied,
        m,
        b.status,
        b.requested_window,
      ].map(csvSafeCell)
    );
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="dharti-bookings.csv"');
  res.send('\uFEFF' + rows.map((r) => r.join(',')).join('\n'));
});

// ---------------------------------------------------------------------------
// Owner Morning Brief (Gemini AI + structured payload)
// ---------------------------------------------------------------------------
app.post('/api/ai/morning-brief', requireRole('owner', 'manager'), async (req, res) => {
  const db = loadDb();
  const language: 'en' | 'hi' = req.body?.language === 'hi' ? 'hi' : 'en';
  const totalDues = db.invoices.reduce((sum, inv) => sum + inv.balance, 0);
  const overdueMachines = db.machines
    .filter((m) => evaluateServiceDue(m, db.settings.service_warning_pct).status === 'overdue')
    .map((m) => m.code);
  const dieselAnomalies = db.diesel_logs.filter((d) => d.anomaly).length;
  const overdueTools = db.tool_checkouts.filter(
    (c) => c.status === 'out' && new Date(`${c.due_date}T23:59:59`).getTime() < Date.now()
  ).length;
  const openBreakdowns = db.breakdowns.filter((b) => b.status !== 'resolved').length;

  const summary = {
    business: db.settings.business_name,
    rainfall_mm: db.settings.current_rainfall_mm,
    active_bookings: db.bookings.filter((b) => b.status !== 'done' && b.status !== 'cancelled').length,
    unassigned_bookings: db.bookings.filter((b) => b.status === 'requested').length,
    total_dues_inr: totalDues,
    overdue_service_machines: overdueMachines,
    diesel_anomalies: dieselAnomalies,
    overdue_tools: overdueTools,
    open_breakdowns: openBreakdowns,
  };

  try {
    const brief = await generateMorningBriefWithGemini(summary, language);
    res.json({ brief, provider: 'gemini', summary });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to generate AI brief';
    res.status(502).json({ error: message, summary });
  }
});

// ---------------------------------------------------------------------------
// Mount Vite in dev, static dist in prod
// ---------------------------------------------------------------------------
async function startServer() {
  loadDb(); // ensure seed file created immediately on boot
  const hasDist = fs.existsSync(path.resolve('dist/index.html'));
  const hasSource = fs.existsSync(path.resolve('src'));
  const isProd = hasDist && (process.env.NODE_ENV === 'production' || !hasSource);
  const server = http.createServer(app);

  if (isProd) {
    app.use(express.static(path.resolve('dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve('dist/index.html'));
    });
  } else {
    const viteModule = 'vite';
    const { createServer: createViteServer } = await import(viteModule);
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: process.env.DISABLE_HMR === 'true' ? false : { server },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${PORT} is already in use. Dharti Agri Rentals may already be running at http://localhost:${PORT}`);
      process.exit(1);
    }
    console.error('HTTP server error:', err);
    process.exit(1);
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Dharti Agri Rentals running at http://localhost:${PORT}`);
    const nets = os.networkInterfaces();
    for (const iface of Object.values(nets)) {
      for (const addr of iface || []) {
        if (addr.family === 'IPv4' && !addr.internal) {
          console.log(`Mobile / LAN URL: http://${addr.address}:${PORT}`);
        }
      }
    }
  });

  // Graceful shutdown: flush DB cleanly before exit
  const shutdown = (signal: string) => {
    console.log(`Received ${signal}, flushing data and shutting down gracefully…`);
    try {
      saveDb();
    } catch (err) {
      console.error('Error flushing DB during shutdown:', err);
    }
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

if (!process.env.VERCEL) {
  startServer().catch((err) => {
    console.error('Server failed to start:', err);
    process.exit(1);
  });
}

export { app };
export default app;
