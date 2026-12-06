import { useCallback, useEffect, useState } from 'react';
import type { Driver, DriverStatus } from '@app/shared';
import { ErrorText, api, dateTime, phoneDisplay, rupees, useAction, useSocket } from '@app/web';

type Row = Driver & { busyWith: number | null; commissionOwed: number };

export function Drivers({ token }: { token: string }) {
  const [drivers, setDrivers] = useState<Row[]>([]);
  const [filter, setFilter] = useState<DriverStatus | 'all'>('all');
  const { busy, error, run } = useAction();

  const load = useCallback(() => run(async () => setDrivers(await api<Row[]>('/admin/drivers'))), [run]);
  useEffect(() => { load(); }, [load]);
  useSocket(token, { connect: () => load(), booking: () => load() });

  const setStatus = (d: Row, status: DriverStatus) => run(async () => { await api(`/admin/drivers/${d.id}/status`, { body: { status } }); await load(); });
  const settle = (d: Row) => {
    const value = prompt(`${d.name} owes ${rupees(d.commissionOwed)}. Amount received (₹):`, String(Math.max(d.commissionOwed, 0)));
    const amount = Number(value);
    if (!value || !Number.isInteger(amount) || amount <= 0) return;
    run(async () => { await api(`/admin/drivers/${d.id}/settlement`, { body: { amount } }); await load(); });
  };

  const shown = drivers.filter((d) => filter === 'all' || d.status === filter);

  return (
    <div className="stack">
      <div className="row">
        <span className="muted">Show</span>
        <select value={filter} onChange={(e) => setFilter(e.target.value as DriverStatus | 'all')} style={{ width: 'auto' }}>
          <option value="all">All drivers</option>
          <option value="pending">Awaiting approval</option>
          <option value="approved">Approved</option>
          <option value="suspended">Suspended</option>
        </select>
        <span className="muted small">Before approving, check the licence and ID in person and do a background check.</span>
      </div>
      <ErrorText error={error} />
      <div className="card table-wrap">
        <table>
          <thead>
            <tr><th>Driver</th><th>Licence</th><th>Drives</th><th>Status</th><th>Now</th><th>Rating</th><th>Commission owed</th><th>Joined</th><th></th></tr>
          </thead>
          <tbody>
            {shown.length === 0 && <tr><td colSpan={9} className="muted">No drivers.</td></tr>}
            {shown.map((d) => (
              <tr key={d.id}>
                <td>{d.name ?? <span className="muted">No name yet</span>}<div className="small muted">{phoneDisplay(d.phone)}</div></td>
                <td>{d.licenseNo ?? '—'}</td>
                <td>{d.skill}</td>
                <td>{d.status}</td>
                <td>{d.busyWith ? `On booking #${d.busyWith}` : d.isOnline ? '🟢 Online' : 'Offline'}</td>
                <td>{d.rating ?? '—'}</td>
                <td>{rupees(d.commissionOwed)}</td>
                <td>{dateTime(d.createdAt)}</td>
                <td className="row">
                  {d.status !== 'approved' && <button className="primary" disabled={busy} onClick={() => setStatus(d, 'approved')}>Approve</button>}
                  {d.status === 'approved' && <button className="danger" disabled={busy} onClick={() => confirm(`Suspend ${d.name}?`) && setStatus(d, 'suspended')}>Suspend</button>}
                  {d.commissionOwed > 0 && <button disabled={busy} onClick={() => settle(d)}>Record payment</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
