// What the versus board shows between the match's whole-cell steps: the
// markers sliding from cell to cell, and the purple enemy's tail along the
// positions its head passed through. Only for drawing; the match never reads it.
import { CANVAS_WIDTH, RENDER_SCALE } from '../../config';
import type { Match, PlayerState, WispState } from '../core/match';
import { BOARD_WIDTH, PLAYER_IDS, PlayerId, cellX } from '../core/rules';

/** Slightly faster than the match, so a marker never falls behind. */
const CATCH_UP = 1.04;
/** Farther than this (cells), the marker was put there rather than walked. */
const JUMP_CELLS = 2.5;

export interface Position {
  x: number;
  y: number;
}

/** The two markers' shown positions, in cells. Call update() once per tick, before the match steps. */
export class Glide {
  private readonly shown: Record<PlayerId, Position>;

  constructor(match: Match) {
    const at = (id: PlayerId): Position => ({ x: match.player(id).x, y: match.player(id).y });
    this.shown = { 1: at(1), 2: at(2) };
  }

  position(id: PlayerId): Readonly<Position> {
    return this.shown[id];
  }

  update(match: Match): void {
    for (const id of PLAYER_IDS) {
      const player = match.player(id);
      moveToward(this.shown[id], player, CATCH_UP * match.speedOf(player));
    }
  }
}

function moveToward(shown: Position, player: PlayerState, step: number): void {
  if (Math.abs(player.x - shown.x) + Math.abs(player.y - shown.y) > JUMP_CELLS) {
    shown.x = player.x;
    shown.y = player.y;
    return;
  }
  // Around a corner, the leg before it first, so the marker stays on its line.
  const line = player.line;
  const previous = line.length > 1 ? line[line.length - 2] : -1;
  const lastStepWasSideways = previous >= 0 && cellX(previous) !== player.x;
  let left = step;
  for (const axis of lastStepWasSideways ? (['y', 'x'] as const) : (['x', 'y'] as const)) {
    const distance = player[axis] - shown[axis];
    const moved = Math.min(Math.abs(distance), left);
    shown[axis] += Math.sign(distance) * moved;
    left -= moved;
  }
}

/** Positions the tail runs through. */
const TAIL_POINTS = 16;
/** Single-player cells to a versus cell: the ribbon is drawn on the single-player grid's cells (wispPaint.ts). */
const RIBBON_CELLS = CANVAS_WIDTH / BOARD_WIDTH / RENDER_SCALE;

function toRibbon(x: number, y: number): Position {
  // The match's position is a point; the painter puts whole numbers at cell centers.
  return { x: x * RIBBON_CELLS - 0.5, y: y * RIBBON_CELLS - 0.5 };
}

/** The purple enemy's recent positions, head first, in the units wispPaint.ts takes. */
export class WispTail {
  readonly path: Position[];

  /** Starts with a short tail, so the enemy is recognizable before it moves. */
  constructor(wisp: Readonly<WispState>) {
    this.path = [toRibbon(wisp.x, wisp.y), toRibbon(wisp.x + 3, wisp.y + 2), toRibbon(wisp.x + 6, wisp.y + 3)];
  }

  update(wisp: Readonly<WispState>): void {
    this.path.unshift(toRibbon(wisp.x, wisp.y));
    if (this.path.length > TAIL_POINTS) this.path.length = TAIL_POINTS;
  }
}
