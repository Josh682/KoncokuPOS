import { Hono } from 'hono';
import {
  AdminCreateUserSchema,
  AdminUpdateOwnerProfileSchema,
  AdminUpdateUserSchema,
  AttendanceQuerySchema,
  hashPassword,
  hashOtp,
  generateOtp6,
  generateUUIDv7,
  type PublicUser,
  type AttendanceLogEntity,
  type OwnerPasswordOtpRequestEntity,
} from '@koncoku/shared';
import type { AppContext } from '../types';
import {
  computeTokenExpiresInSeconds,
  createAuthToken,
  resolveJwtSecret,
} from '../middleware/auth';
import { getNotificationProvider } from '../providers/notification';
import { errorResponse } from '../utils/errors';

export const adminUsersRouter = new Hono<AppContext>();
const MAX_OWNER_OTP_ATTEMPTS = 5;
const OWNER_PASSWORD_OTP_TTL_MS = 300_000; // 5 menit (selaras dengan mekanisme void)

function isUniqueUsernameError(err: unknown): boolean {
  const msg = String((err as Error)?.message || '');
  return msg.includes('UNIQUE constraint failed') && msg.toLowerCase().includes('username');
}

/**
 * GET /api/admin/users
 * Lists all CASHIER accounts (with last_login_at from attendance_logs). Never exposes password_hash/pin_hash.
 */
adminUsersRouter.get('/users', async (c) => {
  const result = await c.env.DB
    .prepare(
      `SELECT u.id, u.username, u.name, u.role, u.is_active, u.created_at,
              (SELECT MAX(a.login_at) FROM attendance_logs a WHERE a.user_id = u.id) as last_login_at
       FROM users u
       WHERE u.role = 'CASHIER'
       ORDER BY u.is_active DESC, u.created_at DESC`
    )
    .all<PublicUser>();

  return c.json({
    users: result.results || [],
  });
});

/**
 * POST /api/admin/users
 * Creates a new CASHIER account (4-digit numeric password). OWNER-only.
 */
adminUsersRouter.post('/users', async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return errorResponse(c, 400, 'VALIDATION_ERROR', 'Format JSON request tidak valid');
  }

  const parsed = AdminCreateUserSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(
      c,
      400,
      'VALIDATION_ERROR',
      parsed.error.errors[0]?.message || 'Data akun kasir tidak valid',
      parsed.error.flatten().fieldErrors
    );
  }

  const { username, password, name } = parsed.data;

  const existing = await c.env.DB
    .prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE')
    .bind(username)
    .first<{ id: string }>();

  if (existing) {
    return errorResponse(
      c,
      409,
      'USERNAME_ALREADY_EXISTS',
      `Username '${username}' sudah digunakan oleh akun lain`,
      { username }
    );
  }

  const now = Date.now();
  const id = generateUUIDv7();
  const passwordHash = await hashPassword(password);

  try {
    await c.env.DB
      .prepare(
        `INSERT INTO users (id, username, name, role, password_hash, pin_hash, is_active, created_at)
         VALUES (?, ?, ?, 'CASHIER', ?, '', 1, ?)`
      )
      .bind(id, username, name, passwordHash, now)
      .run();
  } catch (err: unknown) {
    if (isUniqueUsernameError(err)) {
      return errorResponse(
        c,
        409,
        'USERNAME_ALREADY_EXISTS',
        `Username '${username}' sudah digunakan oleh akun lain`,
        { username }
      );
    }
    throw err;
  }

  const createdUser: PublicUser = {
    id,
    username,
    name,
    role: 'CASHIER',
    is_active: 1,
    created_at: now,
    last_login_at: null,
  };

  return c.json({ user: createdUser }, 201);
});

/**
 * PATCH /api/admin/users/:id
 * Updates a CASHIER account (username, name, 4-digit password, is_active). Rejects OWNER targets.
 */
