import { describe, expect, it } from 'vitest';
import { answerSubmitMessage } from './submit-error';

const FALLBACK = 'Ответ не отправлен — попробуйте ещё раз';

describe('answerSubmitMessage', () => {
  it.each([
    ['Failed to fetch'],
    ['Load failed'],
    ['NetworkError when attempting to fetch resource.'],
    ['Network request failed'],
    ['fetch failed'],
    ['The Internet connection appears to be offline.'],
  ])('replaces the browser\'s own words (%s) with something a player can act on', (message) => {
    // Every one of these is English, and the player has thirty seconds on the
    // clock. The browser test caught the screen saying "Failed to fetch" to a
    // Russian-speaking player.
    expect(answerSubmitMessage(new Error(message), FALLBACK)).toBe(FALLBACK);
  });

  it('keeps what the server said, because that is the useful sentence', () => {
    expect(answerSubmitMessage(new Error('Вы уже ответили на этот вопрос'), FALLBACK)).toBe(
      'Вы уже ответили на этот вопрос',
    );
    expect(answerSubmitMessage(new Error('Турнир не активен'), FALLBACK)).toBe('Турнир не активен');
  });

  it('falls back when there is nothing to read', () => {
    expect(answerSubmitMessage(new Error(''), FALLBACK)).toBe(FALLBACK);
    expect(answerSubmitMessage(new Error('   '), FALLBACK)).toBe(FALLBACK);
    expect(answerSubmitMessage(null, FALLBACK)).toBe(FALLBACK);
    expect(answerSubmitMessage(undefined, FALLBACK)).toBe(FALLBACK);
    expect(answerSubmitMessage({}, FALLBACK)).toBe(FALLBACK);
    expect(answerSubmitMessage('строка, а не ошибка', FALLBACK)).toBe(FALLBACK);
  });
});
