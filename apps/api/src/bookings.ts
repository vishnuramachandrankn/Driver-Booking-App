import type { SQLInputValue } from 'node:sqlite';
import {
  ACTIVE_STATUSES,
  DEFAULT_PRICING,
  LOCATION_STALE_MINUTES,
  MATCH_RADIUS_KM,
  haversineKm,
  type Booking,
  type BookingStatus,
  type Driver,
  type DriverSkill,
  type FareBreakdown,
  type PricingConfig,
  type Role,
  type Transmission,
} from '@app/shared';
import { all, one, run } from './db.ts';
import { emit } from './realtime.ts';

// ---------- pricing ----------

export function getPricing(): PricingConfig {
  const row = one<{ value: string }>("SELECT value FROM settings WHERE key = 'pricing'");
  return row ? { ...DEFAULT_PRICING, ...JSON.parse(row.value) } : DEFAULT_PRICING;
}

export function setPricing(p: PricingConfig) {
  run(
    "INSERT INTO settings (key, value) VALUES ('pricing', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
    JSON.stringify(p),
  );
}

// ---------- drivers ----------

interface DriverRow {
  id: number;
  phone: string | null;
  email: string | null;
  name: string | null;
  license_no: string | null;
  skill: DriverSkill;
  status: Driver['status'];
  is_online: number;
  lat: number | null;
  lng: number | null;
  location_updated_at: string | null;
  created_at: string;
  rating: number | null;
}

const DRIVER_SELECT = `SELECT d.*, (SELECT ROUND(AVG(stars), 1) FROM ratings r WHERE r.driver_id = d.id) AS rating FROM drivers d`;

export function toDriver(r: DriverRow): Driver {
  return {
    id: r.id,
    phone: r.phone,
    email: r.email,
    name: r.name,
    licenseNo: r.license_no,
    skill: r.skill,
    status: r.status,
    isOnline: !!r.is_online,
    lat: r.lat,
    lng: r.lng,
    locationUpdatedAt: r.location_updated_at,
    rating: r.rating,
    createdAt: r.created_at,
  };
}

export function getDriver(id: number): Driver | undefined {
  const r = one<DriverRow>(`${DRIVER_SELECT} WHERE d.id = ?`, id);
  return r && toDriver(r);
}

export function listDrivers(where = '1=1', ...params: SQLInputValue[]): Driver[] {
  return all<DriverRow>(`${DRIVER_SELECT} WHERE ${where} ORDER BY d.created_at DESC`, ...params).map(toDriver);
}

export const canDrive = (skill: DriverSkill, t: Transmission) => skill === 'both' || skill === t;

const ACTIVE_SQL = ACTIVE_STATUSES.map((s) => `'${s}'`).join(',');
const DRIVER_ACTIVE_SQL = `'assigned','arrived','in_progress'`;

export function driverActiveBookingId(driverId: number): number | undefined {
  return one<{ id: number }>(`SELECT id FROM bookings WHERE driver_id = ? AND status IN (${DRIVER_ACTIVE_SQL})`, driverId)?.id;
}

export function hasFreshLocation(d: Driver) {
  return (
    d.lat != null &&
    d.lng != null &&
    !!d.locationUpdatedAt &&
    Date.now() - Date.parse(d.locationUpdatedAt) < LOCATION_STALE_MINUTES * 60_000
  );
}

// ---------- bookings ----------

interface BookingRow {
  id: number;
  status: BookingStatus;
  customer_id: number;
  driver_id: number | null;
  pickup_address: string;
  pickup_lat: number;
  pickup_lng: number;
  booked_hours: number;
  start_otp: string;
  fare_estimate: number;
  fare_json: string | null;
  payment_status: Booking['paymentStatus'];
  payment_method: Booking['paymentMethod'];
  needs_manual: number;
  requested_at: string;
  assigned_at: string | null;
  arrived_at: string | null;
  started_at: string | null;
  ended_at: string | null;
  cancelled_at: string | null;
  cancelled_by: Role | null;
  cancel_reason: string | null;
  vehicle_id: number;
  make_model: string;
  reg_no: string;
  transmission: Transmission;
  c_name: string | null;
  c_phone: string | null;
  d_name: string | null;
  d_phone: string | null;
  d_rating: number | null;
  stars: number | null;
}

const BOOKING_SELECT = `
SELECT b.*, v.make_model, v.reg_no, v.transmission,
       c.name AS c_name, c.phone AS c_phone,
       d.name AS d_name, d.phone AS d_phone,
       (SELECT ROUND(AVG(stars), 1) FROM ratings r2 WHERE r2.driver_id = b.driver_id) AS d_rating,
       r.stars
FROM bookings b
JOIN vehicles v ON v.id = b.vehicle_id
JOIN customers c ON c.id = b.customer_id
LEFT JOIN drivers d ON d.id = b.driver_id
LEFT JOIN ratings r ON r.booking_id = b.id`;

