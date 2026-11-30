/**
 * Sets up a match for the browser test to play, and hands back the keys.
 *
 * Runs INSIDE the API's own build image, against the throwaway database, so
 * it uses the real Prisma client and the real schema — a seeder with its own
 * idea of the shapes would be a second definition of the data, and the first
 * thing to drift.
 *
 * It mints access tokens itself rather than logging anybody in. Two reasons:
 * signing in allows five attempts a minute per address and four browsers
 * would exhaust that before the match began, and the login form has its own
 * tests. The tokens are the same ones the API issues, signed with the same
 * secret the test run gives the API, and the app authenticates by reading
 * `accessToken` out of localStorage — which is exactly what the browser test
 * puts there.
 *
 * Writes its output as JSON to the path given as the first argument.
 *
 *   node seed.mjs /out/match.json
 */

import { PrismaClient } from '@prisma/client';
import jwt from 'jsonwebtoken';
import { writeFileSync } from 'node:fs';

const OUT = process.argv[2];
if (!OUT) {
  console.error('Usage: node seed.mjs <output.json>');
  process.exit(1);
}

const SECRET = process.env.JWT_ACCESS_SECRET;
if (!SECRET) {
  console.error('JWT_ACCESS_SECRET is not set — the tokens would not be accepted');
  process.exit(1);
}

/** The real pool size: a tournament refuses to start without 23 questions. */
const POOL = 23;
/** Recognisable on screen, and impossible to confuse with anything else. */
const answerFor = (n) => `ОТВЕТ-${n}`;

const prisma = new PrismaClient();

const token = (user) =>
  jwt.sign({ sub: user.id, email: user.email, role: user.role }, SECRET, { expiresIn: '2h' });

async function makeUser(nickname, role) {
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const user = await prisma.user.create({
    data: {
      email: `${nickname}-${stamp}@example.invalid`,
      // Never used: these accounts are only ever entered with a minted token.
      passwordHash: 'not-a-usable-hash',
      role,
      emailVerifiedAt: new Date(),
      profile: { create: { nickname, language: 'ru' } },
      playerStats: { create: {} },
    },
  });
  return { ...user, nickname, token: token(user) };
}

async function main() {
  const admin = await makeUser('ведущий', 'ADMIN');
  // The second pair of hands. The API has allowed this role to rule on
  // answers all along; until 30.11.2026 the screen where ruling happens
  // turned it away, so nobody could ever be one.
  const judge = await makeUser('судья', 'JUDGE');
  // Three: two play the question through, and the third is there for the
  // case where their answer does not reach the server at all.
  const players = [
    await makeUser('Первый', 'USER'),
    await makeUser('Второй', 'USER'),
    await makeUser('Третий', 'USER'),
  ];

  const tournament = await prisma.tournament.create({
    data: {
      title: 'Матч для браузерного теста',
      type: 'WEEKLY',
      status: 'SCHEDULED',
      createdBy: admin.id,
      startAt: new Date(),
    },
  });

  const questionIds = [];
  for (let i = 0; i < POOL; i++) {
    const question = await prisma.question.create({
      data: {
        category: 'LOGIC',
        status: 'ACTIVE',
        createdBy: admin.id,
        localizations: {
          create: {
            language: 'ru',
            questionText: `Вопрос номер ${i + 1}`,
            correctAnswerLocalized: answerFor(i + 1),
          },
        },
      },
    });
    await prisma.tournamentQuestion.create({
      data: { tournamentId: tournament.id, questionId: question.id, orderIndex: i, isUsed: false },
    });
    questionIds.push(question.id);
  }

  // APPROVED rather than PLAYING: starting the tournament promotes them, and
  // seeding the state the start produces would skip the thing being tested.
  for (const player of players) {
    await prisma.tournamentParticipant.create({
      data: { userId: player.id, tournamentId: tournament.id, matchStatus: 'APPROVED' },
    });
  }

  const out = {
    tournamentId: tournament.id,
    admin: { id: admin.id, nickname: admin.nickname, token: admin.token },
    judge: { id: judge.id, nickname: judge.nickname, token: judge.token },
    players: players.map((p) => ({ id: p.id, nickname: p.nickname, token: p.token })),
    questionIds,
    answers: questionIds.map((_, i) => answerFor(i + 1)),
  };

  writeFileSync(OUT, JSON.stringify(out, null, 2));
  console.log(
    `Матч засеян: ${tournament.id}, игроков ${players.length}, вопросов ${POOL}, ведущий и судья заведены`,
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
