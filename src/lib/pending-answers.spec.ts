import { describe, it, expect } from 'vitest';
import { pendingAnswerers, closeButtonLabel } from './pending-answers';

/**
 * Счётчик «ещё не ответили» — и почему он не арифметика «игроки минус ответы».
 *
 * У кнопки «закрыть вопрос сейчас» ровно один настоящий вред: ведущий может
 * отрезать того, кто печатает. Против этого помогает число и имена, а не
 * предупреждение. Значит число обязано быть верным, а «верно» здесь означает
 * «так же, как считает сервер», а не «так, как кажется разумным».
 */
const p = (userId: string, matchStatus: string, nickname?: string) => ({ userId, matchStatus, nickname });

describe('кого отрежет закрытие вопроса', () => {
  it('ждёт тех, кто ещё играет и не ответил', () => {
    expect(
      pendingAnswerers(
        [p('a', 'PLAYING', 'Аня'), p('b', 'PLAYING', 'Боря')],
        [{ userId: 'a' }],
      ),
    ).toEqual([{ userId: 'b', nickname: 'Боря' }]);
  });

  it('ждёт и допущенного, который ещё не отвечал ни разу', () => {
    // Главный случай этого файла. Сервер в autoRejectMissing ждёт
    // PLAYING И APPROVED и начисляет очко системе обоим. Если считать только
    // PLAYING, экран скажет «ждём нуль» и ведущий отрежет человека, не зная
    // об этом.
    expect(pendingAnswerers([p('a', 'APPROVED', 'Аня')], [])).toEqual([
      { userId: 'a', nickname: 'Аня' },
    ]);
  });

  it('не ждёт выбывших и победивших', () => {
    // Им вопрос не задан, и очка системе за него не будет.
    for (const status of ['WON', 'LOST', 'FINISHED']) {
      expect(pendingAnswerers([p('a', status, 'Аня')], [])).toEqual([]);
    }
  });

  it('не ждёт того, кому строку уже написали часы', () => {
    // Пустая строка — это решённый случай: её пишет сервер промолчавшему,
    // когда вышли часы. Строка есть, значит отрезать больше нечем.
    expect(pendingAnswerers([p('a', 'PLAYING', 'Аня')], [{ userId: 'a' }])).toEqual([]);
  });

  it('сохраняет порядок экрана', () => {
    // Ведущий читает список глазами; переставленный список — это чужие имена
    // в подсказке.
    const got = pendingAnswerers(
      [p('a', 'PLAYING', 'Аня'), p('b', 'PLAYING', 'Боря'), p('c', 'PLAYING', 'Вера')],
      [{ userId: 'b' }],
    );
    expect(got.map((x) => x.nickname)).toEqual(['Аня', 'Вера']);
  });

  it('не спотыкается на пустоте и мусоре', () => {
    expect(pendingAnswerers(null, null)).toEqual([]);
    expect(pendingAnswerers(undefined, undefined)).toEqual([]);
    expect(pendingAnswerers([], [])).toEqual([]);
    // Статуса нет — значит сервер его не прислал, и выдумывать «наверное
    // играет» нельзя: лучше не обещать ведущему того, чего не знаем.
    expect(pendingAnswerers([{ userId: 'a' } as any], [])).toEqual([]);
    expect(pendingAnswerers([p('a', 'PLAYING')], [{ userId: undefined } as any])).toEqual([
      { userId: 'a', nickname: null },
    ]);
  });
});

describe('что написано на кнопке', () => {
  it('называет число и перечисляет имена', () => {
    const { text, hint } = closeButtonLabel([
      { nickname: 'Аня' },
      { nickname: 'Боря' },
    ]);
    expect(text).toBe('⏹ Закрыть (ещё 2)');
    expect(hint).toContain('Аня, Боря');
    // И говорит, что с ними станет: это то же, что при истёкших часах.
    expect(hint).toContain('очко системе');
  });

  it('не пишет «ещё 0», когда ждать некого', () => {
    const { text, hint } = closeButtonLabel([]);
    expect(text).toBe('⏹ Закрыть');
    expect(text).not.toContain('0');
    expect(hint).toContain('Ответили все');
  });

  it('называет безымянного безымянным, а не пустотой', () => {
    expect(closeButtonLabel([{ nickname: null }, { nickname: '  ' }]).hint)
      .toContain('без имени, без имени');
  });
});
