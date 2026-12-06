import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ACTIVE_STATUSES, haversineKm, type PricingConfig } from '@app/shared';
import { requireRole } from '../auth.ts';
import {
  assignDriver,
  canDrive,
  driverActiveBookingId,
  getBooking,
  getBookingRow,
  getDriver,
  getPricing,
  hasFreshLocation,
  listBookings,
  listDrivers,
  logEvent,
  nudgeDrivers,
  publishBooking,
  setPricing,
  updateBooking,
} from '../bookings.ts';
import { all, nowIso, one, run, tx } from '../db.ts';
import { emit } from '../realtime.ts';
import { badRequest, conflict, idParam, notFound, parse } from '../http.ts';
import { driverBalance } from './driver.ts';

const actor = (phone: string | null) => `admin:${phone}`;

export async function adminRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireRole('admin'));

  app.get('/overview', async () => {
    const count = (sql: string) => one<{ n: number }>(sql)!.n;
    const today = new Date(Date.now() - 86_400_000).toISOString();
    return {
      searching: count("SELECT COUNT(*) AS n FROM bookings WHERE status = 'searching'"),
      needsManual: count("SELECT COUNT(*) AS n FROM bookings WHERE status = 'searching' AND needs_manual = 1"),
      inProgress: count("SELECT COUNT(*) AS n FROM bookings WHERE status IN ('assigned','arrived','in_progress')"),
      completed24h: count(`SELECT COUNT(*) AS n FROM bookings WHERE status = 'completed' AND ended_at >= '${today}'`),
      revenue24h: one<{ n: number }>(`SELECT COALESCE(SUM(commission), 0) AS n FROM bookings WHERE status = 'completed' AND ended_at >= '${today}'`)!.n,
      driversOnline: count("SELECT COUNT(*) AS n FROM drivers WHERE status = 'approved' AND is_online = 1"),
      driversPending: count("SELECT COUNT(*) AS n FROM drivers WHERE status = 'pending'"),
    };
  });

  app.get('/bookings', async (req) => {
    const { scope } = parse(z.object({ scope: z.enum(['active', 'all']).default('active') }), req.query);
    return scope === 'active'
      ? listBookings('admin', `b.status IN (${ACTIVE_STATUSES.map((s) => `'${s}'`).join(',')})`, [], 200)
      : listBookings('admin', '1=1', [], 200);
  });

  app.get('/bookings/:id/events', async (req) =>
    all('SELECT type, actor, data, at FROM booking_events WHERE booking_id = ? ORDER BY id', idParam(req.params)));

  /** Every approved, free driver who can drive this car, nearest first (online or not: ops may phone them). */
  app.get('/bookings/:id/candidates', async (req) => {
    const row = getBookingRow(idParam(req.params));
    if (!row) throw notFound();
    return listDrivers("d.status = 'approved'")
      .filter((d) => canDrive(d.skill, row.transmission) && !driverActiveBookingId(d.id))
      .map((d) => ({
        ...d,
        locationFresh: hasFreshLocation(d),
        distanceKm: d.lat != null && d.lng != null
          ? Math.round(haversineKm({ lat: d.lat, lng: d.lng }, { lat: row.pickup_lat, lng: row.pickup_lng }) * 10) / 10
          : null,
      }))
      .sort((a, b) => Number(b.isOnline) - Number(a.isOnline) || (a.distanceKm ?? 999) - (b.distanceKm ?? 999));
  });

  app.post('/bookings/:id/assign', async (req) => {
    const id = idParam(req.params);
    const { driverId } = parse(z.object({ driverId: z.number().int() }), req.body);
    const row = getBookingRow(id);
    if (!row) throw notFound();
    const d = getDriver(driverId);
    if (!d || d.status !== 'approved') throw badRequest('Choose an approved driver');
    if (!canDrive(d.skill, row.transmission)) throw badRequest(`This driver does not drive ${row.transmission} cars`);
    const previous = row.driver_id;
    if (previous === driverId) throw badRequest('Already assigned to this driver');
    const ok = tx(() => assignDriver(id, driverId, actor(req.user.phone), ['searching', 'assigned', 'arrived']));
    if (!ok) throw conflict('Booking can no longer be (re)assigned, or the driver is busy');
    if (previous) emit(`driver:${previous}`, 'unassigned', { id });
    publishBooking(id);
    nudgeDrivers();
    return getBooking(id, 'admin');
  });

  app.post('/bookings/:id/cancel', async (req) => {
    const id = idParam(req.params);
    const { reason } = parse(z.object({ reason: z.string().trim().min(3).max(200) }), req.body);
    const ok = updateBooking(id, ['searching', 'assigned', 'arrived', 'in_progress'], {
      status: 'cancelled', cancelled_at: nowIso(), cancelled_by: 'admin', cancel_reason: reason,
    });
    if (!ok) throw conflict('Booking can no longer be cancelled');
    logEvent(id, 'cancelled', actor(req.user.phone), { reason });
    publishBooking(id);
    nudgeDrivers();
    return getBooking(id, 'admin');
  });

  app.get('/drivers', async () =>
    listDrivers().map((d) => ({ ...d, busyWith: driverActiveBookingId(d.id) ?? null, balance: driverBalance(d.id) })));

  app.post('/drivers/:id/status', async (req) => {
    const id = idParam(req.params);
    const { status } = parse(z.object({ status: z.enum(['pending', 'approved', 'suspended']) }), req.body);
    const d = getDriver(id);
    if (!d) throw notFound();
    if (status === 'approved' && (!d.name || !d.licenseNo || !d.phone)) throw badRequest('Driver has not completed their profile');
    run(`UPDATE drivers SET status = ?, is_online = CASE WHEN ? = 'approved' THEN is_online ELSE 0 END WHERE id = ?`, status, status, id);
    emit(`driver:${id}`, 'profile', {});
    return getDriver(id);
  });

  app.get('/drivers/:id/ledger', async (req) =>
    all('SELECT id, booking_id AS bookingId, type, amount, note, at FROM driver_ledger WHERE driver_id = ? ORDER BY id DESC', idParam(req.params)));

  /** Records cash a driver handed over for commission they owe. */
  app.post('/drivers/:id/settlement', async (req) => {
    const id = idParam(req.params);
    const { amount, note } = parse(z.object({ amount: z.number().int().positive(), note: z.string().max(200).optional() }), req.body);
    if (!getDriver(id)) throw notFound();
    run("INSERT INTO driver_ledger (driver_id, type, amount, note) VALUES (?, 'settlement', ?, ?)",
      id, -amount, note || `Settlement recorded by ${req.user.phone}`);
    return { balance: driverBalance(id) };
  });

  /** Records money we paid a driver for trips customers paid online. */
  app.post('/drivers/:id/payout', async (req) => {
    const id = idParam(req.params);
    const { amount, note } = parse(z.object({ amount: z.number().int().positive(), note: z.string().max(200).optional() }), req.body);
    if (!getDriver(id)) throw notFound();
    run("INSERT INTO driver_ledger (driver_id, type, amount, note) VALUES (?, 'payout', ?, ?)",
      id, amount, note || `Payout recorded by ${req.user.phone}`);
    return { balance: driverBalance(id) };
  });

  /** Online payments, newest first. */
  app.get('/payments', async () =>
    all(`SELECT p.id, p.booking_id AS bookingId, p.order_id AS orderId, p.payment_id AS paymentId, p.amount, p.status,
                p.error, p.created_at AS createdAt, p.paid_at AS paidAt, c.name AS customerName
         FROM payments p JOIN bookings b ON b.id = p.booking_id JOIN customers c ON c.id = b.customer_id
         ORDER BY p.id DESC LIMIT 200`));

  app.get('/pricing', async () => getPricing());

  app.put('/pricing', async (req) => {
    const money = z.number().int().min(0).max(100_000);
    const p: PricingConfig = parse(
      z.object({
        baseFare: money,
        baseHours: z.number().int().min(1).max(12),
        extraPer30Min: money,
        nightSurcharge: money,
        nightStartHour: z.number().int().min(0).max(23),
        nightEndHour: z.number().int().min(0).max(23),
        commissionPct: z.number().min(0).max(100),
      }),
      req.body,
    );
    setPricing(p);
    return p;
  });
}
