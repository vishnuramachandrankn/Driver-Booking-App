import { randomInt } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { CITY, MAX_BOOKING_HOURS, estimateFare, isInServiceArea, type Vehicle } from '@app/shared';
import { requireRole, setAccountPhone } from '../auth.ts';
import { createOrder, verifyCheckout } from '../payments.ts';
import {
  activeBookingForCustomer,
  eligibleDrivers,
  getBooking,
  getBookingRow,
  getPricing,
  listBookings,
  logEvent,
  nudgeDrivers,
  publishBooking,
  updateBooking,
} from '../bookings.ts';
import { all, nowIso, one, run, tx } from '../db.ts';
import { badRequest, conflict, idParam, notFound, parse } from '../http.ts';

const vehicleSchema = z.object({
  makeModel: z.string().trim().min(2).max(60),
  regNo: z.string().trim().toUpperCase().regex(/^[A-Z0-9 -]{4,15}$/, 'Enter a valid registration number'),
  transmission: z.enum(['manual', 'automatic']),
});

const listVehicles = (customerId: number) =>
  all<{ id: number; make_model: string; reg_no: string; transmission: Vehicle['transmission'] }>(
    'SELECT id, make_model, reg_no, transmission FROM vehicles WHERE customer_id = ? AND archived = 0 ORDER BY id', customerId,
  ).map((v): Vehicle => ({ id: v.id, makeModel: v.make_model, regNo: v.reg_no, transmission: v.transmission }));

/** Loads a booking and checks it belongs to this customer. */
function ownBooking(id: number, customerId: number) {
  const row = getBookingRow(id);
  if (!row || row.customer_id !== customerId) throw notFound('Booking not found');
  return row;
}

