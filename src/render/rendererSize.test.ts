import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GLOW_BLUR_FIELD_EDGE, MARKER_GLOW_BLUR } from '../config';
import { BORDER, CLAIMED_FAST, Field, LINE } from '../core/field';
import type { FxFrame } from '../fx/director';
import { backingSizeFor, standardBackingSize } from './backingSize';
import { drawLineGlows } from './fxLayer';
import { setGlowScale } from './glowScale';
import { Renderer } from './renderer';

// The renderer on canvases of different sizes, as the canvas sees it: the
// transform, and every cell's rectangle in the canvas's own pixels.

interface Call {
  name: string;
  args: number[];
}

/** A context that takes any call and keeps them in order. */
function recorder() {
  const calls: Call[] = [];
  const blurs: number[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (state, name: string) =>
      name in state ? state[name] : (...args: number[]) => void calls.push({ name, args }),
    set: (state, name: string, value) => {
      if (name === 'shadowBlur' && value > 0) blurs.push(value as number);
      state[name] = value;
      return true;
    },
  });
  const sizes: string[] = [];
  const canvas = {
    getContext: () => ctx,
    set width(value: number) {
      sizes.push(`width ${value}`);
    },
    set height(value: number) {
      sizes.push(`height ${value}`);
    },
  } as unknown as HTMLCanvasElement;
  return { calls, blurs, sizes, canvas };
}

const DPR = 2.6015625;

beforeEach(() => {
  vi.stubGlobal('window', { devicePixelRatio: DPR });
  vi.stubGlobal('document', { createElement: () => recorder().canvas });
});
afterEach(() => {
  setGlowScale(1);
  vi.unstubAllGlobals();
});

/** What is drawn of a field claimed whole, on its own cells. */
function drawCells(renderer: Renderer, calls: Call[], fx?: FxFrame): Call[] {
  const field = new Field();
  for (let y = 0; y < field.getHeight(); y++) {
    for (let x = 0; x < field.getWidth(); x++) {
      if (field.getAt(x, y) !== BORDER) field.set({ x, y }, CLAIMED_FAST);
    }
  }
  calls.length = 0;
  renderer.render(field, undefined, undefined, undefined, undefined, true, fx);
  return calls.filter(({ name }) => name === 'fillRect').slice(0, 160 * 120);
}

/** The cells' edges the renderer had when its canvas was always the logical size times the devicePixelRatio. */
const edgeAt = (cell: number, scale: number): number => Math.round(cell * 4 * scale) / scale;

function expectCells(cells: Call[], scaleX: number, scaleY: number): void {
  expect(cells).toHaveLength(160 * 120);
  const wrong = cells.filter(({ args }, i) => {
    const x = i % 160;
    const y = Math.floor(i / 160);
    const [left, top] = [edgeAt(x, scaleX), edgeAt(y, scaleY)];
    return [left, top, edgeAt(x + 1, scaleX) - left, edgeAt(y + 1, scaleY) - top].some((want, n) => want !== args[n]);
  });
  expect(wrong).toEqual([]);
}

const shakenBy = (x: number, y: number): FxFrame => ({
  shake: { x, y },
  lineGlows: [],
  lineBreak: null,
  sparks: [],
  popups: [],
  splitBanner: null,
  claimTags: [],
  stageTitle: null,
  startCue: null,
  surgeRings: [],
  missReason: null,
  fillReveal: null,
  flash: { kind: 'none', intensity: 0, center: null },
}) as unknown as FxFrame;

