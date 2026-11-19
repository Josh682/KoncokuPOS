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

export const useAuthStore = create<AuthState>((set) => {
  const initialUser = posRepository.getCurrentUser();
  const initialToken = posRepository.getAuthToken();

  return {
    user: initialUser,
    token: initialToken,
    isAuthenticated: Boolean(initialUser && initialToken),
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
