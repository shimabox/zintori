// One versus match: the board, both players, the purple enemy and the result.
// Pure simulation, no DOM. The same seed and the same moves always give the
// same match; parity.test.ts pins that for a set of seeds. Several orders
// below decide the outcome and must stay as they are: the order random
// numbers are drawn in, which player moves first, and the scan and sort
// orders of the fills.
import type { Rng } from '../../core/enemy';
import type { LineLossReason, MatchEvent } from './events';
import {
  BOARD_CELLS,
  BOARD_HEIGHT,
  BOARD_WIDTH,
  BORDER,
  CLAIMABLE_CELLS,
  DIRECTIONS,
  EMPTY,
  EROSION_SHARE,
  GOAL_SHARE,
  LINE_MIN_SPEED_SHARE,
  LINE_SLOWDOWN_CELLS,
  MATCH_TICKS,
  MAX_CLAIM_SHARE,
  MOVE_SPEED,
  Move,
  PlayerId,
  STEP_X,
  STEP_Y,
  STUN_TICKS,
  WISP_SPEED,
  cellAt,
  cellX,
  cellY,
  isOnBoard,
  opponentOf,
} from './rules';

/** A full turn, as the match has always rounded it. */
const TURN = 6.283;
const WISP_JITTER = 0.35;
/** New headings the enemy tries in a tick before it stays where it is. */
const WISP_HEADING_TRIES = 12;

/** Offsets to the four neighbours, in the order every fill visits them. */
const NEIGHBOURS: readonly number[] = [1, -1, BOARD_WIDTH, -BOARD_WIDTH];

/**
 * The place of every distance on the board among all of them, by the columns
 * and rows it spans (as cellAt() has them); the same for equal ones.
 * Math.hypot, not a squared distance: its rounding decides which cells are
 * equally far.
 */
const DISTANCE_RANKS = rankDistances();

function rankDistances(): Uint16Array {
  const distances = Float64Array.from({ length: BOARD_CELLS }, (_, i) => Math.hypot(cellX(i), cellY(i)));
  const inOrder = distances.slice().sort();
  const ranks = new Map<number, number>();
  for (const distance of inOrder) if (!ranks.has(distance)) ranks.set(distance, ranks.size);
  return Uint16Array.from(distances, (distance) => ranks.get(distance)!);
}

/** The result for player 1. */
export type MatchResult = 'win' | 'lose' | 'draw';

export interface PlayerState {
  readonly id: PlayerId;
  x: number;
  y: number;
  /** Fraction of a cell moved so far. */
  progress: number;
  /** Cells of the line being drawn, from its start. Empty while walking. */
  line: number[];
  /** Where the current (or last) line started. */
  from: { x: number; y: number };
  /** Ticks left before the player can move again. */
  stun: number;
  /** Cells of territory. */
  area: number;
  /** Set when the opponent cut a line, until the next claim: the opponent passes through this player's line. */
  guarded: boolean;
}

export interface WispState {
  x: number;
  y: number;
  angle: number;
}

export interface MatchOptions {
  /** Cells per tick of the purple enemy. */
  wispSpeed?: number;
  /** Length of the match. */
  ticks?: number;
}

export class Match {
  /** EMPTY, BORDER or the owner's PlayerId, row by row. */
  readonly cells = new Uint8Array(BOARD_CELLS);
  readonly wisp: WispState;
  readonly timeLimit: number;
  /** Ticks played. */
  tick = 0;
  /** Null until the match has ended. */
  result: MatchResult | null = null;

  private readonly rng: Rng;
  private readonly wispSpeed: number;
  private readonly players: Record<PlayerId, PlayerState>;
  /** 1 where a player's line is. The two lines may share cells, so each has its own layer. */
  private readonly trails: Record<PlayerId, Uint8Array> = {
    1: new Uint8Array(BOARD_CELLS),
    2: new Uint8Array(BOARD_CELLS),
  };
  /** Work space of remainderOf(). */
  private readonly areaCells = new Uint16Array(BOARD_CELLS);
  private events: MatchEvent[] = [];

