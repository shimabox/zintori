import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mulberry32 } from '../../core/rng';
import { VersusController } from '../controller';
import { Bot } from '../core/bot';
import { LEVELS } from '../core/levels';
import { Match } from '../core/match';
import { BOARD_HEIGHT, BOARD_WIDTH, EMPTY, cellAt } from '../core/rules';
import { BoardPainter } from './boardPainter';
import { VersusRenderer } from './renderer';
import type { TextStamps } from './textStamps';
import { PLAYER_COLORS } from './theme';

// A canvas that keeps what fillRect() and drawImage() leave in each pixel, as
// a number for the color: enough to tell what is where. A shadow is a color of
// its own over whatever is under it, as far as a real one reaches. What is not
// drawn exactly (half pixels, one color showing through another) is compared
// in a browser, not here.
const colors: string[] = [''];
const colorNumber = (color: string): number => {
  if (!colors.includes(color)) colors.push(color);
  return colors.indexOf(color);
};

class FakeCanvas {
  pixels = new Uint8Array(0);
  /** Pixels filled since the last look. */
  filled = 0;
  fillStyle = '';
  shadowBlur = 0;
  private size = { width: 0, height: 0 };

  get width(): number {
    return this.size.width;
  }
  set width(width: number) {
    this.clear(width, this.size.height);
  }
  get height(): number {
    return this.size.height;
  }
  set height(height: number) {
    this.clear(this.size.width, height);
  }
  getContext(): FakeCanvas {
    return this;
  }
  /** Only from the same place, one to one. */
  drawImage(from: FakeCanvas, x: number, y: number, width: number, height: number, ...to: number[]): void {
    expect(to).toEqual([x, y, width, height]);
    this.eachRow(x, y, width, height, (at, end) => this.pixels.set(from.pixels.subarray(at, end), at));
  }
  fillRect(left: number, top: number, width: number, height: number): void {
    const reach = Math.floor(this.shadowBlur * 1.5);
    if (reach > 0) {
      this.eachRow(left - reach, top - reach, width + 2 * reach, height + 2 * reach, (at, end) => {
        for (let i = at; i < end; i++) {
          const under = colors[this.pixels[i]];
          if (!under.startsWith('glow')) this.pixels[i] = colorNumber(`glow on ${under}`);
        }
      });
    }
    this.eachRow(left, top, width, height, (at, end) => this.pixels.fill(colorNumber(this.fillStyle), at, end));
  }
  private eachRow(left: number, top: number, width: number, height: number, row: (at: number, end: number) => void): void {
    const from = Math.max(0, left);
    const length = Math.min(this.size.width, left + width) - from;
    for (let y = Math.max(0, top); y < Math.min(this.size.height, top + height); y++) {
      row(y * this.size.width + from, y * this.size.width + from + length);
      this.filled += length;
    }
  }
  private clear(width: number, height: number): void {
    this.size = { width, height };
    this.pixels = new Uint8Array(width * height);
  }
}

type Size = [width: number, height: number];
const SMALL: Size = [384, 288];
const LARGE: Size = [768, 576];

const canvasOf = (painter: BoardPainter): FakeCanvas => painter.image as unknown as FakeCanvas;

/** What a painter that has drawn nothing else makes of these cells. */
function afresh(cells: Uint8Array, size: Size): Uint8Array {
  const painter = new BoardPainter();
  painter.paint(cells, ...size);
  return canvasOf(painter).pixels;
}

/** The cells after each claim of a match between two CPU players. */
function claimsOf(seed: number): Uint8Array[] {
  const match = new Match(mulberry32(seed));
  const players = [new Bot(1, LEVELS.hard, mulberry32(seed + 1)), new Bot(2, LEVELS.normal, mulberry32(seed + 2))];
  const boards: Uint8Array[] = [];
  while (match.result === null) {
    match.step(players[0].decide(match), players[1].decide(match));
    if (match.drainEvents().some(({ type }) => type === 'claim')) boards.push(match.cells.slice());
  }
  return boards;
}

/** Equal, without printing a board where it is not. */
const same = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && !a.some((value, i) => value !== b[i]);

