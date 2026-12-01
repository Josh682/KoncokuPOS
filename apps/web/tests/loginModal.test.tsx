import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useAuthStore, isJwtTokenExpired } from '../src/stores/authStore';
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

    expect(html).toContain('Toko Kopi Koncoku');
    expect(html).not.toContain('Koncoku POS');
    expect(html).not.toContain('&gt;KC&lt;');
    expect(html).toContain('Username');
    expect(html).toContain('Password');
    expect(html).toContain('>Masuk<');
    expect(html).not.toContain('Masuk menggunakan Username');
    expect(html).toContain('bg-gradient-to-br');
    expect(html).toContain('from-[#0d4715]');
    expect(html).toContain('via-[#F6F1E7]');
    expect(html).toContain('to-[#2B1B12]');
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

  it('treats malformed, corrupt Base64, or exp-less JWTs as expired (fail-closed)', () => {
    expect(isJwtTokenExpired(null)).toBe(true);
    expect(isJwtTokenExpired('not-a-jwt')).toBe(true);
    expect(isJwtTokenExpired('header.%%%bad_base64%%%.sig')).toBe(true);

    const noExpPayload = Buffer.from(JSON.stringify({ sub: 'u1' })).toString('base64url');
    expect(isJwtTokenExpired(`hdr.${noExpPayload}.sig`)).toBe(true);

    const utf8FuturePayload = Buffer.from(
      JSON.stringify({ sub: 'u1', name: 'Kasir ☕', exp: Math.floor(Date.now() / 1000) + 3600 })
    ).toString('base64url');
    expect(isJwtTokenExpired(`hdr.${utf8FuturePayload}.sig`)).toBe(false);
  });
});
