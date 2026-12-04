import { readFileSync } from 'node:fs';
import { Browser, Page, expect, test } from '@playwright/test';

/**
 * A match played in real browsers, and what each screen actually showed.
 *
 * Everything else in this repository tests modules that make a decision —
 * where the socket connects, which view to keep, how to read a reveal. None
 * of it opens a page. That gap is not theoretical: on 30 November 2026 the
 * panel a player waits for — "correct" or "not this time", the right answer,
 * the new score — turned out never to have appeared in a live match at all.
 * It was drawn from a socket event the server sends to the host's room alone,
 * so for a player it could not arrive. Nothing caught it, because nothing
 * here had ever looked at the player's screen during a question.
 *
 * So this is the player's screen, the host's screen and a spectator's screen,
 * three browsers against the real API with its real database, Redis, gateway
 * and timers. The clock is the only thing shortened: READING_MS and
 * ANSWERING_MS come down to a fraction of a second.
 *
 * The screens are driven the way a person drives them — clicking the host's
 * buttons, typing in the player's box — and only the setup a person would not
 * do by hand (creating the match, starting the tournament) goes through the
 * API.
 */

const WEB = process.env.E2E_WEB_URL ?? 'http://127.0.0.1:3001';
const API = process.env.E2E_API_URL ?? 'http://127.0.0.1:3000/api';
const MATCH = JSON.parse(readFileSync(process.env.E2E_MATCH_FILE ?? '/tmp/match.json', 'utf8'));

/** The first question's correct answer, as the seed wrote it. */
const CORRECT = MATCH.answers[0];
const WRONG = 'совершенно не тот ответ';

async function asUser(browser: Browser, token: string | null, path: string): Promise<Page> {
  const context = await browser.newContext({ locale: 'ru-RU' });
  // Set before any page script runs: the app reads the token and the locale
  // out of localStorage on its first render, and a reload to pick them up
  // would race the socket connecting.
  await context.addInitScript(
    ([t, locale]) => {
      try {
        if (t) localStorage.setItem('accessToken', t as string);
        localStorage.setItem('locale', locale as string);
      } catch {
        /* a browser with site data blocked is not what this test is about */
      }
    },
    [token, 'ru'],
  );

  const page = await context.newPage();
  // Anything the page logs is worth having when this fails in CI, where
  // nobody can open the screen and look.
  page.on('console', (m) => {
    if (m.type() === 'error') console.log(`[${path}] console error: ${m.text()}`);
  });
  page.on('pageerror', (e) => console.log(`[${path}] page error: ${e.message}`));

  await page.goto(`${WEB}${path}`);
  return page;
}

/**
 * What a screen is actually showing, into the log.
 *
 * When this fails in CI nobody can open the page and look, and the artifact
 * with the screenshots is not always reachable either. The visible text of
 * each screen at the moment of truth is the cheapest thing that answers
 * "what did the player see", so it is printed every run rather than only on
 * failure.
 */
async function dump(page: Page, label: string) {
  const text = await page
    .locator('body')
    .innerText()
    .catch(() => '(не удалось прочитать)');
  console.log(`\n───── ${label} ─────\n${text.replace(/\n{2,}/g, '\n').slice(0, 900)}\n`);
}

/** What the server itself thinks is happening, to tell a bad screen from a bad match. */
async function serverView(): Promise<any> {
  const res = await fetch(`${API}/tournaments/${MATCH.tournamentId}/view`);
  return res.ok ? res.json() : { error: `${res.status}` };
}

