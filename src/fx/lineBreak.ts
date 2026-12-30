// How a lost line goes, in single play and in a match against the CPU: a ring
// spreads where it was touched, the line stands for a moment, then comes loose
// from there cell after cell, and the pieces fall and fade. Only the timing is
// here; render/lineBreak.ts draws it. Ages count ticks.

/** No line is shown breaking for longer than this. What is left of a very long one goes with its last tick. */
export const BREAK_LIFE = 80;
/** Ticks the line stands before the first piece comes loose. */
const WAIT_TICKS = 8;
/** A piece has faded away this long after it came loose; the ring, this long after the line was lost. */
const PIECE_LIFE = 34;
const RING_LIFE = 26;

/**
 * Ticks from one cell's piece coming loose to the next one's. A cell of a
 * match's board is 5/3 of a single-play one, so the break runs along the line
 * as fast on the screen in both.
 */
export const VERSUS_TICKS_PER_CELL = 0.6;
export const SOLO_TICKS_PER_CELL = 0.36;

/** A lost line, `age` ticks after it was lost. */
export interface BreakTime {
  age: number;
  /** Index in the line of the cell the break spreads from. */
  origin: number;
}

/** Ticks since the piece at `index` came loose; below 0 while it is still in place. */
export function breakPieceAge(broken: BreakTime, index: number, ticksPerCell: number): number {
  return broken.age - WAIT_TICKS - Math.abs(index - broken.origin) * ticksPerCell;
}

export function breakPieceOpacity(pieceAge: number): number {
  return pieceAge < 0 ? 1 : Math.max(0, 1 - pieceAge / PIECE_LIFE);
}

/** The ring where the line was touched. */
export function breakRingOpacity(age: number): number {
  return Math.max(0, 1 - age / RING_LIFE);
}

/** Nothing of a line of `cells` cells is to be seen from this age on. With no line there is only the ring. */
export function breakDuration(cells: number, origin: number, ticksPerCell: number): number {
  if (cells === 0) return RING_LIFE;
  const farthest = Math.max(origin, cells - 1 - origin);
  return Math.min(BREAK_LIFE, WAIT_TICKS + PIECE_LIFE + farthest * ticksPerCell);
}
