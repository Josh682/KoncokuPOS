import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useAuthStore } from '../src/stores/authStore';
import { LoginModal } from '../src/components/pos/LoginModal';

describe('Stage 7 — LoginModal Component Tests', () => {
  beforeEach(() => {
    useAuthStore.setState({
      user: null,
      token: null,
      isAuthenticated: false,
      isLoading: false,
      error: null,
    });
  });

  it('renders username and password inputs when unauthenticated and hides any attendance notice', () => {
    const html = renderToStaticMarkup(<LoginModal />);

    expect(html).toContain('Koncoku POS');
    expect(html).toContain('Username');
    expect(html).toContain('Password');
    expect(html).toContain('Masuk ke Kasir');
    expect(html.toLowerCase()).not.toContain('absen');
    expect(html.toLowerCase()).not.toContain('attendance');
  });

  it('renders nothing when already authenticated and tracks store auth state', () => {
    useAuthStore.setState({
      user: { id: 'u1', username: 'kasir', name: 'Kasir Utama', role: 'CASHIER' },
      token: 'tok',
      isAuthenticated: true,
    });
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    const html = renderToStaticMarkup(<LoginModal initialIsAuthenticated={true} />);
    expect(html).toBe('');
  });
});
