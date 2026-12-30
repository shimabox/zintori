// How many pixels the board's canvas holds for the size it is shown at
// (src/render/backingSize.ts): one for each of the screen on a board shown
// wider than 640 CSS px, up to a limit, and 640x480 times the
// devicePixelRatio on a smaller one. The number changes a little after the
// window does, and the board is never seen empty for it, whatever is on the
// screen.
//
// On the faked page clock (./support/fakeClock.ts), a frame at a time. The
// change while the Title demo fades in is in title-demo.spec.ts.
import { test, expect, type Browser, type Page } from '@playwright/test';
import {
  BOARD_BACKING_SETTLE_FRAMES,
  BOARD_MAX_BACKING_WIDTH,
  COLOR_BORDER,
  REPLAY_FORMAT_VERSION,
  RULESET_VERSION,
} from '../../src/config';
import { encodeRle, type InputSample } from '../../src/core/rle';
import { advanceUntil, loseAllLivesToIgniter } from './support/fakeClock';
import { mockApi, openTitle, runStatus, startVersus, untilPhase, versusState } from './support/versus';

const FRAME_MS = 16;

interface CanvasLook {
  width: number;
  height: number;
  /** The box inside the border, in CSS px. */
  clientWidth: number;
  clientHeight: number;
  imageRendering: string;
  /** The scale everything is drawn at. */
  scaleX: number;
  scaleY: number;
  /** Of the pixels along the board's top edge, the share in the border's color. */
  edge: number;
}

const look = (page: Page): Promise<CanvasLook> =>
  page.evaluate((border) => {
    const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    const ctx = canvas.getContext('2d')!;
    const { a, d } = ctx.getTransform();
    const wanted = Number.parseInt(border.slice(1), 16);
    const { data } = ctx.getImageData(0, 2, canvas.width, 1);
    let edge = 0;
    for (let i = 0; i < data.length; i += 4) if (((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]) === wanted) edge++;
    return {
      width: canvas.width,
      height: canvas.height,
      clientWidth: canvas.clientWidth,
      clientHeight: canvas.clientHeight,
      imageRendering: getComputedStyle(canvas).imageRendering,
      scaleX: a,
      scaleY: d,
      edge: edge / canvas.width,
    };
  }, COLOR_BORDER);

interface Screen {
  width: number;
  height: number;
  dpr?: number;
}

async function openOn(browser: Browser, { width, height, dpr = 1 }: Screen, setUp: (page: Page) => Promise<unknown> = mockApi): Promise<Page> {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr });
  const page = await context.newPage();
  await setUp(page);
  await openTitle(page);
  return page;
}

/** Resizes the window, up to where the page has laid the board out for it; no frame is drawn meanwhile. */
async function resizeTo(page: Page, size: { width: number; height: number }): Promise<void> {
  const before = (await look(page)).clientWidth;
  await page.setViewportSize(size);
  await expect.poll(async () => (await look(page)).clientWidth).not.toBe(before);
}

const expectOneToOne = (now: CanvasLook, dpr: number): void => {
  expect(now.clientWidth).toBeGreaterThan(640);
  expect({ width: now.width, height: now.height }).toEqual({
    width: Math.round(now.clientWidth * dpr),
    height: Math.round(now.clientHeight * dpr),
  });
};

/**
 * Resizes the window and runs the clock a frame at a time: the canvas keeps
 * its pixels for a while, then has the ones for its new size, and shows the
 * board on every frame.
 */
async function expectBoardThroughResize(page: Page, size: { width: number; height: number }): Promise<void> {
  const before = await look(page);
  expect(before.edge).toBeGreaterThan(0.5);
  await resizeTo(page, size);
  let frames = 0;
  for (;;) {
    const now = await look(page);
    expect(now.edge, `the board's edge, ${frames} frames after`).toBeGreaterThan(0.5);
    if (now.width !== before.width) break;
    expect(frames, 'the canvas has its new pixels').toBeLessThan(2 * BOARD_BACKING_SETTLE_FRAMES);
    await page.clock.runFor(FRAME_MS);
    frames++;
  }
  expect(frames).toBeGreaterThanOrEqual(BOARD_BACKING_SETTLE_FRAMES - 1);
  expectOneToOne(await look(page), 1);
}

