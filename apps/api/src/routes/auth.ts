import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requestOtp, verifyGoogle, verifyOtp } from '../auth.ts';
import { parse } from '../http.ts';

const role = z.enum(['customer', 'driver', 'admin']);

export async function authRoutes(app: FastifyInstance) {
  app.post('/otp/request', async (req) => {
    const body = parse(z.object({ phone: z.string(), role }), req.body);
    return requestOtp(body.phone, body.role);
  });

  // Admins stay on phone login for now.
  app.post('/google', async (req) => {
    const body = parse(z.object({ credential: z.string().min(20), role: z.enum(['customer', 'driver']) }), req.body);
    return verifyGoogle(body.credential, body.role);
  });

  app.post('/otp/verify', async (req) => {
    const body = parse(z.object({ phone: z.string(), role, code: z.string().min(4).max(8) }), req.body);
    return verifyOtp(body.phone, body.role, body.code);
  });
}
