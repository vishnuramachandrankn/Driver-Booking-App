import { createHmac, timingSafeEqual } from 'node:crypto';
import { getBookingRow, logEvent, publishBooking } from './bookings.ts';
import { nowIso, one, run, tx } from './db.ts';
import { env } from './env.ts';
import { HttpError, conflict, notFound } from './http.ts';

/**
 * Razorpay: the customer pays the final fare online after the trip.
 * 1. createOrder: we create a Razorpay order for the exact fare (the browser can't change it).
 * 2. The customer pays in Razorpay Checkout.
 * 3. verifyCheckout (browser callback) and/or the webhook confirm it; markPaid is idempotent.
 */

export const razorpayEnabled = () => !!(env.razorpay.keyId && env.razorpay.keySecret);

function hmacHex(secret: string, data: string) {
  return createHmac('sha256', secret).update(data).digest('hex');
}

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

async function razorpayApi<T>(path: string, body: unknown): Promise<T> {
  const auth = Buffer.from(`${env.razorpay.keyId}:${env.razorpay.keySecret}`).toString('base64');
  const res = await fetch(`https://api.razorpay.com/v1${path}`, {
    method: 'POST',
    headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: { description?: string } };
  if (!res.ok) {
    console.error('[razorpay]', res.status, JSON.stringify(data));
    throw new HttpError(502, 'Could not start the payment. Please try again or pay cash');
  }
  return data;
}

/** Creates a Razorpay order for a completed, unpaid booking of this customer. */
export async function createOrder(bookingId: number, customerId: number) {
  if (!razorpayEnabled()) throw new HttpError(503, 'Online payment is not available right now. Please pay cash');
  const b = getBookingRow(bookingId);
  if (!b || b.customer_id !== customerId) throw notFound('Booking not found');
  if (b.status !== 'completed') throw conflict('You can pay once the trip has ended');
  if (b.payment_status !== 'pending') throw conflict('This trip is already paid');
  const amount = one<{ fare_total: number }>('SELECT fare_total FROM bookings WHERE id = ?', bookingId)!.fare_total;

  const order = await razorpayApi<{ id: string; amount: number; currency: string }>('/orders', {
    amount: amount * 100, // paise
    currency: 'INR',
    receipt: `booking_${bookingId}`,
    notes: { bookingId: String(bookingId) },
  });
  run('INSERT INTO payments (booking_id, order_id, amount) VALUES (?, ?, ?)', bookingId, order.id, amount);
  logEvent(bookingId, 'payment_order_created', `customer:${customerId}`, { orderId: order.id, amount });

  const c = one<{ name: string | null; email: string | null; phone: string | null }>(
    'SELECT name, email, phone FROM customers WHERE id = ?', customerId,
  );
  return {
    keyId: env.razorpay.keyId,
    orderId: order.id,
    amount: order.amount,
    currency: order.currency,
    description: `Driver booking #${bookingId}`,
    prefill: { name: c?.name ?? undefined, email: c?.email ?? undefined, contact: c?.phone ?? undefined },
  };
}

/**
 * Marks an order paid: booking paid online, and the driver's share goes onto the
 * ledger as money we owe them. Safe to call twice (checkout callback + webhook).
 */
export function markPaid(orderId: string, paymentId: string, paidPaise?: number) {
  const order = one<{ amount: number; status: string }>('SELECT amount, status FROM payments WHERE order_id = ?', orderId);
  if (!order) throw notFound('Unknown payment order');
  if (order.status !== 'paid' && paidPaise != null && paidPaise !== order.amount * 100) {
    run("UPDATE payments SET status = 'failed', error = ? WHERE order_id = ?", `amount mismatch: ${paidPaise} paise`, orderId);
    console.warn(`[razorpay] order ${orderId}: paid ${paidPaise} paise, expected ${order.amount * 100}`);
    return;
  }
  const changedBookingId = tx(() => {
    const p = one<{ booking_id: number; amount: number; status: string }>(
      'SELECT booking_id, amount, status FROM payments WHERE order_id = ?', orderId,
    );
    if (!p || p.status === 'paid') return null;
    run("UPDATE payments SET status = 'paid', payment_id = ?, paid_at = ? WHERE order_id = ?", paymentId, nowIso(), orderId);
    const res = run(
      "UPDATE bookings SET payment_status = 'collected', payment_method = 'online' WHERE id = ? AND payment_status = 'pending'",
      p.booking_id,
    );
    if (Number(res.changes) === 1) {
      const b = one<{ driver_id: number; driver_earning: number }>('SELECT driver_id, driver_earning FROM bookings WHERE id = ?', p.booking_id)!;
      run("INSERT INTO driver_ledger (driver_id, booking_id, type, amount, note) VALUES (?, ?, 'earning_due', ?, ?)",
        b.driver_id, p.booking_id, -b.driver_earning, `Earning for booking #${p.booking_id} (paid online)`);
      logEvent(p.booking_id, 'paid_online', 'razorpay', { orderId, paymentId });
    } else {
      // Already paid in cash: record it so ops can refund the online payment.
      logEvent(p.booking_id, 'paid_twice', 'razorpay', { orderId, paymentId });
      console.warn(`[razorpay] booking ${p.booking_id} was already paid; online payment ${paymentId} needs a refund`);
    }
    return p.booking_id;
  });
  if (changedBookingId) publishBooking(changedBookingId);
}

/** Checkout success callback from the browser: trust it only if Razorpay's signature checks out. */
export function verifyCheckout(customerId: number, orderId: string, paymentId: string, signature: string) {
  const p = one<{ booking_id: number }>('SELECT booking_id FROM payments WHERE order_id = ?', orderId);
  const b = p && getBookingRow(p.booking_id);
  if (!b || b.customer_id !== customerId) throw notFound('Payment not found');
  if (!safeEqual(hmacHex(env.razorpay.keySecret, `${orderId}|${paymentId}`), signature)) {
    throw new HttpError(400, 'Payment could not be verified');
  }
  markPaid(orderId, paymentId);
}

/** Razorpay webhook: the source of truth if the customer closed the app before the callback. */
export function handleWebhook(rawBody: string, signature: string | undefined) {
  if (!env.razorpay.webhookSecret) throw new HttpError(503, 'Webhook not configured');
  if (!signature || !safeEqual(hmacHex(env.razorpay.webhookSecret, rawBody), signature)) {
    throw new HttpError(400, 'Invalid signature');
  }
  const event = JSON.parse(rawBody) as {
    event: string;
    payload?: { payment?: { entity?: { id: string; order_id: string; amount: number; error_description?: string } } };
  };
  const pay = event.payload?.payment?.entity;
  if (!pay?.order_id) return;
  const known = one('SELECT 1 FROM payments WHERE order_id = ?', pay.order_id);
  if (!known) return; // not one of ours (e.g. another app on the same account)
  if (event.event === 'payment.captured' || event.event === 'order.paid') {
    markPaid(pay.order_id, pay.id, pay.amount);
  } else if (event.event === 'payment.failed') {
    run("UPDATE payments SET error = ? WHERE order_id = ? AND status = 'created'", pay.error_description ?? 'failed', pay.order_id);
  }
}
