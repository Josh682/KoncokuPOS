import React, { useState, useEffect } from 'react';
import { useAuthStore } from '../../stores/authStore';
import { navigateTo } from '../../utils/navigation';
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
          navigateTo('/owner');
        } else if (
          loggedInRole === 'CASHIER' &&
          (currentPath.startsWith('/owner') || currentPath.startsWith('/admin'))
        ) {
          navigateTo('/');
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
        className="w-full max-w-sm rounded-2xl bg-white p-7 shadow-float border border-stone-200 unslop-enter"
      >
        {/* Brand Header */}
        <div className="text-center">
          <BrandLogo className="mx-auto h-11 w-auto object-contain" />
          <p className="mt-3 text-xs text-stone-600 text-balance">
            Masuk menggunakan Username &amp; Password Kasir atau Owner
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label
              htmlFor="pos-login-username"
              className="block text-xs font-medium text-stone-700"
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
              placeholder="kasir"
              className="mt-1.5 block h-10 w-full rounded-lg border border-stone-300 bg-white px-3 text-sm text-stone-900 placeholder:text-stone-400"
            />
          </div>

          <div>
            <label
              htmlFor="pos-login-password"
              className="block text-xs font-medium text-stone-700"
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
              className="mt-1.5 block h-10 w-full rounded-lg border border-stone-300 bg-white px-3 text-sm text-stone-900 placeholder:text-stone-400"
            />
          </div>

          {error && (
            <div
              data-testid="login-error-message"
              className="rounded-lg bg-rose-50 p-2.5 text-xs font-medium text-rose-700 border border-rose-200 text-center"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            data-testid="login-submit-button"
            disabled={isLoading || !username.trim() || password.length < 4}
            className="h-10 w-full rounded-lg bg-[#0d4715] text-sm font-medium text-white shadow-xs hover:bg-[#0a3810] active:scale-[0.98] disabled:bg-stone-200 disabled:text-stone-500 disabled:cursor-not-allowed transition-[background-color,color,transform] duration-150 ease-unslop"
          >
            {isLoading ? 'Memverifikasi...' : 'Masuk'}
          </button>
        </form>
      </div>
    </div>
  );
};
