import { describe, it, expect } from 'vitest';
import {
  sha256Hex,
  hashPin,
  hashPassword,
  verifyPassword,
  PASSWORD_HASH_ITERATIONS,
  hashOtp,
  hashToken,
  generateSecureToken,
  generateOtp6,
} from '../src/crypto';

describe('Web Crypto SHA-256 & PBKDF2 Helpers', () => {
  it('hashes and verifies password with PBKDF2-SHA256 and unique salts', async () => {
    const hash1 = await hashPassword('owner123');
    const hash2 = await hashPassword('owner123');

    expect(hash1).toMatch(new RegExp(`^pbkdf2_sha256\\$${PASSWORD_HASH_ITERATIONS}\\$[0-9a-f]{32}\\$[0-9a-f]{64}$`));
    expect(hash1).not.toBe(hash2); // unique random salt per hash

    expect(await verifyPassword('owner123', hash1)).toBe(true);
    expect(await verifyPassword('owner123', hash2)).toBe(true);
    expect(await verifyPassword('wrongpass', hash1)).toBe(false);

    // Malformed / empty hash returns false safely
    expect(await verifyPassword('owner123', '')).toBe(false);
    expect(await verifyPassword('owner123', 'invalid$format')).toBe(false);
    expect(await verifyPassword('owner123', 'sha256$10000$abc$def')).toBe(false);
  });

  it('matches deterministic seed hashes for owner123 and 1234', async () => {
    const ownerSeedHash =
      'pbkdf2_sha256$10000$0123456789abcdef0123456789abcdef$c14a49faa856e49477067724577c7e5348fd9cfccf645bddde7248c50aa2d57e';
    const kasirSeedHash =
      'pbkdf2_sha256$10000$fedcba9876543210fedcba9876543210$e5e87f116e44ff738ec7d9c096788c51abd42755327bdd66943c19e96d0f5ef3';

    expect(await verifyPassword('owner123', ownerSeedHash)).toBe(true);
    expect(await verifyPassword('1234', kasirSeedHash)).toBe(true);
    expect(await verifyPassword('1111', kasirSeedHash)).toBe(false);
  });
  it('computes correct SHA-256 hex string for empty string and known inputs', async () => {
    // NIST test vector for empty string
    const emptyHash = await sha256Hex('');
    expect(emptyHash).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');

    // SHA-256 of '123456'
    const pinHash = await sha256Hex('123456');
    expect(pinHash).toBe('8d969eef6ecad3c29a3a629280e686cf0c3f5d5a86aff3ca12020c923adc6c92');
  });

  it('hashes 6-digit PIN with salt', async () => {
    const ownerPinHash = await hashPin('123456', 'koncoku_salt_v1');
    expect(ownerPinHash).toBe('f33ff495acfe467070a911bb00cd610b058fd6b2e2a8746154b5ff7c5702f343');

    const cashierPinHash = await hashPin('111111', 'koncoku_salt_v1');
    expect(cashierPinHash).toBe('e53451a2043af8c370f2718505335eeaf8c91ab8a00876024d905dfa5b3a66dd');
  });

  it('hashes OTP and tokens deterministically', async () => {
    const otpHash = await hashOtp('654321');
    expect(otpHash).toHaveLength(64);

    const tokenHash = await hashToken('test_one_click_approval_token_12345');
    expect(tokenHash).toHaveLength(64);
  });

  it('generates secure 6-digit OTP', () => {
    for (let i = 0; i < 20; i++) {
      const otp = generateOtp6();
      expect(otp).toMatch(/^\d{6}$/);
      const num = parseInt(otp, 10);
      expect(num).toBeGreaterThanOrEqual(100000);
      expect(num).toBeLessThanOrEqual(999999);
    }
  });

  it('generates secure random hex token of specified length', () => {
    const token32 = generateSecureToken(32);
    expect(token32).toMatch(/^[0-9a-f]{64}$/);

    const token16 = generateSecureToken(16);
    expect(token16).toMatch(/^[0-9a-f]{32}$/);
  });
});