test.describe('the pixels of the canvas', () => {
  for (const screen of [
    { width: 1280, height: 720, dpr: 1 },
    { width: 1727, height: 1290, dpr: 1 },
    { width: 1280, height: 800, dpr: 2 },
  ]) {
    test(`one for each of the screen on a large board (${screen.width}x${screen.height} at ${screen.dpr})`, async ({ browser }) => {
      const page = await openOn(browser, screen);
      const now = await look(page);
      expectOneToOne(now, screen.dpr);
      expect(now.scaleX).toBeCloseTo(now.width / 640, 4);
      expect(now.scaleY).toBeCloseTo(now.height / 480, 4);
      // As the page's style has it: nothing is stretched.
      expect(now.imageRendering).toBe('crisp-edges');
      await page.context().close();
    });
  }

  for (const screen of [
    { width: 390, height: 844, dpr: 1 },
    { width: 390, height: 844, dpr: 3 },
    { width: 844, height: 390, dpr: 1 },
    { width: 844, height: 390, dpr: 3 },
  ]) {
    test(`640x480 times the devicePixelRatio on a small one (${screen.width}x${screen.height} at ${screen.dpr})`, async ({ browser }) => {
      const page = await openOn(browser, screen);
      expect(await look(page)).toMatchObject({
        width: 640 * screen.dpr,
        height: 480 * screen.dpr,
        scaleX: screen.dpr,
        scaleY: screen.dpr,
        imageRendering: 'crisp-edges',
      });
      await page.context().close();
    });
  }

  test('a small board at a devicePixelRatio that makes no whole number of pixels, at first and back from a large one', async ({ browser }) => {
    // 480 * 2.6015625 = 1248.75; the scale stays the devicePixelRatio itself both ways.
    const small = { width: 1665, height: 1248, scaleX: 2.6015625, scaleY: 2.6015625, imageRendering: 'crisp-edges' };
    const page = await openOn(browser, { width: 390, height: 844, dpr: 2.6015625 });
    expect(await look(page)).toMatchObject(small);
    await resizeTo(page, { width: 900, height: 760 });
    await page.clock.runFor(500);
    expectOneToOne(await look(page), 2.6015625);
    await resizeTo(page, { width: 390, height: 844 });
    await page.clock.runFor(500);
    expect(await look(page)).toMatchObject(small);
    await page.context().close();
  });

  test('the limit, past which the canvas is stretched and smoothed, and back', async ({ browser }) => {
    const page = await openOn(browser, { width: 2000, height: 1400, dpr: 2 });
    const now = await look(page);
    expect(now.clientWidth * 2).toBeGreaterThan(BOARD_MAX_BACKING_WIDTH);
    expect(now.width).toBe(BOARD_MAX_BACKING_WIDTH);
    expect(now.height).toBe(Math.round((now.clientHeight * BOARD_MAX_BACKING_WIDTH) / now.clientWidth));
    expect(now.imageRendering).toBe('auto');
    await resizeTo(page, { width: 1000, height: 800 });
    await page.clock.runFor(500);
    const smaller = await look(page);
    expectOneToOne(smaller, 2);
    expect(smaller.imageRendering).toBe('crisp-edges');
    await page.context().close();
  });
});

/** A board with one run, whose recording holds no key down for `ticks` ticks. */
async function mockRecordedRun(page: Page, ticks: number): Promise<void> {
  await mockApi(page);
  const still: InputSample = { dx: 0, dy: 0, drawHeld: false, slow: false };
  const rleBase64 = Buffer.from(encodeRle(Array.from({ length: ticks }, () => still))).toString('base64');
  const entry = { id: 'row0', createdAt: '2026-01-01T12:00:00Z', score: 100, stage: 1, name: 'PLAYER', xHandle: null, replayAvailable: true };
  await page.route('**/api/ranking', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        seasonId: 1,
        rulesetVersion: RULESET_VERSION,
        entries: [entry],
        displayEntries: [{ ...entry, status: 'verified' }],
      }),
    })
  );
  await page.route('**/api/ranking/*/replay', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ seed: 377, rleBase64, rulesetVersion: RULESET_VERSION, replayFormatVersion: REPLAY_FORMAT_VERSION }),
    })
  );
}

test.describe('resizing the window', () => {
  const FROM = { width: 1000, height: 700 };
  const TO = { width: 1280, height: 800 };

  const screens: { name: string; setUp?: (page: Page) => Promise<unknown>; reach: (page: Page) => Promise<void> }[] = [
    { name: 'the Title screen', reach: async () => {} },
    {
      name: 'a paused run',
      reach: async (page) => {
        await page.keyboard.press('Enter');
        await page.clock.runFor(500);
        await page.keyboard.press('KeyP');
        await page.clock.runFor(100);
        await expect(page.locator('#pause-overlay')).toBeVisible();
      },
    },
    {
      name: 'GAME OVER',
      reach: async (page) => {
        await page.keyboard.press('Enter');
        await page.clock.runFor(200);
        await loseAllLivesToIgniter(page);
        await advanceUntil(page, () => page.locator('#gameover-back-button').isVisible(), 5_000);
      },
    },
    {
      name: 'a ranking REPLAY',
      setUp: (page) => mockRecordedRun(page, 1_200),
      reach: async (page) => {
        await page.locator('#ranking-button').click();
        await page.clock.runFor(200);
        await page.getByRole('button', { name: 'REPLAY' }).first().click();
        await advanceUntil(page, () => page.locator('#replay-stage-label').isVisible(), 3_000);
        await page.clock.runFor(200);
      },
    },
    {
      name: 'a match',
      reach: async (page) => {
        await startVersus(page, { level: 'normal', seed: 33, autopilot: true });
        await untilPhase(page, 'play');
        await page.clock.runFor(1_000);
      },
    },
    {
      name: 'the result of a match',
      reach: async (page) => {
        await startVersus(page, { level: 'normal', seed: 33, autopilot: true, ticks: 300 });
        await untilPhase(page, 'result', 20_000);
        await page.clock.runFor(1_000);
      },
    },
  ];
  for (const { name, setUp, reach } of screens) {
    test(`${name}: the board is on every frame while its pixels change`, async ({ browser }) => {
      const page = await openOn(browser, FROM, setUp);
      await reach(page);
      await expectBoardThroughResize(page, TO);
      await page.context().close();
    });
  }

  test('no new pixels while the window is still being resized', async ({ browser }) => {
    const page = await openOn(browser, FROM);
    const { width } = await look(page);
    for (let step = 1; step <= 2 * BOARD_BACKING_SETTLE_FRAMES; step++) {
      await resizeTo(page, { width: FROM.width + 10 * step, height: FROM.height + 10 * step });
      await page.clock.runFor(2 * FRAME_MS);
      expect((await look(page)).width).toBe(width);
    }
    await page.clock.runFor(500);
    expectOneToOne(await look(page), 1);
    await page.context().close();
  });
});

