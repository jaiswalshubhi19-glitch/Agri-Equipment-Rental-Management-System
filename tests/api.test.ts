import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.TEST_BASE_URL || 'http://localhost:3000';
const AUTH_FILE = path.resolve(process.cwd(), 'data/dharti-auth.json');
const OWNER_TEST_PASS = process.env.TEST_OWNER_PASSWORD || 'TestOwner#2026';

async function req<T = Record<string, unknown>>(
  endpoint: string,
  options: RequestInit & { token?: string } = {}
): Promise<{ status: number; data: T; headers: Headers }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    ...((options.headers as Record<string, string>) || {}),
  };
  const res = await fetch(`${BASE}${endpoint}`, { ...options, headers });
  const text = await res.text();
  let data: T;
  try {
    data = (text ? JSON.parse(text) : {}) as T;
  } catch {
    data = { raw: text } as unknown as T;
  }
  return { status: res.status, data, headers: res.headers };
}

async function login(
  role: string,
  displayName: string,
  password: string,
  extra?: Record<string, string>
): Promise<{ token: string; farmerId?: string }> {
  const res = await req<{ token: string; farmerId?: string }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ role, displayName, password, ...extra }),
  });
  assert.equal(res.status, 200, `Login failed for ${role} (status ${res.status})`);
  assert.ok(res.data.token, `Missing token for ${role}`);
  return res.data;
}

