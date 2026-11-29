import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from './api';

/**
 * What the API client does when a token expires.
 *
 * This is the only part of the client with real behaviour in it, and all of
 * that behaviour happens on a bad day: an access token that has just expired,
 * several requests in flight at once, a refresh that fails. None of it is
 * visible on screen until it goes wrong, and when it goes wrong it logs
 * someone out mid-match.
 *
 * The single-flight refresh matters most. The server issues a new refresh
 * token on every use and invalidates the old one, so two refreshes racing each
 * other end with one of them holding a token the server has already retired —
 * which, with token versioning, drops the whole session.
 */

type Call = { url: string; init: RequestInit };

function mockFetch(responder: (call: Call) => { status: number; body?: unknown }) {
  const calls: Call[] = [];
  const fn = vi.fn(async (url: string, init: RequestInit = {}) => {
    const call = { url: String(url), init };
    calls.push(call);
    const { status, body } = responder(call);
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => {
        if (body === undefined) throw new SyntaxError('no body');
        return body;
      },
    } as unknown as Response;
  });
  vi.stubGlobal('fetch', fn);
  return calls;
}

const authHeader = (call: Call) => (call.init.headers as Record<string, string>)?.['Authorization'];

beforeEach(() => {
  localStorage.clear();
  // jsdom refuses a real navigation; the client sets location.href when a
  // session cannot be renewed, so it is replaced with something observable.
  Object.defineProperty(window, 'location', {
    configurable: true,
    writable: true,
    value: {
      href: 'https://30sec.org/vote/abc',
      origin: 'https://30sec.org',
      pathname: '/vote/abc',
      search: '',
      hash: '',
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the API client', () => {
  it('sends no Authorization header when nobody is signed in', async () => {
    const calls = mockFetch(() => ({ status: 200, body: [{ id: 'r1' }] }));
    await api.getRanks();
    expect(authHeader(calls[0])).toBeUndefined();
  });

  it('sends the access token when there is one', async () => {
    localStorage.setItem('accessToken', 'access-1');
    const calls = mockFetch(() => ({ status: 200, body: { id: 'u1' } }));
    await api.getMe();
    expect(authHeader(calls[0])).toBe('Bearer access-1');
  });

  it('renews an expired token and retries the request once', async () => {
    localStorage.setItem('accessToken', 'stale');
    localStorage.setItem('refreshToken', 'refresh-1');

    const calls = mockFetch((call) => {
      if (call.url.endsWith('/auth/refresh')) {
        return { status: 200, body: { accessToken: 'fresh', refreshToken: 'refresh-2' } };
      }
      // The first attempt carries the stale token; the retry carries the new one.
      return authHeader(call) === 'Bearer fresh'
        ? { status: 200, body: { id: 'u1' } }
        : { status: 401, body: { message: 'Unauthorized' } };
    });

    await expect(api.getMe()).resolves.toEqual({ id: 'u1' });
    expect(calls.map((c) => c.url.split('/api')[1])).toEqual(['/auth/me', '/auth/refresh', '/auth/me']);
    // Both tokens are replaced: keeping the old refresh token would retire the
    // session the next time it was used.
    expect(localStorage.getItem('accessToken')).toBe('fresh');
    expect(localStorage.getItem('refreshToken')).toBe('refresh-2');
  });

  it('renews only once when several requests expire together', async () => {
    localStorage.setItem('accessToken', 'stale');
    localStorage.setItem('refreshToken', 'refresh-1');

    const calls = mockFetch((call) => {
      if (call.url.endsWith('/auth/refresh')) {
        return { status: 200, body: { accessToken: 'fresh', refreshToken: 'refresh-2' } };
      }
      return authHeader(call) === 'Bearer fresh'
        ? { status: 200, body: { ok: true } }
        : { status: 401, body: { message: 'Unauthorized' } };
    });

    // Four screens asking at once, which is what a dashboard does on load.
    await Promise.all([api.getMe(), api.getMyProfile(), api.getMyStats(), api.getNotifications()]);

    const refreshes = calls.filter((c) => c.url.endsWith('/auth/refresh'));
    expect(refreshes).toHaveLength(1);
  });

  it('can renew again later, after the shared attempt has finished', async () => {
    // The in-flight promise is released in a `finally`; if it were not, the
    // client would refresh once per page load and never again.
    localStorage.setItem('accessToken', 'stale');
    localStorage.setItem('refreshToken', 'refresh-1');

    let generation = 0;
    const calls = mockFetch((call) => {
      if (call.url.endsWith('/auth/refresh')) {
        generation += 1;
        return {
          status: 200,
          body: { accessToken: `fresh-${generation}`, refreshToken: `refresh-${generation + 1}` },
        };
      }
      return authHeader(call) === `Bearer fresh-${generation}`
        ? { status: 200, body: { ok: true } }
        : { status: 401, body: { message: 'Unauthorized' } };
    });

    await api.getMe();
    localStorage.setItem('accessToken', 'stale-again');
    await api.getMe();

    expect(calls.filter((c) => c.url.endsWith('/auth/refresh'))).toHaveLength(2);
  });

  it('sends the visitor to sign in again, and back to where they were', async () => {
    localStorage.setItem('accessToken', 'stale');
    localStorage.setItem('refreshToken', 'dead');
    mockFetch((call) =>
      call.url.endsWith('/auth/refresh')
        ? { status: 401, body: { message: 'Invalid refresh token' } }
        : { status: 401, body: { message: 'Unauthorized' } },
    );

    await expect(api.getMe()).rejects.toThrow(ApiError);
    expect(localStorage.getItem('accessToken')).toBeNull();
    expect(localStorage.getItem('refreshToken')).toBeNull();
    // It used to be a bare '/auth/login', which dropped people on the
    // dashboard with no sign of where they had been.
    expect(window.location.href).toBe('/auth/login?redirect=%2Fvote%2Fabc');
  });

  it('does not try to renew when there is no refresh token', async () => {
    localStorage.setItem('accessToken', 'stale');
    const calls = mockFetch(() => ({ status: 401, body: { message: 'Unauthorized' } }));

    await expect(api.getMe()).rejects.toThrow('Unauthorized');
    expect(calls.filter((c) => c.url.endsWith('/auth/refresh'))).toHaveLength(0);
    // And it does not log anyone out either: a 401 without a refresh token is
    // simply an anonymous request to something that needs an account.
    expect(window.location.href).toBe('https://30sec.org/vote/abc');
  });

  it('surfaces the server\'s message, not a generic one', async () => {
    mockFetch(() => ({ status: 400, body: { message: 'Этот вопрос больше не активен' } }));
    await expect(api.getRanks()).rejects.toThrow('Этот вопрос больше не активен');
  });

  it('takes the first line of a validation error', async () => {
    // Nest's ValidationPipe answers with an array of messages.
    mockFetch(() => ({
      status: 400,
      body: { message: ['nickname must be longer than 3 characters', 'email must be an email'] },
    }));
    await expect(api.getRanks()).rejects.toThrow('nickname must be longer than 3 characters');
  });

  it('still throws when the error response has no body at all', async () => {
    // A 502 from nginx is html, or nothing; `.json()` throws and the caller
    // must still get an ApiError rather than that SyntaxError.
    mockFetch(() => ({ status: 502 }));
    const error = await api.getRanks().catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(502);
    expect(error.message).toBe('Request failed');
  });

  it('keeps the status on the error, which is what callers branch on', async () => {
    mockFetch(() => ({ status: 403, body: { message: 'Подтвердите email' } }));
    const error = await api.getRanks().catch((e) => e);
    expect(error.status).toBe(403);
  });
});
