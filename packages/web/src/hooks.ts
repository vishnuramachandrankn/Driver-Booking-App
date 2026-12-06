import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { getToken } from './api.ts';

/** Current login token; re-renders on login/logout. */
export function useToken() {
  const [token, setTokenState] = useState(getToken());
  useEffect(() => {
    const update = () => setTokenState(getToken());
    window.addEventListener('auth-changed', update);
    return () => window.removeEventListener('auth-changed', update);
  }, []);
  return token;
}

/**
 * Live updates. `handlers` maps event names to callbacks; 'connect' fires on
 * every (re)connect, which is the moment to refetch anything missed.
 */
export function useSocket(token: string | null, handlers: Record<string, (payload: any) => void>) {
  const ref = useRef(handlers);
  ref.current = handlers;
  useEffect(() => {
    if (!token) return;
    const socket: Socket = io({ auth: { token } });
    socket.onAny((event, payload) => ref.current[event]?.(payload));
    socket.on('connect', () => ref.current.connect?.(undefined));
    return () => {
      socket.disconnect();
    };
  }, [token]);
}

/** Runs an async action, tracking busy state and the error message to show. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong');
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, setError, run };
}

/** Re-renders every `ms` (for running timers). */
export function useTicker(ms: number) {
  const [, setN] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setN((n) => n + 1), ms);
    return () => clearInterval(t);
  }, [ms]);
}
