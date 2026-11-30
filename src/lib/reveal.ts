/**
 * What a player learns when the question is revealed.
 *
 * The server buffers every ruling on a question and sends them to the whole
 * room as one `judgements_revealed` event — the synchronised reveal, which is
 * the moment the game is built around: nobody learns anything until everybody
 * does.
 *
 * This screen was reading the player's verdict from `judgement_made` instead.
 * That event goes to the host's room only, deliberately, because it arrives
 * the instant the host rules and would otherwise tell one player the answer
 * while the others are still thinking. A player is never in that room, so for
 * a player the verdict never arrived at all: the panel with "correct" or "not
 * this time", the right answer and the new score simply never appeared. Their
 * score still moved, because that comes from the reveal, so the number
 * changed with no explanation beside it.
 *
 * The spectator screen read the reveal correctly all along, which made this
 * literally "the spectators can see it and I can't".
 *
 * Kept here rather than in the component so it can be asked directly, in a
 * test: picking one player's ruling out of a room's worth of them is exactly
 * the kind of thing that fails silently and looks fine.
 */

export interface RevealedJudgement {
  userId: string;
  decision: string;
  correctAnswer?: string | null;
  scoreUser?: number;
  scoreSystem?: number;
  matchStatus?: string;
  [key: string]: any;
}

export interface RevealPayload {
  judgements?: RevealedJudgement[] | null;
  correctAnswer?: string | null;
}

export interface MyVerdict {
  userId: string;
  decision: string;
  correctAnswer: string;
  scoreUser: number | null;
  scoreSystem: number | null;
  matchStatus: string | null;
}

/**
 * One player's verdict out of a reveal, or null when there is nothing for them.
 *
 * The correct answer is taken from the player's own ruling when it carries
 * one and from the reveal itself otherwise — the server sets both, and the
 * one place it does not is an automatic rejection for somebody who said
 * nothing, where the room-level value is the only one there is.
 */
export function myVerdictFrom(
  reveal: RevealPayload | null | undefined,
  userId: string | null | undefined,
): MyVerdict | null {
  if (!reveal || !userId) return null;
  const mine = (reveal.judgements ?? []).find((j) => j && j.userId === userId);
  if (!mine || !mine.decision) return null;

  return {
    userId,
    decision: mine.decision,
    correctAnswer: mine.correctAnswer || reveal.correctAnswer || '',
    scoreUser: typeof mine.scoreUser === 'number' ? mine.scoreUser : null,
    scoreSystem: typeof mine.scoreSystem === 'number' ? mine.scoreSystem : null,
    matchStatus: mine.matchStatus ?? null,
  };
}
