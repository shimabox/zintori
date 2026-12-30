// The Title screen's demo (src/titleDemo.ts): one of the board's best runs
// replayed silently behind the title text. GET /api/ranking and
// /api/ranking/{id}/replay are mocked (as in tests/e2e/ranking.spec.ts) and
// the page runs on a faked, paused clock, so every wait is game time.
import { test, expect, type Browser, type Page, type Route } from '@playwright/test';
import { GameSession } from '../../src/core/session';
import { decodeRleToSamples, encodeRle, type InputSample } from '../../src/core/rle';
import { getStageConfig } from '../../src/core/stage';
import {
  RULESET_VERSION,
  REPLAY_FORMAT_VERSION,
  GRID_HEIGHT,
  TITLE_DEMO_FADE_IN_TICKS,
  TITLE_DEMO_LABEL_OPACITY,
  TITLE_DEMO_LABEL_FADE_TICKS,
} from '../../src/config';
import { advanceUntil, loseAllLivesToIgniter } from './support/fakeClock';
import { installFakeAudio } from './support/fakeAudio';
import { expectFieldFitsGameRoot } from './support/fieldLayout';
import { startVersus, untilPhase, versusState } from './support/versus';

const APP_URL = 'http://localhost:4173/';
const CLOCK_START = new Date('2026-01-01T00:00:00Z');
const FRAME_MS = 1000 / 60;
// With the board in and the replay answering at once, the demo is up well
// within a second of the Title screen (a second is 60 ticks).
const DEMO_UP_WITHIN_MS = 500;

interface DemoProbe {
  state: string;
  hasRecord: boolean;
  shown: boolean;
  ticks: number | null;
  marker: { x: number; y: number } | null;
  veil: number;
  /** The opacity the frame before the demo board was laid over it at on the last frame (0 for none). */
  fade: number;
  /** The pixels of the frame kept for that (0 once it is let go). */
  fadeCopyPixels: number;
  status: string | null;
  surgeLevel: number | null;
  labelShown: boolean;
  labelOpacity: number;
  /** Where the DEMO tag is headed now. */
  labelTarget: 'show' | 'fade-out' | 'hide';
  /** The page-load ranking request has answered (or failed). */
  candidatesSettled: boolean;
  /** Game ticks played since the page loaded. */
  loopTicks: number;
}

interface LiveProbe {
  status: string;
  score: number;
  stage: number;
  lives: number;
  occupancy: number;
  remaining: number;
  marker: { x: number; y: number };
}

declare global {
  interface Window {
    __demoSounds__?: string[];
  }
}

type GameHook = {
  getTitleDemo: () => DemoProbe;
  /** The start cue's ring the last frame drew, or null. */
  getStartCue: () => unknown;
  session: {
    getStatus: () => string;
    getScore: () => number;
    getStage: () => number;
    getLives: () => number;
    getRemainingTicks: () => number;
    getGame: () => { getOccupancy: () => number; getMarker: () => { getPosition: () => { x: number; y: number } } };
  };
};

const demo = (page: Page) =>
  page.evaluate(() => (window as unknown as { __game__: GameHook }).__game__.getTitleDemo());

const live = (page: Page) =>
  page.evaluate((): LiveProbe => {
    const session = (window as unknown as { __game__: GameHook }).__game__.session;
    const game = session.getGame();
    const marker = game.getMarker().getPosition();
    return {
      status: session.getStatus(),
      score: session.getScore(),
      stage: session.getStage(),
      lives: session.getLives(),
      occupancy: game.getOccupancy(),
      remaining: session.getRemainingTicks(),
      marker: { x: marker.x, y: marker.y },
    };
  });

/**
 * A recorded run for the mocked replay: it sweeps the field in strips,
 * drawing a line down and up and stepping along the border between them (so
 * it claims area and the marker keeps moving), then stops after
 * `maxSamples` ticks. Auto-confirms STAGE CLEAR without recording it, as
 * ReplayEngine replays it.
 */
function recordDemoReplay(seed: number, maxSamples: number): string {
  const session = new GameSession({ seed });
  const confirm = { dx: 0 as const, dy: 0 as const, drawHeld: false, slow: false, confirm: true };
  session.update(confirm);
  const samples: InputSample[] = [];
  const step = (dx: -1 | 0 | 1, dy: -1 | 0 | 1, drawHeld: boolean): void => {
    samples.push({ dx, dy, drawHeld, slow: false });
    session.update({ dx, dy, drawHeld, slow: false, confirm: false });
    session.drainEvents();
    session.drainDespawnedEmberPositions();
  };
  const height = session.getGame().getField().getHeight();
  let goingDown = true;
  while (session.getStatus() !== 'gameover' && samples.length < maxSamples) {
    if (session.getStatus() === 'stageclear') {
      session.update(confirm);
      continue;
    }
    const targetY = goingDown ? height - 1 : 0;
    let crossing = 0;
    while (
      session.getStatus() === 'playing' &&
      samples.length < maxSamples &&
      session.getGame().getMarker().getPosition().y !== targetY &&
      crossing++ < height + 5
    ) {
      step(0, goingDown ? 1 : -1, true);
    }
    for (let i = 0; i < 4 && session.getStatus() === 'playing' && samples.length < maxSamples; i++) step(1, 0, false);
    goingDown = !goingDown;
  }
  return Buffer.from(encodeRle(samples)).toString('base64');
}

const DEMO_SEED = 377;
// Long enough to watch it play, short enough to reach its end in a test.
const DEMO_RLE = recordDemoReplay(DEMO_SEED, 600);
const DEMO_PAYLOAD = JSON.stringify({ seed: DEMO_SEED, rleBase64: DEMO_RLE, rulesetVersion: RULESET_VERSION, replayFormatVersion: REPLAY_FORMAT_VERSION });
// A short record, quick to build.
const SHORT_DEMO_PAYLOAD = JSON.stringify({
  seed: DEMO_SEED,
  rleBase64: recordDemoReplay(DEMO_SEED, 120),
  rulesetVersion: RULESET_VERSION,
  replayFormatVersion: REPLAY_FORMAT_VERSION,
});

/**
 * The fixed demo run replayed headlessly: the ticks of its first claim that
 * takes occupancy past half of the goal and of its first within 0.10 of it,
 * each with its stage still playing — the claims that raise the Wisp surge to
 * level 1 and 2 on a stage it applies on (NORMAL from stage 6) — and the
 * last stage it plays.
 */
function demoSurgeClaims(): { pastHalf: number; withinMargin: number; lastStage: number } {
  const session = new GameSession({ seed: DEMO_SEED });
  const confirm = { dx: 0 as const, dy: 0 as const, drawHeld: false, slow: false, confirm: true };
  session.update(confirm);
  let pastHalf = -1;
  let withinMargin = -1;
  let lastStage = 1;
  for (const sample of decodeRleToSamples(Buffer.from(DEMO_RLE, 'base64'))) {
    const before = session.getGame().getOccupancy();
    session.update({ ...sample, confirm: false });
    const game = session.getGame();
    const claimed = game.getOccupancy() > before;
    const goal = game.getRequiredOccupancy();
    if (claimed && session.getStatus() === 'playing') {
      if (pastHalf < 0 && game.getOccupancy() > goal / 2) pastHalf = session.getTotalTicks();
      if (withinMargin < 0 && goal - game.getOccupancy() <= 0.1) withinMargin = session.getTotalTicks();
    }
    lastStage = Math.max(lastStage, session.getStage());
    if (session.getStatus() === 'stageclear') session.update(confirm);
  }
  return { pastHalf, withinMargin, lastStage };
}
const DEMO_SURGE_CLAIMS = demoSurgeClaims();

/** Every Wisp count the fixed demo run has on any tick it plays, replayed headlessly. */
function demoWispCounts(): number[] {
  const session = new GameSession({ seed: DEMO_SEED });
  const confirm = { dx: 0 as const, dy: 0 as const, drawHeld: false, slow: false, confirm: true };
  session.update(confirm);
  const counts = new Set<number>([session.getGame().getWisps().length]);
  for (const sample of decodeRleToSamples(Buffer.from(DEMO_RLE, 'base64'))) {
    session.update({ ...sample, confirm: false });
    counts.add(session.getGame().getWisps().length);
    if (session.getStatus() === 'stageclear') session.update(confirm);
  }
  return [...counts];
}
const DEMO_WISP_COUNTS = demoWispCounts();

const SECRET_NAME = 'DEMOSECRETNAME';
const SECRET_HANDLE = 'demo_secret_handle';

interface Entry {
  id: string;
  createdAt: string;
  score: number;
  stage: number;
  name: string;
  xHandle: string | null;
  replayAvailable: boolean;
}

const entry = (id: string, score: number, replayAvailable = true, name = `RIVAL${id}`): Entry => ({
  id,
  createdAt: '2026-01-01T12:00:00Z',
  score,
  stage: 2,
  name,
  xHandle: null,
  replayAvailable,
});

/** A full board: a run scoring 0 is never offered submission, so GAME OVER needs no form. */
const fullBoard = (firstReplayable = true): Entry[] =>
  Array.from({ length: 10 }, (_, i) => ({
    ...entry(`row${i}`, 9000 - i * 100, i === 0 && firstReplayable, i === 0 ? SECRET_NAME : `RIVAL${i}`),
    xHandle: i === 0 ? SECRET_HANDLE : null,
  }));

