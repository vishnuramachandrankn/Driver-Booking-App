import { useState } from 'react';
import type { Booking } from '@app/shared';
import {
  ErrorText, FareTable, StatusBadge, api, elapsedMinutes, minutesLabel, phoneDisplay, rupees, time, useAction, useTicker,
} from '@app/web';

export function ActiveJob({ booking: b, onChange, onDone }: { booking: Booking; onChange: (b: Booking) => void; onDone: () => void }) {
  const [otp, setOtp] = useState('');
  const { busy, error, run } = useAction();
  useTicker(30_000);
  const act = (path: string, body: unknown = {}) =>
    run(async () => onChange(await api<Booking>(`/driver/bookings/${b.id}/${path}`, { body })));
  const mapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${b.pickupLat},${b.pickupLng}`;

  return (
    <div className="stack">
      <section className="card stack">
        <div className="row between">
          <h2>Booking #{b.id}</h2>
          <StatusBadge status={b.status} />
        </div>
        <div className="row between">
          <div>
            <strong>{b.customer.name}</strong>
            <p className="muted small">{phoneDisplay(b.customer.phone)}</p>
          </div>
          {b.customer.phone && <a href={`tel:${b.customer.phone}`}><button>Call</button></a>}
        </div>
        <p>{b.pickupAddress}</p>
        <p className="muted small">{b.vehicle.makeModel} · {b.vehicle.regNo} · {b.vehicle.transmission} · {b.bookedHours} h booked</p>
        {b.status !== 'completed' && <a href={mapsUrl} target="_blank" rel="noreferrer">Navigate to pickup ↗</a>}
      </section>

      {b.status === 'assigned' && (
        <button className="primary big" disabled={busy} onClick={() => act('arrived')}>I have arrived</button>
      )}

      {(b.status === 'assigned' || b.status === 'arrived') && (
        <form className="card stack" onSubmit={(e) => { e.preventDefault(); act('start', { otp }); }}>
          <h3>Start trip</h3>
          <p className="muted small">Ask the customer for the 4-digit code shown in their app. Check the car for existing scratches first.</p>
          <input className="otp" inputMode="numeric" maxLength={4} value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} aria-label="Start code" />
          <button className="primary" disabled={busy || otp.length !== 4}>Start trip</button>
        </form>
      )}

      {b.status === 'in_progress' && b.startedAt && (
        <section className="card stack">
          <h3>Trip in progress</h3>
          <p className="big-number">{minutesLabel(elapsedMinutes(b.startedAt))}</p>
          <p className="muted small">Started {time(b.startedAt)} · booked for {b.bookedHours} h</p>
          <button className="primary big" disabled={busy} onClick={() => { if (confirm('End the trip now?')) act('end'); }}>End trip</button>
        </section>
      )}

      {b.status === 'completed' && b.fare && (
        <section className="card stack">
          {b.paymentStatus === 'pending' ? (
            <>
              <h2>Collect {rupees(b.fare.total)}</h2>
              <p className="muted small">The customer can pay you cash, or pay online in their app (this screen updates when they do).</p>
              <FareTable fare={b.fare} showSplit />
              <button className="primary big" disabled={busy} onClick={() => act('cash-collected')}>I have collected {rupees(b.fare.total)} in cash</button>
            </>
          ) : (
            <>
              <h2>{b.paymentMethod === 'online' ? `Paid online: ${rupees(b.fare.total)}` : `Cash collected: ${rupees(b.fare.total)}`}</h2>
              <FareTable fare={b.fare} showSplit />
              <p>
                {b.paymentMethod === 'online'
                  ? `Your earning of ${rupees(b.fare.driverEarning)} has been added to what we owe you.`
                  : `${rupees(b.fare.commission)} commission has been added to what you owe us.`}
              </p>
              <button className="primary" onClick={onDone}>Back to requests</button>
            </>
          )}
        </section>
      )}
      <ErrorText error={error} />
    </div>
  );
}
