import { useState } from 'react';
import { Header, Login, logout, useToken } from '@app/web';
import { Drivers } from './Drivers.tsx';
import { Live } from './Live.tsx';
import { Pricing } from './Pricing.tsx';

const TABS = { live: 'Live bookings', history: 'All bookings', drivers: 'Drivers', pricing: 'Pricing' } as const;
type Tab = keyof typeof TABS;

export function App() {
  const token = useToken();
  const [tab, setTab] = useState<Tab>('live');
  if (!token) return <Login role="admin" title="Ops dashboard" subtitle="Admins only. Log in with your registered mobile number." />;

  return (
    <>
      <Header
        title="Ops Dashboard · Bangalore"
        right={<>
          <nav className="tabs">
            {(Object.keys(TABS) as Tab[]).map((t) => (
              <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>{TABS[t]}</button>
            ))}
          </nav>
          <button className="link" onClick={logout}>Log out</button>
        </>}
      />
      <main className="page wide">
        {tab === 'live' && <Live token={token} scope="active" />}
        {tab === 'history' && <Live token={token} scope="all" />}
        {tab === 'drivers' && <Drivers token={token} />}
        {tab === 'pricing' && <Pricing />}
      </main>
    </>
  );
}
