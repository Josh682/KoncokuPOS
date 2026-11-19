/**
 * Web Crypto SHA-256 & PBKDF2 helpers
 * Fully compatible with Browser, Cloudflare Workers, and Node.js (via globalThis.crypto)
 */

export const PASSWORD_HASH_ITERATIONS = 10_000;
const PASSWORD_HASH_PREFIX = 'pbkdf2_sha256';

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array | null {
  if (!/^[0-9a-f]+$/i.test(hex) || hex.length % 2 !== 0) {
    return null;
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.slice(i, i + 2), 16);
  }
  return bytes;
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const data = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const hashBuffer = await crypto.subtle.digest('SHA-256', data as unknown as BufferSource);
  return bytesToHex(new Uint8Array(hashBuffer));
}

/**
 * Hash password using PBKDF2-SHA256 with random 16-byte salt.
 * Format: pbkdf2_sha256$<iterations>$<saltHex>$<hashHex>
 */
export async function hashPassword(
  password: string,
  iterations: number = PASSWORD_HASH_ITERATIONS,
  saltHex?: string
): Promise<string> {
  const saltBytes = saltHex
    ? hexToBytes(saltHex)
    : (() => {
        const b = new Uint8Array(16);
        crypto.getRandomValues(b);
        return b;
      })();

  if (!saltBytes || saltBytes.length === 0) {
    throw new Error('Salt hex tidak valid');
  }

  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );

  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes as unknown as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );

  const hashHex = bytesToHex(new Uint8Array(derivedBits));
  return `${PASSWORD_HASH_PREFIX}$${iterations}$${bytesToHex(saltBytes)}$${hashHex}`;
}

/**
 * Verify password against stored PBKDF2-SHA256 hash using constant-time comparison.
 */
export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (!storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 4) return false;

  const [prefix, iterStr, saltHex, expectedHashHex] = parts;
  if (prefix !== PASSWORD_HASH_PREFIX || !iterStr || !saltHex || !expectedHashHex) {
    return false;
  }

  const iterations = Number(iterStr);
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > 100_000) {
    return false;
  }

  try {
    const computed = await hashPassword(password, iterations, saltHex);
    const computedParts = computed.split('$');
    const computedHashHex = computedParts[3];
    if (!computedHashHex) return false;
    return timingSafeEqualHex(computedHashHex, expectedHashHex.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Legacy helper kept for reference/migration compatibility
 */
export async function hashPin(pin: string, salt = 'koncoku_salt_v1'): Promise<string> {
  return sha256Hex(`${salt}:${pin}`);
}

/**
 * Hash 6-digit OTP for Void requests
 */
export async function hashOtp(otpCode: string): Promise<string> {
  return sha256Hex(otpCode.trim());
}

/**
 * Hash One-Click approval token
 */
export async function hashToken(token: string): Promise<string> {
  return sha256Hex(token.trim());
}

/**
 * Generate secure random hex token (default 32 bytes = 64 hex characters)
 */
export function generateSecureToken(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

/**
 * Generate 6-digit numeric OTP
 */
export function generateOtp6(): string {
  const bytes = new Uint32Array(1);
  crypto.getRandomValues(bytes);
  const otpNumber = (bytes[0]! % 900000) + 100000;
  return otpNumber.toString();
}
