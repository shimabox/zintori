// The CPU player. Every tick it looks at the match and answers with a move,
// playing by the same rules as a human: it only ever returns a direction.
//
// Between lines it imagines random three-legged lines from the places it can
// walk to and keeps the one with the best gain for its time and danger, then
// walks there and draws it. While drawing it heads home early when the purple
// enemy comes close. When the opponent's line comes into sight it may drop
// everything and go to touch it.
//
// The order of the random draws and of the searches decides its choices;
// parity.test.ts pins them.
import type { Rng } from '../../core/enemy';
import type { BotLevel } from './levels';
import type { Match, PlayerState } from './match';
import {
  BOARD_CELLS,
  CLAIMABLE_CELLS,
  DIRECTIONS,
  Direction,
  MAX_CLAIM_SHARE,
  MOVE_SPEED,
  Move,
  PlayerId,
  STEP_X,
  STEP_Y,
  cellAt,
  cellX,
  cellY,
  isOnBoard,
  opponentOf,
} from './rules';

/** Ticks before the first line. */
const FIRST_WAIT_TICKS = 40;
/** Ticks without a usable line, past the wait, before it draws its way out to other ground. */
const GIVE_UP_WAIT = -40;
/** Longest a line is chased. */
const CHASE_TICKS = 90;
/** Length at which an opponent's line is first noticed, and the growth that makes it think again. */
const NOTICE_LINE_CELLS = 4;
const NOTICE_AGAIN_CELLS = 14;
/** How much farther a line is noticed per cell of its length. */
const SIGHT_PER_LINE_CELL = 0.5;
/** A line farther away than this counts as this far. */
const FARTHEST_CELLS = 99;
/** Within this many cells of the line, the purple enemy sends it home. */
const WISP_ALARM_CELLS = 7;
/** It mostly picks starting points within this many columns and rows. */
const NEARBY_CELLS = 27;
const NEARBY_CHANCE = 0.8;
/** The last leg of an imagined line runs until it meets something. */
const LAST_LEG_CELLS = 99;
const SHORTEST_LEG_CELLS = 3;
/** An imagined line longer than this many longest legs is dropped. */
const LINE_LIMIT_LEGS = 2.2;
/** Room it wants between a line and the purple enemy, per cell of line. */
const WISP_ROOM_PER_LINE_CELL = 0.7;

interface StartPoint {
  cell: number;
  direction: Direction;
}

interface Plan {
  score: number;
  start: number;
  line: number[];
}

export class Bot {
  private readonly id: PlayerId;
  private readonly level: BotLevel;
  private readonly rng: Rng;
  /** Cells to go through, next first. */
  private path: number[] | null = null;
  private wait = FIRST_WAIT_TICKS;
  private best: Plan | null = null;
  /** Ticks left of the current chase; 0 when not chasing. */
  private chase = 0;
  /** Length of the opponent's line when it last thought about chasing; 0 if it has not. */
  private noticedLength = 0;
  private starts: StartPoint[] | null = null;

  constructor(id: PlayerId, level: BotLevel, rng: Rng) {
    this.id = id;
    this.level = level;
    this.rng = rng;
  }

  /** The move for the coming tick. Call it once per tick, before Match.step(). */
  decide(match: Match): Move {
    const me = match.player(this.id);
    const foe = match.player(opponentOf(this.id));
    if (me.stun > 0) {
      this.path = null;
      this.best = null;
      this.wait = this.level.rest;
      return -1;
    }

    this.watchLine(me, foe);
    if (this.chase > 0) {
      this.followLine(match, me, foe);
    } else if (me.line.length > 0) {
      const alarmed = match.tick % 10 === 0 && wispDistance(match, me.line) < WISP_ALARM_CELLS;
      if (!this.path || this.path.length === 0 || alarmed) this.path = this.findWayHome(match, me);
    } else if (!this.path || this.path.length === 0) {
      if (!this.chooseLine(match, me)) return -1;
    }
    return this.nextMove(match, me);
  }

  /** Decides whether to chase, once when the opponent's line appears and again as it grows. */
  private watchLine(me: PlayerState, foe: PlayerState): void {
    if (foe.line.length === 0) {
      this.noticedLength = 0;
      if (this.chase) {
        this.chase = 0;
        this.path = null;
      }
      return;
    }
    const threshold = this.noticedLength ? this.noticedLength + NOTICE_AGAIN_CELLS : NOTICE_LINE_CELLS;
    if (this.chase || foe.line.length <= threshold) return;
    const distance = Math.min(FARTHEST_CELLS, stepsToLine(foe.line, me.x, me.y));
    if (distance < this.level.sight + foe.line.length * SIGHT_PER_LINE_CELL) {
      this.noticedLength = foe.line.length;
      this.chase = this.rng() < this.level.cut ? CHASE_TICKS : 0;
    }
  }