async function run() {
  const hadAuthFileBefore = fs.existsSync(AUTH_FILE);

  try {
    // 1. Health & security headers
    const health = await req<{ status: string }>('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.status, 'ok');
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(health.headers.get('content-security-policy'), 'CSP header must be present');
    assert.equal(health.headers.get('cache-control'), 'no-store');
    assert.equal(health.headers.get('x-powered-by'), null, 'X-Powered-By must be disabled');

    // 2. Unauthenticated access must be denied & demo-editor backdoor removed
    const unauthState = await req('/api/state');
    assert.equal(unauthState.status, 401, 'Unauthenticated GET /api/state must return 401');

    const unauthReset = await req('/api/admin/reset-seed', { method: 'POST' });
    assert.equal(unauthReset.status, 401, 'Unauthenticated reset-seed must return 401');

    const unauthExport = await req('/api/export/khata.csv');
    assert.equal(unauthExport.status, 401, 'Unauthenticated CSV export must return 401');

    const demoEditor = await req('/api/auth/demo-editor', { method: 'POST' });
    assert.notEqual(demoEditor.status, 200, 'Passwordless demo-editor endpoint must be removed');

    const passwordlessLogin = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ role: 'owner', displayName: 'Owner' }),
    });
    assert.ok(
      passwordlessLogin.status === 401 || passwordlessLogin.status === 428,
      'Passwordless owner login must be rejected'
    );

    // 3. Temporary demo Owner password (1234), change password, & reset-to-demo flow
    const statusBefore = await req<{
      ownerConfigured: boolean;
      usingDefaultDemoPassword?: boolean;
    }>('/api/auth/status');
    assert.equal(statusBefore.status, 200);
    assert.equal(statusBefore.data.ownerConfigured, true);

    let ownerToken: string;
    let activeOwnerPass = OWNER_TEST_PASS;
    if (statusBefore.data.usingDefaultDemoPassword) {
      const demoLogin = await login('owner', 'Owner', '1234');
      const changed = await req<{ ok: boolean; token: string }>('/api/auth/change-password', {
        method: 'POST',
        token: demoLogin.token,
        body: JSON.stringify({ currentPassword: '1234', newPassword: OWNER_TEST_PASS }),
      });
      assert.equal(changed.status, 200, 'Owner should be able to change temporary password 1234');
      ownerToken = changed.data.token;
    } else {
      ownerToken = (await login('owner', 'Test Owner', OWNER_TEST_PASS)).token;
    }

    // Wrong password rejected
    const badLogin = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ role: 'owner', password: 'WrongPassword!' }),
    });
    assert.equal(badLogin.status, 401, 'Wrong password must return 401');

    // Start cleanly from baseline seed
    const resetStart = await req('/api/admin/reset-seed', { method: 'POST', token: ownerToken });
    assert.equal(resetStart.status, 200);

    const stateRes = await req<{
      settings: Record<string, unknown>;
      farmers: Array<{ id: string; name: string; phone: string }>;
      fields: Array<{ id: string; farmer_id: string }>;
      machines: Array<{ id: string; type: string; status: string; hour_meter: number }>;
      operators: Array<{ id: string; pin?: string; on_leave: boolean; skills: string[] }>;
      bookings: Array<{
        id: string;
        status: string;
        farmer_id: string;
        machine_id?: string;
        operator_id?: string;
        start_time?: string;
        end_time?: string;
      }>;
      job_cards: Array<{ farmer_signoff_otp?: string }>;
      tools: Array<{ id: string; type: string; status: string }>;
      tool_checkouts: Array<{ id: string; tool_id: string; status: string }>;
      operator_pays: Array<{ period_label: string; paid: boolean }>;
      audit_logs: Array<{ id: string; actor: string; role: string; action: string }>;
      [key: string]: unknown;
    }>('/api/state', { token: ownerToken });
    assert.equal(stateRes.status, 200);
    const db = stateRes.data;

    // 4. Sensitive field stripping (operator PINs & stored OTPs)
    for (const op of db.operators) {
      assert.equal(op.pin, undefined, 'operator.pin must be stripped from /api/state');
    }
    for (const jc of db.job_cards) {
      assert.equal(jc.farmer_signoff_otp, undefined, 'farmer_signoff_otp must not be exposed');
    }

    // 5. Role auth: passwordless quick access for operator/storekeeper/farmer by default; manager & owner require password
    const operatorQuick = await login('operator', 'Test Operator', '');
    assert.ok(operatorQuick.token, 'Operator should sign in without password when no role passcode is configured');
    const operatorToken = operatorQuick.token;
    const storeToken = (await login('storekeeper', 'Test Store', '')).token;
    const managerToken = (await login('manager', 'Test Manager', activeOwnerPass)).token;
    assert.ok(managerToken);
    const badManagerLogin = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ role: 'manager', displayName: 'Mgr' }),
    });
    assert.equal(badManagerLogin.status, 401, 'Manager login without password must be rejected');

    const targetFarmer = db.farmers[0];
    const farmerSession = await login('farmer', 'Farmer User', '', {
      phone: targetFarmer.phone,
    });
    assert.equal(farmerSession.farmerId, targetFarmer.id);

    const farmerState = await req<{
      farmers: Array<{ id: string }>;
      bookings: Array<{ farmer_id: string }>;
      audit_logs: unknown[];
      messages: unknown[];
      operator_pays: unknown[];
    }>('/api/state', { token: farmerSession.token });
    assert.equal(farmerState.status, 200);
    assert.equal(farmerState.data.farmers.length, 1, 'Farmer must only see their own profile');
    assert.equal(farmerState.data.farmers[0].id, targetFarmer.id);
    assert.ok(
      farmerState.data.bookings.every((b) => b.farmer_id === targetFarmer.id),
      'Farmer must only see their own bookings'
    );
    assert.equal(farmerState.data.audit_logs.length, 0, 'Farmer must not receive audit logs');
    assert.equal(farmerState.data.operator_pays.length, 0, 'Farmer must not receive payroll data');

    const farmerSettings = await req('/api/settings', {
      method: 'PUT',
      token: farmerSession.token,
      body: JSON.stringify({ upi_id: 'hack@upi' }),
    });
    assert.equal(farmerSettings.status, 403, 'Farmer must be blocked from updating settings (403)');

    const opReset = await req('/api/admin/reset-seed', {
      method: 'POST',
      token: operatorToken,
    });
    assert.equal(opReset.status, 403, 'Operator must be blocked from reset-seed (403)');

    // 6. Settings allowlist & mass assignment protection + audit integrity
    const badSettings = await req('/api/settings', {
      method: 'PUT',
      token: ownerToken,
      body: JSON.stringify({ rates: { rotavator: -500 }, injectedKey: 'evil' }),
    });
    assert.equal(badSettings.status, 400, 'Negative rate must be rejected by settings validation');

    const goodSettings = await req<Record<string, unknown>>('/api/settings', {
      method: 'PUT',
      token: ownerToken,
      body: JSON.stringify({
        upi_id: 'dharti.agri@oksbi',
        injectedKey: 'should-be-ignored',
        actor: 'Spoofed Actor',
      }),
    });
    assert.equal(goodSettings.status, 200);
    assert.equal('injectedKey' in goodSettings.data, false, 'Unknown keys must not be saved in settings');

    const afterAudit = await req<{ audit_logs: Array<{ actor: string; role: string; action: string }> }>(
      '/api/state',
      { token: ownerToken }
    );
    assert.equal(afterAudit.data.audit_logs[0].action, 'settings_updated');
    assert.equal(afterAudit.data.audit_logs[0].actor, 'Owner', 'Audit actor must come from verified token, not req.body.actor');

    // Demo-data endpoint preserves existing audit_logs
    const existingAuditCount = afterAudit.data.audit_logs.length;
    const demoEdit = await req<{ audit_logs: unknown[] }>('/api/admin/demo-data', {
      method: 'PUT',
      token: ownerToken,
      body: JSON.stringify({
        data: { ...db, audit_logs: [] },
      }),
    });
    assert.equal(demoEdit.status, 200);
    assert.ok(
      demoEdit.data.audit_logs.length >= existingAuditCount,
      'demo-data edit must preserve existing audit_logs'
    );

    // 7. Booking overlap enforcement (409) & invalid enum/image checks (400)
    const unpaidPlaceholders = db.operator_pays.filter(
      (p) => !p.paid && p.period_label === 'Current Month'
    );
    assert.equal(unpaidPlaceholders.length, 0, 'Unpaid operator pay must use real YYYY-MM period');

    const confirmed = db.bookings.find((b) => b.machine_id && b.start_time && b.end_time && b.status === 'confirmed');
    const requested = db.bookings.find((b) => b.id !== confirmed?.id && b.status !== 'done' && b.status !== 'cancelled');
    if (confirmed && requested) {
      const overlap = await req(`/api/bookings/${requested.id}`, {
        method: 'PATCH',
        token: ownerToken,
        body: JSON.stringify({
          machine_id: confirmed.machine_id,
          operator_id: confirmed.operator_id,
          start_time: confirmed.start_time,
          end_time: confirmed.end_time,
        }),
      });
      assert.equal(overlap.status, 409, 'Overlapping booking slot must return 409');

      const badStatus = await req(`/api/bookings/${requested.id}`, {
        method: 'PATCH',
        token: ownerToken,
        body: JSON.stringify({ status: 'hacked_status' }),
      });
      assert.equal(badStatus.status, 400, 'Invalid booking status enum must return 400');
    }

    // CSV formula escaping check
    const csvFarmer = await req('/api/farmers', {
      method: 'POST',
      token: ownerToken,
      body: JSON.stringify({
        name: '=SUM(1+1)',
        phone: '5550199999',
        village_id: (db.bookings[0] && (stateRes.data.villages as Array<{ id: string }>)[0]?.id) || 'v-01',
      }),
    });
    assert.equal(csvFarmer.status, 201);
    const exportRes = await fetch(`${BASE}/api/export/khata.csv`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(exportRes.status, 200);
    const csvText = await exportRes.text();
    assert.ok(csvText.includes(`"'=SUM(1+1)"`), 'Formula-prefixed CSV cells must be neutralized with leading apostrophe');

    // 8. Local-date Rain Delay shifts matching booking
    if (confirmed?.start_time) {
      const d = new Date(confirmed.start_time);
      const localDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const rain = await req<{ shifted_count: number }>('/api/schedule/rain-delay', {
        method: 'POST',
        token: ownerToken,
        body: JSON.stringify({ date: localDate, shift_days: 1 }),
      });
      assert.equal(rain.status, 200);
      assert.ok(rain.data.shifted_count >= 1, 'Rain delay must shift at least 1 booking on local date');
    }

    // 9. Strict OTP verification, wrong-guess lockout, image URL check, & idempotent lock
    const targetBooking = db.bookings.find((b) => b.status !== 'done' && b.status !== 'cancelled' && b.machine_id);
    assert.ok(targetBooking, 'Need an active booking with machine_id');
    const targetMachine = db.machines.find((m) => m.id === targetBooking.machine_id)!;

    const sendOtp = await req<{ sent: boolean; demo_otp?: string }>('/api/jobcards/send-otp', {
      method: 'POST',
      token: operatorToken,
      body: JSON.stringify({ booking_id: targetBooking.id }),
    });
    assert.equal(sendOtp.status, 200);
    assert.ok(sendOtp.data.demo_otp && /^\d{4}$/.test(sendOtp.data.demo_otp), 'Expected 4-digit demo OTP');

    // 5 wrong guesses lock out the OTP (429)
    const wrongOtp = sendOtp.data.demo_otp === '0000' ? '9999' : '0000';
    for (let attempt = 1; attempt <= 5; attempt++) {
      const badAttempt: { status: number } = await req('/api/jobcards', {
        method: 'POST',
        token: operatorToken,
        body: JSON.stringify({
          idempotency_key: `test-jc-wrong-${attempt}-${Date.now()}`,
          booking_id: targetBooking.id,
          machine_id: targetMachine.id,
          start_hour_meter: targetMachine.hour_meter,
          end_hour_meter: targetMachine.hour_meter + 2,
          farmer_signoff_method: 'otp',
          farmer_signoff_otp: wrongOtp,
        }),
      });
      assert.equal(badAttempt.status, attempt === 5 ? 429 : 400, `Attempt ${attempt} mismatch`);
    }

    // Cooldown prevents instant OTP spam
    const resendSoon = await req('/api/jobcards/send-otp', {
      method: 'POST',
      token: operatorToken,
      body: JSON.stringify({ booking_id: targetBooking.id }),
    });
    assert.equal(resendSoon.status, 429, 'Immediate OTP resend must be blocked by 30s cooldown');

    // Image URL validation on tool return
    const activeCheckout = db.tool_checkouts.find((c) => c.status === 'out');
    assert.ok(activeCheckout, 'Need an active tool checkout in seed');
    const badPhoto = await req(`/api/tools/checkouts/${activeCheckout.id}/return`, {
      method: 'POST',
      token: storeToken,
      body: JSON.stringify({
        damage_deduction: 0,
        condition_in: 'Bad URL test',
        photo_in_url: 'data:text/html;base64,PHNjcmlwdD4=',
      }),
    });
    assert.equal(badPhoto.status, 400, 'Non-image data URL must be rejected (400)');

    // Valid tool return photo + waitlist auto-promotion
    const checkedOutTool = db.tools.find((t) => t.id === activeCheckout.tool_id)!;
    const wlAdd = await req<{ id: string }>('/api/tools/waitlist', {
      method: 'POST',
      token: storeToken,
      body: JSON.stringify({ farmer_id: db.farmers[0].id, tool_type: checkedOutTool.type, qty: 1 }),
    });
    assert.equal(wlAdd.status, 201);

    const ret = await req<{
      photo_in_url?: string;
      next_waitlist_farmer?: { id: string; name: string } | null;
    }>(`/api/tools/checkouts/${activeCheckout.id}/return`, {
      method: 'POST',
      token: storeToken,
      body: JSON.stringify({
        damage_deduction: 0,
        condition_in: 'Clean and intact',
        photo_in_url: 'data:image/png;base64,iVBORw0KGgo=',
      }),
    });
    assert.equal(ret.status, 200);
    assert.ok(ret.data.photo_in_url, 'Return photo must be persisted');
    assert.ok(ret.data.next_waitlist_farmer?.id, 'Returning intact tool must auto-promote waitlisted farmer');

    // 10. Revoke-all invalidates old tokens cleanly
    const revoke = await req<{ ok: boolean; token: string }>('/api/auth/revoke-all', {
      method: 'POST',
      token: ownerToken,
    });
    assert.equal(revoke.status, 200);
    assert.ok(revoke.data.token);

    const oldTokenCheck = await req('/api/state', { token: operatorToken });
    assert.equal(oldTokenCheck.status, 401, 'Old token must be rejected after revoke-all');

    const newOwnerCheck = await req('/api/state', { token: revoke.data.token });
    assert.equal(newOwnerCheck.status, 200, 'Rotated owner token must remain valid');

    // 11. Optional WhatsApp token (Owner-only), role passcode lock/clear, & reset-to-temporary demo password (1234)
    const setOpPass = await req('/api/auth/role-passcode', {
      method: 'POST',
      token: revoke.data.token,
      body: JSON.stringify({ role: 'operator', password: 'oppass1' }),
    });
    assert.equal(setOpPass.status, 200);
    const opBlockedNoPass = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ role: 'operator', displayName: 'Op' }),
    });
    assert.equal(opBlockedNoPass.status, 401, 'Locked role must require passcode');
    const clearOpPass = await req('/api/auth/role-passcode/operator', {
      method: 'DELETE',
      token: revoke.data.token,
    });
    assert.equal(clearOpPass.status, 200);
    const opQuickAgain = await login('operator', 'Op', '');
    assert.ok(opQuickAgain.token, 'Cleared role passcode restores quick access');

    const opWaAttempt = await req('/api/settings/whatsapp-token', {
      method: 'PUT',
      token: opQuickAgain.token,
      body: JSON.stringify({ token: 'demo-wa-token' }),
    });
    assert.equal(opWaAttempt.status, 403, 'Non-owner must be blocked from setting WhatsApp token');

    const waSet = await req<{ ok: boolean; whatsapp_live: boolean }>('/api/settings/whatsapp-token', {
      method: 'PUT',
      token: revoke.data.token,
      body: JSON.stringify({ token: 'demo-wa-token' }),
    });
    assert.equal(waSet.status, 200);
    assert.equal(waSet.data.whatsapp_live, true);

    const waClear = await req<{ ok: boolean; whatsapp_live: boolean }>('/api/settings/whatsapp-token', {
      method: 'PUT',
      token: revoke.data.token,
      body: JSON.stringify({ token: '' }),
    });
    assert.equal(waClear.status, 200);
    assert.equal(waClear.data.whatsapp_live, false);

    const resetDemo = await req<{ ok: boolean; token: string }>('/api/auth/reset-demo-password', {
      method: 'POST',
      token: revoke.data.token,
    });
    assert.equal(resetDemo.status, 200, 'Owner must be able to reset back to temporary demo password 1234');
    const demoRelogin = await login('owner', 'Owner', '1234');
    assert.ok(demoRelogin.token, '1234 must work immediately after demo password reset');

    // 12. Public farmer directory returns all farmers cleanly & supports selecting any farmer without password
    const dirRes = await req<{
      farmers: Array<{
        id: string;
        name: string;
        phone: string;
        village: string;
        village_hi: string;
        fields_count: number;
        notes?: unknown;
        credit_limit?: unknown;
      }>;
    }>('/api/auth/farmers');
    assert.equal(dirRes.status, 200);
    assert.ok(dirRes.data.farmers.length >= 10, 'Farmer directory must list all farmers, not just 3');
    assert.equal(dirRes.data.farmers[0].notes, undefined, 'Directory must not leak private notes');
    assert.equal(dirRes.data.farmers[0].credit_limit, undefined, 'Directory must not leak credit limits');

    const laterFarmer = dirRes.data.farmers[dirRes.data.farmers.length - 1];
    const laterFarmerLogin = await req<{ token: string; role: string; farmerId: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ role: 'farmer', phone: laterFarmer.phone }),
    });
    assert.equal(laterFarmerLogin.status, 200, 'Any farmer from the directory table must be able to sign in');
    assert.equal(laterFarmerLogin.data.farmerId, laterFarmer.id);

    // 13. Gemini API key management (Owner-only, never leaked in API responses or CSV/audit logs)
    const freshOp = await login('operator', 'Op', '');
    const opGeminiAttempt = await req('/api/settings/gemini-key', {
      method: 'PUT',
      token: freshOp.token,
      body: JSON.stringify({ apiKey: 'AIzaTestSecretKey12345' }),
    });
    assert.equal(opGeminiAttempt.status, 403, 'Non-owner must be blocked from setting Gemini API key');

    const badGeminiSpace = await req('/api/settings/gemini-key', {
      method: 'PUT',
      token: demoRelogin.token,
      body: JSON.stringify({ apiKey: 'AIza bad key with spaces' }),
    });
    assert.equal(badGeminiSpace.status, 400, 'Gemini key with whitespace must be rejected');

    const geminiSet = await req<{ ok: boolean; gemini_configured: boolean; status: { geminiConfigured?: boolean } }>(
      '/api/settings/gemini-key',
      {
        method: 'PUT',
        token: demoRelogin.token,
        body: JSON.stringify({ apiKey: 'AIzaTestSecretKey12345' }),
      }
    );
    assert.equal(geminiSet.status, 200);
    assert.equal(geminiSet.data.gemini_configured, true);
    assert.equal(geminiSet.data.status.geminiConfigured, true);

    const statusWithGemini = await req<Record<string, unknown>>('/api/auth/status');
    assert.equal(JSON.stringify(statusWithGemini.data).includes('AIzaTestSecretKey12345'), false);
    const stateWithGemini = await req<Record<string, unknown>>('/api/state', { token: demoRelogin.token });
    assert.equal(JSON.stringify(stateWithGemini.data).includes('AIzaTestSecretKey12345'), false);

    const geminiClear = await req<{ ok: boolean; gemini_configured: boolean }>(
      '/api/settings/gemini-key',
      {
        method: 'PUT',
        token: demoRelogin.token,
        body: JSON.stringify({ apiKey: '' }),
      }
    );
    assert.equal(geminiClear.status, 200);
    assert.equal(geminiClear.data.gemini_configured, false);

    // Restore baseline seed cleanly
    const resetEnd = await req('/api/admin/reset-seed', { method: 'POST', token: demoRelogin.token });
    assert.equal(resetEnd.status, 200);

    console.log('ALL 13 SECURITY & API INTEGRATION TEST SUITES PASSED.');
  } finally {
    if (!hadAuthFileBefore && fs.existsSync(AUTH_FILE)) {
      fs.unlinkSync(AUTH_FILE);
    }
  }
}

run().catch((err) => {
  console.error('API SECURITY & INTEGRATION TESTS FAILED:', err);
  process.exit(1);
});