/** Mocks GET /api/ranking; with `held`, every answer waits for it first. */
async function mockBoard(page: Page, entries: Entry[] | 'fail', held?: Promise<void>): Promise<void> {
  await page.route('**/api/ranking', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    if (held) await held;
    if (entries === 'fail') return route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"x"}' });
    const displayEntries = entries.map((e) => ({ ...e, status: 'verified' }));
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ seasonId: 1, rulesetVersion: RULESET_VERSION, entries, displayEntries }),
    });
  });
}

/** Mocks /api/ranking/{id}/replay with `answer(id)` and returns the ids asked for, in order. */
async function mockReplays(page: Page, answer: (id: string, route: Route) => Promise<void> | void = (_id, route) => okReplay(route)): Promise<string[]> {
  const asked: string[] = [];
  await page.route('**/api/ranking/*/replay', async (route) => {
    const id = decodeURIComponent(new URL(route.request().url()).pathname.split('/')[3]);
    asked.push(id);
    await answer(id, route);
  });
  return asked;
}

const okReplay = (route: Route) => route.fulfill({ status: 200, contentType: 'application/json', body: DEMO_PAYLOAD });

/**
 * mockReplays() with every answer held back until release(): the demo asks
 * for its replay on the Title screen's first ticks, so a test that reads the
 * still Title screen before the demo holds the answer until it has.
 */
async function mockHeldReplays(
  page: Page,
  answer: (id: string, route: Route) => Promise<void> | void = (_id, route) => okReplay(route)
): Promise<{ asked: string[]; release: () => void }> {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  const asked = await mockReplays(page, async (id, route) => {
    await released;
    await answer(id, route);
  });
  return { asked, release };
}

/** The DEMO tag as shown: its display and opacity. */
const tag = (page: Page) =>
  page.locator('#title-demo-label').evaluate((el) => {
    const style = getComputedStyle(el);
    return { display: style.display, opacity: Number(style.opacity) };
  });

/** The still Title board before the demo: no demo board, no veil, no fade; the DEMO tag already up over it. */
async function expectNoDemoYet(page: Page): Promise<void> {
  const state = await demo(page);
  expect(state.shown).toBe(false);
  expect(state.veil).toBe(0);
  expect(state.fade).toBe(0);
  expect((await tag(page)).display).not.toBe('none');
}

/** Runs the clock a frame at a time until the DEMO tag has faded in to its full opacity. */
async function untilTagUp(page: Page): Promise<void> {
  await advanceUntil(page, async () => (await tag(page)).opacity === TITLE_DEMO_LABEL_OPACITY, 2000, FRAME_MS);
}

/**
 * Counts the frames the page draws (window.__frames__): one per animation
 * frame callback run. After the fake clock is installed, so it wraps the
 * clock's requestAnimationFrame.
 */
async function countFrames(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __frames__: number };
    w.__frames__ = 0;
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) =>
      raf((time) => {
        callback(time);
        w.__frames__++;
      });
  });
}

const framesDrawn = (page: Page) => page.evaluate(() => (window as unknown as { __frames__: number }).__frames__);

/**
 * countFrames() on a page already open: the game loop asks for each next
 * frame through window.requestAnimationFrame, so frames from the next one on
 * are counted.
 */
async function countFramesFromNow(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __frames__: number };
    w.__frames__ = 0;
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) =>
      raf((time) => {
        callback(time);
        w.__frames__++;
      });
  });
}

/**
 * Runs the clock to the next frame drawn, and no further: the clock's
 * animation frames fall on multiples of 16ms, so a 15ms run crosses at most
 * one of them, and from there it goes 1ms at a time. A check right after it
 * reads that very frame, so a loop of these sees every frame.
 */
async function toNextFrame(page: Page): Promise<void> {
  const before = await framesDrawn(page);
  await page.clock.runFor(15);
  await advanceUntil(page, async () => (await framesDrawn(page)) > before, 200, 1);
  expect(await framesDrawn(page)).toBe(before + 1);
}

/**
 * Opens the page on a fake clock paused before it loads, and runs it 1ms at
 * a time to its very first frame. On the way, checks the DEMO tag on the
 * Title screen init() draws before any animation frame: up from 0 where a
 * demo may play (`tagAtLoad` 'shown'), not shown at all where none may
 * ('hidden').
 */
async function openToFirstFrame(page: Page, tagAtLoad: 'shown' | 'hidden', query = ''): Promise<void> {
  await page.clock.install({ time: CLOCK_START });
  await page.clock.pauseAt(new Date(CLOCK_START.getTime() + 60_000));
  await countFrames(page);
  await page.goto(`${APP_URL}${query}`);
  expect(await framesDrawn(page)).toBe(0);
  const atLoad = await tag(page);
  if (tagAtLoad === 'shown') {
    expect(atLoad.display, 'the DEMO tag on the Title screen init() draws').not.toBe('none');
    expect(atLoad.opacity).toBe(0);
  } else {
    expect(atLoad.display, 'the DEMO tag on the Title screen init() draws').toBe('none');
  }
  await advanceUntil(page, async () => (await framesDrawn(page)) > 0, 200, 1);
  expect(await framesDrawn(page)).toBe(1);
}

/** The page's text with the DEMO tag's own line left out (when it shows). */
const textWithoutTag = (page: Page) =>
  page.evaluate(() => {
    const label = document.getElementById('title-demo-label');
    const lines = document.body.innerText.split('\n');
    if (label && getComputedStyle(label).display !== 'none') {
      const at = lines.indexOf(label.innerText);
      if (at >= 0) lines.splice(at, 1);
    }
    return lines.join('\n');
  });

/** Fixes the live run's seed (main.ts's generateNormalRunSeed()) without `?seed=`, as ranking.spec.ts does. */
async function fixLiveSeed(page: Page, seed: number): Promise<void> {
  await page.addInitScript((value: number) => {
    const real = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = ((array: ArrayBufferView | null) => {
      if (array instanceof Uint32Array && array.length === 1) {
        array[0] = value;
        return array;
      }
      return real(array as never);
    }) as Crypto['getRandomValues'];
  }, seed);
}

/**
 * Opens the page on a fake clock paused before it loads (so the time the
 * load takes plays no ticks) and lets the first frames run. With
 * `countFrames`, the frames drawn are counted from the first (countFrames()),
 * for a test that later goes one frame at a time (toNextFrame()).
 */
async function open(page: Page, options: { countFrames?: boolean } = {}): Promise<void> {
  await page.clock.install({ time: CLOCK_START });
  await page.clock.pauseAt(new Date(CLOCK_START.getTime() + 60_000));
  if (options.countFrames) await countFrames(page);
  await page.goto(APP_URL);
  await page.clock.runFor(100);
}

/** Advances one rendered frame at a time until the live run has played `n` more ticks (a frame plays at most one). */
async function runTicks(page: Page, n: number): Promise<void> {
  const played = () => page.evaluate(() => (window as unknown as { __game__: { session: { getTotalTicks: () => number } } }).__game__.session.getTotalTicks());
  const target = (await played()) + n;
  for (let frames = 0; frames < n * 3; frames++) {
    if ((await played()) >= target) return;
    await page.clock.runFor(16);
  }
  throw new Error(`runTicks: ${n} ticks did not play`);
}

/** Waits until the demo's board is up, then lets a frame draw it (the engine can land between frames). */
async function waitForDemo(page: Page, maxMs = 6000): Promise<void> {
  await advanceUntil(page, async () => (await demo(page)).shown, maxMs);
  await page.clock.runFor(FRAME_MS * 2);
}

/** Runs the clock until the demo board has faded in (the hook's fade back to 0), for checks that read the finished picture. */
async function untilFadedIn(page: Page): Promise<void> {
  await advanceUntil(page, async () => {
    const d = await demo(page);
    return d.shown && d.fade === 0;
  }, 2000, FRAME_MS);
}

/** The DEMO tag's opacity as shown. */
const labelOpacity = (page: Page) => page.locator('#title-demo-label').evaluate((el) => Number(getComputedStyle(el).opacity));

/**
 * From a frame without the demo board, runs the clock 1ms at a time (so no
 * step draws two frames) to the first frame that draws it — the hook's veil,
 * the last frame drawn's, above 0 — and returns the hook's state and the DEMO
 * tag's opacity and display on that very frame. It waits on the veil, not the
 * fade, so a fade that starts a frame late is seen as one.
 */
async function firstDemoFrame(page: Page, maxMs = 6000): Promise<FirstDemoFrame> {
  expect((await demo(page)).veil, 'the last frame drawn has no demo board').toBe(0);
  await advanceUntil(page, async () => (await demo(page)).veil > 0, maxMs, 1);
  const state = await demo(page);
  const tag = await page.locator('#title-demo-label').evaluate((el) => {
    const style = getComputedStyle(el);
    return { opacity: Number(style.opacity), display: style.display };
  });
  return { state, tag };
}

interface FirstDemoFrame {
  state: DemoProbe;
  tag: { opacity: number; display: string };
}