  private followLine(match: Match, me: PlayerState, foe: PlayerState): void {
    const cuttable = match.isCuttable(foe);
    this.chase = cuttable ? this.chase - 1 : 0;
    if (match.tick % 6 !== 0 && this.path) return;
    this.path = cuttable
      ? findPath(
          me,
          (cell) => match.hasLine(foe.id, cell),
          (cell) => !match.hasLine(me.id, cell)
        )
      : null;
  }

  /** Looks for the next line. Returns false while it is still thinking. */
  private chooseLine(match: Match, me: PlayerState): boolean {
    if (!this.starts || match.tick % 15 === 0) this.starts = explore(match, me).starts;
    const nearby = this.starts.filter(
      ({ cell }) => Math.abs(cellX(cell) - me.x) < NEARBY_CELLS && Math.abs(cellY(cell) - me.y) < NEARBY_CELLS
    );
    for (let i = 0; i < this.level.samples; i++) this.imagineLine(match, me, this.starts, nearby);
    if (--this.wait > 0) return false;

    const plan = this.best;
    if (!plan) {
      // Nothing usable: draw across to ground that cannot be reached on foot.
      if (this.wait < GIVE_UP_WAIT) {
        const { ground } = explore(match, me);
        this.path = findPath(
          me,
          (cell) => match.isWalkable(cell) && !ground[cell],
          (cell) => this.isOpen(match, me, cell)
        );
        this.wait = this.level.rest;
      }
      return false;
    }
    this.best = null;
    this.wait = this.level.rest;
    const walk =
      plan.start === cellAt(me.x, me.y)
        ? []
        : findPath(
            me,
            (cell) => cell === plan.start,
            (cell) => match.isWalkable(cell)
          );
    this.path = walk ? walk.concat(plan.line) : null;
    return true;
  }

  /** Imagines one random line and keeps it if it beats the best so far. */
  private imagineLine(
    match: Match,
    me: PlayerState,
    starts: readonly StartPoint[],
    nearby: readonly StartPoint[]
  ): void {
    const pool = nearby.length > 0 && this.rng() < NEARBY_CHANCE ? nearby : starts;
    if (pool.length === 0) return;
    const start = pool[(this.rng() * pool.length) | 0];

    const turn = this.rng() < 0.5 ? 1 : 3;
    const line: number[] = [];
    const drawn = new Uint8Array(BOARD_CELLS);
    let direction: number = start.direction;
    let x = cellX(start.cell);
    let y = cellY(start.cell);
    let closed = false;
    for (let leg = 0; leg < 3 && !closed; leg++) {
      const length = leg === 2 ? LAST_LEG_CELLS : SHORTEST_LEG_CELLS + ((this.rng() * this.level.max) | 0);
      for (let i = 0; i < length; i++) {
        x += STEP_X[direction];
        y += STEP_Y[direction];
        const cell = cellAt(x, y);
        line.push(cell);
        if (match.isWalkable(cell)) {
          closed = true;
          break;
        }
        drawn[cell] = 1;
      }
      direction = (direction + turn) % 4;
    }
    if (!closed || line.length > this.level.max * LINE_LIMIT_LEGS) return;

    const score = this.scoreLine(match, me, start.cell, line, drawn);
    if (!this.best || score > this.best.score) this.best = { score, start: start.cell, line };
  }

  /** Cells gained per tick spent, less when the purple enemy or the opponent is close. */
  private scoreLine(match: Match, me: PlayerState, start: number, line: readonly number[], drawn: Uint8Array): number {
    const remainder = match.remainderOf(drawn);
    let gain = 0;
    for (let i = 0; i < BOARD_CELLS; i++) if (!remainder[i] && !match.isWalkable(i)) gain++;
    gain = Math.min(gain, MAX_CLAIM_SHARE * CLAIMABLE_CELLS);

    const foe = match.player(opponentOf(this.id));
    const walkCells = Math.abs(me.x - cellX(start)) + Math.abs(me.y - cellY(start));
    const time = walkCells / MOVE_SPEED + line.length / MOVE_SPEED + 30;
    const wispRoom = stepsToLine(line, match.wisp.x, match.wisp.y, 2);
    const foeRoom = stepsToLine(line, foe.x, foe.y, 2);
    const safety =
      Math.min(1, wispRoom / (line.length * WISP_ROOM_PER_LINE_CELL + 3)) * Math.min(1, 0.4 + foeRoom / 40);
    return (gain / time) * safety;
  }

