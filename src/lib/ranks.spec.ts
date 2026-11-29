import { describe, expect, it } from 'vitest';
import { rankTitle } from './ranks';
import { translations } from './i18n';

/**
 * A rank is the one thing a player sees next to their name everywhere. The
 * title comes from a frontend map keyed by the rank's `code`, with the
 * database's Russian `title` as the fallback, so the failure mode is a player
 * who is "Магистр" on one screen and nothing at all on another.
 */

const CODES = ['wooden', 'bronze', 'silver', 'gold', 'platinum', 'magister'];
const LOCALES = Object.keys(translations) as Array<'ru' | 'de' | 'en'>;

describe('rankTitle', () => {
  it('translates every rank into every language', () => {
    const missing: string[] = [];
    for (const locale of LOCALES) {
      for (const code of CODES) {
        const title = rankTitle({ code, title: 'ИЗ БАЗЫ' }, locale);
        // Falling through to the database value means this code has no entry
        // for this language.
        if (!title || title === 'ИЗ БАЗЫ') missing.push(`${locale}: ${code}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('uses the database title when the code is unknown', () => {
    // A seventh rank added in SQL before the frontend knows about it: the
    // player sees its Russian name rather than a blank.
    expect(rankTitle({ code: 'diamond', title: 'Алмаз' }, 'en')).toBe('Алмаз');
  });

  it('uses the database title when the locale is unknown', () => {
    expect(rankTitle({ code: 'gold', title: 'Золото' }, 'fr' as any)).toBe('Золото');
  });

  it('returns an empty string rather than breaking when there is no rank', () => {
    // A new player has no rank at all until their first correct answer.
    expect(rankTitle(null, 'ru')).toBe('');
    expect(rankTitle(undefined, 'ru')).toBe('');
    expect(rankTitle({}, 'ru')).toBe('');
    expect(rankTitle({ code: 'diamond' }, 'ru')).toBe('');
  });

  it('gives each rank a distinct name within a language', () => {
    // Two ranks with the same title would make progress invisible.
    for (const locale of LOCALES) {
      const titles = CODES.map((code) => rankTitle({ code }, locale));
      expect(new Set(titles).size).toBe(CODES.length);
    }
  });
});
