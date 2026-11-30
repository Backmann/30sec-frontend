'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import io, { Socket } from 'socket.io-client';
import { api } from '@/lib/api';
import { getWsUrl } from '@/lib/ws';
import {
  LiveViewPayload,
  clockSkew,
  newerView,
  secondsLeft,
  shouldFallBackToPolling,
} from '@/lib/live-view';

/**
 * One live match, as the server describes it, kept current.
 *
 * The server sends the whole picture — phase, absolute deadlines, question,
 * players, scores, and for a host the answers and their groups — and pushes
 * a new one whenever the match actually changes. This hook holds the newest
 * of those, counts the seconds down from the deadline in it, and asks for one
 * outright when the push cannot be relied on.
 *
 * It replaces a poll once a second per open screen, where each poll ran a
 * query that pulled all 23 questions with their images, every participant and
 * every answer. A question now costs about ten messages instead of fifty
 * queries — and the screens that never polled, and so never saw anything the
 * socket failed to deliver, are fed from the same object as the ones that did.
 *
 * The thinking is in lib/live-view, which is where it can be tested without a
 * browser; this is the wiring.
 */

export interface UseLiveViewResult {
  view: LiveViewPayload | null;
  /** Seconds left in the current phase, counted locally from the deadline. */
  seconds: number;
  connected: boolean;
  /** Where the current view came from, which is worth showing while this is new. */
  source: 'socket' | 'poll' | null;
  error: string | null;
  refresh: () => Promise<void>;
}

/** How often the fallback may ask, when it is asking at all. */
const FALLBACK_INTERVAL_MS = 2000;

export function useLiveView(
  tournamentId: string,
  opts: { asHost?: boolean; enabled?: boolean } = {},
): UseLiveViewResult {
  const enabled = opts.enabled !== false && Boolean(tournamentId);
  const asHost = Boolean(opts.asHost);

  const [view, setView] = useState<LiveViewPayload | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [connected, setConnected] = useState(false);
  const [source, setSource] = useState<'socket' | 'poll' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const viewRef = useRef<LiveViewPayload | null>(null);
  const skewRef = useRef(0);
  const lastViewAtRef = useRef<number | null>(null);
  const lastPollAtRef = useRef(0);
  const socketRef = useRef<Socket | null>(null);

  const accept = useCallback((incoming: unknown, from: 'socket' | 'poll') => {
    const kept = newerView(viewRef.current, incoming as LiveViewPayload);
    // Out of order, or the same one again: nothing to do, and no re-render.
    if (!kept || kept === viewRef.current) return;

    const at = Date.now();
    viewRef.current = kept;
    skewRef.current = clockSkew(kept, at);
    lastViewAtRef.current = at;
    setView(kept);
    setSource(from);
    setSeconds(secondsLeft(kept, at, skewRef.current));
    setError(null);
  }, []);

  const refresh = useCallback(async () => {
    lastPollAtRef.current = Date.now();
    try {
      accept(await api.getLiveView(tournamentId), 'poll');
    } catch (e: any) {
      setError(e?.message || 'Не удалось получить состояние матча');
    }
  }, [tournamentId, accept]);

  useEffect(() => {
    if (!enabled) return;

    const token = typeof window !== 'undefined' ? localStorage.getItem('accessToken') : null;
    const socket = io(getWsUrl(), { path: '/socket.io', auth: { token }, transports: ['websocket'] });
    socketRef.current = socket;

    const join = () => {
      socket.emit('join_tournament', { tournamentId });
      // The host's screen belongs in the admin room as well. It listened for
      // admin-only events without ever joining it, which is one reason it
      // could only work by polling.
      if (asHost) socket.emit('join_admin', { tournamentId });
    };

    socket.on('connect', () => {
      setConnected(true);
      join();
      // Ask once immediately: the push only carries changes, and a screen
      // opened between two questions would otherwise show nothing until the
      // next one.
      void refresh();
    });
    socket.on('disconnect', () => setConnected(false));
    socket.on('live_view', (payload: unknown) => accept(payload, 'socket'));

    return () => {
      socket.emit('leave_tournament', { tournamentId });
      socket.disconnect();
      socketRef.current = null;
    };
  }, [enabled, tournamentId, asHost, accept, refresh]);

  useEffect(() => {
    if (!enabled) return;
    const tick = setInterval(() => {
      const now = Date.now();
      setSeconds(secondsLeft(viewRef.current, now, skewRef.current));

      if (
        shouldFallBackToPolling({ connected, lastViewAt: lastViewAtRef.current, now }) &&
        now - lastPollAtRef.current > FALLBACK_INTERVAL_MS
      ) {
        void refresh();
      }
    }, 1000);
    return () => clearInterval(tick);
  }, [enabled, connected, refresh]);

  return { view, seconds, connected, source, error, refresh };
}
