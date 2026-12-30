// The line lost to a miss in single play, as drawn: FxDirector's frame through
// drawMissBreak(). What a match draws is in versus/view/breakDrawing.test.ts.
import { describe, expect, it } from 'vitest';
import { COLOR_EMBER, COLOR_IGNITER, COLOR_LINE } from '../config';
import type { MissFeedback } from '../core/feedback';
import { FxDirector } from '../fx/director';
import { createDefaultFxParams } from '../fx/params';
import { drawMissBreak } from './fxLayer';

interface Piece {
  x: number;
  y: number;
  size: number;
  color: string;
  alpha: number;
}
interface Ring {
  x: number;
  y: number;
  radius: number;
  width: number;
  color: string;
  alpha: number;
}

/** A context that keeps the pieces and rings drawn (by their middle), and which properties were set. */
function recordingContext() {
  const pieces: Piece[] = [];
  const rings: Ring[] = [];
  const touched = new Set<string>();
  let arc = { x: 0, y: 0, radius: 0 };
  const target = {
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    save: () => {},
    restore: () => {},
    beginPath: () => {},
    fillRect: (left: number, top: number, width: number, height: number) => {
      expect(height).toBe(width);
      pieces.push({ x: left + width / 2, y: top + width / 2, size: width, color: target.fillStyle, alpha: target.globalAlpha });
    },
    arc: (x: number, y: number, radius: number) => {
      arc = { x, y, radius };
    },
    stroke: () => void rings.push({ ...arc, width: target.lineWidth, color: target.strokeStyle, alpha: target.globalAlpha }),
  };
  const ctx = new Proxy(target, {
    set: (object, name, value) => {
      touched.add(String(name));
      return Reflect.set(object, name, value);
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, pieces, rings, touched };
}

/** What each tick after a miss draws, until nothing is held any more. */
function drawnTicks(notice: MissFeedback) {
  const fx = new FxDirector(createDefaultFxParams());
  fx.onMiss(notice, { gameOver: false });
  const drawn: ReturnType<typeof recordingContext>[] = [];
  for (let broken = fx.getFrame().lineBreak; broken !== null; broken = fx.getFrame().lineBreak) {
    drawn.push(recordingContext());
    drawMissBreak(drawn[drawn.length - 1].ctx, broken);
    fx.tick();
  }
  return drawn;
}

const ACROSS = Array.from({ length: 12 }, (_, i) => ({ x: 20 + i, y: 30 }));
const atTheTip: MissFeedback = { cause: 'igniter', position: { x: 31, y: 30 }, touched: { x: 31, y: 30 }, line: ACROSS };
/** Board units of a match (1152 to the field's width) in canvas px. */
const UNIT = 640 / 1152;

describe('drawMissBreak', () => {
  it('stands at first, as wide as the line was, with a ring at the contact', () => {
    const { pieces, rings } = drawnTicks(atTheTip)[0];
    expect(pieces).toEqual(ACROSS.map(({ x }) => ({ x: x * 4 + 2, y: 122, size: 4, color: '#ffffff', alpha: 1 })));
    expect(rings).toEqual([{ x: 126, y: 122, radius: 10 * UNIT, width: 8 * UNIT, color: COLOR_IGNITER, alpha: 1 }]);
  });

  it('comes loose from the contact, 0.36 ticks a cell, and falls and scatters as far on the screen as in a match', () => {
    const { pieces, rings } = drawnTicks(atTheTip)[20];
    // Loose for 12 ticks at the contact, for 12 - 11 * 0.36 at the root.
    const looseFor = (index: number): number => 12 - (11 - index) * 0.36;
    pieces.forEach((piece, i) => {
      const age = looseFor(i);
      const drift = (((30 * 96 + 20 + i) * 7) % 5) - 2;
      expect(piece.x).toBeCloseTo((20 + i) * 4 + 2 + drift * age * 0.5 * UNIT);
      expect(piece.y).toBeCloseTo(122 + age * age * 0.05 * UNIT);
      expect(piece.size).toBeCloseTo(4.4 * (1 - age / 50));
      expect(piece.alpha).toBeCloseTo(1 - age / 34);
      expect(piece.color).toBe(COLOR_LINE);
    });
    // In plain numbers: the piece at the contact falls straight down, the one beside it to the left.
    expect(pieces).toHaveLength(12);
    expect(pieces[11].x).toBeCloseTo(126);
    expect(pieces[11].y).toBeCloseTo(126);
    expect(pieces[11].size).toBeCloseTo(3.344);
    expect(pieces[10].x).toBeCloseTo(115.533, 3);
    expect(pieces[10].y).toBeCloseTo(125.764, 3);
    expect(rings[0].radius).toBeCloseTo(50);
    expect(rings[0].alpha).toBeCloseTo(1 - 20 / 26);
  });

  it('is white until 3 ticks after a piece came loose', () => {
    const colors = drawnTicks(atTheTip)[12].pieces.map(({ color }) => color);
    // 4 ticks loose at the contact, 3.28 two cells on, 2.92 three cells on.
    expect(colors).toEqual([...Array(9).fill('#ffffff'), ...Array(3).fill(COLOR_LINE)]);
  });

  it('has the color of what was hit in the ring', () => {
    const ringOf = (cause: MissFeedback['cause']): string => drawnTicks({ ...atTheTip, cause })[0].rings[0].color;
    expect(ringOf('wisp')).toBe('#d9b3ff');
    expect(ringOf('ember')).toBe(COLOR_EMBER);
    expect(ringOf('igniter')).toBe(COLOR_IGNITER);
  });

  it('is the ring alone with no line, for 26 ticks', () => {
    const drawn = drawnTicks({ cause: 'ember', position: { x: 8, y: 0 }, touched: { x: 8, y: 0 }, line: [] });
    expect(drawn).toHaveLength(26);
    for (const { pieces, rings } of drawn) {
      expect(pieces).toEqual([]);
      expect(rings).toMatchObject([{ x: 34, y: 2 }]);
    }
  });

  it('draws something on every tick it is held, the ring for 26 of them', () => {
    const drawn = drawnTicks(atTheTip);
    expect(drawn).toHaveLength(46);
    drawn.forEach(({ pieces, rings }, tick) => {
      expect(rings).toHaveLength(tick < 26 ? 1 : 0);
      expect(pieces.length).toBeGreaterThan(0);
    });
  });

  it('draws a line of 2,000 cells with a rectangle for each at most, and no blur', () => {
    const line = Array.from({ length: 2000 }, (_, i) => ({ x: i % 100, y: Math.floor(i / 100) }));
    const drawn = drawnTicks({ cause: 'wisp', position: { x: 0, y: 10 }, touched: { x: 0, y: 10 }, line });
    expect(drawn).toHaveLength(80);
    for (const { pieces, touched } of drawn) {
      expect(pieces.length).toBeLessThanOrEqual(line.length);
      expect([...touched].filter((name) => name.startsWith('shadow'))).toEqual([]);
    }
    // The pieces that have faded away are left out.
    expect(drawn[79].pieces.length).toBeLessThan(1850);
  });
});