  /** The shortest way back to walkable ground, across the opponent's line only if there is no other. */
  private findWayHome(match: Match, me: PlayerState): number[] | null {
    const isHome = (cell: number): boolean => match.isWalkable(cell) && !match.hasLine(me.id, cell);
    return (
      findPath(me, isHome, (cell) => this.isOpen(match, me, cell)) ??
      findPath(me, isHome, (cell) => !match.hasLine(me.id, cell))
    );
  }

  /** Neither player's line is in the way. */
  private isOpen(match: Match, me: PlayerState, cell: number): boolean {
    const foe = match.player(opponentOf(this.id));
    return !match.hasLine(me.id, cell) && !(match.hasLine(foe.id, cell) && match.isCuttable(foe));
  }

  /** The step towards the next cell of the path. A path that no longer fits is dropped. */
  private nextMove(match: Match, me: PlayerState): Move {
    const path = this.path;
    if (!path) return -1;
    const here = cellAt(me.x, me.y);
    while (path.length > 0 && path[0] === here) path.shift();
    if (path.length === 0) return -1;
    const move = directionTo(me, path[0]);
    if (move < 0 || match.hasLine(me.id, path[0])) {
      this.path = null;
      return -1;
    }
    return move;
  }
}

function directionTo(from: PlayerState, cell: number): Move {
  const dx = cellX(cell) - from.x;
  const dy = cellY(cell) - from.y;
  if (dx === 1) return 0;
  if (dy === 1) return 1;
  if (dx === -1) return 2;
  if (dy === -1) return 3;
  return -1;
}

/** Fewest steps from (x, y) to a line, looking at every `stride`-th cell of it. */
function stepsToLine(line: readonly number[], x: number, y: number, stride = 1): number {
  let fewest = Infinity;
  for (let i = 0; i < line.length; i += stride) {
    fewest = Math.min(fewest, Math.abs(cellX(line[i]) - x) + Math.abs(cellY(line[i]) - y));
  }
  return fewest;
}

function wispDistance(match: Match, line: readonly number[]): number {
  let nearest = Infinity;
  for (const cell of line) {
    nearest = Math.min(nearest, Math.hypot(cellX(cell) - match.wisp.x, cellY(cell) - match.wisp.y));
  }
  return nearest;
}

/**
 * Breadth-first search from the player's cell to the nearest `isGoal` cell
 * through `canPass` cells. Returns the cells of the way, goal included, or
 * null when there is none.
 */
function findPath(
  from: PlayerState,
  isGoal: (cell: number) => boolean,
  canPass: (cell: number) => boolean
): number[] | null {
  const start = cellAt(from.x, from.y);
  const previous = new Int32Array(BOARD_CELLS).fill(-1);
  previous[start] = start;
  const queue = [start];
  for (let head = 0; head < queue.length; head++) {
    const cell = queue[head];
    if (cell !== start && isGoal(cell)) {
      const path: number[] = [];
      for (let step = cell; step !== start; step = previous[step]) path.push(step);
      return path.reverse();
    }
    for (const direction of DIRECTIONS) {
      const x = cellX(cell) + STEP_X[direction];
      const y = cellY(cell) + STEP_Y[direction];
      if (!isOnBoard(x, y)) continue;
      const next = cellAt(x, y);
      if (previous[next] < 0 && (canPass(next) || isGoal(next))) {
        previous[next] = cell;
        queue.push(next);
      }
    }
  }
  return null;
}

/**
 * Everywhere the player can walk to: the ground itself as a 0/1 map, and the
 * places a line can start from. Only reachable places count, so a player on
 * an island of territory still finds a way to draw off it.
 */
function explore(match: Match, me: PlayerState): { starts: StartPoint[]; ground: Uint8Array } {
  const origin = cellAt(me.x, me.y);
  const ground = new Uint8Array(BOARD_CELLS);
  ground[origin] = 1;
  const starts: StartPoint[] = [];
  const queue = [origin];
  for (let head = 0; head < queue.length; head++) {
    const cell = queue[head];
    for (const direction of DIRECTIONS) {
      const x = cellX(cell) + STEP_X[direction];
      const y = cellY(cell) + STEP_Y[direction];
      if (!isOnBoard(x, y)) continue;
      const next = cellAt(x, y);
      if (!match.isWalkable(next)) {
        starts.push({ cell, direction });
      } else if (!ground[next]) {
        ground[next] = 1;
        queue.push(next);
      }
    }
  }
  return { starts, ground };
}
