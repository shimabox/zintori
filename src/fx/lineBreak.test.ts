import { describe, expect, it } from 'vitest';
import {
  BREAK_LIFE,
  SOLO_TICKS_PER_CELL,
  VERSUS_TICKS_PER_CELL,
  breakDuration,
  breakPieceAge,
  breakPieceOpacity,
  breakRingOpacity,
} from './lineBreak';

describe('a breaking line', () => {
  it('stands for 8 ticks, then comes loose from where it was touched, a cell after the other', () => {
    expect(breakPieceAge({ age: 8, origin: 2 }, 2, VERSUS_TICKS_PER_CELL)).toBe(0);
    for (const index of [0, 4]) {
      expect(breakPieceAge({ age: 8, origin: 2 }, index, VERSUS_TICKS_PER_CELL)).toBeCloseTo(-1.2);
      expect(breakPieceAge({ age: 8, origin: 2 }, index, SOLO_TICKS_PER_CELL)).toBeCloseTo(-0.72);
    }
  });

  it('breaks as fast across the field in single play as in a match', () => {
    // A cell is 1/160 of the field's width in single play, 1/96 in a match.
    expect(160 * SOLO_TICKS_PER_CELL).toBeCloseTo(96 * VERSUS_TICKS_PER_CELL);
  });

  it('has pieces that fade out over 34 ticks', () => {
    expect(breakPieceOpacity(-1.2)).toBe(1);
    expect(breakPieceOpacity(17)).toBe(0.5);
    expect(breakPieceOpacity(34)).toBe(0);
    expect(breakPieceOpacity(60)).toBe(0);
  });

  it('has a ring that is gone after 26, before the pieces are', () => {
    expect(breakRingOpacity(0)).toBe(1);
    expect(breakRingOpacity(25)).toBeGreaterThan(0);
    expect(breakRingOpacity(26)).toBe(0);
  });
});

describe('breakDuration', () => {
  it('is the time of the ring with no line, and 80 ticks at most', () => {
    expect(breakDuration(0, 0, SOLO_TICKS_PER_CELL)).toBe(26);
    expect(breakDuration(1, 0, SOLO_TICKS_PER_CELL)).toBe(42);
    expect(breakDuration(101, 100, SOLO_TICKS_PER_CELL)).toBeCloseTo(78);
    expect(breakDuration(101, 50, SOLO_TICKS_PER_CELL)).toBeCloseTo(60);
    expect(breakDuration(2000, 0, SOLO_TICKS_PER_CELL)).toBe(BREAK_LIFE);
    expect(BREAK_LIFE).toBe(80);
  });

  it('ends on the first tick with nothing left to see', () => {
    for (const ticksPerCell of [SOLO_TICKS_PER_CELL, VERSUS_TICKS_PER_CELL]) {
      for (let cells = 1; cells <= 60; cells++) {
        for (const origin of [0, Math.floor(cells / 3), cells - 1]) {
          const opacityAt = (age: number): number =>
            Math.max(
              breakRingOpacity(age),
              ...Array.from({ length: cells }, (_, n) => breakPieceOpacity(breakPieceAge({ age, origin }, n, ticksPerCell)))
            );
          const end = Math.ceil(breakDuration(cells, origin, ticksPerCell));
          expect(opacityAt(end - 1)).toBeGreaterThan(0);
          expect(opacityAt(end)).toBeCloseTo(0, 10);
        }
      }
    }
  });
});