/**
 * On the first frame that draws the demo board: the frame before it laid
 * over it nearly opaque, the DEMO tag already shown — at its full opacity
 * when it had faded in before the demo board came (`tag` 'up'), or still on
 * its own way up when the demo board did not wait for it ('rising').
 */
function expectFadeStarting(first: FirstDemoFrame, tagAt: 'up' | 'rising'): void {
  expect(first.state.shown).toBe(true);
  expect(first.state.veil).toBeCloseTo(0.55, 5);
  expect(first.state.fade).toBeGreaterThan(0.9);
  expect(first.state.fade).toBeLessThanOrEqual(1);
  expect(first.tag.display).not.toBe('none');
  expect(first.state.labelShown).toBe(true);
  // The page's computed opacity keeps 6 significant digits.
  expect(first.state.labelOpacity).toBeCloseTo(first.tag.opacity, 5);
  if (tagAt === 'up') {
    expect(first.tag.opacity).toBe(TITLE_DEMO_LABEL_OPACITY);
  } else {
    expect(first.tag.opacity).toBeGreaterThanOrEqual(0);
    expect(first.tag.opacity).toBeLessThan(TITLE_DEMO_LABEL_OPACITY);
  }
}

/**
 * From the first frame that draws the demo board under a DEMO tag still on
 * its way up (`first`, expectFadeStarting()'s 'rising'), one drawn frame at a
 * time until the tag is at its full opacity: on every frame the tag is exactly
 * as far up as the ticks played since it came up say (0.7 / 24 a tick, the
 * ticks counted back from its opacity on `first`), and the demo board's
 * fade keeps falling in a straight line from where it stood on `first`, a
 * tick's worth (1 / 24) a tick, still above 0 on every frame the tag is below
 * its full opacity (it may just reach 0 on the frame the tag gets there, when
 * the two came up on the same tick) — the two fades run on their own, neither
 * waiting for the other. Returns the tick the tag came up on.
 */
async function expectTagRisingThroughBoardFade(page: Page, first: FirstDemoFrame): Promise<number> {
  const perTick = TITLE_DEMO_LABEL_OPACITY / TITLE_DEMO_LABEL_FADE_TICKS;
  expect(first.tag.opacity).toBeLessThan(TITLE_DEMO_LABEL_OPACITY);
  const stepsUp = Math.round(first.tag.opacity / perTick);
  expect(first.tag.opacity).toBeCloseTo(stepsUp * perTick, 5);
  const tagFrom = first.state.loopTicks - stepsUp;
  let frames = 0;
  for (;;) {
    expect(frames, 'the tag’s fade-in ends').toBeLessThan(TITLE_DEMO_LABEL_FADE_TICKS * 2);
    await toNextFrame(page);
    frames++;
    const now = await demo(page);
    const shown = await tag(page);
    const ticksUp = now.loopTicks - tagFrom;
    const ticksFading = now.loopTicks - first.state.loopTicks;
    const at = `on the frame ${ticksUp} ticks after the tag came up`;
    expect(now.shown, at).toBe(true);
    expect(shown.display, at).not.toBe('none');
    // The page's computed opacity keeps 6 significant digits.
    expect(shown.opacity, at).toBeCloseTo(Math.min(TITLE_DEMO_LABEL_OPACITY, ticksUp * perTick), 5);
    expect(now.labelOpacity, at).toBeCloseTo(shown.opacity, 5);
    expect(now.fade, at).toBeCloseTo(Math.max(0, first.state.fade - ticksFading / TITLE_DEMO_FADE_IN_TICKS), 5);
    if (shown.opacity === TITLE_DEMO_LABEL_OPACITY) break;
    expect(now.fade, at).toBeGreaterThan(0);
  }
  return tagFrom;
}

/**
 * On the first frame drawn on the Title screen once it is back (from a run
 * or a ranking REPLAY): the DEMO tag shows again, from 0 — at most a tick of
 * its fade in — over the still board.
 */
function expectTagBackFromZero(state: DemoProbe, shownTag: { display: string; opacity: number }): void {
  expect(state.shown).toBe(false);
  expect(state.veil).toBe(0);
  expect(shownTag.display, 'the DEMO tag on the first frame back on Title').not.toBe('none');
  expect(shownTag.opacity).toBeGreaterThanOrEqual(0);
  expect(shownTag.opacity).toBeLessThanOrEqual(TITLE_DEMO_LABEL_OPACITY / TITLE_DEMO_LABEL_FADE_TICKS + 1e-6);
  expect(state.labelShown).toBe(true);
  expect(state.labelOpacity).toBeCloseTo(shownTag.opacity, 5);
}

/**
 * Records every picture of the whole canvas laid over #game-canvas pixel for
 * pixel at an opacity below 1 (window.__fadeDraws__: its opacity), so a test
 * can see the frame before the demo board drawn over it, or not.
 */
async function recordFadeDraws(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const draws: number[] = [];
    (window as unknown as { __fadeDraws__: number[] }).__fadeDraws__ = draws;
    const drawImage = CanvasRenderingContext2D.prototype.drawImage as (...args: unknown[]) => void;
    CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
      const image = args[0];
      const target = this.canvas;
      if (
        target.id === 'game-canvas' &&
        image instanceof HTMLCanvasElement &&
        image !== target &&
        image.width === target.width &&
        image.height === target.height &&
        args.length === 3 &&
        args[1] === 0 &&
        args[2] === 0 &&
        this.getTransform().isIdentity &&
        this.globalAlpha < 1
      ) {
        draws.push(this.globalAlpha);
      }
      return drawImage.apply(this, args);
    } as typeof CanvasRenderingContext2D.prototype.drawImage;
  });
}

const takeFadeDraws = (page: Page) =>
  page.evaluate(() => {
    const draws = (window as unknown as { __fadeDraws__: number[] }).__fadeDraws__;
    return draws.splice(0, draws.length);
  });

/**
 * The green channel along the field's top border (cell row 0), every
 * canvas pixel across it: bright on the still board, darkened by the veil on
 * the demo board.
 */
const topBorderGreens = (page: Page) =>
  page.evaluate(
    ({ gridHeight }) => {
      const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
      const ctx = canvas.getContext('2d')!;
      const y = Math.floor((canvas.height / gridHeight) * 0.5);
      const data = ctx.getImageData(0, y, canvas.width, 1).data;
      const greens: number[] = [];
      for (let i = 1; i < data.length; i += 4) greens.push(data[i]);
      return greens;
    },
    { gridHeight: GRID_HEIGHT }
  );

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

/** Records every sound the page would play (window.__game__.sfx), so a test can assert there were none. */
async function recordSounds(page: Page): Promise<void> {
  await page.evaluate(() => {
    const sounds: string[] = [];
    window.__demoSounds__ = sounds;
    const sfx = (window as unknown as { __game__: { sfx: Record<string, (...args: unknown[]) => unknown> } }).__game__.sfx;
    for (const name of ['handleEvents', 'playClaim', 'playSplitImpact', 'playTimeWarning', 'playWispSurge']) {
      const original = sfx[name].bind(sfx);
      sfx[name] = (...args: unknown[]) => {
        const events = args[0];
        if (name !== 'handleEvents' || (Array.isArray(events) && events.length > 0)) sounds.push(name);
        return original(...args);
      };
    }
    const setDrawing = sfx.setDrawing.bind(sfx);
    sfx.setDrawing = (drawing: unknown, speed: unknown) => {
      if (drawing) sounds.push('setDrawing');
      return setDrawing(drawing, speed);
    };
  });
}

const fieldBox = (page: Page) =>
  page.evaluate(() => {
    const r = document.getElementById('game-canvas')!.getBoundingClientRect();
    return { width: r.width, height: r.height, left: r.left, top: r.top };
  });

const hudMode = (page: Page) =>
  page.evaluate(() => ['hud-line1', 'hud-line2', 'hud-line3'].map((id) => document.getElementById(id)!.style.display));

