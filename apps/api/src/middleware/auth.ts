import type { Context, Next } from 'hono';
import { sign, verify } from 'hono/jwt';
import type { UserRole } from '@koncoku/shared';
import type { AuthUser, AppContext } from '../types';
import { errorResponse } from '../utils/errors';

export const DEFAULT_JWT_SECRET = 'koncoku_dev_jwt_secret_key_2026';
export const CASHIER_TOKEN_TTL_SECONDS = 12 * 3600; // 12 jam
export const OWNER_TOKEN_TTL_SECONDS = 7 * 24 * 3600; // 7 hari

export function resolveJwtSecret(env: { SYSTEM_SECRET?: string; NODE_ENV?: string }): string {
  if (env.SYSTEM_SECRET && env.SYSTEM_SECRET.trim().length > 0) {
    return env.SYSTEM_SECRET;
  }
  if (env.NODE_ENV === 'production') {
    throw new Error('CONFIGURATION_ERROR: SYSTEM_SECRET wajib diset pada lingkungan production');
  }
  return DEFAULT_JWT_SECRET;
}

export function computeTokenExpiresInSeconds(role: UserRole): number {
  return role === 'CASHIER' ? CASHIER_TOKEN_TTL_SECONDS : OWNER_TOKEN_TTL_SECONDS;
}

export async function createAuthToken(
  user: AuthUser,
  secret: string = DEFAULT_JWT_SECRET,
  expiresInSeconds?: number
): Promise<string> {
  const ttl = expiresInSeconds ?? computeTokenExpiresInSeconds(user.role);
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    sub: user.id,
    username: user.username || '',
    name: user.name,
    role: user.role,
    ...(user.attendance_id ? { attendance_id: user.attendance_id } : {}),
    ...(user.token_version !== undefined ? { tv: user.token_version } : {}),
    iat: now,
    exp: now + ttl,
  };
  return sign(payload, secret, 'HS256');
}

export function requireAuth() {
  return async (c: Context<AppContext>, next: Next) => {
    const authHeader = c.req.header('Authorization');

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      // Test-only anonymous fallback (strictly disabled in production)
      if (
        c.env.NODE_ENV !== 'production' &&
        c.env.ALLOW_ANONYMOUS_CHECKOUT_FOR_TEST === 'true'
      ) {
        c.set('user', {
          id: '01931000-0000-7000-8000-000000000002',
          username: 'kasir',
          name: 'Kasir Utama',
          role: 'CASHIER',
        });
        return await next();
      }
      return errorResponse(
        c,
        401,
        'UNAUTHORIZED',
        'Token otentikasi Bearer wajib disertakan pada header Authorization'
      );
    }

    const token = authHeader.slice(7).trim();
    const secret = resolveJwtSecret(c.env);

    try {
      const payload = (await verify(token, secret, 'HS256')) as unknown as {
        sub: string;
        username?: string;
        name: string;
        role: UserRole;
        attendance_id?: string;
        tv?: number;
      };

      if (!payload || !payload.sub || !payload.role) {
        return errorResponse(c, 401, 'UNAUTHORIZED', 'Payload token otentikasi tidak valid');
      }

      if (c.env?.DB) {
        const dbUser = await c.env.DB
          .prepare('SELECT id, username, name, role, is_active, token_version FROM users WHERE id = ?')
          .bind(payload.sub)
          .first<{
            id: string;
            username: string;
            name: string;
            role: UserRole;
            is_active: number;
            token_version?: number;
          }>();

        if (!dbUser || dbUser.is_active !== 1) {
          return errorResponse(
            c,
            401,
            'UNAUTHORIZED',
            'Akun telah dinonaktifkan atau tidak lagi valid'
          );
        }

        if (
          payload.tv !== undefined &&
          dbUser.token_version !== undefined &&
          payload.tv !== dbUser.token_version
        ) {
          return errorResponse(
            c,
            401,
            'UNAUTHORIZED',
            'Sesi kedaluwarsa karena perubahan kredensial akun'
          );
        }

        c.set('user', {
          id: dbUser.id,
          username: dbUser.username || payload.username || '',
          name: payload.name || dbUser.name || '',
          role: dbUser.role,
          ...(payload.attendance_id ? { attendance_id: payload.attendance_id } : {}),
          ...(dbUser.token_version !== undefined ? { token_version: dbUser.token_version } : {}),
        });
      } else {
        c.set('user', {
          id: payload.sub,
          username: payload.username || '',
          name: payload.name || '',
          role: payload.role,
          ...(payload.attendance_id ? { attendance_id: payload.attendance_id } : {}),
        });
      }

      return await next();
    } catch {
      return errorResponse(
        c,
        401,
        'UNAUTHORIZED',
        'Sesi kasir kedaluwarsa atau token tidak valid'
      );
    }
  };
}

export function requireRole(allowedRoles: UserRole[]) {
  return async (c: Context<AppContext>, next: Next) => {
    const user = c.get('user');
    if (!user) {
      return errorResponse(c, 401, 'UNAUTHORIZED', 'Akses memerlukan otentikasi');
    }

    if (!allowedRoles.includes(user.role)) {
      return errorResponse(
        c,
        403,
        'FORBIDDEN',
        `Akses ditolak: peran '${user.role}' tidak memiliki izin untuk operasi ini`
      );
    }

    return await next();
  };
}
