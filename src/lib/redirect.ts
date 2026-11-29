/**
 * Where to send someone after they sign in.
 *
 * Pages that need an account send people to /auth/login?redirect=<path>, and
 * that value comes from the address bar — so it is an attacker-supplied string
 * and has to be treated as one. Get it wrong and the sign-in page becomes an
 * open redirect: a link that looks like 30sec.org, asks for a password, and
 * then lands the visitor on somebody else's copy of the page.
 *
 * The check used to live inline in the login page and read:
 *
 *     if (!target || !target.startsWith('/') || target.startsWith('//'))
 *
 * which looks right and is not. `/\evil.com` starts with a single slash, so it
 * passes — and the URL parser resolves it to https://evil.com/ (verified:
 * `new URL('/\\evil.com', 'https://30sec.org').href`). Browsers treat a
 * backslash in that position as a slash. Whether Next's client router would
 * actually follow it off-site is not something to rely on either way; the
 * point of this function is that the question no longer has an answer worth
 * knowing.
 *
 * So instead of guessing at the shape of the string, it is resolved against
 * our own origin and the result is required to still be our own origin. That
 * is the one check that cannot be spelled around, because it asks the same
 * parser the browser will.
 */

const DEFAULT_TARGET = '/dashboard';

export function safeRedirectTarget(
  target: string | null | undefined,
  origin: string,
  fallback: string = DEFAULT_TARGET,
): string {
  if (!target) return fallback;

  let resolved: URL;
  try {
    resolved = new URL(target, origin);
  } catch {
    // Not a URL at all, relative or otherwise.
    return fallback;
  }

  // Anything that ends up pointing somewhere else — //host, /\host, a full
  // https:// URL, a javascript: or data: scheme — fails this one line.
  if (resolved.origin !== new URL(origin).origin) return fallback;

  // Rebuilt from the parsed parts rather than returned as given, so what the
  // router receives is what was checked.
  return resolved.pathname + resolved.search + resolved.hash;
}

/**
 * The target to come back to when a session expires mid-page: wherever the
 * visitor is now.
 */
export function loginUrlForCurrentPage(location: {
  pathname: string;
  search: string;
  hash: string;
}): string {
  const here = location.pathname + location.search + location.hash;
  if (!here || here === '/' || here.startsWith('/auth/')) return '/auth/login';
  return '/auth/login?redirect=' + encodeURIComponent(here);
}
