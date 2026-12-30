// The part of the versus board that changes only with a claim: background,
// territories, frame and the lines between areas, on a canvas of its own in
// whole canvas pixels.
//
// The faint grid and the frame's glow are too slow to draw with every claim,
// so they are drawn once, as three images of the board: all empty, all of
// player 1 and all of player 2. A cell is then copied from its owner's image —
// or filled with the owner's color where the frame's glow does not reach, the
// quicker way — and only the cells around those that changed are painted at all.
import { CANVAS_HEIGHT, CANVAS_WIDTH, COLOR_BACKGROUND, COLOR_BORDER } from '../../config';
import { BOARD_CELLS, BOARD_HEIGHT, BOARD_WIDTH, EMPTY, PLAYER_IDS } from '../core/rules';
import { PLAYER_COLORS } from './theme';
import { BOARD_UNITS_WIDTH, CELL_UNITS } from './units';

/** No cell has this value: what is on the canvas is not known. */
const UNKNOWN = 255;
const LINE_UNITS = 6;
const FRAME_UNITS = 10;
const FRAME_GLOW_UNITS = 12;
/** The cells from the edge the frame and its glow can reach. The glow ends at 1.5 times its blur; 2 leaves room. */
const FRAME_CELLS = Math.ceil((FRAME_UNITS + 2 * FRAME_GLOW_UNITS) / CELL_UNITS);

/** The columns of a row to paint, both included; none when first > last. */
interface Span {
  first: number;
  last: number;
}

export class BoardPainter {
  readonly image = document.createElement('canvas');
  private readonly ctx = contextOf(this.image);
  /** The cells as they are on the canvas. */
  private readonly painted = new Uint8Array(BOARD_CELLS).fill(UNKNOWN);
  /** The images to copy cells from: empty, player 1, player 2. */
  private sources: HTMLCanvasElement[] = [];
  /** Cell edges on whole pixels, so neighboring cells never show a seam. */
  private left: number[] = [];
  private top: number[] = [];

  /** Whether the image has this size (canvas pixels); if not, paint() makes it anew. */
  isSized(width: number, height: number): boolean {
    return this.sources.length > 0 && this.image.width === width && this.image.height === height;
  }

  /** Lets go of the images, four of the canvas's size; paint() makes them anew. */
  release(): void {
    if (this.sources.length === 0) return;
    // An empty canvas gives its memory back now, not when it is collected.
    for (const canvas of [this.image, ...this.sources]) canvas.width = 0;
    this.sources = [];
  }

  /** Brings the image up to `cells` (Match.cells). `rowPx`: canvas pixels to a logical px down the board. */
  paint(cells: Uint8Array, width: number, height: number, rowPx = height / CANVAS_HEIGHT): void {
    if (!this.isSized(width, height)) this.resize(width, height, rowPx);
    const { ctx, left, top, painted } = this;
    const changed = changedSpans(painted, cells);
    painted.set(cells);

    // A line lies half on each side of an edge, so a changed cell shows on all
    // those around it; and a line on any of these starts one cell farther out.
    const spans = widened(changed, 1);
    for (const id of [EMPTY, ...PLAYER_IDS] as const) {
      if (id !== EMPTY) ctx.fillStyle = PLAYER_COLORS[id];
      spans.forEach(({ first, last }, y) => {
        for (let x = first; x <= last; x++) {
          if (sourceOf(cells[y * BOARD_WIDTH + x]) !== id) continue;
          const from = x;
          while (x < last && sourceOf(cells[y * BOARD_WIDTH + x + 1]) === id) x++;
          this.paintRun(id, y, from, x + 1);
        }
      });
    }

    ctx.fillStyle = COLOR_BORDER;
    const thickness = pixels(LINE_UNITS, width);
    const half = Math.floor(thickness / 2);
    widened(changed, 2).forEach(({ first, last }, y) => {
      if (y < 1 || y > BOARD_HEIGHT - 2) return;
      for (let x = Math.max(1, first); x <= Math.min(BOARD_WIDTH - 2, last); x++) {
        const here = cells[y * BOARD_WIDTH + x];
        if (x < BOARD_WIDTH - 2 && cells[y * BOARD_WIDTH + x + 1] !== here) {
          ctx.fillRect(left[x + 1] - half, top[y] - half, thickness, top[y + 1] - top[y] + thickness);
        }
        if (y < BOARD_HEIGHT - 2 && cells[(y + 1) * BOARD_WIDTH + x] !== here) {
          ctx.fillRect(left[x] - half, top[y + 1] - half, left[x + 1] - left[x] + thickness, thickness);
        }
      }
    });
  }

