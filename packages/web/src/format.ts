export const rupees = (n: number | null | undefined) =>
  n == null ? '—' : `₹${n.toLocaleString('en-IN')}`;

export const time = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : '—';

export const dateTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—';

export function minutesLabel(min: number) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return [h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ') || '0 min';
}

export const elapsedMinutes = (fromIso: string, to = Date.now()) => Math.max(0, Math.floor((to - Date.parse(fromIso)) / 60_000));

export const phoneDisplay = (p: string | null | undefined) => !p ? 'No phone yet' : p.replace(/^\+91(\d{5})(\d{5})$/, '+91 $1 $2');