/** Shapes a booking for one audience. The start OTP is never shown to drivers. */
function toBooking(r: BookingRow, view: Role): Booking {
  const b: Booking = {
    id: r.id,
    status: r.status,
    pickupAddress: r.pickup_address,
    pickupLat: r.pickup_lat,
    pickupLng: r.pickup_lng,
    bookedHours: r.booked_hours,
    requestedAt: r.requested_at,
    assignedAt: r.assigned_at,
    arrivedAt: r.arrived_at,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    cancelledAt: r.cancelled_at,
    cancelledBy: r.cancelled_by,
    cancelReason: r.cancel_reason,
    fareEstimate: r.fare_estimate,
    fare: r.fare_json ? (JSON.parse(r.fare_json) as FareBreakdown) : null,
    paymentMethod: r.payment_method,
    paymentStatus: r.payment_status,
    needsManual: !!r.needs_manual,
    vehicle: { id: r.vehicle_id, makeModel: r.make_model, regNo: r.reg_no, transmission: r.transmission },
    customer: { id: r.customer_id, name: r.c_name, phone: r.c_phone },
    driver: r.driver_id ? { id: r.driver_id, name: r.d_name, phone: r.d_phone, rating: r.d_rating } : null,
    rating: r.stars,
  };
  if (view === 'admin' || (view === 'customer' && ['assigned', 'arrived'].includes(r.status))) {
    b.startOtp = r.start_otp;
  }
  return b;
}

export function getBookingRow(id: number) {
  return one<BookingRow>(`${BOOKING_SELECT} WHERE b.id = ?`, id);
}

export function getBooking(id: number, view: Role): Booking | undefined {
  const r = getBookingRow(id);
  return r && toBooking(r, view);
}

export function listBookings(view: Role, where: string, params: SQLInputValue[], limit = 100): Booking[] {
  return all<BookingRow>(`${BOOKING_SELECT} WHERE ${where} ORDER BY b.id DESC LIMIT ${limit}`, ...params).map((r) =>
    toBooking(r, view),
  );
}

export function activeBookingForCustomer(customerId: number) {
  return listBookings('customer', `b.customer_id = ? AND b.status IN (${ACTIVE_SQL})`, [customerId], 1)[0] ?? null;
}

export function activeBookingForDriver(driverId: number) {
  return listBookings('driver', `b.driver_id = ? AND b.status IN (${DRIVER_ACTIVE_SQL})`, [driverId], 1)[0] ?? null;
}

export function logEvent(bookingId: number, type: string, actor: string, data?: unknown) {
  run('INSERT INTO booking_events (booking_id, type, actor, data) VALUES (?, ?, ?, ?)', bookingId, type, actor,
    data === undefined ? null : JSON.stringify(data));
}

/**
 * Moves a booking on only if it is still in one of the expected states, so two
 * drivers accepting at once can't both win. Returns false if nothing changed.
 */
export function updateBooking(
  id: number,
  expected: BookingStatus[],
  sets: Record<string, SQLInputValue>,
  extraWhere = '',
  extraParams: SQLInputValue[] = [],
): boolean {
  const cols = Object.keys(sets);
  const res = run(
    `UPDATE bookings SET ${cols.map((c) => `${c} = ?`).join(', ')}
     WHERE id = ? AND status IN (${expected.map(() => '?').join(',')}) ${extraWhere}`,
    ...cols.map((c) => sets[c]), id, ...expected, ...extraParams,
  );
  return Number(res.changes) === 1;
}

/** Tells everyone involved that a booking changed. */
export function publishBooking(id: number) {
  const r = getBookingRow(id);
  if (!r) return;
  emit(`customer:${r.customer_id}`, 'booking', toBooking(r, 'customer'));
  if (r.driver_id) emit(`driver:${r.driver_id}`, 'booking', toBooking(r, 'driver'));
  emit('admin', 'booking', toBooking(r, 'admin'));
}

/** Tells drivers the list of open requests changed, so they refetch their offers. */
export function nudgeDrivers() {
  emit('drivers', 'offers', {});
}

// ---------- matching ----------

/** Online, approved, free drivers near the pickup who can drive this car. */
export function eligibleDrivers(b: { pickup_lat: number; pickup_lng: number; transmission: Transmission }) {
  return listDrivers("d.status = 'approved' AND d.is_online = 1")
    .filter((d) => hasFreshLocation(d) && canDrive(d.skill, b.transmission) && !driverActiveBookingId(d.id))
    .map((d) => ({ driver: d, distanceKm: haversineKm({ lat: d.lat!, lng: d.lng! }, { lat: b.pickup_lat, lng: b.pickup_lng }) }))
    .filter((x) => x.distanceKm <= MATCH_RADIUS_KM)
    .sort((a, b2) => a.distanceKm - b2.distanceKm);
}

/** Open requests a driver may accept right now, nearest first. */
export function offersForDriver(d: Driver): Booking[] {
  if (d.status !== 'approved' || !d.isOnline || !hasFreshLocation(d) || driverActiveBookingId(d.id)) return [];
  return listBookings('driver', "b.status = 'searching'", [], 50)
    .filter((b) => canDrive(d.skill, b.vehicle.transmission))
    .map((b) => ({ ...b, distanceKm: Math.round(haversineKm({ lat: d.lat!, lng: d.lng! }, { lat: b.pickupLat, lng: b.pickupLng }) * 10) / 10 }))
    .filter((b) => b.distanceKm <= MATCH_RADIUS_KM)
    .sort((a, b) => a.distanceKm - b.distanceKm);
}

/** Hands a booking to a driver (driver accept or admin assignment). */
export function assignDriver(bookingId: number, driverId: number, actor: string, from: BookingStatus[] = ['searching']) {
  if (driverActiveBookingId(driverId)) return false;
  const ok = updateBooking(bookingId, from, {
    driver_id: driverId,
    status: 'assigned',
    assigned_at: new Date().toISOString(),
    needs_manual: 0,
  });
  if (ok) logEvent(bookingId, 'assigned', actor, { driverId });
  return ok;
}
