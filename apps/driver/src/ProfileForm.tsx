import { useState } from 'react';
import type { Driver, DriverSkill } from '@app/shared';
import { ErrorText, api, useAction } from '@app/web';

export function ProfileForm({ driver, onSaved }: { driver: Driver; onSaved: () => void }) {
  const [name, setName] = useState(driver.name ?? '');
  const [licenseNo, setLicenseNo] = useState(driver.licenseNo ?? '');
  const [skill, setSkill] = useState<DriverSkill>(driver.skill);
  const [phone, setPhone] = useState('');
  const needsPhone = !driver.phone;
  const { busy, error, run } = useAction();
  const save = () => run(async () => {
    await api('/driver/me', { method: 'PATCH', body: { name, licenseNo, skill, ...(needsPhone ? { phone } : {}) } });
    onSaved();
  });
  return (
    <form className="card stack" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <h2>Your details</h2>
      {driver.email && <p className="muted small">Signed in as {driver.email}</p>}
      <label>Full name (as on licence)<input value={name} onChange={(e) => setName(e.target.value)} /></label>
      {needsPhone && (
        <label>
          Mobile number (customers and our team will call you on this)
          <input inputMode="tel" autoComplete="tel" placeholder="98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </label>
      )}
      <label>Driving licence number<input value={licenseNo} onChange={(e) => setLicenseNo(e.target.value)} placeholder="KA0120210012345" /></label>
      <label>
        Cars you can drive
        <select value={skill} onChange={(e) => setSkill(e.target.value as DriverSkill)}>
          <option value="manual">Manual only</option>
          <option value="automatic">Automatic only</option>
          <option value="both">Manual and automatic</option>
        </select>
      </label>
      <button className="primary" disabled={busy}>Save</button>
      <ErrorText error={error} />
    </form>
  );
}
