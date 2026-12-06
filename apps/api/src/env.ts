function list(v: string | undefined): string[] {
  return (v ?? '').split(',').map((s) => s.trim()).filter(Boolean);
}

const isProd = process.env.NODE_ENV === 'production';

export const env = {
  // API_PORT wins locally (dev tools often set PORT for their own use); servers usually set PORT.
  port: Number(process.env.API_PORT ?? process.env.PORT ?? 4000),
  host: process.env.HOST ?? (isProd ? '127.0.0.1' : '0.0.0.0'),
  isProd,
  jwtSecret: process.env.JWT_SECRET ?? 'change-me',
  dbPath: process.env.DB_PATH ?? './data/app.db',
  adminPhones: list(process.env.ADMIN_PHONES),
  /**
   * Shows customer/driver login codes on screen, because no SMS provider is wired in yet.
   * Admin codes are never shown on screen in production: read them from the server log.
   */
  otpDevEcho: process.env.OTP_DEV_ECHO === 'true',
  corsOrigins: list(process.env.CORS_ORIGINS),
  /** OAuth web client ID from Google Cloud (public, not a secret). Empty = Google sign-in off. */
  googleClientId: process.env.GOOGLE_CLIENT_ID ?? '',
  /** Razorpay keys. Online payment is off until key ID and secret are set. */
  razorpay: {
    keyId: process.env.RAZORPAY_KEY_ID ?? '',
    keySecret: process.env.RAZORPAY_KEY_SECRET ?? '',
    webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET ?? '',
  },
};

if (env.isProd && (env.jwtSecret === 'change-me' || env.jwtSecret.length < 32)) {
  throw new Error('Set JWT_SECRET to a long random value before running in production.');
}