  constructor(rng: Rng, options: MatchOptions = {}) {
    this.rng = rng;
    this.wispSpeed = options.wispSpeed ?? WISP_SPEED;
    this.timeLimit = options.ticks ?? MATCH_TICKS;
    for (let i = 0; i < BOARD_CELLS; i++) {
      const x = cellX(i);
      const y = cellY(i);
      if (x === 0 || y === 0 || x === BOARD_WIDTH - 1 || y === BOARD_HEIGHT - 1) this.cells[i] = BORDER;
    }
    this.players = { 1: createPlayer(1, 0), 2: createPlayer(2, BOARD_WIDTH - 1) };
    this.wisp = { x: BOARD_WIDTH / 2, y: BOARD_HEIGHT / 2, angle: rng() * TURN };
  }

  player(id: PlayerId): PlayerState {
    return this.players[id];
  }

  /** Whether `id`'s line runs through `cell`. */
  hasLine(id: PlayerId, cell: number): boolean {
    return this.trails[id][cell] === 1;
  }

  /** Border and territory can be walked on, whoever owns it. A step into an empty cell draws. */
  isWalkable(cell: number): boolean {
    return this.cells[cell] !== EMPTY;
  }

  /** Whether the opponent of `owner` stops the line by touching it. */
  isCuttable(owner: PlayerState): boolean {
    return !owner.guarded;
  }

  /** Whole percent of the claimable cells held, rounded down. */
  percent(id: PlayerId): number {
    return Math.floor((this.players[id].area / CLAIMABLE_CELLS) * 100);
  }

  /** Cells per tick: a line slows its owner down as it grows. */
  speedOf(player: PlayerState): number {
    if (player.line.length === 0) return MOVE_SPEED;
    return MOVE_SPEED * Math.max(LINE_MIN_SPEED_SHARE, 1 - player.line.length / LINE_SLOWDOWN_CELLS);
  }

  /** Returns what happened since the last call and forgets it. */
  drainEvents(): MatchEvent[] {
    const drained = this.events;
    this.events = [];
    return drained;
  }

  /** Advances one tick. Does nothing once the match has ended. */
  step(move1: Move, move2: Move): void {
    if (this.result) return;
    this.tick++;
    // The players take turns at going first, so neither gains from the order.
    if (this.tick % 2 === 1) {
      this.movePlayer(this.players[1], move1);
      this.movePlayer(this.players[2], move2);
    } else {
      this.movePlayer(this.players[2], move2);
      this.movePlayer(this.players[1], move1);
    }
    this.moveWisp();
    this.result = this.judge();
  }

  private judge(): MatchResult | null {
    const mine = this.players[1].area;
    const theirs = this.players[2].area;
    if (Math.max(mine, theirs) >= CLAIMABLE_CELLS * GOAL_SHARE) return mine > theirs ? 'win' : 'lose';
    if (this.tick < this.timeLimit) return null;
    if (mine === theirs) return 'draw';
    return mine > theirs ? 'win' : 'lose';
  }

  private movePlayer(player: PlayerState, move: Move): void {
    if (player.stun > 0) {
      player.stun--;
      return;
    }
    if (move < 0) {
      player.progress = 0;
      return;
    }
    player.progress += this.speedOf(player);
    if (player.progress < 1) return;
    player.progress -= 1;

    const x = player.x + STEP_X[move];
    const y = player.y + STEP_Y[move];
    if (!isOnBoard(x, y)) return;
    const cell = cellAt(x, y);
    const own = this.trails[player.id];
    if (own[cell]) {
      // A player cannot enter their own line. Closed in on all four sides, they lose it.
      if (DIRECTIONS.every((d) => own[cellAt(player.x + STEP_X[d], player.y + STEP_Y[d])])) {
        this.loseLine(player, 'stuck');
      }
      return;
    }
    const foe = this.players[opponentOf(player.id)];
    if (this.hasLine(foe.id, cell) && this.isCuttable(foe)) this.loseLine(foe, 'cut', cell);

    if (this.isWalkable(cell)) {
      player.x = x;
      player.y = y;
      if (player.line.length > 0) this.claim(player);
      return;
    }
    if (player.line.length === 0) player.from = { x: player.x, y: player.y };
    player.line.push(cell);
    own[cell] = 1;
    player.x = x;
    player.y = y;
  }

