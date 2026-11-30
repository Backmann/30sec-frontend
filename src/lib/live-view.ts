/**
 * The client half of one live view.
 *
 * The server now describes a whole match in one object and pushes it when
 * anything changes (`live_view`), as well as serving it on request
 * (`GET /tournaments/:id/view`). This module is the small amount of thinking
 * a screen still has to do with that: keep the newest one, and count the
 * seconds.
 *
 * Why those two and nothing else. The live game used to be fed by two
 * transports, neither of which fed every screen — the host's screen polled
 * and never listened to the socket, the player's screen listened and never
 * polled — so a fault in either appeared on some screens and not others.
 * Under that sat five separate answers to "what phase is this question in",
 * one of them a countdown in each client. The phase now arrives in the view,
 * decided once on the server. The one thing a client must still work out for
 * itself is how many seconds are left, because that changes between messages
 * and nothing can be pushed often enough to cover it.
 *
 * Kept out of the hook and out of the components so it can be asked
 * directly, in a test, without a browser: these are the places where a
 * mistake is silent — a screen that renders perfectly and shows the wrong
 * thing.
 */

export interface LiveViewClock {
  readingEndsAt: number | null;
  answeringEndsAt: number | null;
}

export interface LiveViewPayload {
  revision: number;
  serverNow: number;
  audience: 'host' | 'player' | 'spectator';
  phase: string;
  timerSeconds: number;
  clock: LiveViewClock;
  [key: string]: any;
}

/**
 * Which of two views to keep.
 *
 * A socket does not promise order, least of all across a reconnect, and a
 * stale view applied over a newer one is a screen that disagrees with the
 * match it is showing. The server's revision is monotonic, so this is the
 * whole rule — and it is why the revision exists.
 */
export function newerView(
  current: LiveViewPayload | null,
  incoming: LiveViewPayload | null | undefined,
): LiveViewPayload | null {
  if (!incoming || typeof incoming.revision !== 'number') return current;
  if (!current) return incoming;
  return incoming.revision > current.revision ? incoming : current;
}

/**
 * How far the client's clock is behind the server's, in milliseconds.
 *
 * Measured once per view from `serverNow`, because a device whose clock is
 * minutes out would otherwise count a question down from the wrong place —
 * and people do have wrong clocks. Network delay makes this slightly
 * pessimistic, which is the right direction: a timer that shows a little
 * less time than there is costs a player nothing, one that shows more lets
 * them think the question is still open when it is closed.
 */
export function clockSkew(view: LiveViewPayload | null, receivedAt: number): number {
  if (!view || typeof view.serverNow !== 'number') return 0;
  return view.serverNow - receivedAt;
}

/** The deadline the current phase is counting towards, if any. */
export function activeDeadline(view: LiveViewPayload | null): number | null {
  if (!view) return null;
  if (view.phase === 'reading') return view.clock?.readingEndsAt ?? null;
  if (view.phase === 'answering') return view.clock?.answeringEndsAt ?? null;
  return null;
}

/**
 * Seconds left in this phase, from the absolute deadline in the view.
 *
 * Rounded up, so a partial second still shows as one rather than as zero —
 * the same rounding the server uses, for the same reason.
 */
export function secondsLeft(
  view: LiveViewPayload | null,
  now: number,
  skew = 0,
): number {
  const deadline = activeDeadline(view);
  if (deadline === null) return 0;
  return Math.max(0, Math.ceil((deadline - (now + skew)) / 1000));
}

/**
 * Whether a screen should fall back to asking, having been told nothing.
 *
 * The push is the normal path, and this is the safety net under it: a blocked
 * websocket, a proxy that drops idle connections, an old client against a
 * new API or the other way round. A host running a match must never be left
 * looking at a screen that stopped updating without saying so, and the cost
 * of asking once in a while is one query.
 */
export function shouldFallBackToPolling(opts: {
  connected: boolean;
  lastViewAt: number | null;
  now: number;
  staleAfterMs?: number;
}): boolean {
  const staleAfter = opts.staleAfterMs ?? 6000;
  if (!opts.connected) return true;
  if (opts.lastViewAt === null) return true;
  return opts.now - opts.lastViewAt > staleAfter;
}
