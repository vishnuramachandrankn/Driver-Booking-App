import { useEffect, useState } from 'react';
import type { Booking } from '@app/shared';
import { ErrorText, api, rupees, time, useAction } from '@app/web';

export function Offers({ version, onAccepted }: { version: number; onAccepted: (b: Booking) => void }) {
  const [offers, setOffers] = useState<Booking[]>([]);
  const { busy, error, setError, run } = useAction();

  useEffect(() => {
    api<Booking[]>('/driver/offers').then(setOffers).catch((e) => setError(e.message));
    const t = setInterval(() => api<Booking[]>('/driver/offers').then(setOffers).catch(() => {}), 30_000);
    return () => clearInterval(t);
  }, [version, setError]);

  // Buzz when new requests arrive.
  const count = offers.length;
  useEffect(() => { if (count > 0) navigator.vibrate?.(300); }, [count]);

  const accept = (b: Booking) => run(async () => onAccepted(await api<Booking>(`/driver/bookings/${b.id}/accept`, { body: {} })));

  return (
    <section className="stack">
      <h2>Trip requests near you</h2>
      {offers.length === 0 && <p className="muted">No requests right now. New ones will appear here.</p>}
      {offers.map((b) => (
        <div key={b.id} className="card stack">
          <div className="row between">
            <strong>{b.distanceKm} km away</strong>
            <span>{b.bookedHours} h · est. {rupees(b.fareEstimate)}</span>
          </div>
          <p>{b.pickupAddress}</p>
          <p className="muted small">{b.vehicle.makeModel} · {b.vehicle.transmission} · requested {time(b.requestedAt)}</p>
          <button className="primary" disabled={busy} onClick={() => accept(b)}>Accept trip</button>
        </div>
      ))}
      <ErrorText error={error} />
    </section>
  );
}