test.describe('title demo', () => {
  test('plays a top run behind the Title screen under the veil and the DEMO tag, silently, with the live HUD and no name', async ({ page }) => {
    await mockBoard(page, fullBoard());
    // The replay held back, so the sounds are recorded and the layout read on the still board, before the demo.
    const { asked, release } = await mockHeldReplays(page);
    await open(page);
    await recordSounds(page);
    await expectNoDemoYet(page);
    const hudBefore = await page.locator('#hud').innerText();
    const fieldBefore = await fieldBox(page);
    const modeBefore = await hudMode(page);
    expect(hudBefore).toContain('SCORE 0');
    expect(hudBefore).toContain('0%/65%');
    // The still board until the demo starts, no veil; the tag already up.
    await page.clock.runFor(500);
    await expectNoDemoYet(page);
    expect(await labelOpacity(page)).toBe(TITLE_DEMO_LABEL_OPACITY);

    release();
    await waitForDemo(page);
    expect(asked).toEqual(['row0']);
    await page.clock.runFor(FRAME_MS * 2);
    // The finished picture, once the demo board has faded in.
    await untilFadedIn(page);
    const first = await demo(page);
    expect(first.veil).toBeCloseTo(0.55, 5);
    expect(await labelOpacity(page)).toBe(TITLE_DEMO_LABEL_OPACITY);
    // The demo run starts its stage with no start cue around its marker.
    const startCue = () => page.evaluate(() => (window as unknown as { __game__: GameHook }).__game__.getStartCue());
    expect(await startCue()).toBeNull();
    await expect(page.locator('#title-demo-label')).toBeVisible();
    await expect(page.locator('#title-demo-label')).toHaveText('DEMO');
    expect(await page.locator('#title-demo-label').evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('none');

    await page.clock.runFor(2000);
    const later = await demo(page);
    expect(later.shown).toBe(true);
    expect(later.ticks!).toBeGreaterThan(first.ticks! + 60);
    expect(later.marker).not.toEqual(first.marker);
    expect(await startCue()).toBeNull();

    // The HUD is still the live run's, and the field and the HUD lines kept their layout.
    expect(await page.locator('#hud').innerText()).toBe(hudBefore);
    expect(await fieldBox(page)).toEqual(fieldBefore);
    expect(await hudMode(page)).toEqual(modeBefore);
    expect((await live(page)).status).toBe('title');
    // Nothing of the record's owner is on the page.
    const text = await page.locator('body').innerText();
    expect(text).not.toContain(SECRET_NAME);
    expect(text).not.toContain(SECRET_HANDLE);
    expect(text).not.toContain('#1');

    // The fixed demo run ends on stage 1, where NORMAL has no Wisp surge.
    // Its claims take occupancy past half of the goal and then within 0.10
    // of it (on stage 6 those would raise the level to 1 and to 2) with its
    // stage still playing: through both, its level stays 0, its Wisp head
    // keeps COLOR_WISP_HEAD, and no surge ring is drawn.
    expect(DEMO_SURGE_CLAIMS.lastStage).toBe(1);
    expect(DEMO_SURGE_CLAIMS.pastHalf).toBeGreaterThan(0);
    expect(DEMO_SURGE_CLAIMS.withinMargin).toBeGreaterThan(DEMO_SURGE_CLAIMS.pastHalf);
    const surgeDraw = () =>
      page.evaluate(
        () =>
          (window as unknown as { __game__: { getWispSurgeDraw: () => { rings: unknown[]; headColors: string[] } } }).__game__.getWispSurgeDraw()
      );
    for (const claimTick of [DEMO_SURGE_CLAIMS.pastHalf, DEMO_SURGE_CLAIMS.withinMargin]) {
      await advanceUntil(
        page,
        async () => {
          const now = await demo(page);
          return now.shown && now.ticks !== null && now.ticks >= claimTick;
        },
        10_000
      );
      await page.clock.runFor(FRAME_MS * 2);
      const now = await demo(page);
      expect(now.shown).toBe(true);
      expect(now.status).toBe('playing');
      expect(now.surgeLevel).toBe(0);
      expect(await surgeDraw()).toEqual({ rings: [], headColors: ['#b967ff'] });
    }

    // And not a sound, the surge's included.
    expect(await page.evaluate(() => window.__demoSounds__)).toEqual([]);
  });

  test('starts as soon as the replay is ready: well within a second of the Title screen when it answers at once', async ({ page }) => {
    await mockBoard(page, fullBoard());
    let replaysAnswered = 0;
    const asked = await mockReplays(page, async (_id, route) => {
      await okReplay(route);
      replaysAnswered++;
    });
    await page.clock.install({ time: CLOCK_START });
    await page.clock.pauseAt(new Date(CLOCK_START.getTime() + 60_000));
    // Each answer is waited for, and the replay's read by the page, with the
    // clock stopped, so the game time counted below is the page's own (its
    // ticks and the replay's build), not however long the mocked network
    // takes on this machine.
    const boardAnswered = page.waitForResponse('**/api/ranking');
    await page.goto(APP_URL);
    await boardAnswered;
    let elapsed = 0;
    for (;;) {
      if (asked.length > 0) {
        await expect.poll(() => replaysAnswered).toBe(asked.length);
        await expect.poll(async () => (await demo(page)).hasRecord).toBe(true);
      }
      if ((await demo(page)).shown) break;
      expect(elapsed, 'the demo is up').toBeLessThan(DEMO_UP_WITHIN_MS);
      await page.clock.runFor(FRAME_MS);
      elapsed += FRAME_MS;
    }
    test.info().annotations.push({ type: 'demo up after', description: `${Math.round(elapsed)}ms` });
    expect(asked).toEqual(['row0']);
    await page.clock.runFor(FRAME_MS * 2);
    await expect(page.locator('#title-demo-label')).toBeVisible();
    expect((await demo(page)).ticks!).toBeLessThan(10);
  });

  test('the demo board fades in over 0.4s: the still board laid over it, fading in a straight line, while the demo plays on', async ({ page }) => {
    await recordFadeDraws(page);
    await mockBoard(page, fullBoard());
    // The replay held back until the still board is read.
    const { release } = await mockHeldReplays(page);
    await open(page);
    await expectNoDemoYet(page);
    // The tag up first, so the fade below is the demo board's alone.
    await untilTagUp(page);
    await expectNoDemoYet(page);
    const still = await topBorderGreens(page);
    expect(await takeFadeDraws(page)).toEqual([]);
    release();

    // The first frame that draws the demo board: the still board over it,
    // nearly opaque; the tag already at its opacity.
    const firstFrame = await firstDemoFrame(page);
    expectFadeStarting(firstFrame, 'up');
    const first = firstFrame.state;
    await takeFadeDraws(page);

    // Halfway: the demo has played on, and the still board is half laid
    // over it, in a straight line from where the fade started.
    await page.clock.runFor((TITLE_DEMO_FADE_IN_TICKS / 2) * FRAME_MS);
    const mid = await demo(page);
    expect(mid.shown).toBe(true);
    expect(mid.fade).toBeGreaterThan(0);
    expect(mid.ticks!).toBeGreaterThan(first.ticks!);
    expect(mid.fade).toBeGreaterThan(0.2);
    expect(mid.fade).toBeLessThan(0.8);
    const k = mid.ticks! - first.ticks!;
    expect(mid.fade).toBeCloseTo(first.fade - k / TITLE_DEMO_FADE_IN_TICKS, 5);
    expect(await labelOpacity(page)).toBe(TITLE_DEMO_LABEL_OPACITY);
    const midDraws = await takeFadeDraws(page);
    expect(midDraws.length).toBeGreaterThan(0);
    expect(midDraws[midDraws.length - 1]).toBeCloseTo(mid.fade, 5);
    const between = await topBorderGreens(page);

    // A little past 0.4s: faded in, the tag at the same opacity.
    await page.clock.runFor(TITLE_DEMO_FADE_IN_TICKS * FRAME_MS);
    const end = await demo(page);
    expect(end.shown).toBe(true);
    expect(end.fade).toBe(0);
    expect(end.veil).toBeCloseTo(0.55, 5);
    expect(await labelOpacity(page)).toBe(TITLE_DEMO_LABEL_OPACITY);
    // The rest of the fade drew the still board ever fainter; nothing after it.
    const rest = await takeFadeDraws(page);
    expect(rest.length).toBeGreaterThan(0);
    for (let i = 1; i < rest.length; i++) expect(rest[i]).toBeLessThanOrEqual(rest[i - 1]);
    const faded = await topBorderGreens(page);
    await page.clock.runFor(FRAME_MS * 3);
    expect(await takeFadeDraws(page)).toEqual([]);

    // On the canvas, halfway: along the top border, where the veil darkens
    // the demo board, each pixel sits between the still board's and the
    // demo board's, as far along as the fade says.
    const darkened = still.map((_, i) => i).filter((i) => still[i] - faded[i] > 40);
    expect(darkened.length).toBeGreaterThan(still.length / 2);
    for (const i of darkened) {
      expect(between[i]).toBeLessThan(still[i]);
      expect(between[i]).toBeGreaterThan(faded[i]);
    }
    const along = median(darkened.map((i) => (between[i] - faded[i]) / (still[i] - faded[i])));
    expect(along).toBeGreaterThan(mid.fade - 0.1);
    expect(along).toBeLessThan(mid.fade + 0.1);
  });

  // A canvas given its pixels for a new size (src/render/backingSize.ts) is
  // empty, and the copy laid over the demo board only fits the old one: the
  // pixels wait for the fade's end.
  test('resizing the window as the demo board comes in, and again during the fade, neither empties the board laid over it nor cuts the fade', async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 700 });
    await recordFadeDraws(page);
    await mockBoard(page, fullBoard());
    const { release } = await mockHeldReplays(page);
    await open(page, { countFrames: true });
    await untilTagUp(page);
    const size = () =>
      page.evaluate(() => {
        const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
        return { width: canvas.width, shown: Math.round(canvas.clientWidth * devicePixelRatio) };
      });
    const resize = async (width: number, height: number): Promise<void> => {
      const before = (await size()).shown;
      await page.setViewportSize({ width, height });
      await expect.poll(async () => (await size()).shown).not.toBe(before);
    };
    const { width } = await size();
    const still = median(await topBorderGreens(page));

    // Another size on every frame, so that none has settled when the demo board comes.
    release();
    let frames = 0;
    while ((await demo(page)).veil === 0) {
      expect(frames, 'the demo board comes').toBeLessThan(60);
      await resize(1200 + 20 * (frames % 2), 760 + 20 * (frames % 2));
      await takeFadeDraws(page);
      await toNextFrame(page);
      frames++;
    }
    const first = await demo(page);
    expect(first.fade).toBeGreaterThan(0.9);
    expect((await size()).width).toBe(width);
    // All but the last of the still board's border is there; the veiled demo board's is far darker.
    expect(Math.abs(median(await topBorderGreens(page)) - still)).toBeLessThan(20);

    let last = first;
    let resizedAgain = false;
    for (;;) {
      if (!resizedAgain && last.fade < 0.75) {
        await resize(1280, 800);
        resizedAgain = true;
      }
      await toNextFrame(page);
      const now = await demo(page);
      const ticks = now.loopTicks - first.loopTicks;
      const at = `${ticks} ticks into the fade`;
      expect(now.shown, at).toBe(true);
      expect(now.fade, at).toBeCloseTo(Math.max(0, first.fade - ticks / TITLE_DEMO_FADE_IN_TICKS), 5);
      if (now.fade === 0) break;
      expect((await size()).width, at).toBe(width);
      const draws = await takeFadeDraws(page);
      expect(draws, at).toHaveLength(1);
      expect(draws[0], at).toBeCloseTo(now.fade, 5);
      last = now;
    }
    expect(resizedAgain).toBe(true);

    // The size has settled meanwhile: its pixels come with the fade's end, and the demo board on them.
    await toNextFrame(page);
    const after = await size();
    expect(after.width).toBe(after.shown);
    expect(after.width).toBeGreaterThan(width);
    expect((await demo(page)).veil).toBeCloseTo(0.55, 5);
    expect(median(await topBorderGreens(page))).toBeGreaterThan(50);
  });

  test('a run started during the fade drops it: the next frame has no veil, no still board over it, no tag', async ({ page }) => {
    await recordFadeDraws(page);
    await mockBoard(page, fullBoard());
    // The replay held back until the page is open, so the first demo frame is seen.
    const { release } = await mockHeldReplays(page);
    await open(page);
    await untilTagUp(page);
    release();
    expectFadeStarting(await firstDemoFrame(page), 'up');
    await page.clock.runFor(8 * FRAME_MS);
    const during = await demo(page);
    expect(during.fade).toBeGreaterThan(0);
    expect(during.fade).toBeLessThan(1);
    await page.keyboard.press('Enter');
    // One frame at a time, to the first one with the run playing.
    for (let frames = 0; ; frames++) {
      expect(frames, 'the run starts').toBeLessThan(30);
      await takeFadeDraws(page);
      await page.clock.runFor(16);
      if ((await live(page)).status === 'playing') break;
    }
    const after = await demo(page);
    expect(after.shown).toBe(false);
    expect(after.fade).toBe(0);
    expect(after.veil).toBe(0);
    expect(await takeFadeDraws(page)).toEqual([]);
    await expect(page.locator('#title-demo-label')).toBeHidden();
    await page.clock.runFor(500);
    expect((await demo(page)).fade).toBe(0);
    expect(await takeFadeDraws(page)).toEqual([]);
  });

  test('a match against the CPU started during the fade lets the kept frame go at once, and the demo board fades in again after it', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await recordFadeDraws(page);
    await mockBoard(page, fullBoard());
    const { release } = await mockHeldReplays(page);
    await open(page, { countFrames: true });
    await untilTagUp(page);
    // The level select already open, so that only START is left to press.
    await page.locator('#versus-button').click();
    await page.clock.runFor(200);
    release();
    expectFadeStarting(await firstDemoFrame(page), 'up');
    await page.clock.runFor(8 * FRAME_MS);
    const during = await demo(page);
    expect(during.fade).toBeGreaterThan(0);
    const canvasPixels = await page.locator('#game-canvas').evaluate((el) => (el as HTMLCanvasElement).width * (el as HTMLCanvasElement).height);
    expect(during.fadeCopyPixels).toBe(canvasPixels);

    await takeFadeDraws(page);
    await page.locator('#versus-start').click();
    // Before the match draws a frame, and still so while it is on.
    expect(await demo(page)).toMatchObject({ fade: 0, fadeCopyPixels: 0 });
    await page.clock.runFor(500);
    expect(await versusState(page)).toMatchObject({ phase: 'ready' });
    expect(await demo(page)).toMatchObject({ shown: false, fade: 0, fadeCopyPixels: 0 });
    expect(await takeFadeDraws(page)).toEqual([]);

    // Back on Title from a short match, the demo board fades in as after a run.
    await startVersus(page, { level: 'normal', seed: 33, autopilot: true, ticks: 60 });
    await untilPhase(page, 'result', 20_000);
    await page.locator('#versus-title').click();
    // The first frame on Title has the still board; the demo's engine may be built right after it.
    await toNextFrame(page);
    expect(await demo(page)).toMatchObject({ veil: 0, fade: 0, fadeCopyPixels: 0 });
    const back = await firstDemoFrame(page);
    expectFadeStarting(back, 'rising');
    expect(back.state.fadeCopyPixels).toBeGreaterThan(0);
    await expectTagRisingThroughBoardFade(page, back);
    await untilFadedIn(page);
    expect((await demo(page)).fadeCopyPixels).toBe(0);
  });

  test('an Enter during the demo starts the very run a page without the demo starts, with the live board unveiled', async ({ browser }) => {
    const LIVE_SEED = 4242;
    const runOnce = async (withDemo: boolean) => {
      const context = await browser.newContext();
      const page = await context.newPage();
      await fixLiveSeed(page, LIVE_SEED);
      await mockBoard(page, withDemo ? fullBoard() : []);
      await mockReplays(page);
      await open(page);
      await page.clock.runFor(3000);
      expect((await demo(page)).shown).toBe(withDemo);
      await page.keyboard.press('Enter');
      await advanceUntil(page, async () => (await live(page)).status === 'playing', 500, 16);
      const start = await live(page);
      const afterStart = await demo(page);
      expect(afterStart.shown).toBe(false);
      expect(afterStart.veil).toBe(0);
      await expect(page.locator('#title-demo-label')).toBeHidden();
      // The same few moves on both pages, each held for a fixed number of
      // played ticks (the wall-clock time the page took to load shifts where
      // the ticks fall within a stretch of game time).
      await page.keyboard.down('ArrowLeft');
      await runTicks(page, 24);
      await page.keyboard.up('ArrowLeft');
      await page.keyboard.down('KeyX');
      await page.keyboard.down('ArrowDown');
      await runTicks(page, 18);
      await page.keyboard.up('ArrowDown');
      await page.keyboard.down('ArrowLeft');
      await runTicks(page, 18);
      await page.keyboard.up('ArrowLeft');
      await page.keyboard.down('ArrowUp');
      await runTicks(page, 24);
      await page.keyboard.up('ArrowUp');
      await page.keyboard.up('KeyX');
      await runTicks(page, 60);
      const after = await live(page);
      await context.close();
      return { start, after };
    };
    const withDemo = await runOnce(true);
    const without = await runOnce(false);
    expect(withDemo.start).toEqual(without.start);
    expect(withDemo.after).toEqual(without.after);
    expect(withDemo.after.marker).not.toEqual(withDemo.start.marker);
  });

  test('an Enter while the replay is still loading starts the run at once, and the late answer changes nothing', async ({ page }) => {
    await mockBoard(page, fullBoard());
    const { asked, release } = await mockHeldReplays(page);
    await open(page);
    await advanceUntil(page, async () => asked.length > 0, 3000);
    expect((await demo(page)).state).toBe('preparing');
    // The tag up over the still board while the replay loads.
    await expectNoDemoYet(page);
    expect((await tag(page)).opacity).toBeGreaterThan(0);
    await page.keyboard.press('Enter');
    // 1ms at a time to the first frame drawn with the run playing: the tag
    // hidden on that very frame, without fading out.
    await advanceUntil(page, async () => (await live(page)).status === 'playing', FRAME_MS * 2, 1);
    expect((await tag(page)).display).toBe('none');
    expect((await demo(page)).labelShown).toBe(false);
    const before = await live(page);
    const hud = async () => (await page.locator('#hud').innerText()).replace(/TIME \S+/, 'TIME');
    const hudBefore = await hud();

    release();
    await page.clock.runFor(1500);
    const after = await live(page);
    expect(after.status).toBe('playing');
    expect(after.marker).toEqual(before.marker);
    expect(after.score).toBe(before.score);
    expect(after.remaining).toBeLessThan(before.remaining);
    expect(await hud()).toBe(hudBefore);
    const state = await demo(page);
    expect(state.shown).toBe(false);
    expect(state.veil).toBe(0);
    await expect(page.locator('#title-demo-label')).toBeHidden();
    expect(asked).toEqual(['row0']);
  });

  test('back on Title after a GAME OVER, the demo plays again from the start without asking for the replay again', async ({ page }) => {
    await mockBoard(page, fullBoard());
    const asked = await mockReplays(page);
    await open(page, { countFrames: true });
    await waitForDemo(page);
    await page.clock.runFor(1000);
    const before = (await demo(page)).ticks!;
    expect(before).toBeGreaterThan(30);
    await page.keyboard.press('Enter');
    await page.clock.runFor(FRAME_MS * 2);
    await loseAllLivesToIgniter(page);
    await advanceUntil(page, () => page.locator('#gameover-back-button').isVisible(), 5000);
    await page.clock.runFor(1000);
    expect((await tag(page)).display).toBe('none');
    await page.locator('#gameover-back-button').click();
    // 1ms at a time: the demo's engine is built again as soon as Title is back.
    // The tick that brings Title back is drawn in the same frame, so this
    // stops on the first frame drawn on Title.
    await advanceUntil(page, async () => (await live(page)).status === 'title', 2000, 1);
    // On that very frame, the tag is back, from 0 (at most a tick of its fade
    // in), with no demo board yet.
    expectTagBackFromZero(await demo(page), await tag(page));
    // The first frame that draws the demo board again.
    const firstFrame = await firstDemoFrame(page);
    // From the start, not resumed: how many ticks play before the check
    // varies with when the engine's build lands, so compare with a margin.
    const again = firstFrame.state;
    expect(again.ticks!).toBeLessThan(20);
    expect(again.ticks!).toBeLessThan(before);
    // Back from a run, the demo board fades in again, from its first frame,
    // the tag still on its own way up from 0 — and on up to 0.7 frame by
    // frame while the demo board fades in under it.
    expectFadeStarting(firstFrame, 'rising');
    await expectTagRisingThroughBoardFade(page, firstFrame);
    await untilFadedIn(page);
    await expect(page.locator('#title-demo-label')).toBeVisible();
    expect(await labelOpacity(page)).toBe(TITLE_DEMO_LABEL_OPACITY);
    expect(asked).toEqual(['row0']);
  });

  test('the end of the record holds its last board, then plays it again from the start without a new request', async ({ page }) => {
    await mockBoard(page, fullBoard());
    const asked = await mockReplays(page);
    await open(page, { countFrames: true });
    await waitForDemo(page);
    await advanceUntil(page, async () => (await demo(page)).state === 'ended', 20_000, 250);
    const end = await demo(page);
    expect(end.shown).toBe(true);
    expect(end.fade).toBe(0);
    await page.clock.runFor(1000); // within the 2s end hold
    expect(await demo(page)).toMatchObject({ state: 'ended', shown: true, ticks: end.ticks, marker: end.marker, fade: 0 });
    // One drawn frame at a time through the start of the next playback, and
    // a little after it: no fade-in, the tag at its full opacity on every frame.
    const fades: number[] = [];
    const tags: number[] = [];
    let after = 0;
    for (let frames = 0; after < 10; frames++) {
      expect(frames, 'the next playback starts').toBeLessThan(4000 / 16);
      await toNextFrame(page);
      const now = await demo(page);
      expect(now.shown).toBe(true);
      fades.push(now.fade);
      tags.push(await labelOpacity(page));
      if (now.state === 'playing') after++;
    }
    expect(fades.every((f) => f === 0)).toBe(true);
    expect(tags.every((o) => o === TITLE_DEMO_LABEL_OPACITY)).toBe(true);
    expect((await demo(page)).ticks!).toBeLessThan(end.ticks!);
    await expect(page.locator('#title-demo-label')).toBeVisible();
    expect(asked).toEqual(['row0']);
  });

  test('a ranking REPLAY plays as before, with no veil or tag; leaving it brings the demo back', async ({ page }) => {
    await mockBoard(page, fullBoard());
    const asked = await mockReplays(page);
    await open(page);
    await waitForDemo(page);
    await page.clock.runFor(1000);
    const before = (await demo(page)).ticks!;
    expect(before).toBeGreaterThan(30);
    // Neither the demo nor the replay is a run to leave: no TITLE button.
    await expect(page.locator('#title-button')).toBeHidden();
    await page.locator('#ranking-button').click();
    await page.clock.runFor(200);
    await page.getByRole('button', { name: 'REPLAY' }).first().click();
    await advanceUntil(page, () => page.locator('#replay-stage-label').isVisible(), 3000);
    await page.clock.runFor(500);
    await expect(page.locator('#title-button')).toBeHidden();
    const during = await demo(page);
    expect(during.shown).toBe(false);
    expect(during.veil).toBe(0);
    await expect(page.locator('#title-demo-label')).toBeHidden();
    // The replay's board draws its Wisps, though the live run behind it
    // waits on Title with no demo shown: the record keeps one count of
    // Wisps throughout (its stage 1's), and every one of them is drawn.
    expect((await live(page)).status).toBe('title');
    expect(DEMO_WISP_COUNTS).toEqual([getStageConfig(1).wispCount]);
    const ribbons = await page.evaluate(
      () => (window as unknown as { __game__: { getWispRibbons: () => unknown[] } }).__game__.getWispRibbons().length
    );
    expect(ribbons).toBe(DEMO_WISP_COUNTS[0]);
    await countFramesFromNow(page);
    await toNextFrame(page);
    expect((await tag(page)).display).toBe('none');
    await page.getByRole('button', { name: 'EXIT' }).click();
    // The first frame drawn after it, on the Title screen: the tag back from
    // 0 at once, over the still board.
    await toNextFrame(page);
    expectTagBackFromZero(await demo(page), await tag(page));
    // The first frame that draws the demo board again.
    const firstFrame = await firstDemoFrame(page);
    await expect(page.getByRole('button', { name: 'CLOSE' })).toBeVisible(); // EXIT goes back to the list
    // From the start, not resumed (with a margin for the build, as above).
    const again = firstFrame.state;
    expect(again.ticks!).toBeLessThan(20);
    expect(again.ticks!).toBeLessThan(before);
    // Back from the ranking REPLAY, the demo board fades in again, from its
    // first frame, under the tag shown again from 0 and still on its way up —
    // and on up to 0.7 frame by frame while the demo board fades in under it.
    expectFadeStarting(firstFrame, 'rising');
    await expectTagRisingThroughBoardFade(page, firstFrame);
    // The demo's one request and the ranking REPLAY's own.
    expect(asked).toEqual(['row0', 'row0']);
  });

  test('with SOUND: ON, the music plays neither under the demo nor in a ranking REPLAY, and does in the run started after', async ({ page }) => {
    type Music = { playing: boolean; generation: number; scheduled: number };
    const music = () => page.evaluate(() => (window as unknown as { __game__: { getBgmState: () => Music } }).__game__.getBgmState());
    await installFakeAudio(page);
    await mockBoard(page, fullBoard());
    // The replay held back until the sound is on, so the demo plays with it on from its start.
    const { release } = await mockHeldReplays(page);
    await open(page);
    // Muted at first; the SOUND button on: a user gesture (the audio starts) that starts no run.
    await page.locator('#mute-button').click();
    await expect(page.locator('#mute-button')).toHaveText('SOUND: ON');
    await expectNoDemoYet(page);
    release();
    await waitForDemo(page);
    await page.clock.runFor(1000);
    expect((await demo(page)).shown).toBe(true);
    expect(await music()).toMatchObject({ playing: false, generation: 0, scheduled: 0 });

    await page.locator('#ranking-button').click();
    await page.clock.runFor(200);
    await page.getByRole('button', { name: 'REPLAY' }).first().click();
    await advanceUntil(page, () => page.locator('#replay-stage-label').isVisible(), 3000);
    await page.clock.runFor(1000);
    expect(await music()).toMatchObject({ playing: false, generation: 0, scheduled: 0 });
    await page.getByRole('button', { name: 'EXIT' }).click();
    await page.clock.runFor(200);
    await page.getByRole('button', { name: 'CLOSE' }).click();
    await page.clock.runFor(200);
    expect(await music()).toMatchObject({ playing: false, generation: 0, scheduled: 0 });

    await page.keyboard.press('Enter');
    await page.clock.runFor(500);
    expect((await live(page)).status).toBe('playing');
    const played = await music();
    expect(played).toMatchObject({ playing: true, generation: 1 });
    expect(played.scheduled).toBeGreaterThan(0);
  });

  test('tries the next candidate when the first replay is missing', async ({ page }) => {
    const board = fullBoard();
    board[1] = { ...board[1], replayAvailable: true };
    await mockBoard(page, board);
    const asked = await mockReplays(page, (id, route) =>
      id === 'row0' ? route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"not found"}' }) : okReplay(route)
    );
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await open(page);
    await waitForDemo(page);
    expect(asked).toEqual(['row0', 'row1']);
    await expect(page.locator('#title-demo-label')).toBeVisible();
    expect(errors).toEqual([]);
  });

  const stillCases: { name: string; board: Entry[] | 'fail'; replay?: (route: Route) => Promise<void> }[] = [
    { name: 'the board fails to load', board: 'fail' },
    { name: 'the board is empty', board: [] },
    { name: 'no row has a replay', board: fullBoard(false) },
    { name: 'the replay is 404', board: fullBoard(), replay: (route) => route.fulfill({ status: 404, body: '{}' }) },
    { name: 'the replay is 410', board: fullBoard(), replay: (route) => route.fulfill({ status: 410, contentType: 'application/json', body: '{"error":"gone"}' }) },
    { name: 'the replay is broken', board: fullBoard(), replay: (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"seed":' }) },
    {
      name: 'the replay cannot be decoded',
      board: fullBoard(),
      replay: (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ seed: 1, rleBase64: '!!!not-base64!!!', rulesetVersion: RULESET_VERSION, replayFormatVersion: REPLAY_FORMAT_VERSION }),
        }),
    },
  ];
  for (const c of stillCases) {
    test(`keeps the still Title board, silently, when ${c.name}, the DEMO tag fading out once that is known`, async ({ page }) => {
      // The answer that decides there is no demo (the board's, or the
      // failing replay's) held back until the tag is up and the still Title
      // screen's text is read.
      let releaseBoard!: () => void;
      const boardHeld = c.replay ? undefined : new Promise<void>((resolve) => (releaseBoard = resolve));
      await mockBoard(page, c.board, boardHeld);
      const { asked, release } = await mockHeldReplays(page, (_id, route) => (c.replay ?? okReplay)(route));
      const errors: string[] = [];
      page.on('pageerror', (err) => errors.push(err.message));
      await open(page, { countFrames: true });
      await expectNoDemoYet(page);
      await untilTagUp(page);
      await expectNoDemoYet(page);
      if (c.replay) await advanceUntil(page, async () => asked.length > 0, 3000);
      expect((await demo(page)).labelTarget).toBe('show');
      const textBefore = await textWithoutTag(page);
      expect(await page.locator('body').innerText()).toContain('DEMO');
      if (c.replay) release();
      else releaseBoard();
      // Known with the clock stopped: the answer read, the tag now on its way out.
      await expect.poll(async () => (await demo(page)).labelTarget).toBe('fade-out');
      expect((await tag(page)).opacity).toBe(TITLE_DEMO_LABEL_OPACITY);
      // Down one drawn frame at a time, as the page shows it: on each frame,
      // exactly as far down as the ticks played since the answer say (0.7 / 24
      // a tick), through values between 0 and 0.7, and hidden on the frame
      // the fade's last tick comes with (24 ticks, 0.4s).
      const perTick = TITLE_DEMO_LABEL_OPACITY / TITLE_DEMO_LABEL_FADE_TICKS;
      const ticksAtAnswer = (await demo(page)).loopTicks;
      let last = TITLE_DEMO_LABEL_OPACITY;
      let ticksDown = 0;
      const between: number[] = [];
      for (let frames = 0; ; frames++) {
        expect(frames, 'the tag hides').toBeLessThan(TITLE_DEMO_LABEL_FADE_TICKS * 2);
        await toNextFrame(page);
        const now = await tag(page);
        const state = await demo(page);
        ticksDown = state.loopTicks - ticksAtAnswer;
        if (now.display === 'none') {
          expect(state.labelShown).toBe(false);
          break;
        }
        expect(state.labelShown).toBe(true);
        expect(now.opacity).toBeLessThanOrEqual(last);
        // The page's computed opacity keeps 6 significant digits.
        expect(now.opacity, `down by the ${ticksDown} ticks played since the answer`).toBeCloseTo(TITLE_DEMO_LABEL_OPACITY - ticksDown * perTick, 5);
        expect(now.opacity).toBeGreaterThan(0);
        expect(state.labelOpacity).toBeCloseTo(now.opacity, 5);
        if (now.opacity < TITLE_DEMO_LABEL_OPACITY) between.push(now.opacity);
        last = now.opacity;
        expect(ticksDown, 'the tag hides within the fade’s ticks').toBeLessThan(TITLE_DEMO_LABEL_FADE_TICKS);
      }
      // It went down through the values in between, not from 0.7 straight to hidden.
      expect(between.length, 'frames with the tag shown between 0 and 0.7').toBeGreaterThan(TITLE_DEMO_LABEL_FADE_TICKS / 2);
      expect(between.some((o) => o > 0.2 && o < 0.5)).toBe(true);
      // Hidden on the frame the fade's last tick came with, from a tick's worth above 0.
      expect(ticksDown).toBe(TITLE_DEMO_LABEL_FADE_TICKS);
      expect(last).toBeCloseTo(perTick, 5);
      await page.clock.runFor(5000);
      const state = await demo(page);
      expect(state.shown).toBe(false);
      expect(state.veil).toBe(0);
      expect(state.labelShown).toBe(false);
      await expect(page.locator('#title-demo-label')).toBeHidden();
      // Nothing else on the page changed: the tag's line is all that went.
      const textAfter = await page.locator('body').innerText();
      expect(textAfter).not.toContain('DEMO');
      expect(textAfter).toBe(textBefore);
      expect(errors).toEqual([]);
      if (c.replay) {
        expect(asked).toEqual(['row0']);
        expect(state.state).toBe('off');
      } else {
        expect(asked).toEqual([]);
      }
    });
  }

  /**
   * From the very first frame (drawn, and counted, by openToFirstFrame()),
   * one drawn frame at a time for a few hundred ms: the DEMO tag never
   * shows, on any frame.
   */
  async function expectTagNeverShown(page: Page): Promise<void> {
    const frames = Math.ceil(600 / FRAME_MS);
    for (let frame = 0; frame < frames; frame++) {
      expect((await tag(page)).display, `on frame ${await framesDrawn(page)}`).toBe('none');
      expect((await demo(page)).labelShown).toBe(false);
      await toNextFrame(page);
    }
  }

  test('with reduced motion there is no demo, no DEMO tag and no replay request', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mockBoard(page, fullBoard());
    const asked = await mockReplays(page);
    await openToFirstFrame(page, 'hidden');
    await expectTagNeverShown(page);
    await page.clock.runFor(5000);
    expect((await demo(page)).shown).toBe(false);
    await expect(page.locator('#title-demo-label')).toBeHidden();
    expect(asked).toEqual([]);
  });

  test('a ?seed= page has no demo, no DEMO tag and no replay request', async ({ page }) => {
    await mockBoard(page, fullBoard());
    const asked = await mockReplays(page);
    await openToFirstFrame(page, 'hidden', '?seed=123');
    await expectTagNeverShown(page);
    await page.clock.runFor(5000);
    expect((await demo(page)).shown).toBe(false);
    await expect(page.locator('#title-demo-label')).toBeHidden();
    expect(asked).toEqual([]);
  });

  test('the DEMO tag shows from the Title screen’s first frame, before the replay, fading in to 0.7 over 0.4s on its own', async ({ page }) => {
    await mockBoard(page, fullBoard());
    // The replay held back: the tag comes up over the still board.
    const { release } = await mockHeldReplays(page);
    await openToFirstFrame(page, 'shown');
    expect((await live(page)).status).toBe('title');
    await expectNoDemoYet(page);
    const first = await tag(page);
    expect(first.opacity).toBe(0);
    expect((await demo(page)).loopTicks, 'the first frame played no tick').toBe(0);
    // Up in a straight line, one drawn frame at a time: on each frame, exactly
    // as far up as the ticks played say (0.7 / 24 a tick), the board still and
    // unveiled, through the fade's ticks and one more.
    const perTick = TITLE_DEMO_LABEL_OPACITY / TITLE_DEMO_LABEL_FADE_TICKS;
    const opacities = [first.opacity];
    for (let frames = 0; ; frames++) {
      expect(frames, 'the fade’s ticks play').toBeLessThan(TITLE_DEMO_LABEL_FADE_TICKS * 2);
      await toNextFrame(page);
      await expectNoDemoYet(page);
      const now = await tag(page);
      const state = await demo(page);
      // The page's computed opacity keeps 6 significant digits.
      expect(now.opacity, `on the frame ${state.loopTicks} ticks in`).toBeCloseTo(Math.min(TITLE_DEMO_LABEL_OPACITY, state.loopTicks * perTick), 5);
      expect(state.labelOpacity).toBeCloseTo(now.opacity, 5);
      opacities.push(now.opacity);
      if (state.loopTicks > TITLE_DEMO_LABEL_FADE_TICKS) break;
    }
    for (let i = 1; i < opacities.length; i++) expect(opacities[i]).toBeGreaterThanOrEqual(opacities[i - 1]);
    expect(opacities.some((o) => o > 0.2 && o < 0.5)).toBe(true);
    // 0.4s on: at 0.7, and it stays there.
    expect(opacities[opacities.length - 1]).toBe(TITLE_DEMO_LABEL_OPACITY);
    await page.clock.runFor(500);
    await expectNoDemoYet(page);
    expect((await tag(page)).opacity).toBe(TITLE_DEMO_LABEL_OPACITY);

    // The replay answered: the demo board fades in under the tag, which stays at 0.7.
    release();
    const firstFrame = await firstDemoFrame(page);
    expectFadeStarting(firstFrame, 'up');
    await page.clock.runFor((TITLE_DEMO_FADE_IN_TICKS / 2) * FRAME_MS);
    expect((await demo(page)).fade).toBeGreaterThan(0);
    expect((await tag(page)).opacity).toBe(TITLE_DEMO_LABEL_OPACITY);
  });

  for (const c of [
    { name: 'the board fails to load', board: 'fail' as const },
    { name: 'the board is empty', board: [] as Entry[] },
  ]) {
    test(`the DEMO tag up at 0 on the init() draw hides on the very first frame when ${c.name} before the first tick`, async ({ page }) => {
      let releaseBoard!: () => void;
      await mockBoard(page, c.board, new Promise<void>((resolve) => (releaseBoard = resolve)));
      const asked = await mockReplays(page);
      await page.clock.install({ time: CLOCK_START });
      await page.clock.pauseAt(new Date(CLOCK_START.getTime() + 60_000));
      await countFrames(page);
      await page.goto(APP_URL);
      // The init() draw, before any frame or tick: the tag up from 0, the board's answer still on its way.
      expect(await framesDrawn(page)).toBe(0);
      const atLoad = await tag(page);
      expect(atLoad.display).not.toBe('none');
      expect(atLoad.opacity).toBe(0);
      let state = await demo(page);
      expect(state.loopTicks).toBe(0);
      expect(state.candidatesSettled).toBe(false);
      expect(state.labelTarget).toBe('show');
      // The board answers with the clock stopped: no demo, known before the first tick.
      releaseBoard();
      await expect.poll(async () => (await demo(page)).candidatesSettled).toBe(true);
      state = await demo(page);
      expect(state.labelTarget).toBe('fade-out');
      expect(state.loopTicks).toBe(0);
      expect(await framesDrawn(page)).toBe(0);
      // The very first frame, with no tick: it has nothing to fade from 0, so it hides now.
      await advanceUntil(page, async () => (await framesDrawn(page)) > 0, 200, 1);
      expect(await framesDrawn(page)).toBe(1);
      state = await demo(page);
      expect(state.loopTicks, 'the first frame played no tick').toBe(0);
      expect(state.labelShown).toBe(false);
      expect(state.labelOpacity).toBe(0);
      expect((await tag(page)).display, 'the DEMO tag on the first frame').toBe('none');
      expect(state.shown).toBe(false);
      expect(state.veil).toBe(0);
      // And it stays hidden, on the still board, with no replay asked for.
      await page.clock.runFor(1000);
      state = await demo(page);
      expect(state.loopTicks).toBeGreaterThan(0);
      expect(state.labelShown).toBe(false);
      expect(state.shown).toBe(false);
      await expect(page.locator('#title-demo-label')).toBeHidden();
      expect(asked).toEqual([]);
    });
  }

  test('the DEMO tag shows while the ranking board has not answered yet', async ({ page }) => {
    let releaseBoard!: () => void;
    await mockBoard(page, fullBoard(), new Promise<void>((resolve) => (releaseBoard = resolve)));
    const asked = await mockReplays(page);
    // From the very first frame, one drawn frame at a time for a second: the
    // tag shows on every frame, up from 0 and never back down, over the still
    // board.
    await openToFirstFrame(page, 'shown');
    let last = 0;
    const frames = Math.ceil(1000 / FRAME_MS);
    for (let frame = 0; frame < frames; frame++) {
      const now = await tag(page);
      expect(now.display, `on frame ${await framesDrawn(page)}`).not.toBe('none');
      expect(now.opacity).toBeGreaterThanOrEqual(last);
      last = now.opacity;
      await toNextFrame(page);
    }
    const state = await demo(page);
    expect(state.state).toBe('waiting');
    expect(state.candidatesSettled).toBe(false);
    expect(state.labelTarget).toBe('show');
    await expectNoDemoYet(page);
    expect((await tag(page)).opacity).toBe(TITLE_DEMO_LABEL_OPACITY);
    expect(asked).toEqual([]);
    // The board in: the demo comes up under the tag, still at 0.7 on its first frame.
    releaseBoard();
    expectFadeStarting(await firstDemoFrame(page), 'up');
    await untilFadedIn(page);
    expect((await tag(page)).opacity).toBe(TITLE_DEMO_LABEL_OPACITY);
    expect(asked).toEqual(['row0']);
  });

  test('the demo board does not wait for the DEMO tag: with a short replay answered at once, it comes in while the tag is still fading in', async ({ page }) => {
    let replaysAnswered = 0;
    await mockBoard(page, fullBoard());
    const asked = await mockReplays(page, async (_id, route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: SHORT_DEMO_PAYLOAD });
      replaysAnswered++;
    });
    const boardAnswered = page.waitForResponse('**/api/ranking');
    await openToFirstFrame(page, 'shown');
    await boardAnswered;
    // 1ms at a time to the first frame that draws the demo board, each answer
    // waited for with the clock stopped, as the 500ms test does.
    let first: FirstDemoFrame | null = null;
    for (let elapsed = 0; elapsed < DEMO_UP_WITHIN_MS && first === null; elapsed++) {
      if (asked.length > 0) {
        await expect.poll(() => replaysAnswered).toBe(asked.length);
        await expect.poll(async () => (await demo(page)).hasRecord).toBe(true);
      }
      await page.clock.runFor(1);
      if ((await demo(page)).veil > 0) {
        first = { state: await demo(page), tag: await tag(page) };
      }
    }
    expect(first, 'the demo board is up').not.toBeNull();
    expectFadeStarting(first!, 'rising');
    expect(first!.tag.opacity).toBeGreaterThan(0);
    // The tag goes on up to 0.7 on its own, a tick's worth a frame, while the
    // demo board fades in under it, frame by frame; it came up on the page's
    // first tick.
    expect(await expectTagRisingThroughBoardFade(page, first!)).toBe(0);
    expect((await demo(page)).shown).toBe(true);
  });
});

