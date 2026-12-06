import cors from '@fastify/cors';
import Fastify from 'fastify';
import { CITY, OFFER_TIMEOUT_SECONDS } from '@app/shared';
import { getPricing, logEvent, publishBooking } from './bookings.ts';
import { all, migrate } from './db.ts';
import { env } from './env.ts';
import { HttpError } from './http.ts';
import { initRealtime } from './realtime.ts';
import { serveWebApps } from './static.ts';
import { adminRoutes } from './routes/admin.ts';
import { authRoutes } from './routes/auth.ts';
import { customerRoutes } from './routes/customer.ts';
import { driverRoutes } from './routes/driver.ts';
import { paymentWebhookRoutes } from './routes/payments.ts';
import { razorpayEnabled } from './payments.ts';

migrate();

const app = Fastify({ logger: { level: env.isProd ? 'info' : 'warn' }, trustProxy: true });

if (env.corsOrigins.length) await app.register(cors, { origin: env.corsOrigins });

app.setErrorHandler((err, req, reply) => {
  if (err instanceof HttpError) return reply.status(err.status).send({ error: err.message });
  const status = (err as { statusCode?: number }).statusCode;
  if (status && status < 500) return reply.status(status).send({ error: (err as Error).message });
  req.log.error(err);
  return reply.status(500).send({ error: 'Something went wrong. Please try again' });
});

app.get('/api/health', async () => ({ ok: true }));
app.get('/api/config', async () => ({
  city: CITY,
  pricing: getPricing(),
  googleClientId: env.googleClientId || null,
  onlinePayments: razorpayEnabled(),
}));
await app.register(authRoutes, { prefix: '/api/auth' });
await app.register(paymentWebhookRoutes, { prefix: '/api/payments' });
await app.register(customerRoutes, { prefix: '/api/customer' });
await app.register(driverRoutes, { prefix: '/api/driver' });
await app.register(adminRoutes, { prefix: '/api/admin' });
const servingWeb = await serveWebApps(app);

initRealtime(app.server, env.corsOrigins);

// Requests nobody accepted in time are flagged for the ops team to assign by hand.
setInterval(() => {
  const cutoff = new Date(Date.now() - OFFER_TIMEOUT_SECONDS * 1000).toISOString();
  const flagged = all<{ id: number }>(
    "UPDATE bookings SET needs_manual = 1 WHERE status = 'searching' AND needs_manual = 0 AND requested_at < ? RETURNING id",
    cutoff,
  );
  for (const { id } of flagged) {
    logEvent(id, 'offer_timeout', 'system');
    publishBooking(id);
  }
}, 15_000).unref();

await app.listen({ port: env.port, host: env.host });
console.log(`API listening on ${env.host}:${env.port}${servingWeb ? ' (also serving the web apps)' : ''}`);
