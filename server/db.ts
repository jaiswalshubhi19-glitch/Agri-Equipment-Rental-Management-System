import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { DatabaseState } from '../src/shared/types.ts';
import { DATA_DIR, getEffectiveWhatsAppToken } from './auth.ts';
import { createSeedDatabase } from './seed.ts';

const DB_FILE = path.join(DATA_DIR, 'dharti-db.json');

let state: DatabaseState | null = null;

export function makeId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(4).toString('hex')}`;
}

export function loadDb(): DatabaseState {
  if (state) return state;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf-8');
      state = JSON.parse(raw) as DatabaseState;
      return state;
    } catch (err) {
      console.error('Failed to parse existing DB file, recreating seed:', err);
    }
  }
  state = createSeedDatabase();
  saveDb();
  return state;
}

export function saveDb(): void {
  if (!state) return;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), 'utf-8');
  fs.renameSync(tmpFile, DB_FILE);
}

export function resetDb(): DatabaseState {
  state = createSeedDatabase();
  saveDb();
  return state;
}

export function replaceDb(next: DatabaseState): DatabaseState {
  state = next;
  saveDb();
  return state;
}

export function appendAudit(params: {
  actor: string;
  role: string;
  action: string;
  entity_type: string;
  entity_id: string;
  details: string;
}): void {
  const db = loadDb();
  db.audit_logs.unshift({
    id: makeId('aud'),
    timestamp: new Date().toISOString(),
    ...params,
  });
}

export function logMessage(params: {
  recipient_phone: string;
  recipient_name: string;
  channel?: 'whatsapp' | 'sms';
  language?: 'en' | 'hi';
  template: string;
  body: string;
  related_entity?: string;
}): void {
  const db = loadDb();
  const hasRealWhatsApp = Boolean(getEffectiveWhatsAppToken());
  const channel = params.channel ?? 'whatsapp';
  db.messages.unshift({
    id: makeId('msg'),
    recipient_phone: params.recipient_phone,
    recipient_name: params.recipient_name,
    channel,
    language: params.language ?? 'hi',
    template: params.template,
    body: params.body,
    status: hasRealWhatsApp ? 'delivered' : 'console_dev',
    related_entity: params.related_entity,
    created_at: new Date().toISOString(),
  });
}
