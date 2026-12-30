import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../core/rng';
import { Bot } from './bot';
import type { MatchEvent } from './events';
import { BotLevel, LEVELS, LEVEL_WISP_SPEED } from './levels';
import { Match } from './match';
import { Move, cellAt } from './rules';

const LEFT = 2;
const RIGHT = 0;

/** A match whose purple enemy stands still at (48, 36). */
function quietMatch(): Match {
  return new Match(() => 0.5, { wispSpeed: 0 });
}

/** Runs the CPU as player 2 for some ticks; player 1 makes the same move throughout. */
function run(match: Match, bot: Bot, ticks: number, rivalMove: Move = -1): MatchEvent[] {
  for (let i = 0; i < ticks; i++) match.step(rivalMove, bot.decide(match));
  return match.drainEvents();
}

describe('CPU levels', () => {
  it('have the agreed numbers', () => {
    expect(LEVELS).toEqual({
      easy: { samples: 1, max: 22, rest: 50, cut: 0.15, sight: 10 },
      normal: { samples: 2, max: 34, rest: 26, cut: 0.5, sight: 16 },
      hard: { samples: 4, max: 52, rest: 8, cut: 0.9, sight: 24 },
    });
    expect(LEVEL_WISP_SPEED).toEqual({ easy: 0.42, normal: 0.6, hard: 0.6 });
  });
});

describe('CPU player', () => {
  it('looks around before its first line, then claims', () => {
    const match = quietMatch();
    const bot = new Bot(2, LEVELS.normal, mulberry32(3));
    for (let i = 0; i < 39; i++) expect(bot.decide(match)).toBe(-1);
    const events = run(match, bot, 900);
    expect(events.some((e) => e.type === 'claim' && e.who === 2)).toBe(true);
    expect(match.player(2).area).toBeGreaterThan(0);
  });

  it('stays put while stunned', () => {
    const match = quietMatch();
    const bot = new Bot(2, LEVELS.hard, mulberry32(3));
    run(match, bot, 60);
    match.player(2).stun = 5;
    expect(bot.decide(match)).toBe(-1);
  });

  it('draws off an island of territory', () => {
    const match = quietMatch();
    for (let y = 18; y <= 22; y++) for (let x = 60; x <= 66; x++) match.cells[cellAt(x, y)] = 2;
    Object.assign(match.player(2), { x: 63, y: 20, area: 35 });
    const events = run(match, new Bot(2, LEVELS.normal, mulberry32(3)), 900);
    expect(events.some((e) => e.type === 'claim' && e.who === 2)).toBe(true);
  });

  describe("and the opponent's line", () => {
    const eager: BotLevel = { ...LEVELS.normal, cut: 1, sight: 200, samples: 0 };

    /** Player 1 draws from the right edge, ten rows above the CPU. */
    function withRivalLine(guarded = false): Match {
      const match = quietMatch();
      Object.assign(match.player(1), { x: 95, y: 26, guarded });
      while (match.player(1).line.length < 12) match.step(LEFT, -1);
      return match;
    }

    it('goes to cut it', () => {
      const match = withRivalLine();
      const events = run(match, new Bot(2, eager, mulberry32(1)), 60);
      expect(events[0]).toMatchObject({ type: 'lose', who: 1, why: 'cut' });
      expect(match.player(1)).toMatchObject({ x: 95, y: 26, guarded: true });
    });

    it('leaves it alone when the level never cuts', () => {
      const match = withRivalLine();
      expect(run(match, new Bot(2, { ...eager, cut: 0 }, mulberry32(1)), 120)).toEqual([]);
      expect(match.player(1).line).toHaveLength(12);
    });

    it('leaves a guarded one alone', () => {
      const match = withRivalLine(true);
      expect(run(match, new Bot(2, eager, mulberry32(1)), 120)).toEqual([]);
      expect(match.player(2)).toMatchObject({ x: 95, y: 36 });
    });
  });

  it('leaves the line it planned and heads home when the purple enemy comes close', () => {
    /** The cells of the CPU's first line, up to the one that closes it. It chooses the line itself. */
    function firstLine(enemyComes: boolean): number[] {
      const match = quietMatch();
      Object.assign(match.wisp, { x: 10.5, y: 10.5 });
      const bot = new Bot(2, LEVELS.normal, mulberry32(4));
      const me = match.player(2);
      const way: number[] = [];
      for (let i = 0; i < 400; i++) {
        // Close to the line, but neither on it nor on the way it planned.
        if (enemyComes && me.line.length === 12) Object.assign(match.wisp, { x: 80.5, y: 45.5 });
        match.step(-1, bot.decide(match));
        const cell = cellAt(me.x, me.y);
        const events = match.drainEvents();
        if ((me.line.length > 0 || events.length > 0) && way[way.length - 1] !== cell) way.push(cell);
        if (events.length > 0) {
          expect(events).toMatchObject([{ type: 'claim', who: 2 }]);
          return way;
        }
      }
      throw new Error('the CPU did not finish a line');
    }

    // Left along row 49, then down to the bottom edge.
    const planned = firstLine(false);
    expect(planned.slice(0, 35)).toEqual(Array.from({ length: 35 }, (_, i) => cellAt(94 - i, 49)));
    expect(planned[planned.length - 1]).toBe(cellAt(60, 71));

    const way = firstLine(true);
    const turn = way.findIndex((cell, i) => cell !== planned[i]);
    // It looks out for the enemy every 10 ticks, which is 5 cells at the most here.
    expect(turn).toBeGreaterThanOrEqual(12);
    expect(turn).toBeLessThanOrEqual(17);
    // Back beside its own line, the shortest way to the edge it came from.
    expect(way.slice(turn)).toEqual(Array.from({ length: turn + 1 }, (_, i) => cellAt(95 - turn + i, 50)));
  });

  it('makes the same moves for the same seed', () => {
    const moves = (seed: number): Move[] => {
      const match = new Match(mulberry32(seed));
      const bot = new Bot(2, LEVELS.hard, mulberry32(seed + 1));
      return Array.from({ length: 600 }, () => {
        const move = bot.decide(match);
        match.step(RIGHT, move);
        return move;
      });
    };
    expect(moves(8)).toEqual(moves(8));
    expect(moves(8)).not.toEqual(moves(9));
  });
});
