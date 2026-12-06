import { useCallback, useEffect, useState } from 'react';
import type { Booking, Driver } from '@app/shared';
import { ErrorText, Header, Login, api, logout, rupees, useAction, useSocket, useToken } from '@app/web';
import { ActiveJob } from './ActiveJob.tsx';
import { Earnings } from './Earnings.tsx';
import { Offers } from './Offers.tsx';
import { OnlinePanel } from './OnlinePanel.tsx';
import { ProfileForm } from './ProfileForm.tsx';

interface Me {
  driver: Driver;
  activeBooking: Booking | null;
  balance: number;
}

export function App() {
  const token = useToken();
  if (!token) return <Login role="driver" title="Driver partner" subtitle="Log in with your mobile number to start taking trips." />;
  return <Home token={token} />;
}

function Home({ token }: { token: string }) {
  const [me, setMe] = useState<Me | null>(null);
  /** Job on screen: the active one, or a just-completed one until cash is collected and dismissed. */
  const [job, setJob] = useState<Booking | null>(null);
  const [offersVersion, setOffersVersion] = useState(0);
  const [tab, setTab] = useState<'work' | 'earnings'>('work');
  const { error, run } = useAction();

  const load = useCallback(
    () => run(async () => {
      const m = await api<Me>('/driver/me');
      setMe(m);
      setJob((cur) => m.activeBooking ?? (cur?.status === 'completed' ? cur : null));
      setOffersVersion((v) => v + 1);
    }),
    [run],
  );
  useEffect(() => { load(); }, [load]);

  useSocket(token, {
    connect: () => load(),
    offers: () => setOffersVersion((v) => v + 1),
    profile: () => load(),
    booking: (b: Booking) => {
      if (b.status === 'cancelled') {
        alert(`Booking #${b.id} was cancelled${b.cancelReason ? `: ${b.cancelReason}` : ''}`);
        setJob((cur) => (cur?.id === b.id ? null : cur));
      } else {
        setJob((cur) => (!cur || cur.id === b.id ? b : cur));
      }
    },
    unassigned: ({ id }: { id: number }) => {
      alert(`Booking #${id} has been reassigned by the ops team`);
      setJob((cur) => (cur?.id === id ? null : cur));
    },
  });

  if (!me) return <main className="page"><ErrorText error={error} />{!error && <p className="muted">Loading…</p>}</main>;
  const d = me.driver;
  const profileDone = !!(d.name && d.licenseNo && d.phone);

  return (
    <>
      <Header title="Driver Partner" right={<button className="link" onClick={logout}>Log out</button>} />
      <main className="page">
        {!profileDone || d.status === 'pending' ? (
          <>
            {profileDone && (
              <div className="card highlight">
                <h2>Waiting for approval</h2>
                <p>Our team will verify your licence and call you. You can start taking trips once approved.</p>
              </div>
            )}
            <ProfileForm driver={d} onSaved={load} />
          </>
        ) : d.status === 'suspended' ? (
          <div className="card highlight"><h2>Account suspended</h2><p>Please contact the ops team.</p></div>
        ) : (
          <>
            <nav className="tabs">
              <button className={tab === 'work' ? 'active' : ''} onClick={() => setTab('work')}>Trips</button>
              <button className={tab === 'earnings' ? 'active' : ''} onClick={() => setTab('earnings')}>
                Earnings {me.balance > 0 && <span className="badge">you owe {rupees(me.balance)}</span>}{me.balance < 0 && <span className="badge">we owe {rupees(-me.balance)}</span>}
              </button>
            </nav>
            {tab === 'earnings' ? (
              <Earnings />
            ) : job ? (
              <ActiveJob booking={job} onChange={setJob} onDone={() => { setJob(null); load(); }} />
            ) : (
              <>
                <OnlinePanel driver={d} onChange={(driver) => { setMe({ ...me, driver }); setOffersVersion((v) => v + 1); }} />
                {d.isOnline && <Offers version={offersVersion} onAccepted={setJob} />}
              </>
            )}
          </>
        )}
        <ErrorText error={error} />
      </main>
    </>
  );
}
