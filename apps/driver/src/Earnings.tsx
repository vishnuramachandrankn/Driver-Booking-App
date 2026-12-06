import { useEffect, useState } from 'react';
import { ErrorText, api, dateTime, rupees, useAction } from '@app/web';

interface Period { trips: number; earned: number; collected: number }
interface EarningsData {
  today: Period;
  last7Days: Period;
  last30Days: Period;
  balance: number;
  ledger: { id: number; bookingId: number | null; type: string; amount: number; note: string | null; at: string }[];
}

export function Earnings() {
  const [data, setData] = useState<EarningsData | null>(null);
  const { error, run } = useAction();
  useEffect(() => { run(async () => setData(await api<EarningsData>('/driver/earnings'))); }, [run]);
  if (!data) return <ErrorText error={error} />;

  return (
    <div className="stack">
      <div className="grid-stats">
        {([['Today', data.today], ['Last 7 days', data.last7Days], ['Last 30 days', data.last30Days]] as const).map(([label, p]) => (
          <div key={label} className="card">
            <p className="muted small">{label}</p>
            <p className="big-number">{rupees(p.earned)}</p>
            <p className="muted small">{p.trips} trips</p>
          </div>
        ))}
      </div>
      <div className={`card ${data.balance > 0 ? 'highlight' : ''}`}>
        <p className="muted small">{data.balance > 0 ? 'You owe us' : data.balance < 0 ? 'We owe you' : 'Balance'}</p>
        <p className="big-number">{rupees(Math.abs(data.balance))}</p>
        <p className="small">
          Cash trips: you keep the cash and owe us the commission. Online trips: we receive the fare and owe you your earning.
          The two are netted here; the ops team settles the difference and records it.
        </p>
      </div>
      <div className="card table-wrap">
        <h3>Balance history</h3>
        <table>
          <thead><tr><th>When</th><th>What</th><th>Amount</th></tr></thead>
          <tbody>
            {data.ledger.map((l) => (
              <tr key={l.id}><td>{dateTime(l.at)}</td><td>{l.note}</td><td>{rupees(l.amount)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
