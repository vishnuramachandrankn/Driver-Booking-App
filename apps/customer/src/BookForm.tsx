import { useState } from 'react';
import { AREAS, MAX_BOOKING_HOURS, estimateFare, isInServiceArea, type Booking, type PricingConfig, type Vehicle } from '@app/shared';
import { ErrorText, FareTable, api, useAction } from '@app/web';

interface Props {
  vehicles: Vehicle[];
  pricing: PricingConfig;
  onVehicles: (v: Vehicle[]) => void;
  onBooked: (b: Booking) => void;
}

export function BookForm({ vehicles, pricing, onVehicles, onBooked }: Props) {
  const [vehicleId, setVehicleId] = useState<number | null>(vehicles[0]?.id ?? null);
  const [addingCar, setAddingCar] = useState(vehicles.length === 0);
  const [point, setPoint] = useState<{ lat: number; lng: number; label: string } | null>(null);
  const [address, setAddress] = useState('');
  const [hours, setHours] = useState(pricing.baseHours);
  const { busy, error, setError, run } = useAction();
  const selectedVehicle = vehicles.find((v) => v.id === vehicleId) ?? vehicles[0];

  const useMyLocation = () => {
    if (!navigator.geolocation) return setError('Location is not available on this device. Pick your area instead');
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const p = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        if (!isInServiceArea(p)) return setError('You seem to be outside Bangalore. Pick your area instead');
        setPoint({ ...p, label: 'Current location' });
      },
      () => setError('Could not get your location. Pick your area instead'),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };

  const book = () =>
    run(async () => {
      if (!selectedVehicle) throw new Error('Add your car first');
      if (!point) throw new Error('Choose a pickup location');
      const b = await api<Booking>('/customer/bookings', {
        body: { vehicleId: selectedVehicle.id, pickupAddress: address, lat: point.lat, lng: point.lng, hours },
      });
      onBooked(b);
    });

  const estimate = estimateFare(pricing, hours);
  const hourOptions = Array.from({ length: MAX_BOOKING_HOURS - pricing.baseHours + 1 }, (_, i) => pricing.baseHours + i);

  return (
    <div className="stack">
      <section className="card stack">
        <h2>Your car</h2>
        {vehicles.length > 0 && (
          <select value={selectedVehicle?.id} onChange={(e) => setVehicleId(Number(e.target.value))}>
            {vehicles.map((v) => (
              <option key={v.id} value={v.id}>{v.makeModel} · {v.regNo} · {v.transmission}</option>
            ))}
          </select>
        )}
        {addingCar ? (
          <AddVehicle onAdded={(v) => { onVehicles(v); setVehicleId(v[v.length - 1].id); setAddingCar(false); }} onCancel={vehicles.length ? () => setAddingCar(false) : undefined} />
        ) : (
          <button className="link" onClick={() => setAddingCar(true)}>+ Add another car</button>
        )}
      </section>

      <section className="card stack">
        <h2>Pickup</h2>
        <div className="row">
          <button type="button" onClick={useMyLocation}>📍 Use my location</button>
          <span className="muted">or</span>
          <select
            value={point && point.label !== 'Current location' ? point.label : ''}
            onChange={(e) => { const a = AREAS.find((x) => x.name === e.target.value); if (a) setPoint({ lat: a.lat, lng: a.lng, label: a.name }); }}
            style={{ flex: 1, minWidth: 160 }}
          >
            <option value="">Pick your area…</option>
            {AREAS.map((a) => <option key={a.name}>{a.name}</option>)}
          </select>
        </div>
        {point && <p className="small muted">Pickup near: {point.label}</p>}
        <label>
          Address and landmark
          <textarea rows={2} placeholder="Flat / house no., street, landmark" value={address} onChange={(e) => setAddress(e.target.value)} />
        </label>
      </section>

      <section className="card stack">
        <h2>How long do you need the driver?</h2>
        <select value={hours} onChange={(e) => setHours(Number(e.target.value))}>
          {hourOptions.map((h) => <option key={h} value={h}>{h} hours</option>)}
        </select>
        <p className="small muted">
          You pay for the actual time used: at least {pricing.baseHours} hours, then per 30 minutes. Pay the driver in cash at the end.
        </p>
        <FareTable fare={estimate} />
        <p className="small muted">Estimate for {hours} hours starting now. Night charge applies between {pricing.nightStartHour}:00 and {pricing.nightEndHour}:00.</p>
      </section>

      <button className="primary big" disabled={busy} onClick={book}>Book a driver now</button>
      <ErrorText error={error} />
    </div>
  );
}

function AddVehicle({ onAdded, onCancel }: { onAdded: (v: Vehicle[]) => void; onCancel?: () => void }) {
  const [makeModel, setMakeModel] = useState('');
  const [regNo, setRegNo] = useState('');
  const [transmission, setTransmission] = useState<'manual' | 'automatic'>('manual');
  const { busy, error, run } = useAction();
  return (
    <div className="stack">
      <label>Make and model<input placeholder="e.g. Hyundai Creta" value={makeModel} onChange={(e) => setMakeModel(e.target.value)} /></label>
      <label>Registration number<input placeholder="KA 01 AB 1234" value={regNo} onChange={(e) => setRegNo(e.target.value)} /></label>
      <label>
        Gearbox
        <select value={transmission} onChange={(e) => setTransmission(e.target.value as 'manual' | 'automatic')}>
          <option value="manual">Manual</option>
          <option value="automatic">Automatic</option>
        </select>
      </label>
      <div className="row">
        <button className="primary" disabled={busy} onClick={() => run(async () => {
          const res = await api<{ vehicles: Vehicle[] }>('/customer/vehicles', { body: { makeModel, regNo, transmission } });
          onAdded(res.vehicles);
        })}>Save car</button>
        {onCancel && <button onClick={onCancel}>Cancel</button>}
      </div>
      <ErrorText error={error} />
    </div>
  );
}
