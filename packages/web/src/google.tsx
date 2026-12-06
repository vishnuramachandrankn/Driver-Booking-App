import { useEffect, useRef, useState } from 'react';
import { api, setToken } from './api.ts';

interface GoogleId {
  initialize(opts: { client_id: string; callback: (r: { credential: string }) => void; ux_mode?: 'popup' }): void;
  renderButton(el: HTMLElement, opts: Record<string, unknown>): void;
}
declare global {
  interface Window {
    google?: { accounts: { id: GoogleId } };
  }
}

let configPromise: Promise<{ googleClientId: string | null }> | null = null;
let scriptPromise: Promise<void> | null = null;

/** The client ID comes from the server, so the same build works locally and in production. */
const getConfig = () => (configPromise ??= api<{ googleClientId: string | null }>('/config'));

function loadGoogleScript() {
  scriptPromise ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      scriptPromise = null;
      reject(new Error('Could not load Google sign-in. Check your connection'));
    };
    document.head.appendChild(s);
  });
  return scriptPromise;
}

/** "Continue with Google" button. Renders nothing if the server has no Google client ID. */
export function GoogleButton({ role, onError }: { role: 'customer' | 'driver'; onError: (msg: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [enabled, setEnabled] = useState(true);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { googleClientId } = await getConfig();
      if (!googleClientId) return setEnabled(false);
      await loadGoogleScript();
      const el = ref.current;
      if (cancelled || !el || !window.google) return;
      window.google.accounts.id.initialize({
        client_id: googleClientId,
        ux_mode: 'popup',
        callback: async ({ credential }) => {
          try {
            const res = await api<{ token: string }>('/auth/google', { body: { credential, role } });
            setToken(res.token);
            window.dispatchEvent(new Event('auth-changed'));
          } catch (e) {
            onErrorRef.current(e instanceof Error ? e.message : 'Google sign-in failed');
          }
        },
      });
      window.google.accounts.id.renderButton(el, {
        theme: 'outline',
        size: 'large',
        text: 'continue_with',
        shape: 'pill',
        width: Math.min(el.offsetWidth || 320, 400),
      });
    })().catch((e) => onErrorRef.current(e instanceof Error ? e.message : 'Google sign-in failed'));
    return () => {
      cancelled = true;
    };
  }, [role]);

  if (!enabled) return null;
  return <div ref={ref} style={{ minHeight: 44, display: 'flex', justifyContent: 'center' }} />;
}
