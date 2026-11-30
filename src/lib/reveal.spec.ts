import { describe, expect, it } from 'vitest';
import { myVerdictFrom } from './reveal';

const reveal = {
  correctAnswer: 'Наполеон',
  judgements: [
    { userId: 'u1', decision: 'ACCEPTED', correctAnswer: 'Наполеон', scoreUser: 4, scoreSystem: 2, matchStatus: 'PLAYING' },
    { userId: 'u2', decision: 'REJECTED', correctAnswer: 'Наполеон', scoreUser: 1, scoreSystem: 5, matchStatus: 'PLAYING' },
  ],
};

describe('myVerdictFrom', () => {
  it('finds the viewer among everybody who was ruled on', () => {
    expect(myVerdictFrom(reveal, 'u2')).toEqual({
      userId: 'u2',
      decision: 'REJECTED',
      correctAnswer: 'Наполеон',
      scoreUser: 1,
      scoreSystem: 5,
      matchStatus: 'PLAYING',
    });
  });

  it('is nothing for somebody who was not ruled on', () => {
    // A spectator, or a player whose match has already finished.
    expect(myVerdictFrom(reveal, 'u9')).toBeNull();
  });

  it('takes the answer from the reveal when the ruling does not carry one', () => {
    // An automatic rejection for somebody who said nothing is written without
    // one, and the room-level value is then the only one there is.
    const withoutAnswer = {
      correctAnswer: 'Наполеон',
      judgements: [{ userId: 'u1', decision: 'REJECTED', scoreUser: 0, scoreSystem: 3 }],
    };
    expect(myVerdictFrom(withoutAnswer, 'u1')!.correctAnswer).toBe('Наполеон');
  });

  it('settles for no answer rather than failing', () => {
    const bare = { judgements: [{ userId: 'u1', decision: 'ACCEPTED' }] };
    expect(myVerdictFrom(bare, 'u1')).toEqual({
      userId: 'u1',
      decision: 'ACCEPTED',
      correctAnswer: '',
      scoreUser: null,
      scoreSystem: null,
      matchStatus: null,
    });
  });

  it('is nothing when there is nothing to read', () => {
    expect(myVerdictFrom(null, 'u1')).toBeNull();
    expect(myVerdictFrom(undefined, 'u1')).toBeNull();
    expect(myVerdictFrom(reveal, null)).toBeNull();
    expect(myVerdictFrom(reveal, undefined)).toBeNull();
    expect(myVerdictFrom({ judgements: [] }, 'u1')).toBeNull();
    expect(myVerdictFrom({ judgements: null }, 'u1')).toBeNull();
  });

  it('ignores a ruling with no decision in it', () => {
    expect(myVerdictFrom({ judgements: [{ userId: 'u1' } as any] }, 'u1')).toBeNull();
    expect(myVerdictFrom({ judgements: [null as any] }, 'u1')).toBeNull();
  });
});