export async function customerRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireRole('customer'));

  app.get('/me', async (req) => {
    const c = one<{ id: number; phone: string | null; name: string | null; email: string | null }>('SELECT id, phone, name, email FROM customers WHERE id = ?', req.user.id);
    if (!c) throw notFound('Account not found');
    return { customer: c, vehicles: listVehicles(c.id), activeBooking: activeBookingForCustomer(c.id), pricing: getPricing() };
  });

  app.patch('/me', async (req) => {
    const { name, phone } = parse(z.object({ name: z.string().trim().min(2).max(60), phone: z.string().optional() }), req.body);
    if (phone) setAccountPhone('customers', req.user.id, phone);
    run('UPDATE customers SET name = ? WHERE id = ?', name, req.user.id);
    return { ok: true };
  });

  app.post('/vehicles', async (req) => {
    const v = parse(vehicleSchema, req.body);
    run('INSERT INTO vehicles (customer_id, make_model, reg_no, transmission) VALUES (?, ?, ?, ?)',
      req.user.id, v.makeModel, v.regNo, v.transmission);
    return { vehicles: listVehicles(req.user.id) };
  });

  app.delete('/vehicles/:id', async (req) => {
    run('UPDATE vehicles SET archived = 1 WHERE id = ? AND customer_id = ?', idParam(req.params), req.user.id);
    return { vehicles: listVehicles(req.user.id) };
  });

  app.post('/fare-estimate', async (req) => {
    const { hours } = parse(z.object({ hours: z.number().int().min(1).max(MAX_BOOKING_HOURS) }), req.body);
    return estimateFare(getPricing(), hours);
  });

  app.post('/bookings', async (req) => {
    const body = parse(
      z.object({
        vehicleId: z.number().int(),
        pickupAddress: z.string().trim().min(5, 'Add a pickup address with landmark').max(300),
        lat: z.number(),
        lng: z.number(),
        hours: z.number().int().min(1).max(MAX_BOOKING_HOURS),
      }),
      req.body,
    );
    const customer = one<{ name: string | null; phone: string | null }>('SELECT name, phone FROM customers WHERE id = ?', req.user.id);
    if (!customer?.name) throw badRequest('Add your name before booking');
    if (!customer.phone) throw badRequest('Add your mobile number so the driver can call you');
    if (!isInServiceArea(body)) throw badRequest(`Sorry, we only serve ${CITY.name} right now`);
    const vehicle = one<{ transmission: 'manual' | 'automatic' }>(
      'SELECT transmission FROM vehicles WHERE id = ? AND customer_id = ? AND archived = 0', body.vehicleId, req.user.id,
    );
    if (!vehicle) throw badRequest('Choose one of your cars');

    const pricing = getPricing();
    const hours = Math.max(body.hours, pricing.baseHours);
    const id = tx(() => {
      if (activeBookingForCustomer(req.user.id)) throw conflict('You already have an active booking');
      const res = run(
        `INSERT INTO bookings (customer_id, vehicle_id, status, pickup_address, pickup_lat, pickup_lng, booked_hours, start_otp, fare_estimate, requested_at)
         VALUES (?, ?, 'searching', ?, ?, ?, ?, ?, ?, ?)`,
        req.user.id, body.vehicleId, body.pickupAddress, body.lat, body.lng, hours,
        String(randomInt(1000, 10000)), estimateFare(pricing, hours).total, nowIso(),
      );
      const bookingId = Number(res.lastInsertRowid);
      logEvent(bookingId, 'requested', `customer:${req.user.id}`, { hours });
      return bookingId;
    });

    // Nobody nearby: flag it for ops straight away instead of waiting for the timeout.
    const candidates = eligibleDrivers({ pickup_lat: body.lat, pickup_lng: body.lng, transmission: vehicle.transmission });
    if (candidates.length === 0) {
      run('UPDATE bookings SET needs_manual = 1 WHERE id = ?', id);
      logEvent(id, 'no_drivers_nearby', 'system');
    }
    publishBooking(id);
    nudgeDrivers();
    return getBooking(id, 'customer');
  });

  app.get('/bookings', async (req) => listBookings('customer', 'b.customer_id = ?', [req.user.id], 50));

  app.get('/bookings/:id', async (req) => {
    const row = ownBooking(idParam(req.params), req.user.id);
    return getBooking(row.id, 'customer');
  });

  app.post('/bookings/:id/cancel', async (req) => {
    const row = ownBooking(idParam(req.params), req.user.id);
    const { reason } = parse(z.object({ reason: z.string().max(200).optional() }), req.body ?? {});
    const ok = updateBooking(row.id, ['searching', 'assigned', 'arrived'], {
      status: 'cancelled', cancelled_at: nowIso(), cancelled_by: 'customer', cancel_reason: reason ?? null,
    });
    if (!ok) throw conflict('This booking can no longer be cancelled');
    logEvent(row.id, 'cancelled', `customer:${req.user.id}`, { reason });
    publishBooking(row.id);
    nudgeDrivers();
    return getBooking(row.id, 'customer');
  });

  /** Starts an online payment for a completed trip; the app opens Razorpay Checkout with this. */
  app.post('/bookings/:id/pay', async (req) => createOrder(idParam(req.params), req.user.id));

  /** Razorpay Checkout's success callback, checked against Razorpay's signature. */
  app.post('/payments/verify', async (req) => {
    const body = parse(
      z.object({ orderId: z.string().min(5), paymentId: z.string().min(5), signature: z.string().min(10) }),
      req.body,
    );
    verifyCheckout(req.user.id, body.orderId, body.paymentId, body.signature);
    const bookingId = one<{ booking_id: number }>('SELECT booking_id FROM payments WHERE order_id = ?', body.orderId)!.booking_id;
    return getBooking(bookingId, 'customer');
  });

  app.post('/bookings/:id/rate', async (req) => {
    const row = ownBooking(idParam(req.params), req.user.id);
    const { stars, comment } = parse(
      z.object({ stars: z.number().int().min(1).max(5), comment: z.string().max(500).optional() }), req.body,
    );
    if (row.status !== 'completed' || !row.driver_id) throw badRequest('You can rate a trip once it is completed');
    run(
      `INSERT INTO ratings (booking_id, driver_id, stars, comment) VALUES (?, ?, ?, ?)
       ON CONFLICT (booking_id) DO UPDATE SET stars = excluded.stars, comment = excluded.comment`,
      row.id, row.driver_id, stars, comment ?? null,
    );
    return getBooking(row.id, 'customer');
  });
}