// The DEMO tag sits inside the field's box, in its bottom-left corner, clear
// of the title text and the Title menu (its row and its three buttons), on
// every supported shape; the field and the HUD lines keep
// the layout they have without the demo. With the demo up, the field is the
// largest 4:3 box that fits below the HUD row, centered
// (tests/e2e/support/fieldLayout.ts), and the Japanese page has the same box
// as the English one. `smallField` marks the shapes whose field must fall on
// each side of the tag's 200px font-size threshold, so both sizes are checked.
const LAYOUTS: Array<{ viewport: { width: number; height: number }; hasTouch: boolean; smallField?: boolean }> = [
  { viewport: { width: 1280, height: 800 }, hasTouch: false, smallField: false },
  { viewport: { width: 390, height: 844 }, hasTouch: true },
  { viewport: { width: 844, height: 390 }, hasTouch: true },
  { viewport: { width: 667, height: 375 }, hasTouch: true, smallField: true },
];

/** Opens Title in a new context with the demo's board and replays mocked, and waits for the demo. */
async function openDemo(browser: Browser, c: (typeof LAYOUTS)[number], locale: string) {
  const context = await browser.newContext({ locale, viewport: c.viewport, hasTouch: c.hasTouch });
  const page = await context.newPage();
  await mockBoard(page, fullBoard());
  // The replay held back until the layout without the demo is read.
  const { release } = await mockHeldReplays(page);
  await open(page);
  await expectNoDemoYet(page);
  const fieldBefore = await fieldBox(page);
  const modeBefore = await hudMode(page);
  release();
  await waitForDemo(page);
  await page.clock.runFor(FRAME_MS * 2);
  // The layout read with the demo board faded in.
  await untilFadedIn(page);
  return { context, page, fieldBefore, modeBefore };
}

