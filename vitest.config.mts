import { defineConfig } from 'vitest/config';

/**
 * The web client's first tests.
 *
 * Scope is deliberate, and it is not "coverage". These cover the handful of
 * modules under src/lib that make a decision rather than draw something: where
 * the socket connects, which locale is used, where a visitor is sent after
 * signing in, what the API client does when a token expires. Those are the
 * places where a mistake is silent — a page that renders perfectly and behaves
 * wrongly — which is exactly what `next build` cannot catch and what the smoke
 * script, which only asks whether a page returns 200, cannot catch either.
 *
 * jsdom because three of them read `window`: localStorage, navigator.language
 * and location. Nothing here renders a component yet; when that comes it wants
 * @testing-library/react and its own setup, and it can be added without
 * touching this.
 */
export default defineConfig({
  test: {
    environment: 'jsdom',
    // Only src/: the browser tests live in e2e/ and are run by Playwright
    // against a real API, which is a different kind of test with a different
    // cost — see playwright.config.ts.
    include: ['src/**/*.spec.ts'],
    // A test here that needs more than a second is doing something it should
    // not: there is no network and no database on this side.
    testTimeout: 5_000,
    restoreMocks: true,
  },
});
