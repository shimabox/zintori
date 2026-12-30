// Regression coverage for the fractional-scale cell-fill seam fix
// (src/render/renderer.ts's buildCellBoundaries(), 2026-08-15).
//
// The bug only showed up *inside the canvas's own physical pixels* where a
// logical px is not a whole number of them, never at an integer scale — and
// it was invisible to every other e2e test here, since none of them inspect
// canvas pixel data (they only assert on the DOM/HUD). There are two ways to
// such a scale: a fractional devicePixelRatio (e.g. 1.875, 2.2 — real values
// from Windows display scaling and some Android devices), and a board shown
// larger than its logical size, whose canvas holds a pixel for each one of
// the screen (src/render/backingSize.ts). A plain screenshot
// diff would also be too brittle/slow for this suite's "smoke, not
// gameplay regression" scope (docs/plan.md §7.2), so this instead pokes a
// solid CLAIMED_FAST block directly onto the live Field (bypassing
// gameplay) and inspects the rendered pixels of its interior via
// getImageData() — the same technique used to diagnose and verify the fix
// itself. A single fill color inside that interior (away from its own
// edges) means no seam; more than one means the bug is back.
import { test, expect, type Page } from '@playwright/test';

// Minimal shape of the window.__game__ debug hook main.ts publishes
// (docs/plan.md §7.2), extended with what this suite pokes directly
// (mirroring smoke.spec.ts's own local declaration — kept independent so
// this file stays a black-box consumer of the built app).
declare global {
  interface Window {
    __game__?: {
      session: {
        getStatus: () => 'title' | 'playing' | 'stageclear' | 'gameover';
        getGame: () => {
          getField: () => {
            getWidth: () => number;
            getHeight: () => number;
            set: (p: { x: number; y: number }, state: number) => void;
          };
        };
      };
    };
  }
}

// A fixed board, since a Wisp's light over a block below adds colors to it. In
// a run of the game's own code with no key down, seed 54's only Wisp stays 39
// cells or more from both blocks for 1200 ticks; its light reaches under 4.
const APP_URL = 'http://localhost:4173/?seed=54';

// Mirrors src/core/field.ts's CLAIMED_FAST = 1 (a stable numeric CellState
// encoding, part of the exported CellState union). Hardcoded rather than
// imported so this suite stays a black-box consumer of the built app, like
// every other file under tests/e2e/ — the actual Field instance behind
// window.__game__ is real at runtime regardless of this file's own types.
const CLAIMED_FAST = 1;

// Mirrors src/config.ts's CANVAS_WIDTH / CANVAS_HEIGHT and RENDER_SCALE
// (logical canvas px, and per grid cell).
const CANVAS_WIDTH = 640;
const CANVAS_HEIGHT = 480;
const RENDER_SCALE = 4;

type ClaimedRect = { x0: number; x1: number; y0: number; y1: number };

// Pokes two solid blocks of CLAIMED_FAST cells directly onto the live Field,
// inside its BORDER ring and clear of the ring's glow — one near the top left,
// and one near the last rows and columns, where an edge that is off by a little
// on each cell is off the most — and returns their bounds. Doesn't itself wait for
// a render — callers do that (see waitForNextRender()/sampleDistinctColorCounts()
// below) since how long that takes isn't fixed (see their comments).
async function claimAndGetRects(page: Page): Promise<ClaimedRect[]> {
  await page.goto(APP_URL);
  await page.keyboard.press('Space'); // Title -> Playing
  await expect.poll(() => page.evaluate(() => window.__game__?.session.getStatus())).toBe('playing');

  return page.evaluate((claimedFast) => {
    const field = window.__game__!.session.getGame().getField();
    const width = field.getWidth();
    const height = field.getHeight();
    const rects = [
      { x0: 5, x1: 55, y0: 5, y1: 25 },
      { x0: width - 57, x1: width - 7, y0: height - 27, y1: height - 7 },
    ];
    for (const { x0, x1, y0, y1 } of rects) {
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          field.set({ x, y }, claimedFast);
        }
      }
    }
    return rects;
  }, CLAIMED_FAST);
}

// Waits for two animation frames (2026-08-15 review fix: a fixed
// waitForTimeout() here previously risked reading a stale/background-color
// frame under CI load or throttled rAF, producing a false failure). A
// single rAF isn't enough to *guarantee* main.ts's own gameLoop rAF
// callback — which is what actually redraws the field — has run since our
// Field mutation above, because there's no defined ordering between our
// freshly-scheduled rAF callback and one the game loop may or may not have
// already queued for the same upcoming frame. Waiting for a second,
// nested rAF guarantees at least one full browser frame has elapsed after
// the first one fired, so the game loop's own rAF (re-armed every frame)
// is certain to have run — and drawn the mutated field — by then. This is
// the standard "double rAF" idiom for "wait until the next real paint".
async function waitForNextRender(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      })
  );
}

