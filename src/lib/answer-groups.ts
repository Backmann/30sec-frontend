/**
 * The host's judging list, as one shape.
 *
 * The server now sends `answerGroups`: distinct answers with the players
 * behind them, so one decision settles everybody who typed the same thing.
 * This module exists for the one case that is otherwise a broken live match —
 * a browser running this page against an API that has not been deployed yet.
 * The two repositories deploy separately, so that window is real, and during
 * it `answerGroups` is simply absent. Rather than show the host nothing to
 * judge, every answer becomes a group of one, which is exactly the old screen.
 *
 * Everything the page renders comes through here, so there is one shape to
 * draw and one place where the fallback lives.
 */

export interface HostAnswerAuthor {
  userId: string;
  nickname?: string | null;
  countryCode?: string | null;
  flagCode?: string | null;
}

export interface HostAnswerGroup {
  key: string;
  answerText: string;
  variants: string[];
  answerIds: string[];
  pendingAnswerIds: string[];
  judgementIds: string[];
  authors: HostAnswerAuthor[];
  count: number;
  matchesReference: boolean;
  judged: 'none' | 'partial' | 'all';
  decision: string | null;
  autoAccepted: boolean;
  isEmpty: boolean;
}

interface LiveAnswer {
  id: string;
  userId: string;
  nickname?: string | null;
  countryCode?: string | null;
  flagCode?: string | null;
  answerText: string;
  judged?: boolean;
  decision?: string | null;
  reasonCode?: string | null;
  judgementId?: string | null;
}

/** Same comparison the server uses, in its crudest form: case and spacing. */
function looseMatch(a: unknown, b: unknown): boolean {
  const clean = (value: unknown) => String(value ?? '').trim().toLowerCase();
  return clean(a) !== '' && clean(a) === clean(b);
}

export function hostAnswerGroups(
  state: { answerGroups?: HostAnswerGroup[] | null; currentAnswers?: LiveAnswer[] | null } | null | undefined,
  reference?: string | null,
): HostAnswerGroup[] {
  if (state?.answerGroups?.length) return state.answerGroups;

  const answers = state?.currentAnswers ?? [];
  return answers.map((a) => ({
    key: a.id,
    answerText: a.answerText,
    variants: a.answerText ? [a.answerText] : [],
    answerIds: [a.id],
    pendingAnswerIds: a.judged ? [] : [a.id],
    judgementIds: a.judgementId ? [a.judgementId] : [],
    authors: [
      {
        userId: a.userId,
        nickname: a.nickname,
        countryCode: a.countryCode,
        flagCode: a.flagCode,
      },
    ],
    count: 1,
    matchesReference: looseMatch(a.answerText, reference),
    judged: a.judged ? 'all' : 'none',
    decision: a.decision ?? null,
    autoAccepted: a.reasonCode === 'EXACT_MATCH',
    isEmpty: !String(a.answerText ?? '').trim(),
  }));
}

/** The first group still waiting on a person — what the keyboard acts on. */
export function firstPendingGroup(groups: HostAnswerGroup[]): HostAnswerGroup | undefined {
  return groups.find((g) => !g.isEmpty && g.pendingAnswerIds.length > 0);
}

/** How many decisions are left, and how many the grouping saved. */
export function remainingDecisions(groups: HostAnswerGroup[]): number {
  return groups.filter((g) => !g.isEmpty && g.pendingAnswerIds.length > 0).length;
}