adminUsersRouter.patch('/users/:id', async (c) => {
  const userId = c.req.param('id');
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return errorResponse(c, 400, 'VALIDATION_ERROR', 'Format JSON request tidak valid');
  }

  const parsed = AdminUpdateUserSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(
      c,
      400,
      'VALIDATION_ERROR',
      parsed.error.errors[0]?.message || 'Data pembaruan kasir tidak valid',
      parsed.error.flatten().fieldErrors
    );
  }

  const existing = await c.env.DB
    .prepare(
      `SELECT id, username, name, role, password_hash, is_active, created_at
       FROM users
       WHERE id = ? AND role = 'CASHIER'`
    )
    .bind(userId)
    .first<{
      id: string;
      username: string;
      name: string;
      role: 'CASHIER';
      password_hash: string;
      is_active: 0 | 1;
      created_at: number;
    }>();

  if (!existing) {
    return errorResponse(c, 404, 'USER_NOT_FOUND', 'Akun kasir tidak ditemukan', { user_id: userId });
  }

  const data = parsed.data;
  const nextUsername = data.username ?? existing.username;
  const nextName = data.name ?? existing.name;
  const nextIsActive = data.is_active ?? existing.is_active;

  if (data.username && data.username !== existing.username) {
    const conflict = await c.env.DB
      .prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE AND id != ?')
      .bind(data.username, userId)
      .first<{ id: string }>();

    if (conflict) {
      return errorResponse(
        c,
        409,
        'USERNAME_ALREADY_EXISTS',
        `Username '${data.username}' sudah digunakan oleh akun lain`,
        { username: data.username }
      );
    }
  }

  const nextPasswordHash = data.password
    ? await hashPassword(data.password)
    : existing.password_hash;
  const shouldRevokeSessions = Boolean(data.password) || nextIsActive === 0;

  try {
    await c.env.DB
      .prepare(
        `UPDATE users
         SET username = ?, name = ?, password_hash = ?, is_active = ?
             ${shouldRevokeSessions ? ', token_version = token_version + 1' : ''}
         WHERE id = ? AND role = 'CASHIER'`
      )
      .bind(nextUsername, nextName, nextPasswordHash, nextIsActive, userId)
      .run();
  } catch (err: unknown) {
    if (isUniqueUsernameError(err)) {
      return errorResponse(
        c,
        409,
        'USERNAME_ALREADY_EXISTS',
        `Username '${nextUsername}' sudah digunakan oleh akun lain`,
        { username: nextUsername }
      );
    }
    throw err;
  }

  const lastLoginRow = await c.env.DB
    .prepare('SELECT MAX(login_at) as last_login_at FROM attendance_logs WHERE user_id = ?')
    .bind(userId)
    .first<{ last_login_at: number | null }>();

  const updatedUser: PublicUser = {
    id: existing.id,
    username: nextUsername,
    name: nextName,
    role: 'CASHIER',
    is_active: nextIsActive,
    created_at: existing.created_at,
    last_login_at: lastLoginRow?.last_login_at ?? null,
  };

  return c.json({ user: updatedUser });
});

/**
 * DELETE /api/admin/users/:id
 * Hard-deletes a CASHIER with zero ledger history; soft-deletes (is_active = 0) if history exists.
 */
