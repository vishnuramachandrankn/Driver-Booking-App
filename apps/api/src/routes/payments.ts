import type { FastifyInstance } from 'fastify';
import { HttpError } from '../http.ts';
import { handleWebhook } from '../payments.ts';

/** Razorpay webhook. Needs the raw request body to check the signature, so JSON parsing is off here. */
export async function paymentWebhookRoutes(app: FastifyInstance) {
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => done(null, body));

  app.post('/razorpay/webhook', async (req, reply) => {
    try {
      handleWebhook(String(req.body ?? ''), req.headers['x-razorpay-signature'] as string | undefined);
    } catch (err) {
      // Bad signatures get a 400; anything else is logged and acknowledged so Razorpay doesn't retry forever.
      if (err instanceof HttpError && err.status === 400) throw err;
      req.log.error(err);
    }
    return reply.send({ ok: true });
  });
}
