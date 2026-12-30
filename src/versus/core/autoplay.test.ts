// Whole matches without a person. docs/measurements/measure-versus-autoplay.ts
// runs the same checks over many more seeds.
import { describe, expect, it } from 'vitest';
import { botDriver, idleDriver, playMatch, verticalLinesDriver } from './autoplayFixture';
import { LEVEL_IDS } from './levels';
import { MATCH_TICKS } from './rules';

/** The longest a CPU player may stay on one cell while it can move. */
const STALL_LIMIT_TICKS = 300;

describe('versus matches played to the end', () => {
  describe.each(LEVEL_IDS)('CPU %s', (level) => {
    it.each([1, 2, 3, 4])('against another CPU player, seed %i', (seed) => {
      const rivalLevel = LEVEL_IDS[seed % LEVEL_IDS.length];
      const played = playMatch({ seed, level, rival: botDriver(rivalLevel, seed ^ 77) });
      expect(played.ticks).toBeLessThanOrEqual(MATCH_TICKS);
      expect(Math.max(...played.longestStalls)).toBeLessThan(STALL_LIMIT_TICKS);
    });

    it.each([1, 2, 3])('against a rival that never moves, seed %i', (seed) => {
      const played = playMatch({ seed, level, rival: idleDriver });
      expect(played.ticks).toBeLessThanOrEqual(MATCH_TICKS);
      expect(played.longestStalls[1]).toBeLessThan(STALL_LIMIT_TICKS);
      expect(played.result).toBe('lose');
    });
  });
});

describe('a rival that only draws vertical lines', () => {
  // The spacings that win most often in the longer measurement, two for each
  // level: 12 and 20 against NORMAL, 12 and 16 against HARD.
  const SEEDS = Array.from({ length: 24 }, (_, i) => i + 1);
  const LOSSES = 2;
  describe.each(['normal', 'hard'] as const)('against CPU %s', (level) => {
    it.each([12, 16, 20])(`loses at least ${LOSSES} of ${SEEDS.length} matches, %i columns apart`, (spacing) => {
      let losses = 0;
      // The seeds after the last loss needed are left out: they change nothing.
      for (const seed of SEEDS) {
        if (playMatch({ seed, level, rival: verticalLinesDriver(spacing) }).result === 'lose') losses++;
        if (losses === LOSSES) break;
      }
      expect(losses).toBe(LOSSES);
    }, 30_000);
  });

  it('claims with its lines, so the matches above are real ones', () => {
    // Against the weakest CPU player, which rarely goes after a line.
    const best = Math.max(
      ...[1, 2, 3, 4].map((seed) => playMatch({ seed, level: 'easy', rival: verticalLinesDriver(24) }).percents[0])
    );
    expect(best).toBeGreaterThanOrEqual(25);
  });
});

describe('the time the CPU player takes to decide', () => {
  it('is a small part of a tick', () => {
    const { decideMs } = playMatch({ seed: 5, level: 'hard', rival: botDriver('hard', 5 ^ 77), now: () => performance.now() });
    const sorted = decideMs.slice().sort((a, b) => a - b);
    // Usually about 1 ms or less; the limit is half a 60 fps frame, so that a slow, busy machine passes too.
    expect(sorted[Math.floor(sorted.length * 0.99)]).toBeLessThan(8);
  });
});
