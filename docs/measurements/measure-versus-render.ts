// Times the frames of a versus match (src/versus/) that draw the most at once,
// in Chromium with the CPU slowed down 4 times: the ones with the person's
// MAX! text and a line breaking up both on the board, and no others. A CPU
// player plays both sides.
//
// The matches are played here first, without a browser, to find where the two
// come together. The page then runs each of them at full speed to just before
// that, stands still while the CPU is slowed down, and goes on in real time.
// After every frame the match is asked what is to be seen on the board
// (window.__versus__.getState()); the frame counts only with both. By the
// drawing's own rule (isBreakShown() and textOpacity() in src/versus/fx.ts): a
// line whose pieces have all faded, though still kept, does not count.
//
// For every such frame: the main thread's time in the page's
// requestAnimationFrame callback, which is the frame's game ticks and the
// whole drawing of it; and the time since the frame before, which also holds
// what the browser does after the callback. The limit on the first is one
// 60Hz frame, 16.7ms, for 95% of FRAMES frames.
//
//   npx playwright test --config docs/measurements/versus-render.config.ts
//
// Not while the E2E suite runs: it uses the same servers. `-g pc` or
// `-g phone` measures one screen, in one to two minutes. Writes
// versus-render-<screen>-<timestamp>.json next to this file; the times depend
// on the machine.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { mulberry32 } from '../../src/core/rng';
import { Bot } from '../../src/versus/core/bot';
import { LEVELS, LEVEL_WISP_SPEED, botSeed } from '../../src/versus/core/levels';
import { Match } from '../../src/versus/core/match';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GAME_URL = 'http://localhost:4173/?lang=en';
const CPU_SLOWDOWN = 4;
const LIMIT_MS = 1000 / 60;
const FRAMES = 600;
/** Frames timed of the single-player run, for comparison. */
const SINGLE_FRAMES = 150;
/** Match ticks run in real time, not counted, before the two are together. */
const LEAD_TICKS = 20;
/** A MAX! claim and a lost line this close (in ticks) are on the board together for a while. */
const TOGETHER_TICKS = 40;
/** The two have come together by this long after the later one, or do not at all. */
const GIVE_UP_TICKS = 60;
/** Later in a match than this is too long to wait for. */
const LATEST_TICK = 2400;
/**
 * The seeds of 1 to 600 whose match has such a moment (going through them all
 * takes a minute). After a change to the rules or the CPU player, look again:
 * a seed that lost its moment is left out, and with too few the measurement fails.
 */
const SEEDS = [
  1, 27, 42, 46, 71, 72, 80, 96, 108, 113, 122, 125, 140, 142, 145, 153, 155, 168, 194, 195, 234, 241, 243, 245, 251, 261, 314, 315, 318, 324, 332,
  356, 367, 421, 449, 497, 510, 512, 517, 530, 597,
];
/** How often the matches are gone through, where frames are dropped and one time is not enough. */
const ROUNDS = 3;
const MAX_TEXT = 'MAX!';
const SCREENS = [
  { name: 'pc', width: 1280, height: 800, deviceScaleFactor: 1, hasTouch: false },
  { name: 'phone', width: 390, height: 844, deviceScaleFactor: 3, hasTouch: true },
];

interface Moment {
  seed: number;
  /** The match's tick the two are first together at. */
  tick: number;
}

interface Timed {
  work: number[];
  intervals: number[];
}

/**
 * Where the person's MAX! claim and a lost line first come close together in
 * the match of a seed; null when nowhere in time. The page has the last word
 * on what is on the board.
 */
function findMoment(seed: number): Moment | null {
  const match = new Match(mulberry32(seed), { wispSpeed: LEVEL_WISP_SPEED.normal });
  // The players of a match the page starts with `autopilot` (src/versus/controller.ts).
  const you = new Bot(1, LEVELS.hard, mulberry32(seed ^ 77));
  const cpu = new Bot(2, LEVELS.normal, mulberry32(botSeed(seed)));
  let max = -Infinity;
  let broken = -Infinity;
  while (match.result === null && match.tick < LATEST_TICK) {
    match.step(you.decide(match), cpu.decide(match));
    for (const event of match.drainEvents()) {
      if (event.type === 'lose') broken = match.tick;
      else if (event.who === 1 && event.capped) max = match.tick;
    }
    if (Math.abs(max - broken) <= TOGETHER_TICKS) return { seed, tick: match.tick };
  }
  return null;
}

/** The moments of the matches of SEEDS, the earliest in a match first. */
function findMoments(): Moment[] {
  return SEEDS.map(findMoment)
    .filter((moment): moment is Moment => moment !== null)
    .sort((a, b) => a.tick - b.tick);
}

/**
 * Puts the page's frames under window.__frames__: `mode` is how its clock goes
 * — 'real', 'fast' (as many ticks a frame as the game allows) or 'still' —
 * and every frame `counts` returns true for is timed.
 */
