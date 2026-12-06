import type { Role } from '@app/shared';

let storageKey = 'token';

/** Each app keeps its own login, so one browser can be customer, driver and admin at once. */
export function configureApp(role: Role) {
  storageKey = `${role}_token`;
}

export const getToken = () => localStorage.getItem(storageKey);
export const setToken = (t: string) => localStorage.setItem(storageKey, t);
export function logout() {
  localStorage.removeItem(storageKey);
  window.dispatchEvent(new Event('auth-changed'));
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = getToken();
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
      headers: {
        ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'You seem to be offline. Check your connection');
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token) logout();
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error ?? 'Request failed');
  return data as T;
}

export interface AppConfig {
  googleClientId: string | null;
  onlinePayments: boolean;
}
let configPromise: Promise<AppConfig> | null = null;
/** Public server settings (feature switches), fetched once per page load. */
export const getConfig = () => (configPromise ??= api<AppConfig>('/config'));
