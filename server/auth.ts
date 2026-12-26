import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { UserRole } from '../src/shared/types.js';

export type NonOwnerRole = Exclude<UserRole, 'owner'>;

export const DATA_DIR = process.env.DHARTI_DATA_DIR
  ? path.resolve(process.env.DHARTI_DATA_DIR)
  : process.env.VERCEL
  ? '/tmp/dharti-data'
  : path.resolve(process.cwd(), 'data');
export const AUTH_FILE = path.join(DATA_DIR, 'dharti-auth.json');

const NON_OWNER_ROLES: NonOwnerRole[] = [
  'manager',
  'operator',
  'mechanic',
  'storekeeper',
  'farmer',
];

const MAX_IMAGE_DATA_URL_LEN = Math.floor(2.8 * 1024 * 1024);
const SAFE_IMAGE_DATA_URL_RE =
  /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export const DEFAULT_DEMO_OWNER_PASSWORD = '1234';

interface AuthStore {
  ownerHash?: string;
  roleHashes: Partial<Record<NonOwnerRole, string>>;
  whatsappApiToken?: string;
  geminiApiKey?: string;
  sessionSecret?: string;
  tokenVersion: number;
  updatedAt: string;
}

function defaultAuthStore(): AuthStore {
  return {
    roleHashes: {},
    tokenVersion: 1,
    updatedAt: new Date().toISOString(),
  };
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function readAuthStore(): AuthStore {
  ensureDataDir();
  if (!fs.existsSync(AUTH_FILE)) {
    return defaultAuthStore();
  }
  try {
    const raw = fs.readFileSync(AUTH_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<AuthStore>;
    const roleHashes: Partial<Record<NonOwnerRole, string>> = {};
    if (parsed.roleHashes && typeof parsed.roleHashes === 'object') {
      for (const role of NON_OWNER_ROLES) {
        const val = parsed.roleHashes[role];
        if (typeof val === 'string' && val.includes(':')) {
          roleHashes[role] = val;
        }
      }
    }
    return {
      ownerHash:
        typeof parsed.ownerHash === 'string' && parsed.ownerHash.includes(':')
          ? parsed.ownerHash
          : undefined,
      roleHashes,
      whatsappApiToken:
        typeof parsed.whatsappApiToken === 'string' && parsed.whatsappApiToken.trim()
          ? parsed.whatsappApiToken.trim()
          : undefined,
      geminiApiKey:
        typeof parsed.geminiApiKey === 'string' && parsed.geminiApiKey.trim()
          ? parsed.geminiApiKey.trim()
          : undefined,
      sessionSecret:
        typeof parsed.sessionSecret === 'string' && parsed.sessionSecret.length >= 32
          ? parsed.sessionSecret
          : undefined,
      tokenVersion:
        typeof parsed.tokenVersion === 'number' &&
        Number.isInteger(parsed.tokenVersion) &&
        parsed.tokenVersion >= 1
          ? parsed.tokenVersion
          : 1,
      updatedAt:
        typeof parsed.updatedAt === 'string'
          ? parsed.updatedAt
          : new Date().toISOString(),
    };
  } catch {
    return defaultAuthStore();
  }
}

function writeAuthStore(store: AuthStore): void {
  ensureDataDir();
  store.updatedAt = new Date().toISOString();
  const tmpPath = `${AUTH_FILE}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
  fs.renameSync(tmpPath, AUTH_FILE);
}

function getEnvOwnerPasscode(): string | null {
  const val = process.env.OWNER_ADMIN_PASSCODE?.trim();
  return val && val.length > 0 ? val : null;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPasswordHash(password: string, storedHash: string): boolean {
  if (!password || typeof storedHash !== 'string') return false;
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const keyBuf = Buffer.from(keyHex, 'hex');
    const derived = crypto.scryptSync(password, salt, keyBuf.length);
    if (keyBuf.length !== derived.length) return false;
    return crypto.timingSafeEqual(keyBuf, derived);
  } catch {
    return false;
  }
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const aDigest = crypto.createHash('sha256').update(a).digest();
  const bDigest = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(aDigest, bDigest);
}

export function isEnvManaged(): boolean {
  return Boolean(getEnvOwnerPasscode());
}

export function getEnvWhatsAppToken(): string | null {
  const val = process.env.WHATSAPP_API_TOKEN?.trim();
  return val && val.length > 0 ? val : null;
}

export function getEffectiveWhatsAppToken(): string | null {
  const envTok = getEnvWhatsAppToken();
  if (envTok) return envTok;
  const stored = readAuthStore().whatsappApiToken?.trim();
  return stored && stored.length > 0 ? stored : null;
}

export function getOrCreateSessionSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }
  const store = readAuthStore();
  if (store.sessionSecret && store.sessionSecret.length >= 32) {
    return store.sessionSecret;
  }
  const generated = crypto.randomBytes(32).toString('hex');
  store.sessionSecret = generated;
  try {
    writeAuthStore(store);
  } catch {
    // Fallback to in-memory ephemeral secret if storage is temporarily unavailable
  }
  return generated;
}

export function getEnvGeminiApiKey(): string | null {
  const val = process.env.GEMINI_API_KEY?.trim();
  if (!val || val === 'MY_GEMINI_API_KEY') return null;
  return val;
}

export function getEffectiveGeminiApiKey(): string | null {
  const envKey = getEnvGeminiApiKey();
  if (envKey) return envKey;
  const stored = readAuthStore().geminiApiKey?.trim();
  return stored && stored.length > 0 && stored !== 'MY_GEMINI_API_KEY' ? stored : null;
}

export function setGeminiApiKey(
  apiKey: string,
): { ok: true; configured: boolean } | { ok: false; status: number; error: string } {
  if (getEnvGeminiApiKey()) {
    return {
      ok: false,
      status: 400,
      error: 'GEMINI_API_KEY is controlled by the server environment.',
    };
  }
  const trimmed = typeof apiKey === 'string' ? apiKey.trim() : '';
  if (trimmed.length > 256) {
    return { ok: false, status: 400, error: 'API key must be 256 characters or fewer.' };
  }
  if (trimmed && /\s/.test(trimmed)) {
    return { ok: false, status: 400, error: 'API key cannot contain spaces or line breaks.' };
  }
  const store = readAuthStore();
  if (trimmed) {
    store.geminiApiKey = trimmed;
  } else {
    delete store.geminiApiKey;
  }
  writeAuthStore(store);
  return { ok: true, configured: Boolean(trimmed) };
}

export function setWhatsAppToken(
  token: string,
): { ok: true; configured: boolean } | { ok: false; status: number; error: string } {
  if (getEnvWhatsAppToken()) {
    return {
      ok: false,
      status: 400,
      error: 'WHATSAPP_API_TOKEN is currently controlled by the server environment.',
    };
  }
  const trimmed = typeof token === 'string' ? token.trim() : '';
  if (trimmed.length > 512) {
    return { ok: false, status: 400, error: 'Token must be 512 characters or fewer.' };
  }
  const store = readAuthStore();
  if (trimmed) {
    store.whatsappApiToken = trimmed;
  } else {
    delete store.whatsappApiToken;
  }
  writeAuthStore(store);
  return { ok: true, configured: Boolean(trimmed) };
}

export function isOwnerConfigured(): boolean {
  return true;
}

export function isUsingDefaultDemoPassword(): boolean {
  return !getEnvOwnerPasscode() && !readAuthStore().ownerHash;
}

export function getTokenVersion(): number {
  return readAuthStore().tokenVersion;
}

export function getAuthStatusSummary(businessName: string) {
  const store = readAuthStore();
  const staffConfigured: Record<NonOwnerRole, boolean> = {
    manager: Boolean(store.roleHashes.manager),
    operator: Boolean(store.roleHashes.operator),
    mechanic: Boolean(store.roleHashes.mechanic),
    storekeeper: Boolean(store.roleHashes.storekeeper),
    farmer: Boolean(store.roleHashes.farmer),
  };
  return {
    ownerConfigured: true,
    usingDefaultDemoPassword: Boolean(!getEnvOwnerPasscode() && !store.ownerHash),
    envManaged: Boolean(getEnvOwnerPasscode()),
    whatsappConfigured: Boolean(getEffectiveWhatsAppToken()),
    whatsappEnvManaged: Boolean(getEnvWhatsAppToken()),
    geminiConfigured: Boolean(getEffectiveGeminiApiKey()),
    geminiEnvManaged: Boolean(getEnvGeminiApiKey()),
    businessName,
    staffConfigured,
  };
}

export function claimInitialOwnerPassword(
  password: string,
): { ok: true; tokenVersion: number } | { ok: false; status: number; error: string } {
  if (getEnvOwnerPasscode()) {
    return {
      ok: false,
      status: 409,
      error: 'Workspace owner password is already managed by server environment configuration.',
    };
  }
  const store = readAuthStore();
  if (store.ownerHash) {
    return {
      ok: false,
      status: 409,
      error: 'Owner password is already configured. Please sign in.',
    };
  }
  if (typeof password !== 'string' || password.length < 8) {
    return {
      ok: false,
      status: 400,
      error: 'Owner password must be at least 8 characters long.',
    };
  }
  if (password.length > 128) {
    return {
      ok: false,
      status: 400,
      error: 'Password must be 128 characters or fewer.',
    };
  }
  store.ownerHash = hashPassword(password);
  store.tokenVersion = Math.max(1, store.tokenVersion);
  writeAuthStore(store);
  return { ok: true, tokenVersion: store.tokenVersion };
}

export function verifyOwnerPassword(password: string): boolean {
  if (typeof password !== 'string' || password.length === 0 || password.length > 128) {
    return false;
  }
  const envPass = getEnvOwnerPasscode();
  if (envPass) {
    return timingSafeStringEqual(password, envPass);
  }
  const store = readAuthStore();
  if (!store.ownerHash) {
    return timingSafeStringEqual(password, DEFAULT_DEMO_OWNER_PASSWORD);
  }
  return verifyPasswordHash(password, store.ownerHash);
}

export function verifyRolePassword(role: UserRole, password: string): boolean {
  if (role === 'owner') {
    if (typeof password !== 'string' || password.length === 0 || password.length > 128) {
      return false;
    }
    return verifyOwnerPassword(password);
  }
  const store = readAuthStore();
  const roleHash = store.roleHashes[role];
  if (role === 'manager') {
    if (typeof password !== 'string' || password.length === 0 || password.length > 128) {
      return false;
    }
    if (roleHash && verifyPasswordHash(password, roleHash)) {
      return true;
    }
    return verifyOwnerPassword(password);
  }
  // Operator, Mechanic, Storekeeper, and Farmer are passwordless by default unless Owner sets a passcode
  if (!roleHash) {
    return true;
  }
  if (typeof password !== 'string' || password.length === 0 || password.length > 128) {
    return false;
  }
  return verifyPasswordHash(password, roleHash) || verifyOwnerPassword(password);
}

export function clearRolePassword(
  role: NonOwnerRole,
): { ok: true } | { ok: false; status: number; error: string } {
  if (!NON_OWNER_ROLES.includes(role)) {
    return { ok: false, status: 400, error: 'Unsupported role.' };
  }
  const store = readAuthStore();
  delete store.roleHashes[role];
  writeAuthStore(store);
  return { ok: true };
}

export function setRolePassword(
  role: NonOwnerRole,
  password: string,
): { ok: true } | { ok: false; status: number; error: string } {
  if (!NON_OWNER_ROLES.includes(role)) {
    return { ok: false, status: 400, error: 'Unsupported role.' };
  }
  if (typeof password !== 'string' || password.length < 6) {
    return {
      ok: false,
      status: 400,
      error: 'Role passcode must be at least 6 characters long.',
    };
  }
  if (password.length > 128) {
    return {
      ok: false,
      status: 400,
      error: 'Passcode must be 128 characters or fewer.',
    };
  }
  const store = readAuthStore();
  store.roleHashes[role] = hashPassword(password);
  writeAuthStore(store);
  return { ok: true };
}

export function changeOwnerPassword(
  currentPassword: string,
  newPassword: string,
): { ok: true; tokenVersion: number } | { ok: false; status: number; error: string } {
  if (getEnvOwnerPasscode()) {
    return {
      ok: false,
      status: 400,
      error: 'Owner password is managed via OWNER_ADMIN_PASSCODE environment variable.',
    };
  }
  if (!verifyOwnerPassword(currentPassword)) {
    return {
      ok: false,
      status: 401,
      error: 'Current owner password is incorrect.',
    };
  }
  if (typeof newPassword !== 'string' || newPassword.length < 4) {
    return {
      ok: false,
      status: 400,
      error: 'New owner password must be at least 4 characters long.',
    };
  }
  if (newPassword.length > 128) {
    return {
      ok: false,
      status: 400,
      error: 'Password must be 128 characters or fewer.',
    };
  }
  const store = readAuthStore();
  store.ownerHash = hashPassword(newPassword);
  store.tokenVersion += 1;
  writeAuthStore(store);
  return { ok: true, tokenVersion: store.tokenVersion };
}

export function resetOwnerPasswordToDemo():
  | { ok: true; tokenVersion: number }
  | { ok: false; status: number; error: string } {
  if (getEnvOwnerPasscode()) {
    return {
      ok: false,
      status: 400,
      error: 'Owner password is managed via OWNER_ADMIN_PASSCODE environment variable.',
    };
  }
  const store = readAuthStore();
  delete store.ownerHash;
  store.tokenVersion += 1;
  writeAuthStore(store);
  return { ok: true, tokenVersion: store.tokenVersion };
}

export function revokeAllTokens(): number {
  const store = readAuthStore();
  store.tokenVersion += 1;
  writeAuthStore(store);
  return store.tokenVersion;
}

export function csvSafeCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const trimmedStart = raw.replace(/^\s+/, '');
  const needsPrefix =
    raw.length > 0 &&
    (/^[=+\-@\t\r]/.test(raw) || /^[=+\-@\t\r]/.test(trimmedStart));
  const safe = needsPrefix ? `'${raw}` : raw;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function isSafeImageDataUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (value.length === 0 || value.length > MAX_IMAGE_DATA_URL_LEN) return false;
  return SAFE_IMAGE_DATA_URL_RE.test(value);
}

export function stripUnsafeKeys<T>(input: T, seen = new WeakSet<object>()): T {
  if (input === null || typeof input !== 'object') {
    return input;
  }
  if (seen.has(input as object)) {
    return input;
  }
  seen.add(input as object);
  if (Array.isArray(input)) {
    return input.map((item) => stripUnsafeKeys(item, seen)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (UNSAFE_KEYS.has(key)) continue;
    out[key] = stripUnsafeKeys(value, seen);
  }
  return out as T;
}

export function normalizePhoneDigits(phone: string): string {
  return String(phone ?? '').replace(/\D+/g, '');
}
