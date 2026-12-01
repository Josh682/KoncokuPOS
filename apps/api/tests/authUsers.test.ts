/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, beforeEach } from 'vitest';
import { app } from '../src/index';
import { createTestDb, type TestD1Database } from './helpers/testDb';
import { MockNotificationProvider } from '../src/providers/notification';
import type { Env } from '../src/types';

function decodeJwtPayload(token: string): Record<string, any> {
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1]) {
    throw new Error('Invalid JWT format');
  }
  const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
  return JSON.parse(Buffer.from(base64, 'base64').toString('utf8'));
}

describe('Stage 7 (M7.3) — Username/Password Auth, Silent Attendance, & Owner Cashier CRUD', () => {
  let testDb: TestD1Database;
  let mockNotification: MockNotificationProvider;
  let env: Env;
  let executionCtx: ExecutionContext;

  beforeEach(() => {
    testDb = createTestDb();
    mockNotification = new MockNotificationProvider();
    env = {
      DB: testDb.d1,
      SYSTEM_SECRET: 'test_secret_key_stage7_123456',
      NOTIFICATION_PROVIDER: 'mock',
      NOTIFICATION_PROVIDER_INSTANCE: mockNotification,
    };
    executionCtx = {
      waitUntil: (promise: Promise<unknown>) => {
        promise.catch(() => {});
      },
      passThroughOnException: () => {},
    };
  });

  const request = async (path: string, options: RequestInit = {}): Promise<Response> => {
    return app.fetch(new Request(`http://localhost${path}`, options), env, executionCtx);
  };

  const loginAs = async (username: string, password: string) => {
    return request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
  };

  describe('1. Login Username/Password & Silent Attendance', () => {
    it('logs in cashier (case-insensitive username), writes silent attendance log, and issues 12-hour token', async () => {
      const res = await loginAs('  KaSiR  ', '1234');
      expect(res.status).toBe(200);

      const data = (await res.json()) as any;
      expect(Object.keys(data).sort()).toEqual(['token', 'user']);
      expect(Object.keys(data.user).sort()).toEqual(['id', 'name', 'role', 'username']);
      expect(data.user).toEqual({
        id: '01931000-0000-7000-8000-000000000002',
        username: 'kasir',
        name: 'Kasir Utama',
        role: 'CASHIER',
      });

      // Cashier token expires in exactly 12 hours (43200s)
      const jwt = decodeJwtPayload(data.token);
      expect(jwt.exp - jwt.iat).toBe(12 * 3600);
      expect(jwt.username).toBe('kasir');

      // Silent attendance recorded in attendance_logs with attendance_id on cashier token
      expect(typeof jwt.attendance_id).toBe('string');
      const logs = testDb.sqlite
        .prepare('SELECT id, user_id, username_snapshot, name_snapshot, login_at, logout_at FROM attendance_logs')
        .all() as Array<any>;
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        id: jwt.attendance_id,
        user_id: '01931000-0000-7000-8000-000000000002',
        username_snapshot: 'kasir',
        name_snapshot: 'Kasir Utama',
        logout_at: null,
      });
      expect(typeof logs[0].login_at).toBe('number');

      // Cashier logout stamps logout_at on the matching attendance_logs row and preserves it on replay
      const logoutRes = await request('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${data.token}` },
      });
      expect(logoutRes.status).toBe(200);
      const logoutBody = (await logoutRes.json()) as any;
      expect(logoutBody.success).toBe(true);
      expect(typeof logoutBody.logout_at).toBe('number');

      const replayLogoutRes = await request('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${data.token}` },
      });
      expect(replayLogoutRes.status).toBe(200);
      const replayLogoutBody = (await replayLogoutRes.json()) as any;
      expect(replayLogoutBody.logout_at).toBe(logoutBody.logout_at);

      const updatedLog = testDb.sqlite
        .prepare('SELECT logout_at FROM attendance_logs WHERE id = ?')
        .get(jwt.attendance_id) as { logout_at: number | null };
      expect(updatedLog.logout_at).toBe(logoutBody.logout_at);
    });

    it('logs in owner without creating attendance log and issues 7-day token', async () => {
      const res = await loginAs('owner', 'owner123');
      expect(res.status).toBe(200);

      const data = (await res.json()) as any;
      expect(Object.keys(data).sort()).toEqual(['token', 'user']);
      expect(data.user.role).toBe('OWNER');

      // Owner token expires in 7 days
      const jwt = decodeJwtPayload(data.token);
      expect(jwt.exp - jwt.iat).toBe(7 * 24 * 3600);

      // Owner login & logout do not pollute cashier attendance_logs
      const ownerLogoutRes = await request('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${data.token}` },
      });
      expect(ownerLogoutRes.status).toBe(200);
      expect(await ownerLogoutRes.json()).toEqual({ success: true, logout_at: null });

      const countRow = testDb.sqlite
        .prepare('SELECT COUNT(*) as cnt FROM attendance_logs')
        .get() as { cnt: number };
      expect(countRow.cnt).toBe(0);
    });

    it('rejects unknown username, wrong password, and inactive cashier with uniform 401', async () => {
      const r1 = await loginAs('tidakada', '1234');
      const r2 = await loginAs('kasir', '9999');

      expect(r1.status).toBe(401);
      expect(r2.status).toBe(401);
      const b1 = (await r1.json()) as any;
      const b2 = (await r2.json()) as any;
      expect(b1.error.message).toBe(b2.error.message);

      // Deactivate cashier and verify login fails
      testDb.sqlite
        .prepare("UPDATE users SET is_active = 0 WHERE username = 'kasir'")
        .run();
      const r3 = await loginAs('kasir', '1234');
      expect(r3.status).toBe(401);
    });
  });

  describe('2. Owner-Only Cashier CRUD (/api/admin/users) & Attendance Report (/api/admin/attendance)', () => {
    it('blocks unauthenticated and CASHIER requests with 401 / 403', async () => {
      const noAuth = await request('/api/admin/users');
      expect(noAuth.status).toBe(401);

      const cashierLogin = await (await loginAs('kasir', '1234')).json() as any;
      const cashierForbidden = await request('/api/admin/users', {
        headers: { Authorization: `Bearer ${cashierLogin.token}` },
      });
      expect(cashierForbidden.status).toBe(403);

      const attendanceForbidden = await request('/api/admin/attendance', {
        headers: { Authorization: `Bearer ${cashierLogin.token}` },
      });
      expect(attendanceForbidden.status).toBe(403);
    });

    it('allows Owner to create, list, update (including 4-digit password), and prevents touching OWNER accounts', async () => {
      const ownerLogin = await (await loginAs('owner', 'owner123')).json() as any;
      const ownerHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerLogin.token}`,
      };

      // Rejects non-4-digit password for cashier
      const badPassRes = await request('/api/admin/users', {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({ username: 'kasir.budi', password: 'password123', name: 'Budi' }),
      });
      expect(badPassRes.status).toBe(400);

      // Creates new cashier with 4-digit password
      const createRes = await request('/api/admin/users', {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({ username: 'Kasir.Budi', password: '5678', name: 'Budi Santoso' }),
      });
      expect(createRes.status).toBe(201);
      const created = (await createRes.json()) as any;
      expect(created.user.username).toBe('kasir.budi');
      expect(created.user.role).toBe('CASHIER');
      expect(created.user).not.toHaveProperty('password_hash');
      expect(created.user).not.toHaveProperty('pin_hash');

      // Duplicate username (case-insensitive) -> 409
      const dupRes = await request('/api/admin/users', {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({ username: 'KASIR.BUDI', password: '1111', name: 'Budi Lain' }),
      });
      expect(dupRes.status).toBe(409);
      expect(((await dupRes.json()) as any).error.code).toBe('USERNAME_ALREADY_EXISTS');

      // Newly created cashier can log in immediately
      const newCashierLogin = await loginAs('kasir.budi', '5678');
      expect(newCashierLogin.status).toBe(200);

      // Owner updates cashier password and name
      const patchRes = await request(`/api/admin/users/${created.user.id}`, {
        method: 'PATCH',
        headers: ownerHeaders,
        body: JSON.stringify({ name: 'Budi Barista', password: '4321' }),
      });
      expect(patchRes.status).toBe(200);
      const patched = (await patchRes.json()) as any;
      expect(patched.user.name).toBe('Budi Barista');
      expect(patched.user).not.toHaveProperty('password_hash');

      // Old password fails, new password succeeds
      expect((await loginAs('kasir.budi', '5678')).status).toBe(401);
      expect((await loginAs('kasir.budi', '4321')).status).toBe(200);

      // Cannot edit or delete OWNER account
      const patchOwnerRes = await request('/api/admin/users/01931000-0000-7000-8000-000000000001', {
        method: 'PATCH',
        headers: ownerHeaders,
        body: JSON.stringify({ name: 'Hacked Owner' }),
      });
      expect(patchOwnerRes.status).toBe(404);

      const delOwnerRes = await request('/api/admin/users/01931000-0000-7000-8000-000000000001', {
        method: 'DELETE',
        headers: ownerHeaders,
      });
      expect(delOwnerRes.status).toBe(404);

      // List users returns only CASHIER accounts and includes last_login_at
      const listRes = await request('/api/admin/users', {
        headers: { Authorization: `Bearer ${ownerLogin.token}` },
      });
      expect(listRes.status).toBe(200);
      const listData = (await listRes.json()) as any;
      expect(listData.users.every((u: any) => u.role === 'CASHIER')).toBe(true);
      const budiEntry = listData.users.find((u: any) => u.id === created.user.id);
      expect(typeof budiEntry.last_login_at).toBe('number');
    });

    it('hard-deletes cashier with zero history and soft-deletes cashier with history', async () => {
      const ownerLogin = await (await loginAs('owner', 'owner123')).json() as any;
      const ownerHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerLogin.token}`,
      };

      // Cashier A: never logs in, zero history -> hard delete
      const resA = await request('/api/admin/users', {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({ username: 'kasir.temp', password: '2222', name: 'Kasir Temp' }),
      });
      const cashierA = ((await resA.json()) as any).user;

      const delARes = await request(`/api/admin/users/${cashierA.id}`, {
        method: 'DELETE',
        headers: ownerHeaders,
      });
      expect(delARes.status).toBe(200);
      expect(await delARes.json()).toEqual({
        deleted: true,
        deactivated: false,
        id: cashierA.id,
      });
      const rowA = testDb.sqlite.prepare('SELECT id FROM users WHERE id = ?').get(cashierA.id);
      expect(rowA).toBeUndefined();

      // Cashier B: logs in once (creates attendance_logs history) -> soft delete
      const resB = await request('/api/admin/users', {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({ username: 'kasir.history', password: '3333', name: 'Kasir Histori' }),
      });
      const cashierB = ((await resB.json()) as any).user;
      expect((await loginAs('kasir.history', '3333')).status).toBe(200);

      const delBRes = await request(`/api/admin/users/${cashierB.id}`, {
        method: 'DELETE',
        headers: ownerHeaders,
      });
      expect(delBRes.status).toBe(200);
      const delBData = (await delBRes.json()) as any;
      expect(delBData.deleted).toBe(false);
      expect(delBData.deactivated).toBe(true);
      expect(delBData.user.is_active).toBe(0);

      // Soft-deleted cashier cannot log in anymore
      expect((await loginAs('kasir.history', '3333')).status).toBe(401);
    });

    it('filters attendance logs by user_id and time range', async () => {
      const ownerLogin = await (await loginAs('owner', 'owner123')).json() as any;
      const ownerHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerLogin.token}`,
      };

      const resB = await request('/api/admin/users', {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({ username: 'kasir.dua', password: '7777', name: 'Kasir Dua' }),
      });
      const cashier2 = ((await resB.json()) as any).user;

      await loginAs('kasir', '1234');
      const cashier2Login = (await (await loginAs('kasir.dua', '7777')).json()) as any;
      await request('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${cashier2Login.token}` },
      });

      const allRes = await request('/api/admin/attendance', {
        headers: { Authorization: `Bearer ${ownerLogin.token}` },
      });
      expect(allRes.status).toBe(200);
      const allData = (await allRes.json()) as any;
      expect(allData.logs).toHaveLength(2);

      const filteredRes = await request(`/api/admin/attendance?user_id=${cashier2.id}`, {
        headers: { Authorization: `Bearer ${ownerLogin.token}` },
      });
      expect(filteredRes.status).toBe(200);
      const filteredData = (await filteredRes.json()) as any;
      expect(filteredData.logs).toHaveLength(1);
      expect(filteredData.logs[0].username_snapshot).toBe('kasir.dua');
      expect(typeof filteredData.logs[0].logout_at).toBe('number');
    });

    it('allows logged-in OWNER to read profile, update name/username without OTP, and strictly enforces 6-digit Telegram OTP for password changes', async () => {
      const ownerLogin = (await (await loginAs('owner', 'owner123')).json()) as any;
      const ownerHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerLogin.token}`,
      };
      const cashierLogin = (await (await loginAs('kasir', '1234')).json()) as any;

      // Read own profile
      const getRes = await request('/api/admin/owner/profile', { headers: ownerHeaders });
      expect(getRes.status).toBe(200);
      const getData = (await getRes.json()) as any;
      expect(getData.profile.username).toBe('owner');
      expect(getData.profile.role).toBe('OWNER');

      // CASHIER is blocked from requesting owner password OTP
      const cashierOtpRes = await request('/api/admin/owner/profile/password-otp', {
        method: 'POST',
        headers: { Authorization: `Bearer ${cashierLogin.token}` },
      });
      expect(cashierOtpRes.status).toBe(403);

      // Update name/username ONLY succeeds without OTP and does not revoke session
      const nameUpdateRes = await request('/api/admin/owner/profile', {
        method: 'PATCH',
        headers: ownerHeaders,
        body: JSON.stringify({ name: 'Owner Kedai' }),
      });
      expect(nameUpdateRes.status).toBe(200);
      expect(((await nameUpdateRes.json()) as any).profile.name).toBe('Owner Kedai');

      // Attempting to change password WITHOUT Telegram OTP is rejected cleanly (400)
      const noOtpRes = await request('/api/admin/owner/profile', {
        method: 'PATCH',
        headers: ownerHeaders,
        body: JSON.stringify({ password: 'newpass99' }),
      });
      expect(noOtpRes.status).toBe(400);

      // Request 6-digit OTP via Telegram
      const otpReq1 = await request('/api/admin/owner/profile/password-otp', {
        method: 'POST',
        headers: ownerHeaders,
      });
      expect(otpReq1.status).toBe(201);
      const otpBody1 = (await otpReq1.json()) as any;
      expect(otpBody1).not.toHaveProperty('otpCode');
      expect(otpBody1).not.toHaveProperty('plainOtpCode');
      expect(typeof otpBody1.otpRequestId).toBe('string');
      expect(mockNotification.sentOwnerPasswordOtps).toHaveLength(1);
      expect(mockNotification.sentOwnerPasswordOtps[0]!.plainOtpCode).toMatch(/^\d{6}$/);

      // Requesting a second OTP expires the first one automatically
      const otpReq2 = await request('/api/admin/owner/profile/password-otp', {
        method: 'POST',
        headers: ownerHeaders,
      });
      expect(otpReq2.status).toBe(201);
      const otpBody2 = (await otpReq2.json()) as any;
      expect(mockNotification.sentOwnerPasswordOtps).toHaveLength(2);
      const validOtpCode = mockNotification.sentOwnerPasswordOtps[1]!.plainOtpCode;

      const oldOtpRow = testDb.sqlite
        .prepare('SELECT status FROM owner_password_otp_requests WHERE id = ?')
        .get(otpBody1.otpRequestId) as { status: string };
      expect(oldOtpRow.status).toBe('EXPIRED');

      // Wrong OTP code fails (400) and locks out on 5th failed attempt (429)
      const wrongCode = validOtpCode === '000000' ? '111111' : '000000';
      for (let i = 1; i <= 4; i++) {
        const wrongRes = await request('/api/admin/owner/profile', {
          method: 'PATCH',
          headers: ownerHeaders,
          body: JSON.stringify({
            password: 'newpass99',
            otp_request_id: otpBody2.otpRequestId,
            otp_code: wrongCode,
          }),
        });
        expect(wrongRes.status).toBe(400);
      }
      const lockoutRes = await request('/api/admin/owner/profile', {
        method: 'PATCH',
        headers: ownerHeaders,
        body: JSON.stringify({
          password: 'newpass99',
          otp_request_id: otpBody2.otpRequestId,
          otp_code: wrongCode,
        }),
      });
      expect(lockoutRes.status).toBe(429);

      // Request OTP #3, simulate expiration -> 410 OWNER_PASSWORD_OTP_EXPIRED
      const otpReq3 = await request('/api/admin/owner/profile/password-otp', {
        method: 'POST',
        headers: ownerHeaders,
      });
      const otpBody3 = (await otpReq3.json()) as any;
      const otpCode3 = mockNotification.sentOwnerPasswordOtps[2]!.plainOtpCode;
      testDb.sqlite
        .prepare('UPDATE owner_password_otp_requests SET expires_at = ? WHERE id = ?')
        .run(Date.now() - 1000, otpBody3.otpRequestId);

      const expiredRes = await request('/api/admin/owner/profile', {
        method: 'PATCH',
        headers: ownerHeaders,
        body: JSON.stringify({
          password: 'newpass99',
          otp_request_id: otpBody3.otpRequestId,
          otp_code: otpCode3,
        }),
      });
      expect(expiredRes.status).toBe(410);

      // Request fresh OTP #4 and complete password + username + name update
      const otpReq4 = await request('/api/admin/owner/profile/password-otp', {
        method: 'POST',
        headers: ownerHeaders,
      });
      expect(otpReq4.status).toBe(201);
      const otpBody4 = (await otpReq4.json()) as any;
      const otpCode4 = mockNotification.sentOwnerPasswordOtps[3]!.plainOtpCode;

      const patchRes = await request('/api/admin/owner/profile', {
        method: 'PATCH',
        headers: ownerHeaders,
        body: JSON.stringify({
          username: 'owner.utama',
          password: 'newpass99',
          name: 'Owner Baru',
          otp_request_id: otpBody4.otpRequestId,
          otp_code: otpCode4,
        }),
      });
      expect(patchRes.status).toBe(200);
      const patchData = (await patchRes.json()) as any;
      expect(patchData.profile.username).toBe('owner.utama');
      expect(patchData.profile.name).toBe('Owner Baru');
      expect(typeof patchData.token).toBe('string');

      // Replaying the same consumed OTP fails (409 OTP_ALREADY_USED) even with fresh token
      const replayRes = await request('/api/admin/owner/profile', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${patchData.token}`,
        },
        body: JSON.stringify({
          password: 'anotherpass',
          otp_request_id: otpBody4.otpRequestId,
          otp_code: otpCode4,
        }),
      });
      expect(replayRes.status).toBe(409);

      // Previous JWT is revoked immediately (401); fresh token continues working (200)
      expect((await request('/api/admin/owner/profile', { headers: ownerHeaders })).status).toBe(401);
      expect(
        (
          await request('/api/admin/owner/profile', {
            headers: { Authorization: `Bearer ${patchData.token}` },
          })
        ).status
      ).toBe(200);

      // Old password fails, new username + new password succeeds
      expect((await loginAs('owner', 'owner123')).status).toBe(401);
      expect((await loginAs('owner.utama', 'newpass99')).status).toBe(200);
    });

    it('immediately rejects existing JWTs when cashier is deactivated or password changed', async () => {
      const ownerLogin = (await (await loginAs('owner', 'owner123')).json()) as any;
      const ownerHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerLogin.token}`,
      };

      const createRes = await request('/api/admin/users', {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({ username: 'kasir.revoke', password: '1122', name: 'Kasir Revoke' }),
      });
      expect(createRes.status).toBe(201);
      const cashierId = ((await createRes.json()) as any).user.id;

      const login1 = (await (await loginAs('kasir.revoke', '1122')).json()) as any;
      expect(
        (
          await request('/api/catalog/sync', {
            headers: { Authorization: `Bearer ${login1.token}` },
          })
        ).status
      ).toBe(200);

      // Password change invalidates login1 token immediately
      await request(`/api/admin/users/${cashierId}`, {
        method: 'PATCH',
        headers: ownerHeaders,
        body: JSON.stringify({ password: '3344' }),
      });
      expect(
        (
          await request('/api/catalog/sync', {
            headers: { Authorization: `Bearer ${login1.token}` },
          })
        ).status
      ).toBe(401);

      // New login works until deactivated
      const login2 = (await (await loginAs('kasir.revoke', '3344')).json()) as any;
      expect(
        (
          await request('/api/catalog/sync', {
            headers: { Authorization: `Bearer ${login2.token}` },
          })
        ).status
      ).toBe(200);

      await request(`/api/admin/users/${cashierId}`, {
        method: 'PATCH',
        headers: ownerHeaders,
        body: JSON.stringify({ is_active: 0 }),
      });
      expect(
        (
          await request('/api/catalog/sync', {
            headers: { Authorization: `Bearer ${login2.token}` },
          })
        ).status
      ).toBe(401);
    });
  });
});
