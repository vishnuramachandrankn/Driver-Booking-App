import { useCallback, useEffect, useState } from 'react';
import { CITY, type Booking, type Customer, type PricingConfig, type Vehicle } from '@app/shared';
import { ErrorText, Header, Login, api, logout, useAction, useSocket, useToken } from '@app/web';
import { BookForm } from './BookForm.tsx';
import { BookingView } from './BookingView.tsx';
import { History } from './History.tsx';

interface Me {
  customer: Customer;
  vehicles: Vehicle[];
  activeBooking: Booking | null;
  pricing: PricingConfig;
}

export function App() {
  const token = useToken();
  if (!token) {
    return <Login role="customer" title="Book a driver" subtitle={`A trained driver for your own car, by the hour. Now in ${CITY.name}.`} />;
  }
  return <Home token={token} />;
}

function Home({ token }: { token: string }) {
  const [me, setMe] = useState<Me | null>(null);
  /** The booking on screen: the active one, or a just-finished one until dismissed. */
  const [current, setCurrent] = useState<Booking | null>(null);
  const [tab, setTab] = useState<'book' | 'history'>('book');
  const { error, run } = useAction();

  const load = useCallback(
    () => run(async () => {
      const m = await api<Me>('/customer/me');
      setMe(m);
      setCurrent((cur) => m.activeBooking ?? (cur && cur.status === 'completed' ? cur : null));
    }),
    [run],
  );
  useEffect(() => { load(); }, [load]);

  useSocket(token, {
    connect: () => load(),
    booking: (b: Booking) => setCurrent((cur) => (!cur || cur.id === b.id ? b : cur)),
  });

  if (!me) return <main className="page"><ErrorText error={error} />{!error && <p className="muted">Loading…</p>}</main>;

  return (
    <>
      <Header title="Book a Driver" right={<button className="link" onClick={logout}>Log out</button>} />
      <main className="page">
        {!me.customer.name || !me.customer.phone ? (
          <ProfileForm customer={me.customer} onSaved={load} />
        ) : current ? (
          <BookingView booking={current} onChange={setCurrent} onDone={() => { setCurrent(null); load(); }} />
        ) : (
          <>
            <nav className="tabs">
              <button className={tab === 'book' ? 'active' : ''} onClick={() => setTab('book')}>Book</button>
              <button className={tab === 'history' ? 'active' : ''} onClick={() => setTab('history')}>My trips</button>
            </nav>
            {tab === 'book' ? (
              <BookForm vehicles={me.vehicles} pricing={me.pricing} onVehicles={(vehicles) => setMe({ ...me, vehicles })} onBooked={setCurrent} />
            ) : (
              <History />
            )}
          </>
        )}
        <ErrorText error={error} />
      </main>
    </>
  );
}

/** First-time details: name, plus a mobile number for Google accounts (drivers need to call you). */
function ProfileForm({ customer, onSaved }: { customer: Customer; onSaved: () => void }) {
  const [name, setName] = useState(customer.name ?? '');
  const [phone, setPhone] = useState('');
  const needsPhone = !customer.phone;
  const { busy, error, run } = useAction();
  const save = () => run(async () => {
    await api('/customer/me', { method: 'PATCH', body: { name, ...(needsPhone ? { phone } : {}) } });
    onSaved();
  });
  return (
    <form className="card stack" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <h2>Welcome!{customer.email ? ` Signed in as ${customer.email}.` : ''}</h2>
      <label>What should drivers call you?<input value={name} onChange={(e) => setName(e.target.value)} autoFocus /></label>
      {needsPhone && (
        <label>
          Mobile number (your driver will call you on this)
          <input inputMode="tel" autoComplete="tel" placeholder="98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </label>
      )}
      <button className="primary" disabled={busy}>Continue</button>
      <ErrorText error={error} />
    </form>
  );
}
