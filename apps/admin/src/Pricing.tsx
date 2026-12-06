import { useEffect, useState } from 'react';
import { estimateFare, type PricingConfig } from '@app/shared';
import { ErrorText, FareTable, api, useAction } from '@app/web';

const FIELDS: { key: keyof PricingConfig; label: string }[] = [
  { key: 'baseFare', label: 'Base fare (₹)' },
  { key: 'baseHours', label: 'Hours included in base fare (minimum billed)' },
  { key: 'extraPer30Min', label: 'Each extra 30 minutes (₹)' },
  { key: 'nightSurcharge', label: 'Night charge (₹, flat)' },
  { key: 'nightStartHour', label: 'Night starts at (hour, 0–23)' },
  { key: 'nightEndHour', label: 'Night ends at (hour, 0–23)' },
  { key: 'commissionPct', label: 'Platform commission (%)' },
];

export function Pricing() {
  const [p, setP] = useState<PricingConfig | null>(null);
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction();
  useEffect(() => { run(async () => setP(await api<PricingConfig>('/admin/pricing'))); }, [run]);
  if (!p) return <ErrorText error={error} />;

  const save = () => run(async () => { setP(await api<PricingConfig>('/admin/pricing', { method: 'PUT', body: p })); setSaved(true); });

  return (
    <div className="grid-stats" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', alignItems: 'start' }}>
      <form className="card stack" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <h2>Hourly pricing · Bangalore</h2>
        {FIELDS.map((f) => (
          <label key={f.key}>
            {f.label}
            <input type="number" min={0} value={p[f.key]} onChange={(e) => { setSaved(false); setP({ ...p, [f.key]: Number(e.target.value) }); }} />
          </label>
        ))}
        <p className="small muted">Changes apply to new bookings and to trips that end after saving.</p>
        <button className="primary" disabled={busy}>Save pricing</button>
        {saved && <p className="small">Saved.</p>}
        <ErrorText error={error} />
      </form>
      <div className="card stack">
        <h2>Examples (daytime)</h2>
        {[p.baseHours, p.baseHours + 2, 8].map((h) => (
          <div key={h}>
            <h3>{h} hours</h3>
            <FareTable fare={estimateFare(p, h, new Date('2026-01-01T05:30:00Z'))} showSplit />
          </div>
        ))}
      </div>
    </div>
  );
}
