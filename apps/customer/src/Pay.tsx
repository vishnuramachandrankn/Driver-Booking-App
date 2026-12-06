import { useEffect, useState } from 'react';
import type { Booking } from '@app/shared';
import { ErrorText, api, getConfig, rupees, useAction } from '@app/web';

interface Order {
  keyId: string;
  orderId: string;
  amount: number;
  currency: string;
  description: string;
  prefill: { name?: string; email?: string; contact?: string };
}

interface RazorpayResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayInstance {
  open(): void;
  on(event: 'payment.failed', cb: (r: { error?: { description?: string } }) => void): void;
}

declare global {
  interface Window {
    Razorpay?: new (opts: Record<string, unknown>) => RazorpayInstance;
  }
}

let scriptPromise: Promise<void> | null = null;
function loadCheckout() {
  scriptPromise ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = () => resolve();
    s.onerror = () => {
      scriptPromise = null;
      reject(new Error('Could not load the payment page. Check your connection'));
    };
    document.body.appendChild(s);
  });
  return scriptPromise;
}

/** End-of-trip payment: pay online with Razorpay, or hand cash to the driver. */
export function PaySection({ booking: b, onChange }: { booking: Booking; onChange: (b: Booking) => void }) {
  const [online, setOnline] = useState(false);
  const { busy, error, setError, run } = useAction();
  useEffect(() => { getConfig().then((c) => setOnline(c.onlinePayments)).catch(() => {}); }, []);
  const total = b.fare?.total ?? 0;

  if (b.paymentStatus === 'collected') {
    return <p className="big-number">Paid {rupees(total)} {b.paymentMethod === 'online' ? 'online' : 'in cash'}</p>;
  }

  const pay = () =>
    run(async () => {
      const [order] = await Promise.all([api<Order>(`/customer/bookings/${b.id}/pay`, { body: {} }), loadCheckout()]);
      if (!window.Razorpay) throw new Error('Could not load the payment page');
      await new Promise<void>((resolve) => {
        const rzp = new window.Razorpay!({
          key: order.keyId,
          order_id: order.orderId,
          amount: order.amount,
          currency: order.currency,
          name: 'Book a Driver',
          description: order.description,
          prefill: order.prefill,
          theme: { color: '#0b6e4f' },
          handler: async (r: RazorpayResponse) => {
            try {
              onChange(await api<Booking>('/customer/payments/verify', {
                body: { orderId: r.razorpay_order_id, paymentId: r.razorpay_payment_id, signature: r.razorpay_signature },
              }));
            } catch (e) {
              setError(e instanceof Error ? e.message : 'Payment could not be confirmed');
            }
            resolve();
          },
          modal: { ondismiss: () => resolve() },
        });
        rzp.on('payment.failed', (r) => setError(r.error?.description ?? 'Payment failed. Try again or pay cash'));
        rzp.open();
      });
    });

  return (
    <div className="stack">
      <p className="big-number">To pay: {rupees(total)}</p>
      {online && (
        <button className="primary big" disabled={busy} onClick={pay}>Pay {rupees(total)} online</button>
      )}
      <p className="muted small">{online ? 'Or pay cash to your driver.' : 'Please pay cash to your driver.'}</p>
      <ErrorText error={error} />
    </div>
  );
}
