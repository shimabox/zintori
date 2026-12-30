import { describe, expect, it } from 'vitest';
import type { ClaimEvent, LineLostEvent, MatchEvent } from './events';
import { Match, MatchOptions } from './match';
import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  BORDER,
  CLAIMABLE_CELLS,
  EMPTY,
  MATCH_TICKS,
  Move,
  PlayerId,
  STUN_TICKS,
  cellAt,
  cellX,
  opponentOf,
} from './rules';

const RIGHT = 0;
const DOWN = 1;
const LEFT = 2;
const UP = 3;
const BOTTOM = BOARD_HEIGHT - 1;
const CLAIM_LIMIT = 1645; // 25% of the claimable cells

/** A match whose purple enemy stands still in the middle, so only the players act. */
function quietMatch(options: MatchOptions = {}): Match {
  return new Match(() => 0.5, { wispSpeed: 0, ...options });
}

function place(match: Match, id: PlayerId, x: number, y: number): void {
  Object.assign(match.player(id), { x, y });
}

/** Moves one player `count` cells while the other stays, and returns what happened. */
function go(match: Match, id: PlayerId, move: Move, count: number): MatchEvent[] {
  const me = match.player(id);
  for (let i = 0; i < count; i++) {
    const { x, y } = me;
    for (let ticks = 0; me.x === x && me.y === y && ticks < 10; ticks++) step(match, id, move);
  }
  return match.drainEvents();
}

function step(match: Match, id: PlayerId, move: Move): void {
  if (id === 1) match.step(move, -1);
  else match.step(-1, move);
}

/** Hands a rectangle of empty cells to a player. */
function give(match: Match, id: PlayerId, x0: number, y0: number, x1: number, y1: number): void {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) match.cells[cellAt(x, y)] = id;
  match.player(id).area += (x1 - x0 + 1) * (y1 - y0 + 1);
}

/** A line straight down the board at column `x`. Claims the smaller side. */
function drawColumn(match: Match, id: PlayerId, x: number): MatchEvent[] {
  place(match, id, x, 0);
  return go(match, id, DOWN, BOTTOM);
}

function onlyClaim(events: MatchEvent[]): ClaimEvent {
  const claims = events.filter((e): e is ClaimEvent => e.type === 'claim');
  expect(claims).toHaveLength(1);
  return claims[0];
}
function onlyLoss(events: MatchEvent[]): LineLostEvent {
  const losses = events.filter((e): e is LineLostEvent => e.type === 'lose');
  expect(losses).toHaveLength(1);
  return losses[0];
}
function owned(match: Match, id: PlayerId): number {
  return match.cells.filter((cell) => cell === id).length;
}

describe('board and time', () => {
  it('is 96 x 72 with a border around empty cells', () => {
    const match = quietMatch();
    expect([BOARD_WIDTH, BOARD_HEIGHT]).toEqual([96, 72]);
    expect(match.cells).toHaveLength(96 * 72);
    expect(match.cells.filter((cell) => cell === EMPTY)).toHaveLength(94 * 70);
    for (const [x, y] of [[0, 0], [95, 0], [0, 71], [95, 71], [50, 0], [0, 50]]) {
      expect(match.cells[cellAt(x, y)]).toBe(BORDER);
    }
  });

  it('starts the players at the middle of the left and right edges', () => {
    const match = quietMatch();
    expect(match.player(1)).toMatchObject({ x: 0, y: 36, area: 0, guarded: false });
    expect(match.player(2)).toMatchObject({ x: 95, y: 36, area: 0, guarded: false });
  });

  it('lasts 60 seconds', () => {
    expect(MATCH_TICKS).toBe(3600);
    const match = quietMatch();
    for (let i = 0; i < 3599; i++) match.step(-1, -1);
    expect(match.result).toBeNull();
    match.step(-1, -1);
    expect(match.result).toBe('draw');
    match.step(RIGHT, -1);
    expect(match.tick).toBe(3600);
  });
});

