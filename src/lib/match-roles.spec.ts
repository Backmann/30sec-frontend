import { describe, it, expect } from 'vitest';
import {
  mayOpenLiveScreen,
  mayControlMatch,
  mayJudge,
  isJudgeOnly,
  backFromLiveScreen,
} from './match-roles';

describe('who may do what on the live-match screen', () => {
  it('lets the host do everything', () => {
    for (const role of ['ADMIN', 'SUPERADMIN']) {
      expect(mayOpenLiveScreen(role)).toBe(true);
      expect(mayControlMatch(role)).toBe(true);
      expect(mayJudge(role)).toBe(true);
    }
  });

  it('lets a judge in to judge, and no further', () => {
    // The whole point of the split: the screen opens, the answers are there,
    // and the buttons that move the match are not.
    expect(mayOpenLiveScreen('JUDGE')).toBe(true);
    expect(mayJudge('JUDGE')).toBe(true);
    expect(mayControlMatch('JUDGE')).toBe(false);
  });

  it('keeps a player out of all three', () => {
    expect(mayOpenLiveScreen('USER')).toBe(false);
    expect(mayJudge('USER')).toBe(false);
    expect(mayControlMatch('USER')).toBe(false);
  });

  it('treats anything it does not recognise as nobody', () => {
    // Including the shapes a missing session actually takes.
    for (const nothing of [undefined, null, '', ' ', 'judge', 'Admin', 'ADMIN ', 'GUEST']) {
      expect(mayOpenLiveScreen(nothing as any)).toBe(false);
      expect(mayControlMatch(nothing as any)).toBe(false);
      expect(mayJudge(nothing as any)).toBe(false);
    }
  });

  it('knows who needs the judge door offered to them', () => {
    // A host reaches the match through the admin area and does not need a
    // second entrance; a judge has no other.
    expect(isJudgeOnly('JUDGE')).toBe(true);
    expect(isJudgeOnly('ADMIN')).toBe(false);
    expect(isJudgeOnly('SUPERADMIN')).toBe(false);
    expect(isJudgeOnly('USER')).toBe(false);
    expect(isJudgeOnly(undefined)).toBe(false);
  });

  it('sends each role back to a page it can actually open', () => {
    expect(backFromLiveScreen('ADMIN')).toBe('/admin');
    expect(backFromLiveScreen('SUPERADMIN')).toBe('/admin');
    // A judge sent to /admin would be bounced straight out again.
    expect(backFromLiveScreen('JUDGE')).toBe('/dashboard');
    expect(backFromLiveScreen(undefined)).toBe('/dashboard');
  });
});
