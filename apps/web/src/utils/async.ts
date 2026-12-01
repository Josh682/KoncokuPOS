/**
 * Shared async cancellation and countdown timer utilities for Koncoku POS UI.
 */

/** Returns true when an error comes from an AbortController cancellation. */
export function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  return (err as { name?: string }).name === 'AbortError';
}

/** Computes non-negative remaining seconds until a Unix timestamp deadline. */
export function computeRemainingSeconds(expiresAt: number, nowMs: number = Date.now()): number {
  return Math.max(0, Math.floor((expiresAt - nowMs) / 1000));
}

/** Safely extracts the void approval token from props or browser query string. */
export function resolveVoidApprovalToken(propToken?: string): string {
  if (propToken) return propToken;
  if (typeof window === 'undefined') return '';
  return new URLSearchParams(window.location.search).get('token') || '';
}
