/**
 * Cashier & Owner Authentication Store
 * References:
 * - docs/ARCHITECTURE.md (Section 4)
 * - docs/specs/01-schema-and-dexie.md
 */

import { create } from 'zustand';
import { posRepository, type IPosRepository, type AuthUserInfo } from '../services/posRepository';

export interface AuthState {
  user: AuthUserInfo | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  error: string | null;

  login: (username: string, password: string, repo?: IPosRepository) => Promise<void>;
  logout: () => void;
  resetError: () => void;
}

function decodeBase64UrlUtf8(segment: string): string {
  const padded = segment
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(segment.length / 4) * 4, '=');
  if (typeof atob === 'function') {
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }
  return Buffer.from(padded, 'base64').toString('utf8');
}

/**
 * Checks JWT structural integrity and expiration claim (`exp`).
 * Strictly fail-closed: malformed, missing-exp, or unparseable tokens are treated as expired.
 */
export function isJwtTokenExpired(token: string | null): boolean {
  if (!token) return true;
  try {
    const parts = token.split('.');
    if (parts.length !== 3 || !parts[1]) return true;
    const decoded = decodeBase64UrlUtf8(parts[1]);
    const payload = JSON.parse(decoded) as { exp?: number };
    if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) {
      return true;
    }
    return Date.now() >= payload.exp * 1000;
  } catch {
    return true;
  }
}

export const useAuthStore = create<AuthState>((set) => {
  const initialToken = posRepository.getAuthToken();
  const expired = initialToken ? isJwtTokenExpired(initialToken) : false;
  if (expired) {
    posRepository.setAuthToken(null);
    posRepository.setCurrentUser(null);
  }
  const initialUser = expired ? null : posRepository.getCurrentUser();
  const effectiveToken = expired ? null : initialToken;

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('koncoku:unauthorized', () => {
      set({
        user: null,
        token: null,
        isAuthenticated: false,
        error: 'Sesi Anda telah berakhir. Silakan masuk kembali.',
      });
    });

    window.addEventListener('koncoku:token-refreshed', (event) => {
      const detail = (event as CustomEvent<{ token?: string }>).detail;
      if (detail?.token) {
        set({ token: detail.token });
      }
    });
  }

  return {
    user: initialUser,
    token: effectiveToken,
    isAuthenticated: Boolean(initialUser && effectiveToken),
    isLoading: false,
    error: null,

    login: async (username: string, password: string, repo: IPosRepository = posRepository) => {
      set({ isLoading: true, error: null });
      try {
        const { token, user } = await repo.login(username, password);
        set({
          user,
          token,
          isAuthenticated: true,
          isLoading: false,
          error: null,
        });
      } catch (err: unknown) {
        const message = (err as Error)?.message || 'Username atau password salah';
        set({
          isLoading: false,
          error: message,
        });
        throw err;
      }
    },

    logout: () => {
      posRepository.logout();
      set({
        user: null,
        token: null,
        isAuthenticated: false,
        error: null,
      });
    },

    resetError: () => {
      set({ error: null });
    },
  };
});
