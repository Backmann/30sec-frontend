import { beforeEach, describe, expect, it, vi } from 'vitest';
import { detectLocale, getTranslation, isLocale, translations } from './i18n';

/**
 * Three languages, one dictionary each, and a locale that comes from the
 * visitor's browser or their stored choice.
 */

const LOCALES = ['ru', 'de', 'en'] as const;

/** Every leaf path in a dictionary, e.g. "game.timeLeft". */
function keyPaths(value: unknown, prefix = ''): string[] {
  if (value === null || typeof value !== 'object') return [prefix];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
    keyPaths(child, prefix ? `${prefix}.${key}` : key),
  );
}

describe('the dictionaries', () => {
  it('ships exactly the three languages the site offers', () => {
    expect(Object.keys(translations).sort()).toEqual([...LOCALES].sort());
  });

  // A key present in Russian and missing in German does not fail a build and
  // does not fail the smoke check — the page renders, with a blank where a
  // word should be. This is the test that notices.
  it('has the same keys in every language', () => {
    const byLocale = Object.fromEntries(
      LOCALES.map((l) => [l, new Set(keyPaths(translations[l]))]),
    );
    const all = new Set(LOCALES.flatMap((l) => [...byLocale[l]]));

    const missing: string[] = [];
    for (const locale of LOCALES) {
      for (const key of all) {
        if (!byLocale[locale].has(key)) missing.push(`${locale}: ${key}`);
      }
    }
    expect(missing).toEqual([]);
    // Not vacuous: there is a real dictionary behind this.
    expect(all.size).toBeGreaterThan(50);
  });

  it('has no empty strings', () => {
    const empty: string[] = [];
    for (const locale of LOCALES) {
      const walk = (value: unknown, path: string) => {
        if (typeof value === 'string') {
          if (value.trim() === '') empty.push(`${locale}: ${path}`);
          return;
        }
        for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
          walk(child, path ? `${path}.${key}` : key);
        }
      };
      walk(translations[locale], '');
    }
    expect(empty).toEqual([]);
  });
});

describe('isLocale', () => {
  it.each(LOCALES)('accepts %s', (locale) => {
    expect(isLocale(locale)).toBe(true);
  });

  // The bug. `name in translations` is true for every key an object
  // inherits, so `constructor` passed as a locale and getTranslation()
  // returned the Object constructor — after which the first `t.common.loading`
  // throws and the page renders nothing at all.
  it.each(['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__'])(
    'refuses the inherited key %s',
    (name) => {
      expect(isLocale(name)).toBe(false);
    },
  );

  it.each([['fr'], [''], [null], [undefined], [0], [{}]])('refuses %p', (name) => {
    expect(isLocale(name)).toBe(false);
  });
});

describe('getTranslation', () => {
  it('returns the dictionary for a known locale', () => {
    expect(getTranslation('de').common.save).toBe('Speichern');
  });

  it('falls back to Russian for anything else, and returns a real dictionary', () => {
    for (const bad of ['constructor', 'fr', '', null, undefined]) {
      const t = getTranslation(bad as any);
      // The point is not the language — it is that `t.common.loading` works.
      expect(typeof t.common.loading).toBe('string');
    }
  });
});

describe('detectLocale', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('prefers the visitor\'s stored choice', () => {
    localStorage.setItem('locale', 'de');
    expect(detectLocale()).toBe('de');
  });

  it('ignores a stored value that is not a language we have', () => {
    // The browser language is next in line, so it is pinned to something we
    // do not ship — otherwise this would pass on the fallback rather than on
    // the stored value being rejected.
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('fr-FR');
    for (const stored of ['constructor', 'toString', '__proto__', 'fr', 'ruX', 'RU']) {
      localStorage.setItem('locale', stored);
      expect(detectLocale()).toBe('ru');
    }
  });

  it('still uses the browser language when the stored value is unusable', () => {
    localStorage.setItem('locale', 'constructor');
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('de-CH');
    expect(detectLocale()).toBe('de');
  });

  it('falls back to the browser language, ignoring the region', () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('de-AT');
    expect(detectLocale()).toBe('de');
  });

  it('settles on Russian when the browser speaks something else', () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('fr-FR');
    expect(detectLocale()).toBe('ru');
  });

  it('still answers when the browser refuses access to storage', () => {
    // Private window, or site data blocked: localStorage.getItem throws.
    // A page that cannot read a preference must render in Russian, not break.
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('access denied');
    });
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-GB');
    expect(detectLocale()).toBe('en');
  });
});
