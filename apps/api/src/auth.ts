import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { OAuth2Client, type TokenPayload } from 'google-auth-library';
import jwt from 'jsonwebtoken';
import type { Role } from '@app/shared';
import { one, run } from './db.ts';
import { env } from './env.ts';
import { HttpError, badRequest } from './http.ts';

export interface AuthUser {
  id: number; // 0 for admins (no admin table yet)
  role: Role;
  /** Phone at login time; null for Google accounts that hadn't added one yet. Admins always have one. */
  phone: string | null;
}

declare module 'fastify' {
  interface FastifyRequest {
    user: AuthUser;
  }
}

const OTP_TTL_MS = 5 * 60_000;
const OTP_RESEND_MS = 30_000;
const OTP_MAX_ATTEMPTS = 5;

/** Accepts 10-digit Indian mobile numbers, with or without +91 / 0, and returns +91XXXXXXXXXX. */
export function normalizePhone(input: string): string {
  const digits = input.replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
  if (!/^[6-9]\d{9}$/.test(digits)) throw badRequest('Enter a valid 10-digit mobile number');
  return `+91${digits}`;
}

const hashCode = (phone: string, role: Role, code: string) =>
  createHash('sha256').update(`${phone}|${role}|${code}|${env.jwtSecret}`).digest('hex');

function isAdminPhone(phone: string) {
  return env.adminPhones.some((p) => {
    try {
      return normalizePhone(p) === phone;
    } catch {
      return false;
    }
  });
}

/** Sends the login OTP. Until an SMS provider is wired in it is only written to the server log. */
async function deliverOtp(phone: string, code: string) {
  // TODO: call an SMS provider (e.g. MSG91 or Twilio) here before a public launch.
  console.log(`[otp] ${phone}: ${code}`);
}

export async function requestOtp(phoneInput: string, role: Role) {
  const phone = normalizePhone(phoneInput);
  if (role === 'admin' && !isAdminPhone(phone)) throw new HttpError(403, 'This number is not an admin');
  const existing = one<{ sent_at: number }>('SELECT sent_at FROM otp_codes WHERE phone = ? AND role = ?', phone, role);
  if (existing && Date.now() - existing.sent_at < OTP_RESEND_MS) {
    throw new HttpError(429, 'Please wait 30 seconds before requesting another code');
  }
  const code = String(randomInt(100000, 1000000));
  run(
    `INSERT INTO otp_codes (phone, role, code_hash, expires_at, attempts, sent_at) VALUES (?, ?, ?, ?, 0, ?)
     ON CONFLICT (phone, role) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0, sent_at = excluded.sent_at`,
    phone, role, hashCode(phone, role, code), Date.now() + OTP_TTL_MS, Date.now(),
  );
  await deliverOtp(phone, code);
  const echo = env.otpDevEcho && !(role === 'admin' && env.isProd);
  return { phone, ...(echo ? { devCode: code } : {}) };
}

/** Checks the OTP, creates the account on first login, and returns a session token. */
export function verifyOtp(phoneInput: string, role: Role, code: string) {
  const phone = normalizePhone(phoneInput);
  const row = one<{ code_hash: string; expires_at: number; attempts: number }>(
    'SELECT code_hash, expires_at, attempts FROM otp_codes WHERE phone = ? AND role = ?', phone, role,
  );
  if (!row || row.expires_at < Date.now()) throw badRequest('Code expired. Request a new one');
  if (row.attempts >= OTP_MAX_ATTEMPTS) throw new HttpError(429, 'Too many attempts. Request a new code');
  const a = Buffer.from(row.code_hash);
  const b = Buffer.from(hashCode(phone, role, code.trim()));
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    run('UPDATE otp_codes SET attempts = attempts + 1 WHERE phone = ? AND role = ?', phone, role);
    throw badRequest('Incorrect code');
  }
  run('DELETE FROM otp_codes WHERE phone = ? AND role = ?', phone, role);

  let id = 0;
  if (role === 'customer' || role === 'driver') {
    const table = role === 'customer' ? 'customers' : 'drivers';
    run(`INSERT INTO ${table} (phone) VALUES (?) ON CONFLICT (phone) DO NOTHING`, phone);
    id = one<{ id: number }>(`SELECT id FROM ${table} WHERE phone = ?`, phone)!.id;
  }
  const user: AuthUser = { id, role, phone };
  return { token: signToken(user), user };
}

const googleClient = new OAuth2Client();

/**
 * Google sign-in for customers and drivers. The browser gets an ID token from Google;
 * we check Google's signature and that it was issued for our client ID, then find or
 * create the account by Google's stable user id ("sub").
 */
export async function verifyGoogle(credential: string, role: 'customer' | 'driver') {
  if (!env.googleClientId) throw new HttpError(503, 'Google sign-in is not set up on this server');
  let payload: TokenPayload | undefined;
  try {
    const ticket = await googleClient.verifyIdToken({ idToken: credential, audience: env.googleClientId });
    payload = ticket.getPayload();
  } catch {
    throw new HttpError(401, 'Google sign-in failed. Please try again');
  }
  if (!payload?.sub || !payload.email || !payload.email_verified) {
    throw new HttpError(401, 'Your Google account email is not verified');
  }
  const table = role === 'customer' ? 'customers' : 'drivers';
  run(
    `INSERT INTO ${table} (google_sub, email, name) VALUES (?, ?, ?)
     ON CONFLICT (google_sub) DO UPDATE SET email = excluded.email`,
    payload.sub, payload.email, payload.name ?? null,
  );
  const row = one<{ id: number; phone: string | null }>(`SELECT id, phone FROM ${table} WHERE google_sub = ?`, payload.sub)!;
  const user: AuthUser = { id: row.id, role, phone: row.phone };
  return { token: signToken(user), user };
}

/** Sets the mobile number on a customer or driver account (Google accounts add it after signing in). */
export function setAccountPhone(table: 'customers' | 'drivers', id: number, phoneInput: string) {
  const phone = normalizePhone(phoneInput);
  const taken = one<{ id: number }>(`SELECT id FROM ${table} WHERE phone = ? AND id != ?`, phone, id);
  if (taken) throw new HttpError(409, 'This mobile number is already used by another account');
  run(`UPDATE ${table} SET phone = ? WHERE id = ?`, phone, id);
}

export function signToken(user: AuthUser) {
  return jwt.sign(user, env.jwtSecret, { expiresIn: '30d' });
}

export function verifyToken(token: string): AuthUser {
  const p = jwt.verify(token, env.jwtSecret) as AuthUser;
  if (p.role === 'admin' && !(p.phone && isAdminPhone(p.phone))) throw new Error('No longer an admin');
  return { id: p.id, role: p.role, phone: p.phone };
}

/** Fastify preHandler: requires a valid token for the given role. */
export function requireRole(role: Role) {
  return async (req: FastifyRequest, _reply: FastifyReply) => {
    const header = req.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    let user: AuthUser;
    try {
      user = verifyToken(token);
    } catch {
      throw new HttpError(401, 'Please log in again');
    }
    if (user.role !== role) throw new HttpError(403, 'Not allowed');
    req.user = user;
  };
}
