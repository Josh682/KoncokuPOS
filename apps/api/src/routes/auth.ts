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
  DEFAULT_JWT_SECRET,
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
      `SELECT id, username, name, role, password_hash, is_active
       FROM users
       WHERE username = ? COLLATE NOCASE AND is_active = 1
       LIMIT 1`
    )
    .bind(username)
    .first<Pick<UserEntity, 'id' | 'username' | 'name' | 'role' | 'password_hash' | 'is_active'>>();

  if (!user || !user.password_hash) {
    await verifyPassword(password, DUMMY_PASSWORD_HASH);
    return errorResponse(c, 401, 'UNAUTHORIZED', 'Username atau password salah');
  }

  const isPasswordValid = await verifyPassword(password, user.password_hash);
  if (!isPasswordValid || user.is_active !== 1) {
    return errorResponse(c, 401, 'UNAUTHORIZED', 'Username atau password salah');
  }

  // Silent Cashier Attendance: record login timestamp ONLY for CASHIER without exposing any notice
  if (user.role === 'CASHIER') {
    try {
      await c.env.DB
        .prepare(
          `INSERT INTO attendance_logs (id, user_id, username_snapshot, name_snapshot, login_at)
           VALUES (?, ?, ?, ?, ?)`
        )
        .bind(generateUUIDv7(), user.id, user.username, user.name, Date.now())
        .run();
    } catch (err) {
      console.error('Silent attendance insert warning:', err);
    }
  }

  const secret = c.env.SYSTEM_SECRET || DEFAULT_JWT_SECRET;
  const token = await createAuthToken(
    {
      id: user.id,
      username: user.username,
      name: user.name,
      role: user.role,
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
