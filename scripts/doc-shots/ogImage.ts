// The picture shown when the site's URL is shared (public/og-image.png): a
// run on the screen, with a dark board and the title ZINTORI laid over it.
// The board and the title are added to the page's DOM once the run is in
// place (the game's code is not touched, and nothing is loaded from outside):
// the title is drawn from the cell grid below, not from a font.
import type { Page } from '@playwright/test';
import { CANVAS_HEIGHT, CANVAS_WIDTH, GRID_WIDTH } from '../../src/config';

/** The board under the title (CSS px; the picture is taken at device scale 1, so image px too). */
export const OG_BOARD = { x: 258, y: 337, width: 684, height: 164, radius: 24 } as const;
/** Near-black, letting about 40% of the field below show through. */
const OG_BOARD_COLOR = 'rgba(8, 16, 36, 0.62)';

/** The title's top left corner and the side of one of its cells (CSS px). */
const OG_TITLE = { x: 306, y: 377, cell: 10.5 } as const;
const OG_TITLE_COLOR = 'rgb(0, 255, 65)';
/** Cells per letter across: 7 drawn and one for the gap. */
const LETTER_COLUMNS = 8;

// Each letter of ZINTORI, 8 columns by 7 rows ('#' a cell drawn).
const LETTERS: readonly (readonly string[])[] = [
  ['#######.', '....###.', '...###..', '..###...', '.###....', '###.....', '#######.'], // Z
  ['.######.', '...##...', '...##...', '...##...', '...##...', '...##...', '.######.'], // I
  ['##...##.', '###..##.', '####.##.', '##.####.', '##..###.', '##...##.', '##...##.'], // N
  ['.######.', '...##...', '...##...', '...##...', '...##...', '...##...', '...##...'], // T
  ['.#####..', '##...##.', '##...##.', '##...##.', '##...##.', '##...##.', '.#####..'], // O
  ['######..', '##...##.', '##...##.', '##..###.', '#####...', '##.###..', '##..###.'], // R
  ['.######.', '...##...', '...##...', '...##...', '...##...', '...##...', '.######.'], // I
];

/** The title as SVG rectangles, one per cell, in the title's own coordinates. */
function titleRects(): string {
  const rects: string[] = [];
  LETTERS.forEach((rows, letter) => {
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        if (row[x] !== '#') continue;
        const left = (letter * LETTER_COLUMNS + x) * OG_TITLE.cell;
        rects.push(`<rect x="${left}" y="${y * OG_TITLE.cell}" width="${OG_TITLE.cell}" height="${OG_TITLE.cell}"/>`);
      }
    });
  });
  return rects.join('');
}

function overlayHtml(): string {
  const width = LETTERS.length * LETTER_COLUMNS * OG_TITLE.cell;
  const height = 7 * OG_TITLE.cell;
  const b = OG_BOARD;
  const board = `<div style="position:absolute;left:${b.x}px;top:${b.y}px;width:${b.width}px;height:${b.height}px;border-radius:${b.radius}px;background:${OG_BOARD_COLOR}"></div>`;
  // The glow: the title's own color, fading out about 30px from its edges.
  const glow = `drop-shadow(0 0 4px ${OG_TITLE_COLOR}) drop-shadow(0 0 12px rgba(0, 255, 65, 0.55))`;
  const title =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" shape-rendering="crispEdges" ` +
    `style="position:absolute;left:${OG_TITLE.x}px;top:${OG_TITLE.y}px;overflow:visible;filter:${glow}" fill="${OG_TITLE_COLOR}">${titleRects()}</svg>`;
  return `<div id="og-overlay" style="position:fixed;left:0;top:0;width:100vw;height:100vh;z-index:2147483647;pointer-events:none">${board}${title}</div>`;
}

/** Lays the board and the title over the page. The clock is not moved. */
export async function addOgOverlay(page: Page): Promise<void> {
  await page.evaluate(`(() => { document.body.insertAdjacentHTML('beforeend', ${JSON.stringify(overlayHtml())}); return true; })()`);
}

/**
 * How far around the board (field cells) a Wisp must keep clear: the
 * widest the Wisp is drawn (its head's flash, 0.95 cells, with a 2.2-cell
 * blur) and a little more.
 */
const WISP_CLEARANCE_CELLS = 4;

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

type Pt = { x: number; y: number };

/** Whether the segment from `a` to `b` touches `box` (Liang–Barsky clipping). */
function segmentTouches(a: Pt, b: Pt, box: Box): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const edges: Array<[number, number]> = [
    [-dx, a.x - box.left],
    [dx, box.right - a.x],
    [-dy, a.y - box.top],
    [dy, box.bottom - a.y],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return false;
    } else {
      const t = q / p;
      if (p < 0) t0 = Math.max(t0, t);
      else t1 = Math.min(t1, t);
      if (t0 > t1) return false;
    }
  }
  return true;
}

/**
 * The canvas's drawing area on the screen (CSS px): its box without the
 * border and padding, where the field's coordinates are laid.
 */
const CANVAS_CONTENT_BOX = `(() => {
  const el = document.getElementById('game-canvas');
  const r = el.getBoundingClientRect();
  const s = getComputedStyle(el);
  const px = (v) => parseFloat(v) || 0;
  const left = px(s.borderLeftWidth) + px(s.paddingLeft);
  const right = px(s.borderRightWidth) + px(s.paddingRight);
  const top = px(s.borderTopWidth) + px(s.paddingTop);
  const bottom = px(s.borderBottomWidth) + px(s.paddingBottom);
  return { left: r.left + left, top: r.top + top, width: r.width - left - right, height: r.height - top - bottom };
})()`;

/**
 * Fails unless the last frame drew at least one Wisp ribbon and every
 * ribbon, head and tail, lies outside the board (grown by the Wisp's
 * clearance) on the screen.
 */
export async function expectWispsClearOfBoard(page: Page): Promise<void> {
  const drawn = await page.evaluate<{ ribbons: Pt[][]; canvas: { left: number; top: number; width: number; height: number } }>(
    `(() => ({ ribbons: window.__game__.getWispRibbons(), canvas: ${CANVAS_CONTENT_BOX} }))()`
  );
  const { canvas } = drawn;
  const sx = canvas.width / CANVAS_WIDTH;
  const sy = canvas.height / CANVAS_HEIGHT;
  const ribbons = drawn.ribbons.filter((r) => r.length > 0).map((r) => r.map((p) => ({ x: canvas.left + p.x * sx, y: canvas.top + p.y * sy })));
  if (ribbons.length === 0) throw new Error('og-image: no Wisp ribbon drawn on the last frame');
  const pad = (WISP_CLEARANCE_CELLS * canvas.width) / GRID_WIDTH;
  const box: Box = { left: OG_BOARD.x - pad, top: OG_BOARD.y - pad, right: OG_BOARD.x + OG_BOARD.width + pad, bottom: OG_BOARD.y + OG_BOARD.height + pad };
  for (const [i, ribbon] of ribbons.entries()) {
    const touches = ribbon.length === 1 ? segmentTouches(ribbon[0], ribbon[0], box) : ribbon.slice(1).some((p, j) => segmentTouches(ribbon[j], p, box));
    if (touches) {
      const xs = ribbon.map((p) => p.x);
      const ys = ribbon.map((p) => p.y);
      const span = `x ${Math.min(...xs).toFixed(1)}..${Math.max(...xs).toFixed(1)}, y ${Math.min(...ys).toFixed(1)}..${Math.max(...ys).toFixed(1)}`;
      throw new Error(`og-image: Wisp ribbon ${i} (${span}) runs under the board ${JSON.stringify(box)}`);
    }
  }
}