  private loseLine(player: PlayerState, why: LineLossReason, hitCell = -1): void {
    if (player.line.length === 0) return;
    this.events.push({
      type: 'lose',
      who: player.id,
      why,
      line: player.line,
      hit: player.line.indexOf(hitCell),
      x: player.x,
      y: player.y,
      from: { ...player.from },
    });
    this.clearLine(player);
    if (why === 'cut') player.guarded = true;
    player.x = player.from.x;
    player.y = player.from.y;
    player.stun = STUN_TICKS;
    player.progress = 0;
    this.restoreFooting(player);
  }

  private clearLine(player: PlayerState): void {
    for (const cell of player.line) this.trails[player.id][cell] = 0;
    player.line = [];
  }

  /** Moves a player whose cell crumbled away to the nearest walkable one. Returns whether it had to. */
  private restoreFooting(player: PlayerState): boolean {
    const here = cellAt(player.x, player.y);
    if (this.isWalkable(here)) return false;
    const cell = this.nearest(here, true);
    player.x = cellX(cell);
    player.y = cellY(cell);
    return true;
  }

  /** The nearest walkable (or empty) cell by steps, the first in scan order on a tie; -1 if there is none. */
  private nearest(origin: number, walkable: boolean): number {
    const x = cellX(origin);
    const y = cellY(origin);
    let best = -1;
    let bestDistance = Infinity;
    for (let i = 0; i < BOARD_CELLS; i++) {
      if (this.isWalkable(i) !== walkable) continue;
      const distance = Math.abs(cellX(i) - x) + Math.abs(cellY(i) - y);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = i;
      }
    }
    return best;
  }

  /**
   * The empty cells a line would leave empty, as a 0/1 map: the largest area
   * the line touches, plus every area it does not touch. All other empty
   * cells — the smaller sides and the line itself — go to its owner.
   *
   * @param line 1 on the cells of the line.
   */
  remainderOf(line: Uint8Array): Uint8Array {
    // The CPU player runs this several times a tick, hence the plain array
    // reads and the one array for the cells of all areas, one area after another.
    const { cells, areaCells } = this;
    const seen = new Uint8Array(BOARD_CELLS);
    const remainder = new Uint8Array(BOARD_CELLS);
    let largestFrom = 0;
    let largestTo = 0;
    let end = 0;
    for (let start = 0; start < BOARD_CELLS; start++) {
      if (seen[start] || cells[start] !== EMPTY || line[start]) continue;
      const from = end;
      areaCells[end++] = start;
      seen[start] = 1;
      let touchesLine = false;
      for (let head = from; head < end; head++) {
        for (let n = 0; n < 4; n++) {
          const next = areaCells[head] + NEIGHBOURS[n];
          if (line[next]) {
            touchesLine = true;
          } else if (!seen[next] && cells[next] === EMPTY) {
            seen[next] = 1;
            areaCells[end++] = next;
          }
        }
      }
      if (!touchesLine) {
        for (let i = from; i < end; i++) remainder[areaCells[i]] = 1;
      } else if (end - from > largestTo - largestFrom) {
        largestFrom = from;
        largestTo = end;
      }
    }
    for (let i = largestFrom; i < largestTo; i++) remainder[areaCells[i]] = 1;
    return remainder;
  }

  private claim(player: PlayerState): void {
    const foe = this.players[opponentOf(player.id)];
    const remainder = this.remainderOf(this.trails[player.id]);
    let cells: number[] = [];
    for (let i = 0; i < BOARD_CELLS; i++) if (!this.isWalkable(i) && !remainder[i]) cells.push(i);
    const capped = cells.length > MAX_CLAIM_SHARE * CLAIMABLE_CELLS;
    if (capped) cells = nearestToLine(cells, player.line);
    for (const cell of cells) this.cells[cell] = player.id;
    player.area += cells.length;

    const eroded = this.erode(foe, cells, player);
    this.clearLine(player);
    player.guarded = false;

    if (!foe.guarded && foe.line.some((cell) => this.cells[cell] === player.id)) this.loseLine(foe, 'swallow');
    this.restoreFooting(player);
    if (foe.line.length === 0 && this.restoreFooting(foe)) foe.stun = Math.max(foe.stun, STUN_TICKS);

    this.events.push({
      type: 'claim',
      who: player.id,
      cells,
      eroded,
      capped,
      percent: (cells.length / CLAIMABLE_CELLS) * 100,
      x: player.x,
      y: player.y,
    });
  }

  /** Returns the opponent's territory nearest to the claim to empty, half as many cells as were claimed. */
  private erode(foe: PlayerState, claimed: readonly number[], claimer: PlayerState): number[] {
    if (foe.area === 0) return [];
    const middle = claimed[claimed.length >> 1] ?? cellAt(claimer.x, claimer.y);
    const middleX = cellX(middle);
    const middleY = cellY(middle);
    // The cell the opponent stands on, or started their line from, never crumbles.
    const kept = foe.line.length > 0 ? cellAt(foe.from.x, foe.from.y) : cellAt(foe.x, foe.y);
    // Nearest first, and of cells equally far the first in scan order: one
    // number each, which sorts without a call per comparison.
    const territory = new Uint32Array(foe.area);
    let count = 0;
    for (let i = 0; i < BOARD_CELLS; i++) {
      if (this.cells[i] !== foe.id || i === kept) continue;
      const distance = cellAt(Math.abs(cellX(i) - middleX), Math.abs(cellY(i) - middleY));
      territory[count++] = DISTANCE_RANKS[distance] * BOARD_CELLS + i;
    }
    const nearest = territory.subarray(0, count).sort();
    const eroded = Array.from(nearest.subarray(0, Math.round(claimed.length * EROSION_SHARE)), (key) => key % BOARD_CELLS);
    for (const cell of eroded) this.cells[cell] = EMPTY;
    foe.area -= eroded.length;
    return eroded;
  }

  private isFree(x: number, y: number): boolean {
    return !this.isWalkable(cellAt(x | 0, y | 0));
  }

  private moveWisp(): void {
    const wisp = this.wisp;
    wisp.angle += (this.rng() - 0.5) * WISP_JITTER;
    let moved = false;
    for (let i = 0; i < WISP_HEADING_TRIES && !moved; i++) {
      const x = wisp.x + Math.cos(wisp.angle) * this.wispSpeed;
      const y = wisp.y + Math.sin(wisp.angle) * this.wispSpeed;
      if (this.isFree(x, y)) {
        wisp.x = x;
        wisp.y = y;
        moved = true;
      } else {
        wisp.angle = this.rng() * TURN;
      }
    }
    if (!moved && !this.isFree(wisp.x, wisp.y)) {
      const cell = this.nearest(cellAt(wisp.x | 0, wisp.y | 0), false);
      if (cell >= 0) {
        wisp.x = cellX(cell) + 0.5;
        wisp.y = cellY(cell) + 0.5;
      }
    }
    // Only the cells around the head touch a line, guarded or not.
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const cell = cellAt((wisp.x | 0) + dx, (wisp.y | 0) + dy);
        if (this.hasLine(1, cell)) this.loseLine(this.players[1], 'wisp', cell);
        if (this.hasLine(2, cell)) this.loseLine(this.players[2], 'wisp', cell);
      }
    }
  }
}

function createPlayer(id: PlayerId, x: number): PlayerState {
  const y = BOARD_HEIGHT >> 1;
  return { id, x, y, progress: 0, line: [], from: { x, y }, stun: 0, area: 0, guarded: false };
}

/** The part of an oversized claim that is kept: the line first, then outward from it. */
function nearestToLine(cells: readonly number[], line: readonly number[]): number[] {
  const most = Math.max(line.length, Math.round(MAX_CLAIM_SHARE * CLAIMABLE_CELLS));
  const left = new Uint8Array(BOARD_CELLS);
  for (const cell of cells) left[cell] = 1;
  const queue: number[] = [];
  const take = (cell: number): void => {
    if (!left[cell]) return;
    left[cell] = 0;
    queue.push(cell);
  };
  for (const cell of line) take(cell);
  for (let head = 0; head < queue.length && queue.length < most; head++) {
    for (const offset of NEIGHBOURS) take(queue[head] + offset);
  }
  return queue.slice(0, most);
}