describe('movement', () => {
  it('walks 0.6 cells per tick', () => {
    const match = quietMatch();
    place(match, 1, 0, 0);
    for (let i = 0; i < 100; i++) match.step(RIGHT, -1);
    expect(match.player(1).x).toBeGreaterThanOrEqual(59);
    expect(match.player(1).x).toBeLessThanOrEqual(60);
  });

  it('slows down as the line grows, never below 0.7 of the walking speed', () => {
    const match = quietMatch();
    const me = match.player(1);
    const speedAt = (length: number): number => match.speedOf({ ...me, line: new Array<number>(length).fill(0) });
    expect(speedAt(0)).toBeCloseTo(0.6);
    expect(speedAt(6)).toBeCloseTo(0.54);
    expect(speedAt(15)).toBeCloseTo(0.45);
    expect(speedAt(18)).toBeCloseTo(0.42);
    expect(speedAt(30)).toBeCloseTo(0.42);
    expect(speedAt(200)).toBeCloseTo(0.42);
  });

  it('stays on the board', () => {
    const match = quietMatch();
    for (let i = 0; i < 10; i++) match.step(LEFT, RIGHT);
    expect(match.player(1)).toMatchObject({ x: 0, y: 36 });
    expect(match.player(2)).toMatchObject({ x: 95, y: 36 });
  });

  it("walks on either player's territory and draws only in empty cells", () => {
    const match = quietMatch();
    give(match, 1, 1, 36, 3, 36);
    give(match, 2, 4, 36, 6, 36);
    go(match, 1, RIGHT, 6);
    expect(match.player(1)).toMatchObject({ x: 6, line: [] });
    go(match, 1, RIGHT, 2);
    expect(match.player(1)).toMatchObject({ x: 8, line: [cellAt(7, 36), cellAt(8, 36)], from: { x: 6, y: 36 } });
  });

  it('does not enter its own line', () => {
    const match = quietMatch();
    go(match, 1, RIGHT, 3);
    for (let i = 0; i < 10; i++) match.step(LEFT, -1);
    expect(match.player(1)).toMatchObject({ x: 3, y: 36 });
    expect(match.player(1).line).toHaveLength(3);
  });
});

