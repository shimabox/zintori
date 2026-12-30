// GameSession.abandonRun(): giving a run up while playing, back to Title with
// a full reset — its seed, difficulty, high score and debug overrides — and
// nothing at all on any other screen.
import { describe, it, expect } from 'vitest';
import { GameSession, SessionInput, SessionOptions } from './session';
import { hashField } from './scriptedRun';
import { EASY_INITIAL_LIVES, INITIAL_LIVES } from '../config';

const CONFIRM: SessionInput = { dx: 0, dy: 0, drawHeld: false, slow: false, confirm: true };
const IDLE: SessionInput = { dx: 0, dy: 0, drawHeld: false, slow: false, confirm: false };

/** From the middle of the top edge: an 8 x 8 box straight down, right and back up. */
function claimBox(session: GameSession): void {
  const steps = [...Array(8).fill({ dx: 0, dy: 1 }), ...Array(8).fill({ dx: 1, dy: 0 }), ...Array(8).fill({ dx: 0, dy: -1 })];
  for (const step of steps) session.update({ ...IDLE, ...step, drawHeld: true });
}

/** A run under way, with some points. */
function playing(options: SessionOptions = {}): GameSession {
  const session = new GameSession({ seed: 8, highScore: 3, ...options });
  session.update(CONFIRM);
  claimBox(session);
  expect(session.getStatus()).toBe('playing');
  expect(session.getScore()).toBeGreaterThan(3);
  return session;
}

const board = (session: GameSession) => ({
  field: hashField(session.getGame().getField()),
  wisps: session.getGame().getWisps().map((wisp) => wisp.getPosition()),
  marker: session.getGame().getMarker().getPosition(),
});

describe('GameSession.abandonRun', () => {
  it('goes back to Title with everything of the run reset, and the next run plays as any other', () => {
    const session = playing();
    expect(session.abandonRun()).toBe(true);
    expect(session.getStatus()).toBe('title');
    expect(session.getStage()).toBe(1);
    expect(session.getScore()).toBe(0);
    expect(session.getLives()).toBe(INITIAL_LIVES);
    expect(session.getMultiplier()).toBe(1);
    expect(session.getTotalTicks()).toBe(0);
    expect(session.getStageTicks()).toBe(0);
    expect(session.getGameOverReason()).toBeNull();
    // It waits on Title until confirmed.
    session.update(IDLE);
    expect(session.getStatus()).toBe('title');
    session.update(CONFIRM);
    expect(session.getStatus()).toBe('playing');
    session.update(IDLE);
    expect(session.getTotalTicks()).toBe(1);
  });

  it('keeps the seed, and with it the board, unless another one is queued', () => {
    const first = board(new GameSession({ seed: 8 }));
    const session = playing();
    session.abandonRun();
    expect(session.getSeed()).toBe(8);
    expect(board(session)).toEqual(first);

    session.update(CONFIRM);
    session.setNextSeed(9);
    session.abandonRun();
    expect(session.getSeed()).toBe(9);
    expect(board(session)).toEqual(board(new GameSession({ seed: 9 })));
    expect(board(session)).not.toEqual(first);
  });

  it('keeps the difficulty, unless another one is picked', () => {
    const session = playing({ difficulty: 'easy' });
    session.abandonRun();
    expect(session.getDifficulty()).toBe('easy');
    expect(session.getLives()).toBe(EASY_INITIAL_LIVES);

    session.update(CONFIRM);
    session.setNextDifficulty('normal');
    session.abandonRun();
    expect(session.getDifficulty()).toBe('normal');
    expect(session.getLives()).toBe(INITIAL_LIVES);
  });

  it('keeps the high score the run had passed, and an older one it had not', () => {
    const session = playing();
    const score = session.getScore();
    expect(session.getHighScore()).toBe(score);
    session.abandonRun();
    expect(session.getHighScore()).toBe(score);

    const below = playing({ highScore: 1_000_000 });
    below.abandonRun();
    expect(below.getHighScore()).toBe(1_000_000);
  });

  it('never takes an EASY run’s score into the high score', () => {
    const session = playing({ difficulty: 'easy' });
    session.abandonRun();
    expect(session.getHighScore()).toBe(3);
    session.setNextDifficulty('normal');
    session.rebuildTitleRun();
    expect(session.getHighScore()).toBe(3);
  });

  it('never takes in what a debug-tuned run scored, and an override left on taints the next run too', () => {
    const session = new GameSession({ seed: 8, highScore: 3 });
    session.update(CONFIRM);
    session.applyDebugOverrides({ wispSpeedMultiplier: 1 });
    claimBox(session);
    expect(session.getScore()).toBeGreaterThan(3);
    session.abandonRun();
    expect(session.getHighScore()).toBe(3);
    expect(session.isRunTainted()).toBe(true);
    expect(session.getDebugOverrides()).toEqual({ wispSpeedMultiplier: 1 });

    session.update(CONFIRM);
    session.resetDebugOverrides();
    session.abandonRun();
    expect(session.isRunTainted()).toBe(false);
    expect(session.getHighScore()).toBe(3);
  });

  it('does nothing on Title, STAGE CLEAR and GAME OVER', () => {
    const title = new GameSession({ seed: 8, highScore: 3 });
    title.setNextSeed(9);
    expect(title.abandonRun()).toBe(false);
    expect(title.getStatus()).toBe('title');
    // Not even the queued seed is taken.
    expect(title.getSeed()).toBe(8);

    const over = playing({ timeLimitTicks: 60 });
    while (over.getStatus() === 'playing') over.update(IDLE);
    expect(over.getStatus()).toBe('gameover');
    const score = over.getScore();
    expect(over.abandonRun()).toBe(false);
    expect(over.getStatus()).toBe('gameover');
    expect(over.getScore()).toBe(score);
    expect(over.getGameOverReason()).toBe('time');

    const cleared = new GameSession({ seed: 8 });
    cleared.update(CONFIRM);
    cleared.applyDebugOverrides({ requiredOccupancy: 0.001 });
    claimBox(cleared);
    expect(cleared.getStatus()).toBe('stageclear');
    expect(cleared.abandonRun()).toBe(false);
    expect(cleared.getStatus()).toBe('stageclear');
    expect(cleared.getScore()).toBeGreaterThan(0);
  });
});