// Samples the *interior* of each claimed rectangle's rendered pixels (a
// 1-cell margin in from the rectangle's own edges, to dodge the legitimate
// color change at the claimed/unclaimed boundary — the seam bug this guards
// against only ever appeared *between same-color adjacent cells*, i.e.
// strictly inside a fill, never at its outer edge). Returns the count of
// distinct RGBA colors found in each: 1 means a clean, seamless
// fill; >1 means the seam bug has regressed.
function sampleDistinctColorCounts(page: Page, rects: ClaimedRect[]): Promise<number[]> {
  return page.evaluate(
    ({ rects, renderScale, logicalWidth, logicalHeight }) => {
      const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
      const ctx = canvas.getContext('2d')!;
      // Physical (internal) canvas pixels to a logical px, across and down.
      const scaleX = canvas.width / logicalWidth;
      const scaleY = canvas.height / logicalHeight;
      return rects.map(({ x0, x1, y0, y1 }) => {
        const px0 = Math.round((x0 + 1) * renderScale * scaleX);
        const py0 = Math.round((y0 + 1) * renderScale * scaleY);
        const pw = Math.round((x1 - 1) * renderScale * scaleX) - px0;
        const ph = Math.round((y1 - 1) * renderScale * scaleY) - py0;
        const { data } = ctx.getImageData(px0, py0, pw, ph);
        const colors = new Set<string>();
        for (let i = 0; i < data.length; i += 4) {
          colors.add(`${data[i]},${data[i + 1]},${data[i + 2]},${data[i + 3]}`);
        }
        return colors.size;
      });
    },
    { rects, renderScale: RENDER_SCALE, logicalWidth: CANVAS_WIDTH, logicalHeight: CANVAS_HEIGHT }
  );
}

// DPR 1.875/2.2 are the fractional values that showed the seam pre-fix; DPR
// 2.0 is a control (an integer DPR the bug never affected) so a failure
// here would flag a broader regression rather than a fractional-DPR-only
// one. On the narrow screen the canvas is drawn at the DPR itself; on the
// wide one, at the scale the board is shown at.
for (const dpr of [1.875, 2.2, 2.0]) {
  for (const viewport of [
    { width: 600, height: 720 },
    { width: 1280, height: 720 },
  ]) {
    test.describe(`devicePixelRatio ${dpr}, ${viewport.width}x${viewport.height}`, () => {
      test.use({ deviceScaleFactor: dpr, viewport });

      test('claimed-area fill interior renders as a single solid color (no seam)', async ({ page }) => {
        const rects = await claimAndGetRects(page);
        await waitForNextRender(page);

        // Belt-and-suspenders on top of waitForNextRender() above (2026-08-15
        // review fix): re-sample under expect.poll() rather than reading
        // once, so an unusually slow paint under heavy CI load still gets a
        // few more short retries instead of an immediate false failure. A
        // real regression (the seam bug back) never converges to 1, so this
        // still fails — just after this bounded extra wait rather than
        // instantly. In the passing case the first read already reflects the
        // rendered frame, so this resolves on the first attempt and costs
        // nothing.
        await expect.poll(() => sampleDistinctColorCounts(page, rects), { timeout: 3_000 }).toEqual([1, 1]);
      });
    });
  }
}

test.describe('a board shaken on a large screen', () => {
  // The board's content box is about 880 CSS px wide here: 1.37 canvas pixels to a logical px.
  test.use({ deviceScaleFactor: 1, viewport: { width: 1240, height: 700 } });

  test('the fill is one color on every frame of the shake', async ({ page }) => {
    const rects = await claimAndGetRects(page);
    const canvasWidth = await page.locator('#game-canvas').evaluate((el: HTMLCanvasElement) => el.width);
    expect(canvasWidth).toBeGreaterThan(800);
    expect(canvasWidth % 160).not.toBe(0);
    // Every frame drawn shaken, by an amount that is no whole number of pixels either way, and
    // without the stage title: its glow reaches the first block while it pops in at the start.
    await page.evaluate(() => {
      const fx = (window.__game__ as unknown as { fx: { getFrame: () => { shake: { x: number; y: number } } } }).fx;
      const getFrame = fx.getFrame.bind(fx);
      (window as unknown as { __shake__: { x: number; y: number } }).__shake__ = { x: 0, y: 0 };
      fx.getFrame = () => ({
        ...getFrame(),
        stageTitle: null,
        shake: (window as unknown as { __shake__: { x: number; y: number } }).__shake__,
      });
    });
    for (const shake of [{ x: 1.1, y: 0 }, { x: 0, y: -1.1 }, { x: -1.9, y: 1.5 }, { x: 0.4, y: -0.3 }]) {
      await page.evaluate((s) => {
        (window as unknown as { __shake__: { x: number; y: number } }).__shake__ = s;
      }, shake);
      await waitForNextRender(page);
      expect(await sampleDistinctColorCounts(page, rects), `shaken by ${shake.x}, ${shake.y}`).toEqual([1, 1]);
    }
  });
});