  /** Cells `from` to before `to` of row `y`, all of `id`, whose color is the fill style. */
  private paintRun(id: number, y: number, from: number, to: number): void {
    const { ctx, left, top } = this;
    const height = top[y + 1] - top[y];
    const copy = (first: number, end: number): void => {
      const width = left[end] - left[first];
      if (first < end) ctx.drawImage(this.sources[id], left[first], top[y], width, height, left[first], top[y], width, height);
    };
    const plain = id !== EMPTY && y >= FRAME_CELLS && y < BOARD_HEIGHT - FRAME_CELLS;
    // What of the run is clear of the glow at the left and at the right.
    const first = plain ? clamp(FRAME_CELLS, from, to) : to;
    const end = plain ? clamp(BOARD_WIDTH - FRAME_CELLS, first, to) : to;
    copy(from, first);
    if (first < end) ctx.fillRect(left[first], top[y], left[end] - left[first], height);
    copy(end, to);
  }

  private resize(width: number, height: number, rowPx: number): void {
    // First, or the images of the old size are held along with those of the new.
    this.release();
    this.image.width = width;
    this.image.height = height;
    // The copies are of whole pixels, one to one.
    this.ctx.imageSmoothingEnabled = false;
    this.painted.fill(UNKNOWN);
    this.left = pixelEdges(BOARD_WIDTH, width);
    this.top = pixelEdges(BOARD_HEIGHT, height);
    this.sources = [null, PLAYER_COLORS[1], PLAYER_COLORS[2]].map((territory) => this.makeSource(width, height, rowPx, territory));
    // A browser puts drawing off until the image is used: now, not at the first claim.
    for (const source of this.sources) this.ctx.drawImage(source, 0, 0, width, height, 0, 0, width, height);
  }

  /** The whole board held by one player (or empty), under the frame and its glow. */
  private makeSource(width: number, height: number, rowPx: number, territory: string | null): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = contextOf(canvas);
    ctx.fillStyle = COLOR_BACKGROUND;
    ctx.fillRect(0, 0, width, height);
    // The same faint grid as in single play: a stripe every 4 logical px.
    ctx.fillStyle = 'rgba(255, 255, 255, 0.028)';
    const columnPx = width / CANVAS_WIDTH;
    for (let x = 0; x < CANVAS_WIDTH; x += 4) ctx.fillRect(x * columnPx, 0, 2 * columnPx, height);
    for (let y = 0; y < CANVAS_HEIGHT; y += 4) ctx.fillRect(0, y * rowPx, width, 2 * rowPx);
    if (territory !== null) {
      const { left, top } = this;
      ctx.fillStyle = territory;
      ctx.fillRect(left[1], top[1], left[BOARD_WIDTH - 1] - left[1], top[BOARD_HEIGHT - 1] - top[1]);
    }
    ctx.fillStyle = COLOR_BORDER;
    ctx.shadowColor = COLOR_BORDER;
    ctx.shadowBlur = (FRAME_GLOW_UNITS * width) / BOARD_UNITS_WIDTH;
    const frame = pixels(FRAME_UNITS, width);
    ctx.fillRect(0, 0, width, frame);
    ctx.fillRect(0, height - frame, width, frame);
    ctx.fillRect(0, 0, frame, height);
    ctx.fillRect(width - frame, 0, frame, height);
    return canvas;
  }
}

/** Which of the images shows a cell. The border's cells are on the empty one. */
function sourceOf(cell: number): number {
  return cell === 1 || cell === 2 ? cell : EMPTY;
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

/** Board units as whole canvas pixels, one at least. */
function pixels(units: number, width: number): number {
  return Math.max(1, Math.round((units * width) / BOARD_UNITS_WIDTH));
}

/** The left edge of every cell (and the right edge of the last), on whole pixels. */
function pixelEdges(cells: number, size: number): number[] {
  return Array.from({ length: cells + 1 }, (_, i) => Math.round((i * size) / cells));
}

/** For each row, from the first cell that differs to the last. */
function changedSpans(before: Uint8Array, after: Uint8Array): Span[] {
  return Array.from({ length: BOARD_HEIGHT }, (_, y) => {
    const span: Span = { first: BOARD_WIDTH, last: -1 };
    for (let x = 0; x < BOARD_WIDTH; x++) {
      if (before[y * BOARD_WIDTH + x] === after[y * BOARD_WIDTH + x]) continue;
      if (span.last < 0) span.first = x;
      span.last = x;
    }
    return span;
  });
}

/** The spans with everything up to `cells` away in any direction. */
function widened(spans: readonly Span[], cells: number): Span[] {
  return spans.map((_, y) => {
    const near = spans.slice(Math.max(0, y - cells), y + cells + 1).filter(({ last }) => last >= 0);
    if (near.length === 0) return { first: BOARD_WIDTH, last: -1 };
    return {
      first: Math.max(0, Math.min(...near.map(({ first }) => first)) - cells),
      last: Math.min(BOARD_WIDTH - 1, Math.max(...near.map(({ last }) => last)) + cells),
    };
  });
}

function contextOf(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Failed to get 2D context for the versus board');
  return ctx;
}
