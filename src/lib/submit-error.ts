/**
 * What to tell a player whose answer did not get through.
 *
 * There are two kinds of failure behind one `catch`, and they deserve
 * different words. When the server answered and said something — "you have
 * already answered this question", "too many requests" — that sentence is
 * the useful one, and it is already in the player's language. When the
 * request never reached the server at all, the error is whatever the browser
 * says, and the browser says it in English: "Failed to fetch" in Chrome,
 * "Load failed" in Safari, "NetworkError when attempting to fetch resource"
 * in Firefox. A player with thirty seconds on the clock is not helped by any
 * of those.
 *
 * The browser test caught this the moment the failure path existed at all:
 * the screen said "Failed to fetch" to a Russian-speaking player.
 */

/** What a browser says when the request never left. */
const NETWORK_FAILURES = [
  /failed to fetch/i,
  /load failed/i,
  /networkerror/i,
  /network request failed/i,
  /fetch failed/i,
  /the internet connection appears to be offline/i,
  /^$/,
];

export function answerSubmitMessage(error: unknown, fallback: string): string {
  const raw = typeof (error as any)?.message === 'string' ? (error as any).message.trim() : '';
  if (!raw) return fallback;
  if (NETWORK_FAILURES.some((pattern) => pattern.test(raw))) return fallback;
  return raw;
}
