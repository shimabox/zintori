// The fixed numbers and board geometry of a versus match: two players fight
// over one board, and the first to hold half of it wins. Pure values and
// functions, no DOM (checked by tsconfig.functions.json, like src/core).

/** Board size in cells, border included. */
export const BOARD_WIDTH = 96;
export const BOARD_HEIGHT = 72;
export const BOARD_CELLS = BOARD_WIDTH * BOARD_HEIGHT;

/** What a cell holds. Territory is stored as its owner's PlayerId (1 or 2). */
export const EMPTY = 0;
export const BORDER = 3;

/** Player 1 starts on the left edge (the human), player 2 on the right (the CPU). */
export type PlayerId = 1 | 2;
export const PLAYER_IDS: readonly PlayerId[] = [1, 2];
export function opponentOf(id: PlayerId): PlayerId {
  return id === 1 ? 2 : 1;
}

/** Cells that can be claimed: everything inside the border. */
export const CLAIMABLE_CELLS = (BOARD_WIDTH - 2) * (BOARD_HEIGHT - 2);

/** 60 seconds at 60 ticks per second. */
export const MATCH_TICKS = 3600;

/** Share of the claimable cells that wins the match at once. */
export const GOAL_SHARE = 0.5;

/** Cells per tick, walking and at the start of a line. */
export const MOVE_SPEED = 0.6;
/** A line of this many cells would bring the speed to 0 if it had no floor. */
export const LINE_SLOWDOWN_CELLS = 60;
/** A long line never slows below this share of MOVE_SPEED. */
export const LINE_MIN_SPEED_SHARE = 0.7;

/** Most a single claim may take, as a share of the claimable cells. */
export const MAX_CLAIM_SHARE = 0.25;
/** The opponent loses this many cells per claimed cell. */
export const EROSION_SHARE = 0.5;

/** Ticks a player cannot move after losing a line or their footing. */
export const STUN_TICKS = 60;

/** Speed of the purple enemy in cells per tick (levels.ts has the one per level). */
export const WISP_SPEED = 0.6;

/** 0 = right, 1 = down, 2 = left, 3 = up, -1 = stay. */
export type Direction = 0 | 1 | 2 | 3;
export type Move = Direction | -1;
export const DIRECTIONS: readonly Direction[] = [0, 1, 2, 3];
export const STEP_X: readonly number[] = [1, 0, -1, 0];
export const STEP_Y: readonly number[] = [0, 1, 0, -1];

export function cellAt(x: number, y: number): number {
  return y * BOARD_WIDTH + x;
}
export function cellX(cell: number): number {
  return cell % BOARD_WIDTH;
}
export function cellY(cell: number): number {
  return (cell / BOARD_WIDTH) | 0;
}
export function isOnBoard(x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < BOARD_WIDTH && y < BOARD_HEIGHT;
}
