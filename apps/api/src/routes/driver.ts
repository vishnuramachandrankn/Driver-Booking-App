import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { computeFare, isInServiceArea } from '@app/shared';
import { requireRole, setAccountPhone } from '../auth.ts';
import {
  activeBookingForDriver,
  assignDriver,
  getBooking,
  getBookingRow,
  getDriver,
  getPricing,
  listBookings,
  logEvent,
  nudgeDrivers,
  offersForDriver,
  publishBooking,
  updateBooking,
} from '../bookings.ts';
import { all, nowIso, one, run, tx } from '../db.ts';
import { HttpError, badRequest, conflict, idParam, notFound, parse } from '../http.ts';

function me(id: number) {
  const d = getDriver(id);
  if (!d) throw notFound('Account not found');
  return d;
}

/** Loads a booking assigned to this driver. */
function ownBooking(id: number, driverId: number) {
  const row = getBookingRow(id);
  if (!row || row.driver_id !== driverId) throw notFound('Booking not found');
  return row;
}

export function driverBalance(driverId: number): number {
  return one<{ owed: number }>('SELECT COALESCE(SUM(amount), 0) AS owed FROM driver_ledger WHERE driver_id = ?', driverId)!.owed;
}

export async function driverRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireRole('driver'));

  app.get('/me', async (req) => {
    const driver = me(req.user.id);
    return { driver, activeBooking: activeBookingForDriver(driver.id), commissionOwed: driverBalance(driver.id) };
  });

  app.patch('/me', async (req) => {
    const body = parse(
      z.object({
        name: z.string().trim().min(2).max(60),
        licenseNo: z.string().trim().toUpperCase().min(6).max(20),
        skill: z.enum(['manual', 'automatic', 'both']),
        phone: z.string().optional(),
      }),
      req.body,
    );
    if (body.phone) setAccountPhone('drivers', req.user.id, body.phone);
    run('UPDATE drivers SET name = ?, license_no = ?, skill = ? WHERE id = ?', body.name, body.licenseNo, body.skill, req.user.id);
    return { driver: me(req.user.id) };
  });

  app.post('/online', async (req) => {
    const { online } = parse(z.object({ online: z.boolean() }), req.body);
    const d = me(req.user.id);
    if (online && d.status !== 'approved') {
      throw new HttpError(403, d.status === 'pending' ? 'Your account is waiting for approval' : 'Your account is suspended');
    }
    run('UPDATE drivers SET is_online = ? WHERE id = ?', online ? 1 : 0, d.id);
    return { driver: me(d.id) };
  });

  app.post('/location', async (req) => {
    const { lat, lng } = parse(z.object({ lat: z.number(), lng: z.number() }), req.body);
    if (!isInServiceArea({ lat, lng })) throw badRequest('You are outside the service area');
    run('UPDATE drivers SET lat = ?, lng = ?, location_updated_at = ? WHERE id = ?', lat, lng, nowIso(), req.user.id);
    return { ok: true };
  });

  app.get('/offers', async (req) => offersForDriver(me(req.user.id)));

  app.post('/bookings/:id/accept', async (req) => {
    const id = idParam(req.params);
    const d = me(req.user.id);
    // Only bookings currently offered to this driver can be accepted.
    if (!offersForDriver(d).some((b) => b.id === id)) throw conflict('This request is no longer available');
    if (!tx(() => assignDriver(id, d.id, `driver:${d.id}`))) throw conflict('Another driver took this request');
    publishBooking(id);
    nudgeDrivers();
    return getBooking(id, 'driver');
  });

  app.post('/bookings/:id/arrived', async (req) => {
    const row = ownBooking(idParam(req.params), req.user.id);
    if (!updateBooking(row.id, ['assigned'], { status: 'arrived', arrived_at: nowIso() })) throw conflict('Booking is not in the assigned state');
    logEvent(row.id, 'arrived', `driver:${req.user.id}`);
    publishBooking(row.id);
    return getBooking(row.id, 'driver');
  });

  app.post('/bookings/:id/start', async (req) => {
    const row = ownBooking(idParam(req.params), req.user.id);
    const { otp } = parse(z.object({ otp: z.string().trim().length(4) }), req.body);
    if (!['assigned', 'arrived'].includes(row.status)) throw conflict('This trip cannot be started');
    if (otp !== row.start_otp) {
      logEvent(row.id, 'otp_failed', `driver:${req.user.id}`);
      throw badRequest('Incorrect OTP. Ask the customer for the 4-digit code in their app');
    }
    const now = nowIso();
    if (!updateBooking(row.id, ['assigned', 'arrived'], { status: 'in_progress', started_at: now, arrived_at: row.arrived_at ?? now })) {
      throw conflict('This trip cannot be started');
    }
    logEvent(row.id, 'started', `driver:${req.user.id}`);
    publishBooking(row.id);
    return getBooking(row.id, 'driver');
  });

  app.post('/bookings/:id/end', async (req) => {
    const row = ownBooking(idParam(req.params), req.user.id);
    if (row.status !== 'in_progress' || !row.started_at) throw conflict('This trip is not in progress');
    const end = new Date();
    const fare = computeFare(getPricing(), new Date(row.started_at), end);
    const ok = updateBooking(row.id, ['in_progress'], {
      status: 'completed', ended_at: end.toISOString(), fare_json: JSON.stringify(fare),
      fare_total: fare.total, commission: fare.commission, driver_earning: fare.driverEarning,
    });
    if (!ok) throw conflict('This trip is not in progress');
    logEvent(row.id, 'completed', `driver:${req.user.id}`, fare);
    publishBooking(row.id);
    nudgeDrivers();
    return getBooking(row.id, 'driver');
  });

  app.post('/bookings/:id/cash-collected', async (req) => {
    const row = ownBooking(idParam(req.params), req.user.id);
    if (row.status !== 'completed') throw conflict('The trip has not ended yet');
    const updated = tx(() => {
      const res = run("UPDATE bookings SET payment_status = 'collected' WHERE id = ? AND payment_status = 'pending'", row.id);
      if (Number(res.changes) !== 1) return false;
      const commission = one<{ commission: number }>('SELECT commission FROM bookings WHERE id = ?', row.id)!.commission;
      run("INSERT INTO driver_ledger (driver_id, booking_id, type, amount, note) VALUES (?, ?, 'commission_due', ?, ?)",
        req.user.id, row.id, commission, `Commission for booking #${row.id}`);
      logEvent(row.id, 'cash_collected', `driver:${req.user.id}`);
      return true;
    });
    if (!updated) throw conflict('Cash was already marked as collected');
    publishBooking(row.id);
    return getBooking(row.id, 'driver');
  });

  app.get('/bookings', async (req) => listBookings('driver', 'b.driver_id = ?', [req.user.id], 50));

  app.get('/earnings', async (req) => {
    const id = req.user.id;
    const since = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
    const sum = (from: string) =>
      one<{ trips: number; earned: number; collected: number }>(
        `SELECT COUNT(*) AS trips, COALESCE(SUM(driver_earning), 0) AS earned, COALESCE(SUM(fare_total), 0) AS collected
         FROM bookings WHERE driver_id = ? AND status = 'completed' AND ended_at >= ?`, id, from,
      )!;
    const startOfTodayIst = new Date(Date.now() + 330 * 60_000);
    startOfTodayIst.setUTCHours(0, 0, 0, 0);
    return {
      today: sum(new Date(startOfTodayIst.getTime() - 330 * 60_000).toISOString()),
      last7Days: sum(since(7)),
      last30Days: sum(since(30)),
      commissionOwed: driverBalance(id),
      ledger: all('SELECT id, booking_id AS bookingId, type, amount, note, at FROM driver_ledger WHERE driver_id = ? ORDER BY id DESC LIMIT 50', id),
    };
  });
}