adminUsersRouter.delete('/users/:id', async (c) => {
  const userId = c.req.param('id');

  const existing = await c.env.DB
    .prepare(
      `SELECT id, username, name, role, is_active, created_at
       FROM users
       WHERE id = ? AND role = 'CASHIER'`
    )
    .bind(userId)
    .first<PublicUser>();

  if (!existing) {
    return errorResponse(c, 404, 'USER_NOT_FOUND', 'Akun kasir tidak ditemukan', { user_id: userId });
  }

  const historyRow = await c.env.DB
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM transactions WHERE cashier_id = ?) +
        (SELECT COUNT(*) FROM void_requests WHERE requested_by = ?) +
        (SELECT COUNT(*) FROM inventory_logs WHERE created_by = ?) +
        (SELECT COUNT(*) FROM attendance_logs WHERE user_id = ?) +
        (SELECT COUNT(*) FROM expenses WHERE created_by = ?) +
        (SELECT COUNT(*) FROM receivable_payments WHERE created_by = ?) +
        (SELECT COUNT(*) FROM due_date_logs WHERE changed_by = ?) AS history_count`
    )
    .bind(userId, userId, userId, userId, userId, userId, userId)
    .first<{ history_count: number }>();

  const hasHistory = (historyRow?.history_count ?? 0) > 0;

  if (hasHistory) {
    await c.env.DB
      .prepare(
        `UPDATE users
         SET is_active = 0, token_version = token_version + 1
         WHERE id = ? AND role = 'CASHIER'`
      )
      .bind(userId)
      .run();

    return c.json({
      deleted: false,
      deactivated: true,
      user: {
        ...existing,
        is_active: 0 as const,
      },
    });
  }

  await c.env.DB
    .prepare("DELETE FROM users WHERE id = ? AND role = 'CASHIER'")
    .bind(userId)
    .run();

  return c.json({
    deleted: true,
    deactivated: false,
    id: userId,
  });
});

/**
 * GET /api/admin/attendance
 * Lists cashier login attendance logs (Owner-only).
 */
adminUsersRouter.get('/attendance', async (c) => {
  const queryResult = AttendanceQuerySchema.safeParse({
    from: c.req.query('from'),
    to: c.req.query('to'),
    user_id: c.req.query('user_id'),
  });

  if (!queryResult.success) {
    return errorResponse(
      c,
      400,
      'VALIDATION_ERROR',
      'Parameter filter absensi tidak valid',
      queryResult.error.flatten().fieldErrors
    );
  }

  const now = Date.now();
  const from = queryResult.data.from ?? now - 7 * 24 * 60 * 60 * 1000;
  const to = queryResult.data.to ?? now;
  const userId = queryResult.data.user_id?.trim();

  const result = userId
    ? await c.env.DB
        .prepare(
          `SELECT id, user_id, username_snapshot, name_snapshot, login_at, logout_at
           FROM attendance_logs
           WHERE login_at >= ? AND login_at <= ? AND user_id = ?
           ORDER BY login_at DESC
           LIMIT 500`
        )
        .bind(from, to, userId)
        .all<AttendanceLogEntity>()
    : await c.env.DB
        .prepare(
          `SELECT id, user_id, username_snapshot, name_snapshot, login_at, logout_at
           FROM attendance_logs
           WHERE login_at >= ? AND login_at <= ?
           ORDER BY login_at DESC
           LIMIT 500`
        )
        .bind(from, to)
        .all<AttendanceLogEntity>();

  return c.json({
    logs: result.results || [],
  });
});

/**
 * GET /api/admin/owner/profile
 * Returns the currently logged-in OWNER profile (read-only self).
 */
adminUsersRouter.get('/owner/profile', async (c) => {
  const currentUser = c.get('user');
  if (!currentUser) {
    return errorResponse(c, 401, 'UNAUTHORIZED', 'Sesi tidak ditemukan');
  }

  const profile = await c.env.DB
    .prepare(
      `SELECT id, username, name, role, is_active, created_at
       FROM users
       WHERE id = ? AND role = 'OWNER'`
    )
    .bind(currentUser.id)
    .first<PublicUser>();

  if (!profile) {
    return errorResponse(c, 404, 'USER_NOT_FOUND', 'Profil owner tidak ditemukan');
  }

  return c.json({ profile });
});

/**
 * POST /api/admin/owner/profile/password-otp
 * Generates a 6-digit OTP, stores its SHA-256 hash in owner_password_otp_requests (5m TTL),
 * and sends the code to Owner via Telegram before allowing password updates.
 */
adminUsersRouter.post('/owner/profile/password-otp', async (c) => {
  const currentUser = c.get('user');
  if (!currentUser) {
    return errorResponse(c, 401, 'UNAUTHORIZED', 'Sesi tidak ditemukan');
  }

  const existing = await c.env.DB
    .prepare(
      `SELECT id, username, name, role, is_active, created_at
       FROM users
       WHERE id = ? AND role = 'OWNER' AND is_active = 1`
    )
    .bind(currentUser.id)
    .first<PublicUser>();

  if (!existing) {
    return errorResponse(c, 404, 'USER_NOT_FOUND', 'Profil owner tidak ditemukan');
  }

  if (
    c.env.NODE_ENV === 'production' &&
    !c.env.NOTIFICATION_PROVIDER_INSTANCE &&
    (!c.env.TELEGRAM_BOT_TOKEN || !c.env.TELEGRAM_OWNER_CHAT_ID)
  ) {
    return errorResponse(
      c,
      503,
      'TELEGRAM_NOT_CONFIGURED',
      'Bot Telegram Owner belum dikonfigurasi sehingga kode OTP tidak dapat dikirim'
    );
  }

  const otpCode = generateOtp6();
  const otpHash = await hashOtp(otpCode);
  const now = Date.now();
  const expiresAt = now + OWNER_PASSWORD_OTP_TTL_MS;
  const otpRequestId = generateUUIDv7();

  await c.env.DB.batch([
    c.env.DB
      .prepare(
        `UPDATE owner_password_otp_requests
         SET status = 'EXPIRED', resolved_at = ?
         WHERE user_id = ? AND status = 'PENDING'`
      )
      .bind(now, existing.id),
    c.env.DB
      .prepare(
        `INSERT INTO owner_password_otp_requests (
           id, user_id, otp_hash, otp_attempts, status, expires_at, created_at
         ) VALUES (?, ?, ?, 0, 'PENDING', ?, ?)`
      )
      .bind(otpRequestId, existing.id, otpHash, expiresAt, now),
  ]);

  const notificationProvider =
    c.get('notificationProvider') || getNotificationProvider(c.env);
  await notificationProvider.sendOwnerPasswordOtp({
    ownerName: existing.name,
    ownerUsername: existing.username,
    plainOtpCode: otpCode,
    expiresAt,
  });

  // NEVER expose plainOtpCode in the HTTP response!
  return c.json(
    {
      otpRequestId,
      expiresAt,
    },
    201
  );
});

/**
 * PATCH /api/admin/owner/profile
 * Updates the currently logged-in OWNER's own username, name, and/or password.
 * Changing password strictly requires a valid 6-digit OTP delivered via Telegram.
 */
adminUsersRouter.patch('/owner/profile', async (c) => {
  const currentUser = c.get('user');
  if (!currentUser) {
    return errorResponse(c, 401, 'UNAUTHORIZED', 'Sesi tidak ditemukan');
  }

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return errorResponse(c, 400, 'VALIDATION_ERROR', 'Format JSON request tidak valid');
  }

  const parsed = AdminUpdateOwnerProfileSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(
      c,
      400,
      'VALIDATION_ERROR',
      parsed.error.errors[0]?.message || 'Data pembaruan profil owner tidak valid',
      parsed.error.flatten().fieldErrors
    );
  }

  const existing = await c.env.DB
    .prepare(
      `SELECT id, username, name, role, is_active, created_at, token_version
       FROM users
       WHERE id = ? AND role = 'OWNER'`
    )
    .bind(currentUser.id)
    .first<PublicUser & { token_version?: number }>();

  if (!existing) {
    return errorResponse(c, 404, 'USER_NOT_FOUND', 'Profil owner tidak ditemukan');
  }

  const updates = parsed.data;

  if (updates.username && updates.username !== existing.username) {
    const dup = await c.env.DB
      .prepare('SELECT id FROM users WHERE lower(username) = lower(?) AND id != ?')
      .bind(updates.username, currentUser.id)
      .first<{ id: string }>();

    if (dup) {
      return errorResponse(
        c,
        409,
        'USERNAME_ALREADY_EXISTS',
        `Username '${updates.username}' sudah digunakan`,
        { username: updates.username }
      );
    }
  }

  let verifiedOtp: { requestId: string; otpHash: string; now: number } | null = null;
  if (updates.password !== undefined) {
    if (!updates.otp_request_id || !updates.otp_code) {
      return errorResponse(
        c,
        400,
        'OTP_REQUIRED',
        'Kode OTP 6 digit dari Telegram wajib dimasukkan untuk mengganti password owner'
      );
    }

    const otpReq = await c.env.DB
      .prepare(
        `SELECT * FROM owner_password_otp_requests
         WHERE id = ? AND user_id = ?`
      )
      .bind(updates.otp_request_id, existing.id)
      .first<OwnerPasswordOtpRequestEntity>();

    if (!otpReq) {
      return errorResponse(
        c,
        404,
        'NOT_FOUND',
        'Permohonan OTP ganti password tidak ditemukan. Silakan minta kode baru.'
      );
    }

    if (otpReq.status === 'APPROVED') {
      return errorResponse(
        c,
        409,
        'OTP_ALREADY_USED',
        'Kode OTP sudah pernah digunakan. Silakan minta kode baru.'
      );
    }

    const now = Date.now();
    if (otpReq.status === 'EXPIRED' || now > otpReq.expires_at) {
      if (otpReq.status === 'PENDING') {
        await c.env.DB
          .prepare(
            `UPDATE owner_password_otp_requests
             SET status = 'EXPIRED', resolved_at = ?
             WHERE id = ? AND status = 'PENDING'`
          )
          .bind(now, otpReq.id)
          .run();
      }
      return errorResponse(
        c,
        410,
        'OWNER_PASSWORD_OTP_EXPIRED',
        'Kode OTP telah kedaluwarsa (batas waktu 5 menit). Silakan kirim ulang kode OTP.'
      );
    }

    if (otpReq.status === 'REJECTED') {
      return errorResponse(
        c,
        429,
        'TOO_MANY_ATTEMPTS',
        'Terlalu banyak percobaan OTP salah. Silakan kirim ulang kode OTP.'
      );
    }

    if (otpReq.status !== 'PENDING') {
      return errorResponse(
        c,
        400,
        'VALIDATION_ERROR',
        `Permohonan OTP berstatus '${otpReq.status}' tidak dapat diproses`
      );
    }

    const inputHash = await hashOtp(updates.otp_code);
    if (inputHash !== otpReq.otp_hash) {
      const attemptRow = await c.env.DB
        .prepare(
          `UPDATE owner_password_otp_requests
           SET otp_attempts = otp_attempts + 1
           WHERE id = ? AND status = 'PENDING'
           RETURNING otp_attempts`
        )
        .bind(otpReq.id)
        .first<{ otp_attempts: number }>();

      const attempts = attemptRow?.otp_attempts ?? 1;
      if (attempts >= MAX_OWNER_OTP_ATTEMPTS) {
        await c.env.DB
          .prepare(
            `UPDATE owner_password_otp_requests
             SET status = 'REJECTED', resolved_at = ?
             WHERE id = ? AND status = 'PENDING'`
          )
          .bind(now, otpReq.id)
          .run();
        return errorResponse(
          c,
          429,
          'TOO_MANY_ATTEMPTS',
          'Terlalu banyak percobaan OTP salah. Silakan minta kode OTP baru.'
        );
      }

      return errorResponse(
        c,
        400,
        'INVALID_OTP',
        `Kode OTP yang dimasukkan tidak sesuai (sisa percobaan: ${MAX_OWNER_OTP_ATTEMPTS - attempts})`
      );
    }

    verifiedOtp = { requestId: otpReq.id, otpHash: otpReq.otp_hash, now };
  }

  const setClauses: string[] = [];
  const bindings: unknown[] = [];

  if (updates.username !== undefined) {
    setClauses.push('username = ?');
    bindings.push(updates.username);
  }
  if (updates.name !== undefined) {
    setClauses.push('name = ?');
    bindings.push(updates.name);
  }
  let nextTokenVersion = existing.token_version ?? 1;
  if (updates.password !== undefined) {
    const newHash = await hashPassword(updates.password);
    setClauses.push('password_hash = ?', 'token_version = token_version + 1');
    bindings.push(newHash);
    nextTokenVersion += 1;
  }

  try {
    if (verifiedOtp) {
      const batchResults = await c.env.DB.batch([
        c.env.DB
          .prepare(
            `UPDATE users
             SET ${setClauses.join(', ')}
             WHERE id = ? AND role = 'OWNER'
               AND EXISTS (
                 SELECT 1 FROM owner_password_otp_requests
                 WHERE id = ? AND user_id = ? AND status = 'PENDING'
                   AND expires_at >= ? AND otp_hash = ?
               )`
          )
          .bind(
            ...bindings,
            currentUser.id,
            verifiedOtp.requestId,
            existing.id,
            verifiedOtp.now,
            verifiedOtp.otpHash
          ),
        c.env.DB
          .prepare(
            `UPDATE owner_password_otp_requests
             SET status = 'APPROVED', resolved_at = ?
             WHERE id = ? AND user_id = ? AND status = 'PENDING'
               AND expires_at >= ? AND otp_hash = ?`
          )
          .bind(
            verifiedOtp.now,
            verifiedOtp.requestId,
            existing.id,
            verifiedOtp.now,
            verifiedOtp.otpHash
          ),
      ]);

      if ((batchResults[1]?.meta?.changes ?? 0) === 0) {
        return errorResponse(
          c,
          409,
          'OTP_ALREADY_USED',
          'Kode OTP sudah digunakan atau tidak lagi berlaku. Silakan minta kode baru.'
        );
      }
    } else {
      await c.env.DB
        .prepare(`UPDATE users SET ${setClauses.join(', ')} WHERE id = ? AND role = 'OWNER'`)
        .bind(...bindings, currentUser.id)
        .run();
    }
  } catch (err: unknown) {
    if (isUniqueUsernameError(err)) {
      return errorResponse(
        c,
        409,
        'USERNAME_ALREADY_EXISTS',
        `Username '${updates.username || ''}' sudah digunakan`,
        { username: updates.username }
      );
    }
    throw err;
  }

  const updated: PublicUser = {
    id: existing.id,
    username: updates.username ?? existing.username,
    name: updates.name ?? existing.name,
    role: 'OWNER',
    is_active: existing.is_active,
    created_at: existing.created_at,
  };

  let freshToken: string | undefined;
  if (updates.password !== undefined) {
    const secret = resolveJwtSecret(c.env);
    freshToken = await createAuthToken(
      {
        id: updated.id,
        username: updated.username,
        name: updated.name,
        role: 'OWNER',
        token_version: nextTokenVersion,
      },
      secret,
      computeTokenExpiresInSeconds('OWNER')
    );
  }

  return c.json({
    profile: updated,
    ...(freshToken ? { token: freshToken } : {}),
  });
});
