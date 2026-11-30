import { describe, expect, it } from 'vitest';
import {
  LiveViewPayload,
  activeDeadline,
  clockSkew,
  newerView,
  secondsLeft,
  shouldFallBackToPolling,
} from './live-view';

const view = (over: Partial<LiveViewPayload> = {}): LiveViewPayload => ({
  revision: 100,
  serverNow: 1_000_000,
  audience: 'player',
  phase: 'reading',
  timerSeconds: 20,
  clock: { readingEndsAt: 1_020_000, answeringEndsAt: 1_050_000 },
  ...over,
});

describe('newerView', () => {
  it('takes the first view there is', () => {
    expect(newerView(null, view())!.revision).toBe(100);
  });

  it('keeps the newer one', () => {
    expect(newerView(view({ revision: 100 }), view({ revision: 101 }))!.revision).toBe(101);
  });

  it('drops one that arrives late', () => {
    // A socket does not promise order, least of all across a reconnect, and a
    // stale view applied over a newer one is a screen that disagrees with the
    // match it is showing.
    expect(newerView(view({ revision: 101 }), view({ revision: 100 }))!.revision).toBe(101);
    expect(newerView(view({ revision: 101 }), view({ revision: 101 }))!.revision).toBe(101);
  });

  it('ignores anything that is not a view', () => {
    const current = view();
    expect(newerView(current, null)).toBe(current);
    expect(newerView(current, undefined)).toBe(current);
    expect(newerView(current, {} as any)).toBe(current);
  });
});

describe('clockSkew', () => {
  it('is the difference between the two clocks', () => {
    // People do have wrong clocks, and a device minutes out would otherwise
    // count the question down from the wrong place.
    expect(clockSkew(view({ serverNow: 1_000_000 }), 999_000)).toBe(1_000);
    expect(clockSkew(view({ serverNow: 1_000_000 }), 1_001_000)).toBe(-1_000);
  });

  it('is nothing when there is nothing to measure', () => {
    expect(clockSkew(null, 1_000)).toBe(0);
    expect(clockSkew({} as any, 1_000)).toBe(0);
  });
});

describe('activeDeadline', () => {
  it('counts towards the end of reading while the question is read', () => {
    expect(activeDeadline(view({ phase: 'reading' }))).toBe(1_020_000);
  });

  it('counts towards the end of answering while people answer', () => {
    expect(activeDeadline(view({ phase: 'answering' }))).toBe(1_050_000);
  });

  it('counts towards nothing in every other phase', () => {
    expect(activeDeadline(view({ phase: 'judging' }))).toBeNull();
    expect(activeDeadline(view({ phase: 'locked' }))).toBeNull();
    expect(activeDeadline(view({ phase: 'idle', clock: { readingEndsAt: null, answeringEndsAt: null } }))).toBeNull();
    expect(activeDeadline(null)).toBeNull();
  });
});

describe('secondsLeft', () => {
  it('is the time to the deadline, rounded up', () => {
    // Rounding down would show 0 while the phase is still running — the same
    // rounding the server uses, for the same reason.
    expect(secondsLeft(view(), 1_000_000)).toBe(20);
    expect(secondsLeft(view(), 1_019_000)).toBe(1);
    expect(secondsLeft(view(), 1_019_500)).toBe(1);
  });

  it('never goes below zero', () => {
    expect(secondsLeft(view(), 1_020_000)).toBe(0);
    expect(secondsLeft(view(), 9_000_000)).toBe(0);
  });

  it('corrects for a client clock that is wrong', () => {
    // The client thinks it is 1_000_000 while the server says 1_010_000: ten
    // seconds have already gone, and the screen must show ten, not twenty.
    expect(secondsLeft(view(), 1_000_000, 10_000)).toBe(10);
  });

  it('is zero with nothing in flight', () => {
    expect(secondsLeft(null, 1_000_000)).toBe(0);
    expect(secondsLeft(view({ phase: 'judging' }), 1_000_000)).toBe(0);
  });
});

describe('shouldFallBackToPolling', () => {
  it('asks when the socket is not connected', () => {
    expect(shouldFallBackToPolling({ connected: false, lastViewAt: 1_000, now: 1_100 })).toBe(true);
  });

  it('asks before the first view arrives', () => {
    expect(shouldFallBackToPolling({ connected: true, lastViewAt: null, now: 1_000 })).toBe(true);
  });

  it('asks when nothing has arrived for a while', () => {
    // A blocked websocket, a proxy dropping idle connections, an old client
    // against a new API. A host running a match must never be left looking at
    // a screen that stopped updating without saying so.
    expect(shouldFallBackToPolling({ connected: true, lastViewAt: 1_000, now: 8_000 })).toBe(true);
  });

  it('stays quiet while the push is working', () => {
    expect(shouldFallBackToPolling({ connected: true, lastViewAt: 1_000, now: 3_000 })).toBe(false);
  });

  it('takes the staleness window from the caller', () => {
    expect(shouldFallBackToPolling({ connected: true, lastViewAt: 1_000, now: 2_500, staleAfterMs: 1_000 })).toBe(true);
    expect(shouldFallBackToPolling({ connected: true, lastViewAt: 1_000, now: 1_500, staleAfterMs: 5_000 })).toBe(false);
  });
});
