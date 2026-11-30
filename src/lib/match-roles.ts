/**
 * Who may do what on the screen where a match is run.
 *
 * Running a match and judging it are two jobs. Until 30.11.2026 the
 * application could not tell them apart on screen: the API had a JUDGE role
 * that was allowed to rule on answers, and the only screen where ruling
 * happens turned away anybody who was not an ADMIN — one line, and because of
 * it one person read the questions aloud, held the clock and made all twenty
 * to forty calls.
 *
 * These three questions are now asked by name rather than by comparing
 * strings in the middle of a 985-line component, so that "the judge must not
 * have the launch button" is a sentence with a test under it.
 *
 * None of this is a permission. The permissions live on the server, in
 * tournaments-roles.spec.ts: a judge who finds a launch button anyway is
 * refused by the API. What this file decides is what a person is offered —
 * and offering somebody a button that will refuse them is its own kind of
 * broken.
 */

export type Role = string | null | undefined;

/** Roles that may move the match: start, launch, extend, finish. */
const HOSTS = ['ADMIN', 'SUPERADMIN'];

/** Roles that may see the answers and rule on them. */
const RULERS = ['ADMIN', 'SUPERADMIN', 'JUDGE'];

// Deliberately exact: the server writes its roles in capitals, and a lenient
// comparison here would let a typo somewhere else quietly become access.
const has = (list: string[], role: Role) => typeof role === 'string' && list.includes(role);

/** May this person open the live-match screen at all? */
export function mayOpenLiveScreen(role: Role): boolean {
  return has(RULERS, role);
}

/** May this person move the match forward? */
export function mayControlMatch(role: Role): boolean {
  return has(HOSTS, role);
}

/** May this person rule on answers? */
export function mayJudge(role: Role): boolean {
  return has(RULERS, role);
}

/**
 * Somebody whose only job here is judging. Not the same question as
 * mayJudge(): a host judges too, and asking this one is how a screen offers
 * the judge's door to the person who has no other.
 */
export function isJudgeOnly(role: Role): boolean {
  return mayJudge(role) && !mayControlMatch(role);
}

/**
 * Where "back" goes from the live screen. A judge has no admin area to
 * return to, and sending them to one would hand them a redirect instead of a
 * page.
 */
export function backFromLiveScreen(role: Role): string {
  return mayControlMatch(role) ? '/admin' : '/dashboard';
}
