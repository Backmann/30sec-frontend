import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getWsUrl } from './ws';

/**
 * Where the socket connects.
 *
 * This was derived in four places before it was one function, and one of those
 * four produced `wss://30sec.org/api` — a URL that can never connect, because
 * the socket does not live under the API prefix. Nobody noticed for weeks: the
 * page polls over HTTP once a second as well, so the game looked fine and was
 * simply a second behind. That is the kind of bug this file exists to pin
 * down, since nothing about it is visible on screen.
 */

const ENV = process.env;

beforeEach(() => {
  process.env = { ...ENV };
  delete process.env.NEXT_PUBLIC_WS_URL;
  delete process.env.NEXT_PUBLIC_API_URL;
});

afterEach(() => {
  process.env = ENV;
});

describe('getWsUrl', () => {
  it('takes the explicit setting first', () => {
    process.env.NEXT_PUBLIC_WS_URL = 'wss://socket.30sec.org';
    process.env.NEXT_PUBLIC_API_URL = 'https://30sec.org/api';
    expect(getWsUrl()).toBe('wss://socket.30sec.org');
  });

  it('trims a trailing slash off the explicit setting', () => {
    // socket.io appends its own path; two slashes make a 404 that looks like
    // a network problem.
    process.env.NEXT_PUBLIC_WS_URL = 'wss://socket.30sec.org/';
    expect(getWsUrl()).toBe('wss://socket.30sec.org');
  });

  // The actual bug: /api is the HTTP prefix, not part of the socket endpoint.
  it('strips the /api prefix off the API url', () => {
    process.env.NEXT_PUBLIC_API_URL = 'https://30sec.org/api';
    expect(getWsUrl()).toBe('https://30sec.org');
  });

  it('strips it with a trailing slash too', () => {
    process.env.NEXT_PUBLIC_API_URL = 'https://30sec.org/api/';
    expect(getWsUrl()).toBe('https://30sec.org');
  });

  it('leaves a host that has no /api suffix alone', () => {
    process.env.NEXT_PUBLIC_API_URL = 'https://api.30sec.org';
    expect(getWsUrl()).toBe('https://api.30sec.org');
  });

  it('does not strip an /api that is not at the end', () => {
    process.env.NEXT_PUBLIC_API_URL = 'https://30sec.org/api/v2';
    expect(getWsUrl()).toBe('https://30sec.org/api/v2');
  });

  it('falls back to the page it is running on', () => {
    // A local build with no environment at all still connects somewhere
    // sensible — jsdom reports http://localhost:3000 here.
    expect(getWsUrl()).toBe(window.location.origin);
  });

  it('never returns a url ending in /api', () => {
    // The property, stated once: whatever the environment says, the result is
    // not the one URL that cannot work.
    for (const api of [
      'https://30sec.org/api',
      'https://30sec.org/api/',
      'http://localhost:3002/api',
    ]) {
      process.env.NEXT_PUBLIC_API_URL = api;
      expect(getWsUrl()).not.toMatch(/\/api\/?$/);
    }
  });
});