/**
 * Keeps, of each text drawn on the board of a match, how many of its image's
 * pixels go on one of the canvas's (window.__textDensity__): 1 at the size it
 * was made for. Texts are the only images there with a size of their own.
 */
async function recordTextDensity(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const densities: number[] = [];
    (window as unknown as { __textDensity__: number[] }).__textDensity__ = densities;
    const drawImage = CanvasRenderingContext2D.prototype.drawImage as (...args: unknown[]) => void;
    CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
      const image = args[0] as HTMLCanvasElement;
      if (this.canvas.id === 'game-canvas' && args.length === 5 && image.width !== this.canvas.width && image.width !== 640) {
        densities.push(image.width / ((args[3] as number) * this.getTransform().a));
      }
      return drawImage.apply(this, args);
    } as typeof CanvasRenderingContext2D.prototype.drawImage;
  });
}

test.describe('the start of a match', () => {
  const setUp = async (page: Page): Promise<void> => {
    await mockApi(page);
    await recordTextDensity(page);
  };

  /**
   * Plays a match of 240 ticks: its first frame has a pixel for each of the
   * screen, and so do the texts of its first second. Returns how its first
   * frame looks and how often its board was painted.
   */
  async function playFrom(page: Page): Promise<{ first: CanvasLook; paints: number }> {
    const densities = () => page.evaluate(() => (window as unknown as { __textDensity__: number[] }).__textDensity__.splice(0));
    await densities();
    await startVersus(page, { level: 'hard', seed: 33, autopilot: true, ticks: 240 });
    await advanceUntil(page, async () => (await versusState(page))!.boardPaints > 0, 200, 1);
    const first = await look(page);
    expectOneToOne(first, 1);
    expect(first.edge).toBeGreaterThan(0.5);
    await page.clock.runFor(1_000);
    const drawn = await densities();
    expect(drawn.length).toBeGreaterThan(20);
    for (const density of drawn) expect(density).toBeCloseTo(1, 6);
    await untilPhase(page, 'result', 20_000);
    const { boardPaints } = (await versusState(page))!;
    await page.context().close();
    return { first, paints: boardPaints };
  }

  // The board of that match is painted twice: as the match starts, and for the
  // one claim in it (tick 159). A canvas whose pixels never change needs no
  // more, so neither may one that changes them.

  test('on a screen whose size never changes: its pixels and texts from the first frame, and its board painted twice', async ({ browser }) => {
    const page = await openOn(browser, { width: 1280, height: 800 }, setUp);
    expect((await playFrom(page)).paints).toBe(2);
  });

  test('right after a resize: its pixels and texts from the first frame, and its board painted no more often', async ({ browser }) => {
    const page = await openOn(browser, { width: 1000, height: 700 }, setUp);
    await resizeTo(page, { width: 1280, height: 800 });
    expect((await playFrom(page)).paints).toBe(2);
  });

  test('where it widens the board itself: its pixels and texts from the first frame, and its board painted no more often', async ({ browser }) => {
    const page = await openOn(browser, { width: 1024, height: 576 }, setUp);
    const onTitle = await look(page);
    const { first, paints } = await playFrom(page);
    // The HUD takes one line in a match, and the board the room.
    expect(first.clientWidth).toBeGreaterThan(onTitle.clientWidth);
    expect(paints).toBe(2);
  });

  test('leaving it, the Title screen has its pixels on its first frame too', async ({ browser }) => {
    const page = await openOn(browser, { width: 1024, height: 576 });
    const onTitle = await look(page);
    await startVersus(page, { level: 'normal', seed: 33, autopilot: true, ticks: 60 });
    await untilPhase(page, 'result', 20_000);
    expect((await look(page)).width).toBeGreaterThan(onTitle.width);
    await page.locator('#versus-title').click();
    await expect(page.locator('#versus-button')).toBeVisible();
    await page.clock.runFor(FRAME_MS);
    expect(await versusState(page)).toBeNull();
    expect(await runStatus(page)).toBe('title');
    expect(await look(page)).toEqual(onTitle);
    await page.context().close();
  });
});