describe('claiming', () => {
  it('takes the smaller side and the line', () => {
    const left = quietMatch();
    const claim = onlyClaim(drawColumn(left, 1, 10));
    expect(claim).toMatchObject({ who: 1, capped: false, eroded: [], x: 10, y: BOTTOM });
    expect(claim.cells).toHaveLength(10 * 70);
    expect(claim.percent).toBeCloseTo(10.64, 2);
    expect(left.player(1)).toMatchObject({ area: 700, line: [] });
    expect(left.percent(1)).toBe(10);
    expect(left.cells[cellAt(1, 30)]).toBe(1);
    expect(left.cells[cellAt(10, 30)]).toBe(1);
    expect(left.cells[cellAt(11, 30)]).toBe(EMPTY);

    const right = quietMatch();
    expect(onlyClaim(drawColumn(right, 1, 80)).cells).toHaveLength(15 * 70);
    expect(right.cells[cellAt(94, 30)]).toBe(1);
    expect(right.cells[cellAt(79, 30)]).toBe(EMPTY);
  });

  it('leaves empty areas the line does not touch', () => {
    const match = quietMatch();
    give(match, 2, 5, 1, 5, 70); // a wall: columns 1-4 are cut off from the rest
    match.player(1).area = 0;
    const claim = onlyClaim(drawColumn(match, 1, 10));
    expect(claim.cells).toHaveLength(5 * 70);
    expect(match.cells[cellAt(2, 30)]).toBe(EMPTY);
    expect(match.cells[cellAt(7, 30)]).toBe(1);
  });

  it('takes 25% at the most, the cells nearest to the line', () => {
    const match = quietMatch();
    const claim = onlyClaim(drawColumn(match, 1, 40));
    expect(claim).toMatchObject({ capped: true, percent: 25 });
    expect(claim.cells).toHaveLength(CLAIM_LIMIT);
    expect(match.player(1).area).toBe(CLAIM_LIMIT);
    const columns = claim.cells.map(cellX);
    expect(Math.max(...columns)).toBe(40);
    // 1645 cells fill 23 and a half columns, all next to the line.
    expect(Math.min(...columns)).toBeGreaterThanOrEqual(15);
    for (let y = 1; y < BOTTOM; y++) expect(match.cells[cellAt(30, y)]).toBe(1);
  });

  it('takes a line longer than 25% whole', () => {
    const match = quietMatch({ ticks: 20_000 });
    match.wisp.y = 60; // out of the way
    place(match, 1, 0, 1);
    go(match, 1, RIGHT, 1);
    for (let row = 1; row <= 18; row++) {
      go(match, 1, row % 2 === 1 ? RIGHT : LEFT, 93);
      if (row < 18) go(match, 1, DOWN, 1);
    }
    const claim = onlyClaim(go(match, 1, LEFT, 1));
    expect(claim.capped).toBe(true);
    expect(claim.cells).toHaveLength(18 * 94);
  });

  it('wears away half as many opponent cells, nearest to the claim first', () => {
    const match = quietMatch();
    give(match, 2, 71, 1, 90, 50);
    const claim = onlyClaim(drawColumn(match, 1, 10));
    expect(claim.eroded).toHaveLength(350);
    expect(match.player(2).area).toBe(1000 - 350);
    expect(owned(match, 2)).toBe(650);
    expect(Math.max(...claim.eroded.map(cellX))).toBeLessThan(85);
    expect(match.cells[cellAt(71, 30)]).toBe(EMPTY);
    expect(match.cells[cellAt(90, 30)]).toBe(2);
  });

  it('never wears away the cell the opponent stands on', () => {
    const match = quietMatch();
    give(match, 2, 60, 20, 64, 24);
    place(match, 2, 62, 22);
    expect(onlyClaim(drawColumn(match, 1, 10)).eroded).toHaveLength(24);
    expect(match.cells[cellAt(62, 22)]).toBe(2);
    expect(match.player(2)).toMatchObject({ x: 62, y: 22, area: 1, stun: 0 });
  });

  it("never wears away the cell the opponent's line started from", () => {
    const match = quietMatch();
    give(match, 2, 60, 20, 64, 24);
    place(match, 2, 64, 22);
    go(match, 2, RIGHT, 3);
    expect(onlyClaim(drawColumn(match, 1, 10)).eroded).toHaveLength(24);
    expect(match.cells[cellAt(64, 22)]).toBe(2);
    expect(match.player(2).line).toHaveLength(3);
  });

  it('moves the claimer to the nearest ground when the claim ends on territory that crumbles', () => {
    const match = quietMatch();
    give(match, 2, 10, 40, 12, 42);
    place(match, 1, 10, 0);
    while (match.player(1).area === 0) match.step(DOWN, -1);
    const claim = onlyClaim(match.drainEvents());
    expect(claim.eroded).toContain(cellAt(10, 40));
    const me = match.player(1);
    expect(match.isWalkable(cellAt(me.x, me.y))).toBe(true);
    expect(Math.abs(me.x - 10) + Math.abs(me.y - 40)).toBe(1);
    expect(me.stun).toBe(0);
  });

  it('moves an opponent left without ground to the nearest ground and stuns it', () => {
    const match = quietMatch();
    place(match, 2, 92, 20);
    drawColumn(match, 1, 10);
    expect(match.player(2)).toMatchObject({ x: 95, y: 20 });
    expect(match.player(2).stun).toBeGreaterThanOrEqual(STUN_TICKS - 1); // its own turn may still follow in the tick
  });
});

