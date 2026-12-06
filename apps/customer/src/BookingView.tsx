import { useState } from 'react';
import type { Booking } from '@app/shared';
import {
  ErrorText, FareTable, StatusBadge, api, elapsedMinutes, minutesLabel, phoneDisplay, rupees, time, useAction, useTicker,
} from '@app/web';

interface Props {
  booking: Booking;
  onChange: (b: Booking) => void;
  onDone: () => void;
}

export function BookingView({ booking: b, onChange, onDone }: Props) {
  const { busy, error, run } = useAction();
  useTicker(30_000);
  const cancel = () => {
    if (!confirm('Cancel this booking?')) return;
    run(async () => onChange(await api<Booking>(`/customer/bookings/${b.id}/cancel`, { body: {} })));
  };

  return (
    <div className="stack">
      <section className="card stack">
        <div className="row between">
          <h2>Booking #{b.id}</h2>
          <StatusBadge status={b.status} />
        </div>
        <p className="muted small">{b.vehicle.makeModel} · {b.vehicle.regNo} · {b.bookedHours} h booked</p>
        <p className="small">{b.pickupAddress}</p>
      </section>

      {b.status === 'searching' && (
        <section className="card stack">
          <h2>Finding a driver near you…</h2>
          <p className="muted">
            {b.needsManual
              ? 'It is taking longer than usual. Our team is arranging a driver for you and may call you.'
              : 'Nearby drivers have been notified. This usually takes a minute or two.'}
          </p>
        </section>
      )}

      {b.driver && ['assigned', 'arrived', 'in_progress'].includes(b.status) && (
        <section className="card stack">
          <h3>Your driver</h3>
          <div className="row between">
            <div>
              <strong>{b.driver.name}</strong>
              {b.driver.rating != null && <span className="muted"> · ★ {b.driver.rating}</span>}
              <p className="muted small">{phoneDisplay(b.driver.phone)}</p>
            </div>
            {b.driver.phone && <a href={`tel:${b.driver.phone}`}><button>Call</button></a>}
          </div>
        </section>
      )}

      {b.startOtp && (
        <section className="card stack">
          <h3>Trip start code</h3>
          <div className="otp">{b.startOtp}</div>
          <p className="muted small">Share this code with the driver only once they are with you and your car. The trip starts when they enter it.</p>
        </section>
      )}

      {b.status === 'in_progress' && b.startedAt && (
        <section className="card stack">
          <h3>Trip in progress</h3>
          <p>Started at {time(b.startedAt)} · {minutesLabel(elapsedMinutes(b.startedAt))} so far</p>
          <p className="muted small">Estimate for {b.bookedHours} h: {rupees(b.fareEstimate)}. Final fare is based on the actual time.</p>
        </section>
      )}

      {b.status === 'completed' && b.fare && (
        <section className="card stack">
          <h2>Trip completed</h2>
          <p>{time(b.startedAt)} – {time(b.endedAt)}</p>
          <FareTable fare={b.fare} />
          <p className="big-number">
            {b.paymentStatus === 'collected' ? `Paid ${rupees(b.fare.total)} in cash` : `Please pay ${rupees(b.fare.total)} in cash to your driver`}
          </p>
          <Rate booking={b} onChange={onChange} />
          <button className="primary" onClick={onDone}>Done</button>
        </section>
      )}

      {b.status === 'cancelled' && (
        <section className="card stack">
          <p>This booking was cancelled{b.cancelReason ? `: ${b.cancelReason}` : ''}.</p>
          <button className="primary" onClick={onDone}>Book again</button>
        </section>
      )}

      {['searching', 'assigned', 'arrived'].includes(b.status) && (
        <button className="danger" disabled={busy} onClick={cancel}>Cancel booking</button>
      )}
      <ErrorText error={error} />
    </div>
  );
}

function Rate({ booking, onChange }: { booking: Booking; onChange: (b: Booking) => void }) {
  const [stars, setStars] = useState(booking.rating ?? 0);
  const { error, run } = useAction();
  const rate = (n: number) => {
    setStars(n);
    run(async () => onChange(await api<Booking>(`/customer/bookings/${booking.id}/rate`, { body: { stars: n } })));
  };
  return (
    <div>
      <p className="muted small">{booking.rating ? 'Thanks for rating your driver' : 'Rate your driver'}</p>
      <div className="stars" role="radiogroup" aria-label="Rating">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} className={n <= stars ? 'on' : ''} onClick={() => rate(n)} aria-label={`${n} stars`}>★</button>
        ))}
      </div>
      <ErrorText error={error} />
    </div>
  );
}
