import { useEffect, useRef, useState } from 'react';
import { AREAS, type Driver } from '@app/shared';
import { ErrorText, api, time, useAction } from '@app/web';

const SEND_EVERY_MS = 60_000;

/**
 * Online toggle and location sharing. Location is sent while this screen is open;
 * a PWA can't share it in the background, which is a reason to go native later.
 */
export function OnlinePanel({ driver, onChange }: { driver: Driver; onChange: (d: Driver) => void }) {
  const { busy, error, setError, run } = useAction();
  const [lastSent, setLastSent] = useState<string | null>(driver.locationUpdatedAt);
  const [manualArea, setManualArea] = useState('');
  const lastSentAt = useRef(0);

  const send = async (lat: number, lng: number) => {
    await api('/driver/location', { body: { lat, lng } });
    lastSentAt.current = Date.now();
    setLastSent(new Date().toISOString());
  };

  useEffect(() => {
    if (!driver.isOnline || manualArea || !navigator.geolocation) return;
    const watch = navigator.geolocation.watchPosition(
      (pos) => {
        if (Date.now() - lastSentAt.current < SEND_EVERY_MS) return;
        send(pos.coords.latitude, pos.coords.longitude).catch((e) => setError(e.message));
      },
      () => setError('Allow location access so we can send you nearby trips, or pick your area below'),
      { enableHighAccuracy: true, maximumAge: 30_000 },
    );
    return () => navigator.geolocation.clearWatch(watch);
  }, [driver.isOnline, manualArea, setError]);

  // A manually picked area is re-sent periodically so it doesn't go stale.
  useEffect(() => {
    const area = AREAS.find((a) => a.name === manualArea);
    if (!driver.isOnline || !area) return;
    send(area.lat, area.lng).catch((e) => setError(e.message));
    const t = setInterval(() => send(area.lat, area.lng).catch(() => {}), SEND_EVERY_MS * 5);
    return () => clearInterval(t);
  }, [driver.isOnline, manualArea, setError]);

  const toggle = () => run(async () => onChange((await api<{ driver: Driver }>('/driver/online', { body: { online: !driver.isOnline } })).driver));

  return (
    <section className="card stack">
      <div className="row between">
        <div>
          <h2>{driver.isOnline ? 'You are online' : 'You are offline'}</h2>
          <p className="muted small">{driver.isOnline ? 'Keep this screen open to receive trip requests.' : 'Go online to receive trip requests near you.'}</p>
        </div>
        <button className={driver.isOnline ? '' : 'primary'} disabled={busy} onClick={toggle}>
          {driver.isOnline ? 'Go offline' : 'Go online'}
        </button>
      </div>
      {driver.isOnline && (
        <>
          <p className="small muted">Location last shared: {time(lastSent)}</p>
          <label>
            Location not working? Set your area
            <select value={manualArea} onChange={(e) => setManualArea(e.target.value)}>
              <option value="">Use GPS</option>
              {AREAS.map((a) => <option key={a.name}>{a.name}</option>)}
            </select>
          </label>
        </>
      )}
      <ErrorText error={error} />
    </section>
  );
}
