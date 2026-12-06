import { useEffect, useState } from 'react';
import type { Booking } from '@app/shared';
import { ErrorText, StatusBadge, api, dateTime, rupees, useAction } from '@app/web';

export function History() {
  const [list, setList] = useState<Booking[] | null>(null);
  const { error, run } = useAction();
  useEffect(() => { run(async () => setList(await api<Booking[]>('/customer/bookings'))); }, [run]);

  if (!list) return <ErrorText error={error} />;
  if (!list.length) return <p className="muted">No trips yet.</p>;
  return (
    <div className="stack">
      {list.map((b) => (
        <div key={b.id} className="card row between">
          <div>
            <strong>{dateTime(b.requestedAt)}</strong>
            <p className="muted small">{b.vehicle.makeModel} · {b.driver?.name ?? 'No driver'}</p>
          </div>
          <div style={{ textAlign: 'right' }}>
            <StatusBadge status={b.status} />
            <p>{rupees(b.fare?.total ?? null)}</p>
          </div>
        </div>
      ))}
    </div>
  );
}
