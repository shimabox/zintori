// The three strengths of the CPU player.
import { WISP_SPEED } from './rules';

export type LevelId = 'easy' | 'normal' | 'hard';
export const LEVEL_IDS: readonly LevelId[] = ['easy', 'normal', 'hard'];

export interface BotLevel {
  /** Lines it imagines per tick while choosing the next one. */
  samples: number;
  /** Longest leg of an imagined line. */
  max: number;
  /** Ticks it looks around before it goes for the best line found. */
  rest: number;
  /** Chance of going after a line it notices. */
  cut: number;
  /** Distance at which it notices a line (long lines are noticed from farther away). */
  sight: number;
}

export const LEVELS: Readonly<Record<LevelId, BotLevel>> = {
  easy: { samples: 1, max: 22, rest: 50, cut: 0.15, sight: 10 },
  normal: { samples: 2, max: 34, rest: 26, cut: 0.5, sight: 16 },
  hard: { samples: 4, max: 52, rest: 8, cut: 0.9, sight: 24 },
};

/** Speed of the purple enemy in cells per tick. */
export const LEVEL_WISP_SPEED: Readonly<Record<LevelId, number>> = {
  easy: 0.42,
  normal: WISP_SPEED,
  hard: WISP_SPEED,
};

/** The CPU draws from a stream of its own, so its choices never shift the match's random numbers. */
export function botSeed(matchSeed: number): number {
  return matchSeed ^ 0x5bd1e995;
}