describe('losing a line', () => {
  /** Player 2 draws ten cells in from the right edge along row 36. */
  function withFoeLine(guarded = false): Match {
    const match = quietMatch();
    match.player(2).guarded = guarded;
    go(match, 2, LEFT, 10);
    return match;
  }

  it('is cut when the opponent touches it', () => {
    const match = withFoeLine();
    place(match, 1, 90, 0);
    const loss = onlyLoss(go(match, 1, DOWN, 36));
    expect(loss).toMatchObject({ who: 2, why: 'cut', hit: 4, x: 85, y: 36, from: { x: 95, y: 36 } });
    expect(loss.line).toHaveLength(10);
    expect(match.player(2)).toMatchObject({ x: 95, y: 36, line: [], area: 0, guarded: true });
    expect(match.hasLine(2, cellAt(90, 36))).toBe(false);
    // The one who cut goes on drawing.
    expect(match.player(1).line).toHaveLength(36);
  });

  // Player 1 goes first in odd ticks. The numbers are written out, not taken
  // from STUN_TICKS, so that a change of the rule fails here.
  it.each([
    { first: 'the one who cuts', oddTick: 1, left: 59 }, // the owner's own turn follows in the same tick
    { first: 'the owner', oddTick: 0, left: 60 },
  ])('keeps its owner from moving for 60 ticks, cut in a tick where $first goes first', ({ oddTick, left }) => {
    const match = withFoeLine();
    place(match, 1, 90, 0);
    go(match, 1, DOWN, 35);
    // From a standstill, a line this long takes three ticks to the next cell: the cut lands in the third.
    match.step(-1, -1);
    if (match.tick % 2 === oddTick) match.step(-1, -1);
    for (let i = 0; i < 2; i++) match.step(DOWN, -1);
    expect(match.player(2).line).toHaveLength(10);
    match.step(DOWN, -1);
    expect(match.tick % 2).toBe(oddTick);
    expect(match.player(2)).toMatchObject({ x: 95, y: 36, line: [], stun: left });

    for (let i = 1; i <= left; i++) {
      match.step(-1, UP);
      expect(match.player(2)).toMatchObject({ x: 95, y: 36, stun: left - i });
    }
    match.step(-1, UP);
    match.step(-1, UP);
    expect(match.player(2)).toMatchObject({ x: 95, y: 35 });
  });

  it('is lost to the purple enemy, without a guard', () => {
    const match = withFoeLine();
    Object.assign(match.wisp, { x: 88.5, y: 37.5 });
    match.step(-1, -1);
    expect(onlyLoss(match.drainEvents())).toMatchObject({ who: 2, why: 'wisp', from: { x: 95, y: 36 } });
    expect(match.player(2)).toMatchObject({ x: 95, y: 36, stun: STUN_TICKS, line: [], guarded: false });
  });

  it('touches only the cells next to the head of the purple enemy', () => {
    const match = withFoeLine();
    Object.assign(match.wisp, { x: 88.5, y: 38.5 });
    match.step(-1, -1);
    expect(match.player(2).line).toHaveLength(10);
  });

  it("is lost when the opponent's claim encloses it, without a guard", () => {
    const match = withFoeLine();
    const events = drawColumn(match, 1, 80);
    expect(onlyLoss(events)).toMatchObject({ who: 2, why: 'swallow', hit: -1 });
    expect(match.player(2)).toMatchObject({ x: 95, y: 36, line: [], guarded: false });
    expect(match.player(2).stun).toBeGreaterThanOrEqual(STUN_TICKS - 1); // its own turn may still follow in the tick
  });

  it('is lost when its owner is closed in by it on all four sides', () => {
    const match = quietMatch();
    go(match, 1, RIGHT, 3);
    go(match, 1, DOWN, 2);
    go(match, 1, LEFT, 2);
    go(match, 1, UP, 1);
    go(match, 1, RIGHT, 1);
    expect(match.player(1)).toMatchObject({ x: 2, y: 37 });
    match.step(RIGHT, -1);
    match.step(RIGHT, -1);
    match.step(RIGHT, -1);
    expect(onlyLoss(match.drainEvents())).toMatchObject({ who: 1, why: 'stuck' });
    expect(match.player(1)).toMatchObject({ x: 0, y: 36, line: [], guarded: false });
  });

  describe('with a guard', () => {
    it('is not cut: the two lines share a cell', () => {
      const match = withFoeLine(true);
      place(match, 1, 90, 0);
      expect(go(match, 1, DOWN, 40)).toEqual([]);
      const crossing = cellAt(90, 36);
      expect(match.hasLine(1, crossing)).toBe(true);
      expect(match.hasLine(2, crossing)).toBe(true);
      expect(match.player(1).line).toHaveLength(40);
      expect(match.player(2).line).toHaveLength(10);
    });

    it("survives being enclosed by the opponent's claim", () => {
      const match = withFoeLine(true);
      const events = drawColumn(match, 1, 80);
      expect(events.map((e) => e.type)).toEqual(['claim']);
      expect(match.player(2).line).toHaveLength(10);
    });

    it('is still lost to the purple enemy, and the guard stays', () => {
      const match = withFoeLine(true);
      Object.assign(match.wisp, { x: 88.5, y: 36.5 });
      match.step(-1, -1);
      expect(onlyLoss(match.drainEvents()).why).toBe('wisp');
      expect(match.player(2).guarded).toBe(true);
    });

    it('ends with the next claim', () => {
      const match = quietMatch();
      match.player(2).guarded = true;
      drawColumn(match, 2, 85);
      expect(match.player(2)).toMatchObject({ area: 700, guarded: false });
    });
  });
});

