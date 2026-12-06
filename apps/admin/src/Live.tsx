import { useCallback, useEffect, useState } from 'react';
import { ACTIVE_STATUSES, type Booking, type Driver } from '@app/shared';
import { ErrorText, StatusBadge, api, dateTime, phoneDisplay, rupees, time, useAction, useSocket } from '@app/web';

interface Overview {
  searching: number; needsManual: number; inProgress: number; completed24h: number; revenue24h: number; driversOnline: number; driversPending: number;
}

export function Live({ token, scope }: { token: string; scope: 'active' | 'all' }) {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [assigning, setAssigning] = useState<number | null>(null);
  const { error, run } = useAction();

  const load = useCallback(() => run(async () => {
    const [b, o] = await Promise.all([api<Booking[]>(`/admin/bookings?scope=${scope}`), api<Overview>('/admin/overview')]);
    setBookings(b);
    setOverview(o);
  }), [run, scope]);
  useEffect(() => { load(); }, [load]);

  useSocket(token, {
    connect: () => load(),
    booking: (b: Booking) => {
      setBookings((list) => {
        const rest = list.filter((x) => x.id !== b.id);
        const keep = scope === 'all' || ACTIVE_STATUSES.includes(b.status);
        return keep ? [b, ...rest].sort((x, y) => y.id - x.id) : rest;
      });
      api<Overview>('/admin/overview').then(setOverview).catch(() => {});
      if (b.needsManual && b.status === 'searching') navigator.vibrate?.(200);
    },
  });

  const cancel = (b: Booking) => {
    const reason = prompt(`Cancel booking #${b.id}? Reason:`);
    if (reason) run(async () => { await api(`/admin/bookings/${b.id}/cancel`, { body: { reason } }); });
  };

  // Bookings nobody picked up go to the top.
  const sorted = [...bookings].sort((a, b) => Number(b.needsManual && b.status === 'searching') - Number(a.needsManual && a.status === 'searching'));

  return (
    <div className="stack">
      {overview && scope === 'active' && (
        <div className="grid-stats">
          <Stat label="Need a driver (manual)" value={overview.needsManual} warn={overview.needsManual > 0} />
          <Stat label="Searching" value={overview.searching} />
          <Stat label="On trips / en route" value={overview.inProgress} />
          <Stat label="Drivers online" value={overview.driversOnline} />
          <Stat label="Drivers awaiting approval" value={overview.driversPending} warn={overview.driversPending > 0} />
          <Stat label="Completed (24 h)" value={overview.completed24h} />
          <Stat label="Commission (24 h)" value={rupees(overview.revenue24h)} />
        </div>
      )}
      <ErrorText error={error} />
      <div className="card table-wrap">
        <table>
          <thead>
            <tr><th>#</th><th>Status</th><th>Requested</th><th>Customer</th><th>Car</th><th>Pickup</th><th>Driver</th><th>Fare</th><th></th></tr>
          </thead>
          <tbody>
            {sorted.length === 0 && <tr><td colSpan={9} className="muted">No bookings.</td></tr>}
            {sorted.map((b) => (
              <tr key={b.id} className={b.needsManual && b.status === 'searching' ? 'row-warn' : ''}>
                <td>{b.id}</td>
                <td>
                  <StatusBadge status={b.status} />
                  {b.needsManual && b.status === 'searching' && <div className="small" style={{ color: 'var(--warn)' }}>Assign manually</div>}
                  {b.status === 'completed' && <div className="small muted">{b.paymentStatus === 'collected' ? (b.paymentMethod === 'online' ? 'paid online' : 'paid cash') : 'payment pending'}</div>}
                </td>
                <td>{dateTime(b.requestedAt)}</td>
                <td>{b.customer.name}<div className="small muted">{phoneDisplay(b.customer.phone)}</div></td>
                <td>{b.vehicle.makeModel}<div className="small muted">{b.vehicle.regNo} · {b.vehicle.transmission}</div></td>
                <td style={{ maxWidth: 240 }}>{b.pickupAddress}<div className="small muted">{b.bookedHours} h · OTP {b.startOtp}</div></td>
                <td>
                  {b.driver ? <>{b.driver.name}<div className="small muted">{phoneDisplay(b.driver.phone)}</div></> : '—'}
                  {b.startedAt && <div className="small muted">started {time(b.startedAt)}</div>}
                </td>
                <td>{rupees(b.fare?.total ?? b.fareEstimate)}{!b.fare && <div className="small muted">estimate</div>}</td>
                <td>
                  {['searching', 'assigned', 'arrived'].includes(b.status) && (
                    <button onClick={() => setAssigning(assigning === b.id ? null : b.id)}>{b.driver ? 'Reassign' : 'Assign'}</button>
                  )}
                  {ACTIVE_STATUSES.includes(b.status) && <button className="danger" onClick={() => cancel(b)}>Cancel</button>}
                  {assigning === b.id && <AssignPicker booking={b} onDone={() => setAssigning(null)} />}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Stat({ label, value, warn }: { label: string; value: number | string; warn?: boolean }) {
  return (
    <div className={`card ${warn ? 'highlight' : ''}`}>
      <p className="muted small">{label}</p>
      <p className="big-number">{value}</p>
    </div>
  );
}

type Candidate = Driver & { distanceKm: number | null; locationFresh: boolean };

function AssignPicker({ booking, onDone }: { booking: Booking; onDone: () => void }) {
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [driverId, setDriverId] = useState<number | ''>('');
  const { busy, error, run } = useAction();
  useEffect(() => { run(async () => setCandidates(await api<Candidate[]>(`/admin/bookings/${booking.id}/candidates`))); }, [booking.id, run]);

  return (
    <div className="stack" style={{ minWidth: 240, marginTop: 8 }}>
      {candidates && candidates.length === 0 && <p className="small muted">No free drivers who can drive a {booking.vehicle.transmission} car.</p>}
      {candidates && candidates.length > 0 && (
        <select value={driverId} onChange={(e) => setDriverId(Number(e.target.value))}>
          <option value="">Choose driver…</option>
          {candidates.map((d) => (
            <option key={d.id} value={d.id}>
              {d.isOnline ? '🟢' : '⚪'} {d.name} · {d.distanceKm != null ? `${d.distanceKm} km${d.locationFresh ? '' : ' (old)'}` : 'no location'} · {phoneDisplay(d.phone)}
            </option>
          ))}
        </select>
      )}
      <div className="row">
        <button className="primary" disabled={busy || !driverId} onClick={() => run(async () => {
          await api(`/admin/bookings/${booking.id}/assign`, { body: { driverId } });
          onDone();
        })}>Assign</button>
        <button onClick={onDone}>Close</button>
      </div>
      <ErrorText error={error} />
    </div>
  );
}
