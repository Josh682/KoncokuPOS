import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { AppContext, Env } from './types';
import { authRouter } from './routes/auth';
import { catalogRouter } from './routes/catalog';
import { transactionsRouter } from './routes/transactions';
import { receiptsRouter } from './routes/receipts';
import { customersRouter } from './routes/customers';
import { voidRouter } from './routes/void';
import { expensesRouter } from './routes/expenses';
import { receivablesRouter } from './routes/receivables';
import { adminRouter } from './routes/admin';
import { errorResponse } from './utils/errors';
import { serveProductImage } from './utils/images';

export * from './types';
export * from './middleware/auth';
export * from './providers/notification';
export * from './utils/errors';
export * from './utils/invoice';
export * from './routes/void';
export * from './routes/admin';

export const app = new Hono<AppContext>();

// CORS Middleware (supports split Cloudflare Pages + Workers origin via ALLOWED_ORIGINS)
app.use('/api/*', async (c, next) => {
  const configuredOrigins = (c.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  const corsMiddleware = cors({
    origin: (origin) => {
      if (!origin) return origin;
      if (configuredOrigins.includes('*') || configuredOrigins.includes(origin)) {
        return origin;
      }
      if (c.env.NODE_ENV !== 'production') {
        return origin;
      }
      if (c.env.PUBLIC_APP_URL && origin === c.env.PUBLIC_APP_URL.replace(/\/$/, '')) {
        return origin;
      }
      return '';
    },
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
    maxAge: 86400,
  });

  return corsMiddleware(c, next);
});

// Public Product Image Serving Endpoint (R2 with D1 fallback; browser <img> requests carry no Authorization header)
app.get('/api/images/:key{.*}', async (c) => {
  const key = c.req.param('key');
  return serveProductImage(c, key);
});

// Global error handler
app.onError((err, c) => {
  console.error('Unhandled API Error:', err);
  return errorResponse(c, 500, 'INTERNAL_ERROR', 'Terjadi kesalahan internal pada server');
});

// Root healthcheck
app.get('/', (c) => c.text('Koncoku POS API Online'));

// Mount routes
app.route('/api/auth', authRouter);
app.route('/api/catalog', catalogRouter);
app.route('/api/transactions', transactionsRouter);
app.route('/api/receipts', receiptsRouter);
app.route('/api/customers', customersRouter);
app.route('/api/expenses', expensesRouter);
app.route('/api/receivables', receivablesRouter);
app.route('/api/void', voidRouter);
app.route('/api/admin', adminRouter);

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return await app.fetch(request, env, ctx);
  },
};
