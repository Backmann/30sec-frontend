import { describe, expect, it } from 'vitest';
import { loginUrlForCurrentPage, safeRedirectTarget } from './redirect';

const ORIGIN = 'https://30sec.org';

describe('safeRedirectTarget', () => {
  it('keeps a same-site path, with its query and fragment', () => {
    expect(safeRedirectTarget('/vote/abc', ORIGIN)).toBe('/vote/abc');
    expect(safeRedirectTarget('/vote/abc?lang=de#top', ORIGIN)).toBe('/vote/abc?lang=de#top');
  });

  it('falls back when there is nothing to go back to', () => {
    expect(safeRedirectTarget(null, ORIGIN)).toBe('/dashboard');
    expect(safeRedirectTarget(undefined, ORIGIN)).toBe('/dashboard');
    expect(safeRedirectTarget('', ORIGIN)).toBe('/dashboard');
  });

  // The bug this function was extracted for. The old check was
  // `startsWith('/') && !startsWith('//')`, and the first of these passes it:
  // one backslash, which the URL parser reads as a slash.
  it('refuses a backslash that the parser reads as a second slash', () => {
    expect(safeRedirectTarget('/\\evil.com', ORIGIN)).toBe('/dashboard');
    expect(safeRedirectTarget('/\\\\evil.com', ORIGIN)).toBe('/dashboard');
    expect(safeRedirectTarget('\\/evil.com', ORIGIN)).toBe('/dashboard');
  });

  it.each([
    '//evil.com',
    'https://evil.com',
    'http://evil.com/path',
    '//evil.com/#/dashboard',
    'https://30sec.org.evil.com/',
    '//30sec.org@evil.com/',
  ])('refuses %s', (target) => {
    expect(safeRedirectTarget(target, ORIGIN)).toBe('/dashboard');
  });

  it('refuses a scheme that is not a page at all', () => {
    expect(safeRedirectTarget('javascript:alert(1)', ORIGIN)).toBe('/dashboard');
    expect(safeRedirectTarget('data:text/html,<script>1</script>', ORIGIN)).toBe('/dashboard');
  });

  it('accepts our own origin written out in full', () => {
    expect(safeRedirectTarget('https://30sec.org/leaderboard', ORIGIN)).toBe('/leaderboard');
  });

  it('is not fooled by a different port or scheme on the same host', () => {
    // A development origin must not be reachable from the production one.
    expect(safeRedirectTarget('http://30sec.org/x', ORIGIN)).toBe('/dashboard');
    expect(safeRedirectTarget('https://30sec.org:8443/x', ORIGIN)).toBe('/dashboard');
  });

  it('takes the fallback it is given', () => {
    expect(safeRedirectTarget('//evil.com', ORIGIN, '/')).toBe('/');
  });
});

describe('loginUrlForCurrentPage', () => {
  it('carries the current page, so signing in again lands back here', () => {
    expect(loginUrlForCurrentPage({ pathname: '/vote/abc', search: '?lang=de', hash: '' })).toBe(
      '/auth/login?redirect=%2Fvote%2Fabc%3Flang%3Dde',
    );
  });

  it('does not ask to come back to the sign-in pages themselves', () => {
    // A loop: expire on /auth/login, come back to /auth/login?redirect=/auth/login…
    expect(loginUrlForCurrentPage({ pathname: '/auth/login', search: '', hash: '' })).toBe(
      '/auth/login',
    );
    expect(
      loginUrlForCurrentPage({ pathname: '/auth/verify-email', search: '', hash: '' }),
    ).toBe('/auth/login');
  });

  it('does not bother for the home page', () => {
    expect(loginUrlForCurrentPage({ pathname: '/', search: '', hash: '' })).toBe('/auth/login');
  });

  it('round-trips through safeRedirectTarget', () => {
    // The two halves have to agree, or the redirect is built and then thrown
    // away by the check at the other end.
    const url = loginUrlForCurrentPage({ pathname: '/profile', search: '?tab=history', hash: '#a' });
    const target = new URLSearchParams(url.split('?')[1]).get('redirect');
    expect(safeRedirectTarget(target, ORIGIN)).toBe('/profile?tab=history#a');
  });
});
