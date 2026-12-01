import { describe, expect, it } from 'vitest';
import {
  HostAnswerGroup,
  firstPendingGroup,
  hostAnswerGroups,
  keysMayJudge,
  remainingDecisions,
} from './answer-groups';

const serverGroup = (over: Partial<HostAnswerGroup> = {}): HostAnswerGroup => ({ ...base(), ...over });
function base(): HostAnswerGroup {
  return {
    key: 'наполеон',
    answerText: 'Наполеон',
    variants: ['Наполеон'],
    answerIds: ['a1'],
    pendingAnswerIds: ['a1'],
    judgementIds: [],
    authors: [{ userId: 'u1', nickname: 'first' }],
    count: 1,
    matchesReference: false,
    judged: 'none' as const,
    decision: null as string | null,
    autoAccepted: false,
    isEmpty: false,
  };
}

describe('hostAnswerGroups', () => {
  it('uses what the server sent', () => {
    const groups = [serverGroup({ count: 3 })];
    expect(hostAnswerGroups({ answerGroups: groups, currentAnswers: [] })).toBe(groups);
  });

  it('falls back to one group per answer when the API has not been deployed yet', () => {
    // The two repositories deploy separately, so a browser on this page can
    // meet an API without answerGroups. Showing the host nothing to judge
    // would be a broken match; showing the old screen is merely the old
    // screen.
    const groups = hostAnswerGroups({
      currentAnswers: [
        { id: 'a1', userId: 'u1', nickname: 'first', answerText: 'Наполеон' },
        { id: 'a2', userId: 'u2', nickname: 'second', answerText: 'наполеон', judged: true, decision: 'ACCEPTED', judgementId: 'j2' },
      ],
    });

    expect(groups).toHaveLength(2);
    expect(groups[0].pendingAnswerIds).toEqual(['a1']);
    expect(groups[1].judged).toBe('all');
    expect(groups[1].judgementIds).toEqual(['j2']);
  });

  it('marks the reference match in the fallback too', () => {
    const groups = hostAnswerGroups(
      { currentAnswers: [{ id: 'a1', userId: 'u1', answerText: ' Наполеон ' }] },
      'наполеон',
    );
    expect(groups[0].matchesReference).toBe(true);
  });

  it('never calls an empty answer a match, even against a blank reference', () => {
    const groups = hostAnswerGroups({ currentAnswers: [{ id: 'a1', userId: 'u1', answerText: '' }] }, '');
    expect(groups[0].matchesReference).toBe(false);
    expect(groups[0].isEmpty).toBe(true);
  });

  it('labels an automatic acceptance in the fallback', () => {
    const groups = hostAnswerGroups({
      currentAnswers: [
        { id: 'a1', userId: 'u1', answerText: 'Наполеон', judged: true, decision: 'ACCEPTED', reasonCode: 'EXACT_MATCH' },
      ],
    });
    expect(groups[0].autoAccepted).toBe(true);
  });

  it('is empty for a question with no answers, and for no state at all', () => {
    expect(hostAnswerGroups({ answerGroups: [], currentAnswers: [] })).toEqual([]);
    expect(hostAnswerGroups(null)).toEqual([]);
    expect(hostAnswerGroups(undefined)).toEqual([]);
  });
});

describe('firstPendingGroup', () => {
  it('is what the keyboard acts on: the first group still needing a person', () => {
    const groups = [
      serverGroup({ key: 'ruled', pendingAnswerIds: [], judged: 'all', decision: 'ACCEPTED' }),
      serverGroup({ key: 'next' }),
    ];
    expect(firstPendingGroup(groups)?.key).toBe('next');
  });

  it('skips the players who said nothing — the clock rules on those', () => {
    const groups = [serverGroup({ key: '', isEmpty: true, pendingAnswerIds: ['a9'] })];
    expect(firstPendingGroup(groups)).toBeUndefined();
  });

  it('is undefined once everything is settled', () => {
    expect(firstPendingGroup([serverGroup({ pendingAnswerIds: [], judged: 'all' })])).toBeUndefined();
    expect(firstPendingGroup([])).toBeUndefined();
  });
});

describe('remainingDecisions', () => {
  it('counts groups, not answers — which is the number that changed', () => {
    const groups = [
      serverGroup({ key: 'a', count: 5, pendingAnswerIds: ['1', '2', '3', '4', '5'] }),
      serverGroup({ key: 'b', count: 2, pendingAnswerIds: ['6', '7'] }),
      serverGroup({ key: 'c', count: 1, pendingAnswerIds: [], judged: 'all' }),
      serverGroup({ key: '', isEmpty: true, count: 3, pendingAnswerIds: ['8', '9', '10'] }),
    ];
    expect(remainingDecisions(groups)).toBe(2);
  });
});

describe('when the judging shortcuts act', () => {
  it('acts while answers are arriving and while judging', () => {
    // The change: the keys no longer wait for the clock. The buttons never
    // did, and the server never checked the phase.
    expect(keysMayJudge('answering')).toBe(true);
    expect(keysMayJudge('judging')).toBe(true);
  });

  it('does nothing while the question is being read aloud', () => {
    // Nobody has answered yet, so there is nothing a keypress could mean.
    expect(keysMayJudge('reading')).toBe(false);
  });

  it('does nothing between questions or on anything unrecognised', () => {
    for (const phase of ['idle', 'locked', '', null, undefined, 'ANSWERING']) {
      expect(keysMayJudge(phase as any)).toBe(false);
    }
  });
});