const FRAMES_SCRIPT = `(() => {
  const frames = { mode: 'real', counts: () => false, until: () => false, work: [], intervals: [] };
  window.__frames__ = frames;
  const real = window.requestAnimationFrame.bind(window);
  let clock = 0;
  let last = null;
  let gameLoop = null;
  window.requestAnimationFrame = (callback) => {
    // The game's loop is the first to ask; what waits in the page for this
    // script asks for frames too, and is no part of the game's.
    gameLoop ??= callback;
    if (callback !== gameLoop) return real(callback);
    return real((now) => {
      const interval = last === null ? 0 : now - last;
      last = now;
      clock += frames.mode === 'fast' ? 250 : frames.mode === 'still' ? 0 : interval;
      const from = performance.now();
      callback(clock);
      const work = performance.now() - from;
      if (frames.mode === 'fast' && frames.until()) frames.mode = 'still';
      if (frames.mode === 'real' && frames.counts()) {
        frames.work.push(work);
        frames.intervals.push(interval);
      }
    });
  };
})()`;

const take = (page: Page): Promise<Timed> =>
  page.evaluate<Timed>('({ work: window.__frames__.work.splice(0), intervals: window.__frames__.intervals.splice(0) })');

const slowDown = (client: CDPSession, rate: number): Promise<unknown> => client.send('Emulation.setCPUThrottlingRate', { rate });

/** Times the frames of one match with both on the board. */
async function timeMoment(page: Page, client: CDPSession, { seed, tick }: Moment): Promise<Timed> {
  await slowDown(client, 1);
  await page.evaluate(`(() => {
    const frames = window.__frames__;
    const state = () => window.__versus__.getState();
    const both = () => state().breaks > 0 && state().texts.includes('${MAX_TEXT}');
    window.__versus__.start({ seed: ${seed}, level: 'normal', autopilot: true });
    frames.seen = false;
    frames.over = false;
    frames.until = () => state().tick >= ${tick - LEAD_TICKS - 15};
    frames.counts = () => {
      const now = both();
      if (now) frames.seen = true;
      else if (frames.seen || state().phase !== 'play' || state().tick > ${tick + GIVE_UP_TICKS}) frames.over = true;
      return now && !frames.over;
    };
    frames.mode = 'fast';
  })()`);
  await page.waitForFunction(`window.__frames__.mode === 'still'`);
  await slowDown(client, CPU_SLOWDOWN);
  await page.evaluate(`window.__frames__.mode = 'real'`);
  await page.waitForFunction('window.__frames__.over');
  return take(page);
}

const round = (value: number): number => Math.round(value * 100) / 100;

function summary(times: number[]): { median: number; p95: number; p99: number; max: number } {
  const sorted = [...times].sort((a, b) => a - b);
  const at = (p: number): number => round(sorted[Math.ceil(p * sorted.length) - 1]);
  return { median: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1) };
}

for (const { name, width, height, deviceScaleFactor, hasTouch } of SCREENS) {
  test(`${name}: 95% of ${FRAMES} frames with a MAX! and a breaking line within a 60Hz frame`, async ({ browser }) => {
    const moments = findMoments();
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor, hasTouch });
    const page = await context.newPage();
    await page.addInitScript(FRAMES_SCRIPT);
    await page.route('**/api/**', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));
    await page.goto(GAME_URL);
    await page.locator('#versus-button').waitFor();
    await page.evaluate('document.fonts.ready.then(() => true)');
    const client = await context.newCDPSession(page);
    await slowDown(client, CPU_SLOWDOWN);
    // For comparison: the start of a single-player run on the same screen.
    await page.keyboard.press('Enter');
    await page.evaluate('window.__frames__.counts = () => true');
    await page.waitForFunction(`window.__frames__.work.length >= ${SINGLE_FRAMES}`);
    const single = await take(page);
    await page.reload();
    await page.locator('#versus-button').waitFor();

    const work: number[] = [];
    const intervals: number[] = [];
    const matches: (Moment & { frames: number })[] = [];
    for (const moment of Array<Moment[]>(ROUNDS).fill(moments).flat()) {
      if (work.length >= FRAMES) break;
      const timed = await timeMoment(page, client, moment);
      const frames = Math.min(timed.work.length, FRAMES - work.length);
      work.push(...timed.work.slice(0, frames));
      intervals.push(...timed.intervals.slice(0, frames));
      matches.push({ ...moment, frames });
    }
    await context.close();
    expect(work.length, 'frames with both on the board').toBe(FRAMES);

    const out = {
      measuredAt: new Date().toISOString(),
      machine: { cpu: os.cpus()[0]?.model ?? 'unknown', node: process.version, browser: browser.version() },
      screen: { name, width, height, deviceScaleFactor },
      cpuSlowdown: CPU_SLOWDOWN,
      limitMs: round(LIMIT_MS),
      onlyFramesWith: ['a MAX! text that shows', 'a line breaking up of which something is drawn'],
      matches,
      frames: work.length,
      workMs: summary(work),
      framesOverLimit: work.filter((ms) => ms > LIMIT_MS).length,
      intervalMs: summary(intervals),
      singlePlayForComparison: { frames: single.work.length, workMs: summary(single.work), intervalMs: summary(single.intervals) },
    };
    const file = path.join(HERE, `versus-render-${name}-${out.measuredAt.replace(/[:.]/g, '-')}.json`);
    fs.writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`);
    console.log(`${path.basename(file)}: ${JSON.stringify({ matches: matches.length, work: out.workMs, over: out.framesOverLimit, interval: out.intervalMs, single: out.singlePlayForComparison })}`);
    expect(out.workMs.p95).toBeLessThanOrEqual(LIMIT_MS);
  });
}