describe('Renderer.setBackingSize()', () => {
  it('draws a small board as ever at a fractional devicePixelRatio, at first and after a large one', () => {
    const { calls, sizes, canvas } = recorder();
    const renderer = new Renderer(canvas);
    const check = (): void => {
      expect(sizes.slice(-2)).toEqual(['width 1665', 'height 1248']);
      const transforms = calls.filter(({ name }) => name === 'setTransform');
      expect(transforms[transforms.length - 1].args).toEqual([DPR, 0, 0, DPR, 0, 0]);
      expectCells(drawCells(renderer, calls), DPR, DPR);
    };
    check();
    renderer.setBackingSize(backingSizeFor({ width: 880, height: 659 }, DPR));
    expect(sizes.slice(-2)).toEqual(['width 2289', 'height 1714']);
    calls.length = 0;
    renderer.setBackingSize(standardBackingSize(DPR));
    check();
  });

  it('snaps columns and rows to the pixels of a large board, each by its own scale', () => {
    const { calls, canvas } = recorder();
    const renderer = new Renderer(canvas);
    const size = backingSizeFor({ width: 880, height: 659 }, 1);
    renderer.setBackingSize(size);
    const cells = drawCells(renderer, calls);
    expectCells(cells, 880 / 640, 659 / 480);
    const [, top, , height] = cells[cells.length - 1].args;
    expect((top + height) * size.scaleY).toBeCloseTo(659, 9);
  });

  it('leaves the canvas alone at the size it has', () => {
    const { calls, sizes, canvas } = recorder();
    const renderer = new Renderer(canvas);
    renderer.setBackingSize(backingSizeFor({ width: 880, height: 659 }, 1));
    calls.length = 0;
    sizes.length = 0;
    renderer.setBackingSize(backingSizeFor({ width: 880, height: 659 }, 1));
    expect(sizes).toEqual([]);
    expect(calls).toEqual([]);
  });

  it('shakes a large board by whole pixels, and a small one by the shake itself', () => {
    const { calls, canvas } = recorder();
    const renderer = new Renderer(canvas);
    const shakenTo = (): number[] => {
      drawCells(renderer, calls, shakenBy(1.3, -2.1));
      return calls.find(({ name }) => name === 'translate')!.args;
    };
    expect(shakenTo()).toEqual([1.3, -2.1]);
    const { scaleX, scaleY } = backingSizeFor({ width: 880, height: 659 }, 1);
    renderer.setBackingSize(backingSizeFor({ width: 880, height: 659 }, 1));
    // 1.3 * 1.375 = 1.79 and -2.1 * 1.373 = -2.88
    expect(shakenTo()).toEqual([2 / scaleX, -3 / scaleY]);
  });

  it('gives the cells of a line to a large board as its whole pixels, shaken or not, and to a small one as ever', () => {
    const { calls, canvas } = recorder();
    const renderer = new Renderer(canvas);
    const line = [
      [30, 60],
      [31, 60],
      [90, 113],
    ];
    const field = new Field();
    for (const [x, y] of line) field.set({ x, y }, LINE);
    // Every other call drawing the field is for the border.
    const drawnFor = (fx?: FxFrame): Call[] => {
      calls.length = 0;
      renderer.render(field, undefined, undefined, undefined, undefined, true, fx);
      const from = calls.findIndex(({ name }) => name === 'fillRect');
      return calls.slice(from, calls.findIndex(({ name }) => name === 'strokeRect'));
    };

    const small = drawnFor(shakenBy(1.3, -2.1));
    expect(small.some(({ name }) => name === 'setTransform')).toBe(false);
    for (const [x, y] of line) {
      const [left, top] = [edgeAt(x, DPR), edgeAt(y, DPR)];
      expect(small).toContainEqual({ name: 'fillRect', args: [left, top, edgeAt(x + 1, DPR) - left, edgeAt(y + 1, DPR) - top] });
    }

    const [scaleX, scaleY] = [880 / 640, 659 / 480];
    renderer.setBackingSize(backingSizeFor({ width: 880, height: 659 }, 1));
    // The shake as in the test above.
    for (const [fx, moveX, moveY] of [[undefined, 0, 0], [shakenBy(1.3, -2.1), 2, -3]] as const) {
      const large = drawnFor(fx);
      const cells = line.flatMap(([x, y]) => {
        const [left, top] = [Math.round(x * 4 * scaleX), Math.round(y * 4 * scaleY)];
        const size = [Math.round((x + 1) * 4 * scaleX) - left, Math.round((y + 1) * 4 * scaleY) - top];
        return [
          { name: 'setTransform', args: [1, 0, 0, 1, 0, 0] },
          { name: 'fillRect', args: [left + moveX, top + moveY, ...size] },
          { name: 'setTransform', args: [scaleX, 0, 0, scaleY, moveX, moveY] },
        ];
      });
      const at = large.flatMap(({ name }, i) => (name === 'setTransform' ? [i] : []));
      expect(at).toHaveLength(2 * line.length);
      expect(line.flatMap((_, i) => large.slice(at[2 * i], at[2 * i + 1] + 1))).toEqual(cells);
    }
  });

  it('gives the glow of a closed line to a large board as whole pixels too, and to a small one as ever', () => {
    const cells = [
      { x: 30, y: 60 },
      { x: 90, y: 113 },
    ];
    const drawnAt = (transform: object, wholePixels: boolean): Call[] => {
      const { calls, canvas } = recorder();
      const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
      ctx.getTransform = () => transform as DOMMatrix;
      drawLineGlows(ctx, [{ cells, intensity: 1, extendToEdges: false }], wholePixels);
      return calls.filter(({ name }) => name === 'fillRect' || name === 'setTransform');
    };
    // A cell and a quarter of one around it: 6 logical px.
    expect(drawnAt({}, false)).toEqual(cells.map(({ x, y }) => ({ name: 'fillRect', args: [x * 4 - 1, y * 4 - 1, 6, 6] })));

    const [scaleX, scaleY] = [880 / 640, 659 / 480];
    const [identity, ...large] = drawnAt({ a: scaleX, d: scaleY, e: 2, f: -3 }, true);
    expect(identity).toEqual({ name: 'setTransform', args: [1, 0, 0, 1, 0, 0] });
    expect(large).toHaveLength(cells.length);
    large.forEach(({ args: [left, top, width, height] }, i) => {
      const { x, y } = cells[i];
      expect([left, top, width, height].every(Number.isInteger)).toBe(true);
      // Every edge on the pixel nearest to its exact place, the board's shake included.
      expect(Math.abs(left - ((x * 4 - 1) * scaleX + 2))).toBeLessThanOrEqual(0.5);
      expect(Math.abs(top - ((y * 4 - 1) * scaleY - 3))).toBeLessThanOrEqual(0.5);
      expect(Math.abs(left + width - ((x * 4 + 5) * scaleX + 2))).toBeLessThanOrEqual(0.5);
      expect(Math.abs(top + height - ((y * 4 + 5) * scaleY - 3))).toBeLessThanOrEqual(0.5);
    });
  });

  it('scales the fixed glows', () => {
    const { blurs, canvas } = recorder();
    const renderer = new Renderer(canvas);
    const glows = (): number[] => {
      blurs.length = 0;
      renderer.render(new Field(), { x: 80, y: 0 });
      return [...new Set(blurs)].sort((a, b) => a - b);
    };
    const plain = glows();
    expect(plain).toContain(GLOW_BLUR_FIELD_EDGE);
    expect(plain).toContain(MARKER_GLOW_BLUR);
    setGlowScale(1.5);
    expect(glows()).toEqual(plain.map((blur) => blur * 1.5));
  });
});