describe('the result', () => {
  it.each([
    [1, 'win'],
    [2, 'lose'],
  ] as const)('player %i reaching half ends the match at once: %s', (id, result) => {
    const match = quietMatch();
    // 37 columns: one line of 700 cells more makes 50% (3290 cells).
    give(match, id, 1, 1, 37, 70);
    expect(match.result).toBeNull();
    expect(onlyClaim(drawColumn(match, id, 85)).cells).toHaveLength(700);
    expect(match.player(id).area).toBe(3290);
    expect(match.player(id).area).toBe(CLAIMABLE_CELLS / 2);
    expect(match.result).toBe(result);
    expect(match.tick).toBeLessThan(MATCH_TICKS);
  });

  it('goes on just below half', () => {
    const match = quietMatch();
    give(match, 1, 1, 1, 46, 70);
    give(match, 1, 47, 1, 47, 69);
    match.step(-1, -1);
    expect(match.percent(1)).toBe(49);
    expect(match.result).toBeNull();
  });

  it.each([
    [1, 'win'],
    [2, 'lose'],
  ] as const)('goes to the larger territory when time is up: player %i, %s', (id, result) => {
    const match = quietMatch({ ticks: 5 });
    give(match, id, 1, 1, 3, 3);
    give(match, opponentOf(id), 60, 1, 61, 4);
    for (let i = 0; i < 5; i++) match.step(-1, -1);
    expect(match.result).toBe(result);
  });

  it('is a draw at the same size when time is up', () => {
    const match = quietMatch({ ticks: 5 });
    give(match, 1, 1, 1, 3, 3);
    give(match, 2, 60, 1, 62, 3);
    for (let i = 0; i < 5; i++) match.step(-1, -1);
    expect(match.result).toBe('draw');
  });
});

describe('the purple enemy', () => {
  it('moves at the given speed through empty cells only', () => {
    let state = 1;
    const rng = (): number => (state = (state * 16807) % 2147483647) / 2147483647;
    const match = new Match(rng, { wispSpeed: 0.42 });
    give(match, 1, 1, 1, 30, 70);
    for (let i = 0; i < 3000; i++) {
      const { x, y } = match.wisp;
      match.step(-1, -1);
      expect(match.isWalkable(cellAt(match.wisp.x | 0, match.wisp.y | 0))).toBe(false);
      expect(Math.hypot(match.wisp.x - x, match.wisp.y - y)).toBeLessThanOrEqual(0.42 + 1e-9);
    }
  });

  it('is pushed to the nearest empty cell when a claim covers it', () => {
    const match = quietMatch();
    Object.assign(match.wisp, { x: 5.5, y: 30.5 });
    drawColumn(match, 1, 10);
    expect(match.wisp).toMatchObject({ x: 11.5, y: 30.5 });
  });
});
