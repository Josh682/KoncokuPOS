import React, { useState, useEffect } from 'react';
import { useAuthStore } from '../../stores/authStore';
import { BrandLogo } from '../common/BrandLogo';

interface LoginModalProps {
  initialIsAuthenticated?: boolean;
}

export const LoginModal: React.FC<LoginModalProps> = ({ initialIsAuthenticated }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const storeIsAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const isAuthenticated = initialIsAuthenticated ?? storeIsAuthenticated;
  const isLoading = useAuthStore((s) => s.isLoading);
  const error = useAuthStore((s) => s.error);
  const login = useAuthStore((s) => s.login);
  const resetError = useAuthStore((s) => s.resetError);

  useEffect(() => {
    if (error) {
      const timer = setTimeout(() => {
        resetError();
      }, 4000);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [error, resetError]);

  if (isAuthenticated) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password || isLoading) return;
    try {
      await login(username.trim().toLowerCase(), password);
      setUsername('');
      setPassword('');
      const loggedInRole = useAuthStore.getState().user?.role;
      if (typeof window !== 'undefined') {
        const currentPath = window.location.pathname;
        if (
          loggedInRole === 'OWNER' &&
          !currentPath.startsWith('/owner') &&
          !currentPath.startsWith('/admin')
        ) {
          window.history.pushState({}, '', '/owner');
          window.dispatchEvent(new PopStateEvent('popstate'));
        } else if (
          loggedInRole === 'CASHIER' &&
          (currentPath.startsWith('/owner') || currentPath.startsWith('/admin'))
        ) {
          window.history.pushState({}, '', '/');
          window.dispatchEvent(new PopStateEvent('popstate'));
        }
      }
    } catch {
      setPassword('');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-gradient-to-br from-[#0d4715] via-[#F6F1E7] to-[#2B1B12] p-4">
      <div
        data-testid="login-modal"
        className="w-full max-w-sm rounded-3xl bg-white p-7 shadow-2xl border border-stone-200 animate-in zoom-in-95 duration-200"
      >
        {/* Brand Header */}
        <div className="text-center">
          <BrandLogo className="mx-auto h-12 w-auto object-contain" />
          <p className="mt-3 text-xs text-stone-600">
            Masuk menggunakan Username &amp; Password Kasir atau Owner
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label
              htmlFor="pos-login-username"
              className="block text-xs font-bold text-stone-700 uppercase tracking-wider"
            >
              Username
            </label>
            <input
              id="pos-login-username"
              data-testid="login-username-input"
              type="text"
              autoComplete="username"
              autoFocus
              disabled={isLoading}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="contoh: kasir"
              className="mt-1 block w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm text-stone-900 placeholder-stone-400 focus:border-stone-900 focus:outline-none focus:ring-2 focus:ring-stone-900/10"
            />
          </div>

          <div>
            <label
              htmlFor="pos-login-password"
              className="block text-xs font-bold text-stone-700 uppercase tracking-wider"
            >
              Password
            </label>
            <input
              id="pos-login-password"
              data-testid="login-password-input"
              type="password"
              autoComplete="current-password"
              disabled={isLoading}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••"
              className="mt-1 block w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm text-stone-900 placeholder-stone-400 focus:border-stone-900 focus:outline-none focus:ring-2 focus:ring-stone-900/10"
            />
          </div>

          {error && (
            <div
              data-testid="login-error-message"
              className="rounded-xl bg-red-50 p-2.5 text-xs font-semibold text-red-600 border border-red-200 text-center"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            data-testid="login-submit-button"
            disabled={isLoading || !username.trim() || password.length < 4}
            className="w-full rounded-2xl bg-[#0d4715] py-3 text-sm font-bold text-white shadow hover:bg-[#0a3810] active:scale-[0.98] disabled:opacity-50 transition-all"
          >
            {isLoading ? 'Memverifikasi...' : 'Masuk'}
          </button>
        </form>
      </div>
    </div>
  );
};