beforeEach(() => {
  vi.stubGlobal('document', { createElement: () => new FakeCanvas() });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('BoardPainter', () => {
  const EMPTY_BOARD = new Match(mulberry32(1)).cells;
  const boards = claimsOf(6);
  const LAST = boards[boards.length - 1];

  it('shows every claim of a match as if the whole board were painted for it', () => {
    expect(boards.length).toBeGreaterThan(8);
    const painter = new BoardPainter();
    for (const cells of boards) {
      painter.paint(cells, ...SMALL);
      expect(same(canvasOf(painter).pixels, afresh(cells, SMALL))).toBe(true);
    }
  });

  it('leaves nothing of a match on the empty board of the next', () => {
    const painter = new BoardPainter();
    painter.paint(LAST, ...SMALL);
    expect(same(canvasOf(painter).pixels, afresh(EMPTY_BOARD, SMALL))).toBe(false);
    painter.paint(EMPTY_BOARD, ...SMALL);
    expect(same(canvasOf(painter).pixels, afresh(EMPTY_BOARD, SMALL))).toBe(true);
  });

  it('paints the board anew at another size, and back', () => {
    const painter = new BoardPainter();
    for (const size of [SMALL, LARGE, SMALL]) {
      expect(painter.isSized(...size)).toBe(false);
      painter.paint(LAST, ...size);
      expect(painter.isSized(...size)).toBe(true);
      expect(same(canvasOf(painter).pixels, afresh(LAST, size))).toBe(true);
    }
  });

  it('holds no image once released, and paints the board anew after that', () => {
    const canvases: FakeCanvas[] = [];
    vi.stubGlobal('document', {
      createElement: () => {
        canvases.push(new FakeCanvas());
        return canvases[canvases.length - 1];
      },
    });
    const painter = new BoardPainter();
    for (let round = 0; round < 3; round++) {
      painter.paint(LAST, ...SMALL);
      expect(same(canvasOf(painter).pixels, afresh(LAST, SMALL))).toBe(true);
      canvases.length = 0;
      painter.release();
      painter.release();
      expect(painter.isSized(...SMALL)).toBe(false);
      expect(canvasOf(painter).pixels).toHaveLength(0);
    }
    // The three it copies from as well.
    painter.paint(LAST, ...SMALL);
    expect(canvases).toHaveLength(3);
    painter.release();
    expect(canvases.every(({ pixels }) => pixels.length === 0)).toBe(true);
  });

  it('holds no image of the old size while it makes those of the new, and shows the whole board after each change', () => {
    const steps = [SMALL, LARGE, SMALL, LARGE].map((size, i) => ({ size, cells: boards[i + 4], whole: afresh(boards[i + 4], size) }));
    const canvases: FakeCanvas[] = [];
    const held = (): number => canvases.reduce((sum, { pixels }) => sum + pixels.length, 0);
    let most = 0;
    vi.stubGlobal('document', {
      createElement: () => {
        most = Math.max(most, held());
        canvases.push(new FakeCanvas());
        return canvases[canvases.length - 1];
      },
    });
    const painter = new BoardPainter();
    for (const { size, cells, whole } of steps) {
      most = 0;
      painter.paint(cells, ...size);
      // The board and the three it copies from; one fewer when the last of them is begun.
      const pixels = size[0] * size[1];
      expect(held()).toBe(4 * pixels);
      expect(most).toBe(3 * pixels);
      expect(same(canvasOf(painter).pixels, whole)).toBe(true);
    }
  });

  it('keeps the frame\'s glow on territory, all of it', () => {
    const cells = EMPTY_BOARD.map((cell) => (cell === EMPTY ? 1 : cell));
    const painter = new BoardPainter();
    painter.paint(EMPTY_BOARD, ...LARGE);
    painter.paint(cells, ...LARGE);
    const { pixels } = canvasOf(painter);
    const [width, height] = LARGE;
    // The frame is 7 pixels here, and its glow reaches 12 farther.
    for (let y = 20; y < height - 20; y += 9) {
      const row = Array.from(pixels.subarray(y * width, (y + 1) * width), (n) => colors[n]);
      for (const side of [row, row.slice().reverse()]) {
        expect(side.slice(12, 19).every((color) => color === `glow on ${PLAYER_COLORS[1]}`)).toBe(true);
        expect(side.slice(19, width / 2).every((color) => color === PLAYER_COLORS[1])).toBe(true);
      }
    }
  });

  it('draws every line within a pixel of its exact place and thickness, at any size', () => {
    // Rounded: the edge it is on, its thickness, and half of that.
    const LINE_COLOR = '#00ff41';
    const LINE_SHARE = 6 / 1152; // of the board's width
    const stripes = (across: boolean): Uint8Array =>
      EMPTY_BOARD.map((_, cell) => {
        const x = cell % BOARD_WIDTH;
        const y = Math.floor(cell / BOARD_WIDTH);
        return x < 1 || y < 1 || x > BOARD_WIDTH - 2 || y > BOARD_HEIGHT - 2 ? EMPTY_BOARD[cell] : 1 + ((across ? x : y) % 2);
      });
    // Only where the lines go is looked at: nothing is drawn, which takes long at these sizes.
    const canvasThatTells = (tell: FakeCanvas['fillRect']): object => {
      const canvas = { fillStyle: '', getContext: () => canvas, drawImage: () => {}, fillRect: tell };
      return canvas;
    };
    for (const [width, height] of [[860, 644], [1280, 960], [1920, 1440]]) {
      for (const across of [true, false]) {
        const lines = new Map<number, number>();
        vi.stubGlobal('document', {
          createElement: () =>
            canvasThatTells(function (this: { fillStyle: string }, left, top, w, h) {
              if (this.fillStyle === LINE_COLOR) lines.set(across ? left : top, across ? w : h);
            }),
        });
        const painter = new BoardPainter();
        // The frame is of the lines' color too, but drawn only on the images made first.
        painter.paint(new Uint8Array(EMPTY_BOARD.length), width, height);
        lines.clear();
        painter.paint(stripes(across), width, height);
        const [cells, size] = across ? [BOARD_WIDTH, width] : [BOARD_HEIGHT, height];
        const drawn = [...lines].sort(([a], [b]) => a - b);
        // Every edge between two cells inside the border.
        expect(drawn).toHaveLength(cells - 3);
        drawn.forEach(([from, thickness], i) => {
          const where = `${width}x${height} ${across ? 'column' : 'row'} ${i + 2}`;
          expect(Math.abs(from + thickness / 2 - ((i + 2) * size) / cells), where).toBeLessThanOrEqual(1);
          expect(Math.abs(thickness - LINE_SHARE * width), where).toBeLessThanOrEqual(1);
        });
      }
    }
  });

  it('spreads the grid down the board by the scale it is given', () => {
    // The stripes across the board are the fills as wide as it, under everything else.
    const rowsOf = (rowPx?: number): number[] => {
      const tops: number[] = [];
      vi.stubGlobal('document', {
        createElement: () => {
          const canvas = new FakeCanvas();
          const fillRect = canvas.fillRect.bind(canvas);
          canvas.fillRect = (left, top, w, h) => {
            if (canvas.fillStyle.startsWith('rgba') && w === 1665) tops.push(top);
            else fillRect(left, top, w, h);
          };
          return canvas;
        },
      });
      new BoardPainter().paint(EMPTY_BOARD, 1665, 1248, rowPx);
      return tops.slice(0, 120);
    };
    expect(rowsOf()).toEqual(Array.from({ length: 120 }, (_, i) => i * 4 * (1248 / 480)));
    expect(rowsOf(1665 / 640)).toEqual(Array.from({ length: 120 }, (_, i) => i * 4 * (1665 / 640)));
  });

  it('paints around the cells that changed, and no others', () => {
    const painter = new BoardPainter();
    painter.paint(EMPTY_BOARD, ...SMALL);
    const canvas = canvasOf(painter);
    canvas.filled = 0;
    painter.paint(EMPTY_BOARD, ...SMALL);
    expect(canvas.filled).toBe(0);
    const cells = EMPTY_BOARD.slice();
    cells[cellAt(40, 30)] = 1;
    painter.paint(cells, ...SMALL);
    // The cell and the eight around it, and the four lines.
    const cellPixels = (SMALL[0] / BOARD_WIDTH) ** 2;
    expect(canvas.filled).toBeGreaterThanOrEqual(9 * cellPixels);
    expect(canvas.filled).toBeLessThan(15 * cellPixels);
    expect(same(canvas.pixels, afresh(cells, SMALL))).toBe(true);
  });
});

describe('VersusRenderer', () => {
  /** A renderer on a canvas that takes any call, and the board it last put there. */
  function setup() {
    const shown: { board: Uint8Array | null } = { board: null };
    let first = true;
    const calls: Record<string | symbol, unknown> = { drawImage: draw, getTransform: () => ({ a: 1, d: 1 }) };
    const ctx = new Proxy(
      {},
      {
        get: (_, name) => calls[name] ?? (() => {}),
        set: () => true,
      }
    );
    function draw(image: FakeCanvas): void {
      if (first) shown.board = image.pixels.slice();
      first = false;
    }
    const canvas = { width: SMALL[0], height: SMALL[1], getContext: () => ctx };
    const stamps = {
      get: () => ({ image: new FakeCanvas(), width: 1, height: 1 }),
      drawAhead: () => {},
    } as unknown as TextStamps;
    const renderer = new VersusRenderer(canvas as unknown as HTMLCanvasElement, stamps);
    const controller = new VersusController({ playSound: () => {}, measureText: () => 1, textScale: () => 1, onGo: () => {}, onDecided: () => {} });
    const render = (): Uint8Array => {
      first = true;
      const { match, phase, age, boardVersion, glide, wispTail, fx } = controller;
      renderer.render({ match, phase, age, boardVersion, glide, wispTail, fx, goalBeside: false, small: false, reducedMotion: false });
      return shown.board!;
    };
    const start = (): void => controller.start({ seed: 33, level: 'normal', autopilot: true, counted: false });
    const playOut = (): void => {
      while (controller.phase === 'play') controller.tick(() => ({ dx: 0, dy: 0, confirm: false }));
    };
    return { canvas, renderer, controller, render, start, playOut };
  }

  it('paints the territories again for a canvas of another size, with no claim in between', () => {
    const { canvas, renderer, controller, render, start, playOut } = setup();
    start();
    playOut();
    render();
    render();
    expect(renderer.getBoardPaints()).toBe(1);
    [canvas.width, canvas.height] = LARGE;
    expect(same(render(), afresh(controller.match.cells, LARGE))).toBe(true);
    expect(renderer.getBoardPaints()).toBe(2);
    [canvas.width, canvas.height] = SMALL;
    expect(same(render(), afresh(controller.match.cells, SMALL))).toBe(true);
  });

  it('starts another match on an empty board', () => {
    const { controller, render, start, playOut } = setup();
    start();
    const empty = render();
    playOut();
    expect(same(render(), empty)).toBe(false);
    start();
    expect(controller.match.cells.filter((cell) => cell === 1 || cell === 2)).toHaveLength(0);
    expect(same(render(), empty)).toBe(true);
  });
});