async function callApi(path: string, token: string, body?: unknown) {
  const res = await fetch(`${API}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`POST ${path} → ${res.status}: ${text}`);
  return text ? JSON.parse(text) : null;
}

test.describe('a match in real browsers', () => {
  test.describe.configure({ mode: 'serial', timeout: 120_000 });

  let host: Page;
  /** The second pair of hands: rules on answers, moves nothing. */
  let judge: Page;
  let playerOne: Page;
  let playerTwo: Page;
  let spectator: Page;
  /** The stream overlay: what the room sees on the wall. */
  let overlay: Page;

  let browser: Browser;

  test.beforeAll(async ({ browser: b }) => {
    browser = b;
    // Started through the API: this is the setup, not the thing being tested,
    // and the start button has a confirm dialog of its own.
    await callApi(`/tournaments/${MATCH.tournamentId}/start`, MATCH.admin.token);

    host = await asUser(browser, MATCH.admin.token, `/admin/live/${MATCH.tournamentId}`);
    judge = await asUser(browser, MATCH.judge.token, `/admin/live/${MATCH.tournamentId}`);
    playerOne = await asUser(browser, MATCH.players[0].token, `/game/${MATCH.tournamentId}`);
    playerTwo = await asUser(browser, MATCH.players[1].token, `/game/${MATCH.tournamentId}`);
    spectator = await asUser(browser, null, `/watch/${MATCH.tournamentId}`);
    // No account and no QR code: the fourth screen of a tournament, and the
    // one nothing has ever tested. Two of its six socket subscriptions can
    // never fire — it is kept alive by polling — so if the question stops
    // reaching it, nothing else in the room would show it.
    overlay = await asUser(browser, null, `/live/${MATCH.tournamentId}?qr=0`);
  });

  test.afterAll(async () => {
    for (const page of [host, judge, playerOne, playerTwo, spectator, overlay]) {
      await page?.context().close().catch(() => {});
    }
  });

  test('the host can see the match and launch a question into it', async () => {
    await expect(host.getByText('Матч для браузерного теста')).toBeVisible({ timeout: 30_000 });

    await host.getByRole('button', { name: 'Запустить вопрос' }).click();

    // A moment for the question to travel, then what every screen holds and
    // what the server says, printed before anything is asserted.
    await host.waitForTimeout(2500);
    const view = await serverView();
    console.log(`\nсервер: фаза ${view.phase}, вопрос ${view.question?.questionId ?? 'нет'}, игроков ${view.players?.length ?? 0}`);
    await dump(host, 'ведущий');
    await dump(playerOne, 'игрок 1');
    await dump(spectator, 'зритель');
    await dump(overlay, 'накладка для стрима');

    // The question reaches both players' screens, and the spectator's.
    await expect(playerOne.getByText('Вопрос номер 1')).toBeVisible({ timeout: 15_000 });
    await expect(playerTwo.getByText('Вопрос номер 1')).toBeVisible({ timeout: 15_000 });
    await expect(spectator.getByText('Вопрос номер 1')).toBeVisible({ timeout: 15_000 });
    await expect(overlay.getByText('Вопрос номер 1')).toBeVisible({ timeout: 15_000 });

    // The audience's screen in the audience's language. Three labels on it
    // were English on an otherwise Russian page — "Spectator", "players",
    // "questions" — while the translations for them already existed in the
    // same file and went unused. Caught by reading this test's own dump of
    // the screen.
    const spectatorText = await spectator.locator('body').innerText();
    expect(spectatorText).not.toContain('Spectator');
    expect(spectatorText).not.toMatch(/\d+ players/);
    expect(spectatorText).not.toMatch(/\d+ questions/);
  });

  test('never tells a player their answer was taken when it was not', async () => {
    // The worst shape a failure can take here, and it was the normal one: the
    // screen marked the answer as sent before the request and swallowed any
    // failure into the console. A dropped connection, a sleeping phone, a
    // rate limit — the player read "✓ Твой ответ принят" and was then ruled
    // against for saying nothing.
    //
    // Driven with the request actually failing, because that is the only way
    // to know what the screen says when it does.
    const third = await asUser(browser, MATCH.players[2].token, `/game/${MATCH.tournamentId}`);
    try {
      await third.route('**/answers/submit', (route) => route.abort('failed'));
      await expect(third.getByPlaceholder('Ваш ответ')).toBeVisible({ timeout: 20_000 });
      await third.getByPlaceholder('Ваш ответ').fill(WRONG);
      await third.getByRole('button', { name: 'Ответить' }).click();

      // Scoped to the text rather than the role: Next keeps its own
      // always-empty live region on the page, and a bare role lookup finds
      // both.
      await expect(third.getByText('не отправлен', { exact: false })).toBeVisible({
        timeout: 15_000,
      });
      // And not the browser's English, which is what it said at first.
      expect(await third.content()).not.toContain('Failed to fetch');
      await dump(third, 'игрок, чей ответ не дошёл');

      // And the answer is still theirs to send: the box holds it and the
      // button works again.
      await expect(third.getByPlaceholder('Ваш ответ')).toHaveValue(WRONG);
      await expect(third.getByText('Твой ответ принят', { exact: false })).toHaveCount(0);

      // And sending it again works, which is the half of the promise that
      // matters: the question is not lost, only delayed.
      await third.unroute('**/answers/submit');
      await third.getByRole('button', { name: 'Ответить' }).click();
      await expect(third.getByText('Твой ответ принят', { exact: false })).toBeVisible({
        timeout: 15_000,
      });
    } finally {
      await third.context().close();
    }
  });

  test('no screen shows the answer while the question is open', async () => {
    // The property, on screen rather than over the wire: the answer is on the
    // host's screen because they read it out, and nowhere else.
    await expect(host.getByText(CORRECT, { exact: false })).toBeVisible();
    expect(await playerOne.content()).not.toContain(CORRECT);
    expect(await playerTwo.content()).not.toContain(CORRECT);
    expect(await spectator.content()).not.toContain(CORRECT);
    expect(await overlay.content()).not.toContain(CORRECT);
  });

  test('a player answers, and is told their answer was taken', async () => {
    await playerOne.getByPlaceholder('Ваш ответ').fill(CORRECT);
    await playerOne.getByRole('button', { name: 'Ответить' }).click();

    await expect(playerOne.getByText('Твой ответ принят', { exact: false })).toBeVisible({
      timeout: 15_000,
    });

    await playerTwo.getByPlaceholder('Ваш ответ').fill(WRONG);
    await playerTwo.getByRole('button', { name: 'Ответить' }).click();
    await expect(playerTwo.getByText('Твой ответ принят', { exact: false })).toBeVisible({
      timeout: 15_000,
    });
  });

  test('the host sees distinct answers, with the exact match already accepted', async () => {
    // One of the two typed the reference answer exactly, so it is accepted
    // without the host — and labelled, because a decision nobody made must
    // say so.
    await expect(host.getByText('принято автоматически')).toBeVisible({ timeout: 15_000 });
    await expect(host.getByText(WRONG)).toBeVisible();
  });

  test('a judge sees the same answers and is offered nothing that moves the match', async () => {
    // The split, from the only side that proves it: a real browser, a real
    // JUDGE account, the real screen. Until 30.11.2026 this page redirected
    // anybody who was not an ADMIN straight back to the dashboard, so the
    // first assertion here is simply that the judge is still on the page.
    // The address first: a judge who was turned away lands on /dashboard, and
    // that is a different failure from a judge who is on the right page and
    // sees nothing. Printed before the assertions so a red run says which.
    console.log(`\n[судья] адрес: ${judge.url()}`);
    await dump(judge, 'судья');

    await expect(judge.getByText('Матч для браузерного теста')).toBeVisible({ timeout: 30_000 });

    // The answers are the judge's whole job, and they are there.
    await expect(judge.getByText(WRONG)).toBeVisible({ timeout: 15_000 });
    await expect(judge.getByText('принято автоматически')).toBeVisible();

    // And none of the host's controls. By role and name, not by searching the
    // page text: the same words appear in the sentences that explain who does
    // what, and a text search would pass on those while the button was still
    // there.
    for (const name of [/Запустить вопрос/, /Завершить/, /\+10с/, /Запустить турнир/]) {
      await expect(judge.getByRole('button', { name })).toHaveCount(0);
    }
  });

  test('a player who reloads mid-question comes back into the match', async () => {
    // The path a player takes when their phone sleeps, their connection drops
    // or they arrive late — and the one that was broken until today: the page
    // loaded the tournament once, before the account was known, so it offered
    // "Участвовать" to somebody already playing and never showed the question.
    //
    // Done after the reveal on purpose: the question is still the live one, so
    // what comes back has to be the real state of it rather than a blank slate.
    await playerTwo.reload();

    await expect(playerTwo.getByText('Вопрос номер 1')).toBeVisible({ timeout: 20_000 });
    await dump(playerTwo, 'игрок 2 после перезагрузки');

    // Their own answer is theirs again, they are told it was taken, and they
    // are not invited to join a match they are already in.
    await expect(playerTwo.getByText('Твой ответ принят', { exact: false })).toBeVisible({
      timeout: 20_000,
    });
    await expect(playerTwo.getByText(WRONG, { exact: false })).toBeVisible();
    await expect(playerTwo.getByRole('button', { name: 'Участвовать' })).toHaveCount(0);
  });

  test('a player finally sees the reveal — the thing that never appeared', async () => {
    // The JUDGE rules on what is left, which settles everybody and releases
    // the synchronised reveal. Deliberately the judge and not the host: this
    // is the end-to-end proof that the second pair of hands is real — the
    // ruling travels from a JUDGE account through the API to every player's
    // screen, and if the split were cosmetic, nothing below would happen.
    await judge.getByRole('button', { name: '✗', exact: true }).first().click();

    // The panel, on the player's own screen. This is the assertion the bug of
    // 30 November would have failed: it was drawn from an event a player
    // cannot receive, so there was nothing here at all.
    await expect(playerOne.getByText('верный ответ', { exact: false })).toBeVisible({
      timeout: 20_000,
    });
    await expect(playerTwo.getByText('Не в этот раз', { exact: false })).toBeVisible({
      timeout: 20_000,
    });

    await dump(playerOne, 'игрок 1 после раскрытия');
    await dump(playerTwo, 'игрок 2 после раскрытия');

    // Asserted on the line that announces it rather than on the text
    // anywhere: the player who typed the right answer has it on screen twice
    // — once as their own answer, once as the reveal — and a bare search
    // cannot tell those apart. The line is what a person reads.
    await expect(playerOne.getByText('Правильный ответ', { exact: false })).toContainText(CORRECT);
    await expect(playerTwo.getByText('Правильный ответ', { exact: false })).toContainText(CORRECT);

    // The spectator's screen shows the reveal too — it always did, which is
    // what made "the spectators can see it and I can't" true.
    await expect(spectator.getByText(CORRECT, { exact: false }).first()).toBeVisible({
      timeout: 20_000,
    });
  });

  test('the host\'s screen agrees that the question is settled', async () => {
    // The other side of the same moment: the host is told there is nothing
    // left to decide, which is what the two screens must agree about.
    //
    // .first(): the sentence is now on the screen twice, and that is the fix
    // of 01.12.2026 showing. The judging panel appears the moment the
    // question closes early; before, it waited for the clock to run out, so
    // only the groups panel said it and a bare getByText matched one element
    // by luck rather than by design.
    await expect(host.getByText('Все ответы оценены').first()).toBeVisible({ timeout: 20_000 });
    await expect(host.getByText('Все ответы оценены')).toHaveCount(2);

    const hostText = await host.locator('body').innerText();
    expect(hostText).toContain('Первый');
    expect(hostText).toContain('Второй');
  });

  test('the host judges with the keyboard while the clock is still running', async () => {
    // Until 01.12.2026 the 1 and 2 keys waited for the judging phase — that
    // is, for the clock to run out — although the ✓ and ✗ buttons beside each
    // group had always worked from the first answer and the server never
    // checked the phase at all. The fastest way to judge was switched off in
    // exactly the window where it saves the most, and the host stood through
    // a pause after each of twenty-three questions.
    const t0 = Date.now();
    const step = (what: string) => console.log(`[клавиши] ${what}: +${Date.now() - t0} мс`);

    await host.getByRole('button', { name: 'Следующий вопрос', exact: false }).first().click();
    step('вопрос 2 запущен');

    // Reading is one second in this run; the answer box appearing is the
    // signal that it is over and the clock is running.
    await expect(playerOne.getByPlaceholder('Ваш ответ')).toBeVisible({ timeout: 20_000 });
    step('фаза ответов началась');

    // Two different answers, neither of them the reference one, so both need
    // a person and neither is taken automatically.
    await playerOne.getByPlaceholder('Ваш ответ').fill('АЛЬФА');
    await playerOne.getByRole('button', { name: 'Ответить' }).click();
    await playerTwo.getByPlaceholder('Ваш ответ').fill('БЕТА');
    await playerTwo.getByRole('button', { name: 'Ответить' }).click();

    await expect(host.getByText('АЛЬФА')).toBeVisible({ timeout: 20_000 });
    await expect(host.getByText('БЕТА')).toBeVisible();
    step('оба ответа видны ведущему');

    // The question is open, not being judged: this run gives the answering
    // phase 120 seconds, and the judging screen has not appeared.
    await expect(host.getByText('Судейство')).toHaveCount(0);

    // Focus on nothing in particular: the handler ignores keys typed into a
    // field, and the launch click left the focus on a button that is gone.
    await host.locator('h1').first().click();

    const waiting = host.getByRole('button', { name: '✓', exact: true });
    await expect(waiting).toHaveCount(2);

    await host.keyboard.press('1');
    // Waited for rather than pressed twice in a row: the key acts on the
    // first group still waiting, and pressing again before the screen has
    // caught up would land on the group just settled.
    await expect(waiting).toHaveCount(1, { timeout: 20_000 });
    step('первая группа решена клавишей 1');

    await host.keyboard.press('2');
    await expect(waiting).toHaveCount(0, { timeout: 20_000 });
    step('вторая группа решена клавишей 2');

    // Both settled from the keyboard, and the question is still open.
    await expect(host.getByText('Судейство')).toHaveCount(0);
    await dump(host, 'ведущий после клавиш');
    step('дамп снят');

    // And no player has been shown anything. The third player never answered
    // this question, so it cannot close early, and a ruling stays buffered
    // until it does — judging early does not leak the answer.
    // Локаторами, а не content(): у них ограниченный таймаут и сообщение,
    // которое называет, что именно нашлось.
    await expect(playerOne.getByText(MATCH.answers[1], { exact: false })).toHaveCount(0);
    await expect(playerTwo.getByText(MATCH.answers[1], { exact: false })).toHaveCount(0);
    step('ни один игрок ответа не видит');
  });

  test('the host closes the question instead of waiting for the clock', async () => {
    // Площадка оставлена предыдущим тестом ровно та, какая нужна, и другой
    // такой не собрать: вопрос 2 открыт, оба ответа судимы, третий игрок
    // молчит — и именно поэтому вопрос не может закрыться сам. На часах в
    // этом прогоне 120 секунд.
    //
    // Так же и на боевом, только там 30: четвёртая репетиция 04.12.2026
    // намерила 297 секунд такого ожидания из 777, то есть 38% матча.
    const t0 = Date.now();
    const step = (what: string) => console.log(`[закрытие] ${what}: +${Date.now() - t0} мс`);

    // Сначала убеждаемся, что ждать правда нечем: раскрытия нет.
    await expect(playerOne.getByText(MATCH.answers[1], { exact: false })).toHaveCount(0);
    step('раскрытия нет, вопрос держит молчащий');

    // Кнопку ищем по роли и имени, а не по тексту: те же слова встречаются в
    // поясняющих фразах, и проверка по тексту прошла бы и без кнопки.
    const close = host.getByRole('button', { name: 'Закрыть', exact: false }).first();
    await expect(close).toBeVisible({ timeout: 20_000 });

    // Число на кнопке — это и есть проверка счётчика о настоящий матч: не
    // ответил ровно один из трёх. Если бы «ещё не ответившими» считались
    // только PLAYING, а третий игрок был APPROVED, здесь стояло бы «Закрыть»
    // без числа — и ведущий отрезал бы человека, не зная об этом.
    await expect(close).toContainText('ещё 1');
    step('кнопка на месте и называет одного');

    await close.click();
    step('нажата');

    // То, за чем кнопка и нужна: раскрытие приходит вместо остатка окна.
    await expect(playerOne.getByText(MATCH.answers[1], { exact: false })).toBeVisible({
      timeout: 20_000,
    });
    await expect(playerTwo.getByText(MATCH.answers[1], { exact: false })).toBeVisible({
      timeout: 20_000,
    });
    step('раскрытие пришло всем');

    // И кнопки больше нет: вопрос уже не в фазе ответов. Проверяется по роли
    // и имени — отсутствие кнопки иначе не отличить от слова в тексте.
    await expect(host.getByRole('button', { name: 'Закрыть', exact: false })).toHaveCount(0);
    step('кнопка исчезла вместе с фазой');

    await dump(host, 'ведущий после закрытия вопроса');
  });

  test('the host finishes the tournament, and every screen is told', async () => {
    // The end of a tournament day. Nothing has tested it: the host's button
    // asks for confirmation, the players get an overlay instead of being left
    // frozen on the last question, and the room's screen says it is over.
    host.once('dialog', (dialog) => dialog.accept());
    await host.getByRole('button', { name: 'Завершить', exact: false }).first().click();

    await expect(playerOne.getByText('Турнир завершён', { exact: false })).toBeVisible({
      timeout: 20_000,
    });
    await expect(playerTwo.getByText('Турнир завершён', { exact: false })).toBeVisible({
      timeout: 20_000,
    });

    await dump(overlay, 'накладка после завершения');
    await dump(host, 'ведущий после завершения');
  });
});
