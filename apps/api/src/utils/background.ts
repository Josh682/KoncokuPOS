import type { Context } from 'hono';

/**
 * Safely schedules background promises on Cloudflare Workers (`executionCtx.waitUntil`)
 * without throwing when running on Node.js / Bun / Vitest runtimes lacking ExecutionContext.
 */
export function runInBackground(c: Context, task: Promise<unknown>): void {
  const safeTask = task.catch((err) => {
    console.error('Background task failed:', err);
  });

  try {
    const execCtx = c.executionCtx;
    if (execCtx && typeof execCtx.waitUntil === 'function') {
      execCtx.waitUntil(safeTask);
    }
  } catch {
    // Portable VPS / Node.js / test environment without Cloudflare ExecutionContext
  }
}