for (const c of LAYOUTS) {
  for (const locale of ['en-US', 'ja-JP']) {
    test(`the DEMO tag at ${c.viewport.width}x${c.viewport.height} (${locale}) stays on the field, clear of the title text and the Title menu`, async ({ browser }) => {
      const { context, page, fieldBefore, modeBefore } = await openDemo(browser, c, locale);
      const field = await expectFieldFitsGameRoot(page, { position: true });
      expect(field).toEqual(fieldBefore);
      expect(await hudMode(page)).toEqual(modeBefore);
      if (c.smallField !== undefined) expect(field.height < 200).toBe(c.smallField);
      if (locale !== 'en-US') {
        // The same box as on the English page with the demo up, on the same machine.
        const en = await openDemo(browser, c, 'en-US');
        expect(field).toEqual(await fieldBox(en.page));
        await en.context.close();
      }
      const boxes = await page.evaluate(() => {
        const r = (id: string) => {
          const b = document.getElementById(id)!.getBoundingClientRect();
          return { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
        };
        return {
          field: r('game-canvas'),
          label: r('title-demo-label'),
          fontSize: getComputedStyle(document.getElementById('title-demo-label')!).fontSize,
          others: {
            screen: r('screen'),
            menu: r('title-menu'),
            howToPlay: r('how-to-play-button'),
            ranking: r('ranking-button'),
            mode: r('difficulty-button'),
          },
        };
      });
      expect(boxes.label.left).toBeGreaterThanOrEqual(boxes.field.left);
      expect(boxes.label.top).toBeGreaterThanOrEqual(boxes.field.top);
      expect(boxes.label.right).toBeLessThanOrEqual(boxes.field.right);
      expect(boxes.label.bottom).toBeLessThanOrEqual(boxes.field.bottom);
      // In the bottom-left corner.
      expect(boxes.label.left - boxes.field.left).toBeLessThan(20);
      expect(boxes.field.bottom - boxes.label.bottom).toBeLessThan(20);
      expect(boxes.fontSize).toBe(field.height < 200 ? '10px' : '12px');
      for (const [name, other] of Object.entries(boxes.others)) {
        const overlaps =
          boxes.label.left < other.right && other.left < boxes.label.right && boxes.label.top < other.bottom && other.top < boxes.label.bottom;
        expect(overlaps, `DEMO overlaps ${name}`).toBe(false);
      }
      await context.close();
    });
  }
}
