import { Hono } from 'hono';
import {
  LoginRequestSchema,
  verifyPassword,
  generateUUIDv7,
  type UserEntity,
} from '@koncoku/shared';
import type { AppContext } from '../types';
import { errorResponse } from '../utils/errors';
import {
  createAuthToken,
  computeTokenExpiresInSeconds,
  resolveJwtSecret,
  requireAuth,
} from '../middleware/auth';

// Dummy PBKDF2 hash (10,000 iterations) to keep timing uniform when username does not exist
const DUMMY_PASSWORD_HASH =
  'pbkdf2_sha256$10000$00000000000000000000000000000000$0000000000000000000000000000000000000000000000000000000000000000';

export const authRouter = new Hono<AppContext>();

authRouter.post('/login', async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return errorResponse(c, 400, 'VALIDATION_ERROR', 'Format JSON request tidak valid');
  }

  const parseResult = LoginRequestSchema.safeParse(body);
  if (!parseResult.success) {
    return errorResponse(
      c,
      400,
      'VALIDATION_ERROR',
      parseResult.error.errors[0]?.message || 'Data login tidak valid',
      { errors: parseResult.error.flatten() as unknown as Record<string, unknown> }
    );
  }

  const { username, password } = parseResult.data;

  const user = await c.env.DB
    .prepare(
      `SELECT id, username, name, role, password_hash, is_active, token_version
       FROM users
       WHERE username = ? COLLATE NOCASE AND is_active = 1
       LIMIT 1`
    )
    .bind(username)
    .first<
      Pick<UserEntity, 'id' | 'username' | 'name' | 'role' | 'password_hash' | 'is_active'> & {
        token_version?: number;
      }
    >();

  if (!user || !user.password_hash) {
    await verifyPassword(password, DUMMY_PASSWORD_HASH);
    return errorResponse(c, 401, 'UNAUTHORIZED', 'Username atau password salah');
  }

  const isPasswordValid = await verifyPassword(password, user.password_hash);
  if (!isPasswordValid || user.is_active !== 1) {
    return errorResponse(c, 401, 'UNAUTHORIZED', 'Username atau password salah');
  }

  // Silent Cashier Attendance: record login timestamp ONLY for CASHIER without exposing any notice
  let attendanceId: string | undefined;
  if (user.role === 'CASHIER') {
    try {
      const candidateAttendanceId = generateUUIDv7();
      await c.env.DB
        .prepare(
          `INSERT INTO attendance_logs (id, user_id, username_snapshot, name_snapshot, login_at)
           VALUES (?, ?, ?, ?, ?)`
        )
        .bind(candidateAttendanceId, user.id, user.username, user.name, Date.now())
        .run();
      attendanceId = candidateAttendanceId;
    } catch (err) {
      console.error('Silent attendance insert warning:', err);
    }
  }

  const secret = resolveJwtSecret(c.env);
  const token = await createAuthToken(
    {
      id: user.id,
      username: user.username,
      name: user.name,
      role: user.role,
      ...(attendanceId ? { attendance_id: attendanceId } : {}),
      token_version: user.token_version ?? 1,
    },
    secret,
    computeTokenExpiresInSeconds(user.role)
  );

  return c.json({
    token,
    user: {
      id: user.id,
      username: user.username,
      name: user.name,
      role: user.role,
    },
  });
});

/**
 * POST /api/auth/logout
 * Silent Cashier Attendance Logout: stamps logout_at on the active cashier shift session.
 */
authRouter.post('/logout', requireAuth(), async (c) => {
  const user = c.get('user')!;
  let logoutAt: number | null = null;

  if (user.role === 'CASHIER') {
    const now = Date.now();
    try {
      const row = user.attendance_id
        ? await c.env.DB
            .prepare('SELECT id, logout_at FROM attendance_logs WHERE id = ? AND user_id = ?')
            .bind(user.attendance_id, user.id)
            .first<{ id: string; logout_at: number | null }>()
        : await c.env.DB
            .prepare(
              `SELECT id, logout_at
               FROM attendance_logs
               WHERE user_id = ? AND logout_at IS NULL
               ORDER BY login_at DESC
               LIMIT 1`
            )
            .bind(user.id)
            .first<{ id: string; logout_at: number | null }>();

      if (row) {
        if (row.logout_at !== null && row.logout_at !== undefined) {
          logoutAt = row.logout_at;
        } else {
          await c.env.DB
            .prepare(
              'UPDATE attendance_logs SET logout_at = ? WHERE id = ? AND user_id = ? AND logout_at IS NULL'
            )
            .bind(now, row.id, user.id)
            .run();
          logoutAt = now;
        }
      }
    } catch (err) {
      console.error('Silent attendance logout warning:', err);
    }
  }

  return c.json({
    success: true,
    logout_at: logoutAt,
  });
});
