import { useState, type ReactNode } from 'react';
import { STATUS_LABEL, type BookingStatus, type FareBreakdown, type Role } from '@app/shared';
import { api, setToken } from './api.ts';
import { minutesLabel, rupees } from './format.ts';
import { GoogleButton } from './google.tsx';
import { useAction } from './hooks.ts';

export function ErrorText({ error }: { error: string | null }) {
  return error ? <p className="error" role="alert">{error}</p> : null;
}

export function StatusBadge({ status }: { status: BookingStatus }) {
  return <span className={`badge badge-${status}`}>{STATUS_LABEL[status]}</span>;
}

export function Header({ title, right }: { title: string; right?: ReactNode }) {
  return (
    <header className="topbar">
      <strong>{title}</strong>
      <div className="row">{right}</div>
    </header>
  );
}

/**
 * Login: "Continue with Google" (customers and drivers), or phone + OTP.
 * Either creates the account on first login.
 */
export function Login({ role, title, subtitle }: { role: Role; title: string; subtitle: string }) {
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState<{ phone: string; devCode?: string } | null>(null);
  const { busy, error, setError, run } = useAction();
  const google = role === 'customer' || role === 'driver' ? role : null;

  const request = () => run(async () => setSent(await api('/auth/otp/request', { body: { phone, role } })));
  const verify = () =>
    run(async () => {
      const res = await api<{ token: string }>('/auth/otp/verify', { body: { phone: sent!.phone, role, code } });
      setToken(res.token);
      window.dispatchEvent(new Event('auth-changed'));
    });

  return (
    <main className="page narrow">
      <h1>{title}</h1>
      <p className="muted">{subtitle}</p>
      {google && !sent && (
        <>
          <div className="card stack"><GoogleButton role={google} onError={setError} /></div>
          <p className="muted small" style={{ textAlign: 'center' }}>or use your mobile number</p>
        </>
      )}
      {!sent ? (
        <form className="card stack" onSubmit={(e) => { e.preventDefault(); request(); }}>
          <label>
            Mobile number
            <input inputMode="tel" autoComplete="tel" placeholder="98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} autoFocus />
          </label>
          <button className="primary" disabled={busy}>Send code</button>
        </form>
      ) : (
        <form className="card stack" onSubmit={(e) => { e.preventDefault(); verify(); }}>
          <label>
            Code sent to {sent.phone}
            <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} autoFocus />
          </label>
          {sent.devCode && <p className="hint">Development mode: your code is <b>{sent.devCode}</b></p>}
          <button className="primary" disabled={busy}>Log in</button>
          <button type="button" className="link" onClick={() => { setSent(null); setCode(''); }}>Change number</button>
        </form>
      )}
      <ErrorText error={error} />
    </main>
  );
}

export function FareTable({ fare, showSplit }: { fare: FareBreakdown; showSplit?: boolean }) {
  return (
    <table className="fare">
      <tbody>
        <tr><td>Billed time</td><td>{minutesLabel(fare.billedMinutes)}</td></tr>
        <tr><td>Base fare</td><td>{rupees(fare.baseFare)}</td></tr>
        {fare.extraBlocks > 0 && <tr><td>Extra time ({fare.extraBlocks} × 30 min)</td><td>{rupees(fare.extraAmount)}</td></tr>}
        {fare.nightSurcharge > 0 && <tr><td>Night charge</td><td>{rupees(fare.nightSurcharge)}</td></tr>}
        <tr className="total"><td>Total</td><td>{rupees(fare.total)}</td></tr>
        {showSplit && <>
          <tr><td>Platform commission</td><td>{rupees(fare.commission)}</td></tr>
          <tr><td>Driver earning</td><td>{rupees(fare.driverEarning)}</td></tr>
        </>}
      </tbody>
    </table>
  );
}
