// Every picture the script takes — the screenshots in docs/images/ and the
// shared link's card, public/og-image.png: its name, where it is written,
// the screen it is taken on (size, device scale, language, touch), the saved
// state and the made-up ranking it starts from, how the screen is brought to
// the picture, and the part of the page kept. To add or fix a picture, add
// or fix its entry here and run `npm run docs:shots -- <name>`.
//
// The runs are ordinary runs — keys on the faked clock, the seed fixed —
// so the HUD's goal, the high score and the ranking offer read as they
// would for a player. The pictures from stage 3 on play the core's surge
// run's recorded input instead of keys (./surgeRun.ts), still an ordinary
// run. Two pictures change a setting: ember-blaze, a close-up of the field
// with no HUD in it, which shortens the time between Ember pairs, and
// readme-debug, which shows the debug panel's slider being used.
import { setTimeout as sleep } from 'node:timers/promises';
import type { Page } from '@playwright/test';
import {
  COLOR_WISP_HEAD_SURGE_2,
  EASY_INITIAL_LIVES,
  GRID_HEIGHT,
  GRID_WIDTH,
  INITIAL_LIVES,
  RULESET_VERSION,
  TITLE_DEMO_LABEL_OPACITY,
} from '../../src/config';
import { demoReplayPayload } from './demoReplay';
import { ALL_HINTS, probe, type OpenPage, type PageSetup, type Probe, type RankingEntry, type Viewport } from './page';
import { addOgOverlay, expectOgTaglineInBoard, expectWispsClearOfBoard, loadOgTaglineFont } from './ogImage';
import { installSurgeRun, playSurgeRunTo, SURGE_RUN_SEED } from './surgeRun';
import {
  advanceUntilShown,
  cutColumn,
  drawTo,
  drawUntilClosed,
  flushTasks,
  settle,
  startRun,
  stepTimers,
  wait,
  waitFor,
  waitOutGrace,
  walkToX,
} from './actions';

export interface Clip {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Shot {
  name: string;
  /** Where the PNG is written, relative to the repository's root; docs/images/<name>.png when absent. */
  out?: string;
  /** 'dev' for the dev-only debug panel; 'preview' (the production build) otherwise. */
  server: 'preview' | 'dev';
  setup: () => PageSetup;
  prepare: (page: Page, opened: OpenPage) => Promise<void>;
  /** The part of the page kept (CSS px); the whole screen when absent. */
  clip?: (page: Page) => Promise<Clip>;
}

// Screen sizes (CSS px); taken at device scale 2 unless the Viewport sets deviceScale.
const README: Viewport = { width: 1000, height: 840, touch: false };
const GUIDE: Viewport = { width: 1000, height: 750, touch: false };
const TITLE: Viewport = { width: 900, height: 760, touch: false };
const DEBUG: Viewport = { width: 1280, height: 840, touch: false };
const PORTRAIT: Viewport = { width: 390, height: 844, touch: true };
const LANDSCAPE: Viewport = { width: 844, height: 390, touch: true };
/** The shared link's card: 1200×630 image px. */
const OG_CARD: Viewport = { width: 1200, height: 630, touch: false, deviceScale: 1 };

const SAVED_BEST = 18349;

const board = (rows: Array<[string, number, number]>): RankingEntry[] =>
  rows.map(([name, score, stage], i) => ({
    id: `doc${i + 1}`,
    createdAt: `2026-10-${String(20 - i).padStart(2, '0')}T12:00:00Z`,
    score,
    stage,
    name,
    xHandle: null,
    replayAvailable: true,
  }));

/** Made-up names: no real player appears in a picture. Six rows, so any score can still be posted. */
const SHORT_BOARD = board([
  ['NEON_RIDER', 24310, 4],
  ['SLOW_AND_STEADY', 18349, 3],
  ['LINE_WALKER', 15664, 3],
  ['QIX_FAN', 11056, 2],
  ['CORNER_CUTTER', 6593, 2],
  ['STAGE_HUNTER', 4602, 1],
]);

/** A player's first few matches against the CPU; the strongest not tried yet. */
const VERSUS_RECORD: PageSetup['versusRecord'] = {
  easy: { win: 3, lose: 1, draw: 0 },
  normal: { win: 2, lose: 3, draw: 0 },
};

let demoPayload: string | null = null;
const replayPayload = (): string => (demoPayload ??= demoReplayPayload());

function base(viewport: Viewport, over: Partial<PageSetup> = {}): PageSetup {
  return {
    viewport,
    locale: 'en-US',
    seed: 1,
    highScore: SAVED_BEST,
    hintsSeen: ALL_HINTS,
    soundOn: false,
    ranking: 'fail',
    rulesetVersion: RULESET_VERSION,
    ...over,
  };
}

const log = process.argv.includes('--log') ?(...args: unknown[]) => console.log(...args) : () => undefined;

// Every picture checks, just before it is taken, that the screen is in the
// state it is meant to show, and fails rather than take a different one.
function expect(condition: boolean, what: string, state?: Probe): void {
  if (!condition) throw new Error(`${what}${state ? `: ${JSON.stringify(state)}` : ''}`);
}

/** Reads the game's state and fails unless `check` holds on it. */
async function expectState(page: Page, check: (p: Probe) => boolean, what: string): Promise<Probe> {
  const p = await probe(page);
  expect(check(p), what, p);
  return p;
}

/**
 * The DEMO tag as a Title screen picture means it: up at its full opacity
 * over the demo board, and gone where the demo does not play (the board
 * offers it nothing, or every candidate failed). The tag shows from the
 * Title screen's first frame while the demo may still come, then fades out
 * once it will not, so a picture of the still Title board waits for that.
 */
async function expectTitleDemoTag(page: Page): Promise<void> {
  const p = await probe(page);
  if (p.demoShown) expect(p.demoLabelShown && p.demoLabelOpacity === TITLE_DEMO_LABEL_OPACITY, 'the DEMO tag up over the demo board', p);
  else expect(!p.demoLabelShown, 'no DEMO tag on the still Title board', p);
}

/** The run still on, no life lost: nothing went wrong while the picture was waited for. */
const playingWithLives =
  (lives: number) =>
  (p: Probe): boolean =>
    p.status === 'playing' && p.lives === lives && !p.paused;
/** playingWithLives() for a NORMAL run. */
const playingFullLives = playingWithLives(INITIAL_LIVES);

/** The last frame drew neither the stage's title nor its start cue (both last the stage's first second). */
const STAGE_START_GONE = `window.__game__.getFxTextBoxes().stageTitle === null && window.__game__.getStartCue() === null`;

/** The HUD's row as shown. */
const hudText = (page: Page): Promise<string> => page.evaluate<string>(`document.getElementById('hud-row').innerText`);

/** The GAME OVER result's best line ('to-best', 'to-best-near' or 'new-record'; null while not shown). */
async function gameOverBest(page: Page): Promise<{ best: string | null; highlight: string | null }> {
  return page.evaluate(`(() => { const r = window.__game__.getGameOverResult(); return { best: r.best, highlight: r.highlight }; })()`);
}

const PANEL_SHOWN = `(() => { const p = document.getElementById('how-to-play-panel'); return p !== null && p.getClientRects().length > 0; })()`;

/** HOW TO PLAY opened from the Title screen. */
async function openHowToPlay(page: Page): Promise<void> {
  await page.locator('#how-to-play-button').click();
  await wait(page, 500);
  expect(await page.evaluate<boolean>(PANEL_SHOWN), 'the HOW TO PLAY panel open');
  await expectTitleDemoTag(page);
}

// ---- Waiting on the mocked API, the clock stopped --------------------------

async function waitAnswered(page: Page, opened: OpenPage, kind: 'ranking' | 'replay', count: number): Promise<void> {
  const deadline = Date.now() + 20_000;
  while (opened.answered[kind] < count) {
    if (Date.now() > deadline) throw new Error(`no ${kind} answer #${count}`);
    await sleep(20);
  }
  // The answer's body is read and parsed in later tasks of the page.
  await flushTasks(page);
}

/** Waits, the clock stopped, until the page has asked for `count` replays. */
async function waitRequested(opened: OpenPage, count: number): Promise<void> {
  const deadline = Date.now() + 20_000;
  while (opened.requested.replay < count) {
    if (Date.now() > deadline) throw new Error(`no replay request #${count}`);
    await sleep(20);
  }
}

/** Runs the faked clock on to performance.now() = `at` (ms), failing if it is already past it. */
async function runTo(page: Page, at: number, what: string): Promise<void> {
  const now = await page.evaluate<number>('performance.now()');
  if (now > at) throw new Error(`${what}: the clock is at ${now}, past ${at}`);
  await page.clock.runFor(at - now);
}

// The Title demo's picture on the faked clock (performance.now(), ms; the
// first frame is drawn at 1000, see page.ts): the demo asks for its replay on
// the Title screen's first ticks, its answer is held until
// TITLE_DEMO_ANSWER_AT_MS, and the picture is taken at TITLE_DEMO_SHOT_AT_MS.
// The demo's tick (where its marker and Wisps are) and the frames drawn (the
// Wisp's bolt and its tip) are then the same every run.
const TITLE_DEMO_ANSWER_AT_MS = 1_772;
const TITLE_DEMO_SHOT_AT_MS = 5_778;
/**
 * The Title demo up and playing (setup.holdReplays): the board's answer and
 * the replay's wait with the clock stopped, the replay's at a fixed time; the
 * page has read it and started building before the clock moves on, and it is
 * built over its zero-delay timers, so the demo always starts on the same
 * tick.
 */
async function titleDemo(page: Page, opened: OpenPage): Promise<void> {
  await waitAnswered(page, opened, 'ranking', 1);
  await waitFor(page, (p) => p.demoState === 'preparing', 500, 'the demo asks for its replay');
  await runTo(page, TITLE_DEMO_ANSWER_AT_MS, 'the replay answered');
  await expectState(page, (p) => p.demoState === 'preparing' && !p.demoHasRecord, 'the replay still held');
  opened.releaseReplays('answer');
  await waitAnswered(page, opened, 'replay', 1);
  await settle(page, `window.__game__.getTitleDemo().hasRecord`, 'the demo has read its replay');
  await stepTimers(page, `window.__game__.getTitleDemo().state === 'playing'`, 'the demo is built');
  await runTo(page, TITLE_DEMO_SHOT_AT_MS, 'the picture');
  await expectState(page, (p) => p.status === 'title' && p.demoState === 'playing' && p.demoShown && p.demoFade === 0, 'the Title demo playing, faded in');
  await expectTitleDemoTag(page);
}

/** RANKING opened on the Title screen and its rows drawn. */
async function openRanking(page: Page, opened: OpenPage): Promise<void> {
  await waitAnswered(page, opened, 'ranking', 1);
  await page.locator('#ranking-button').click();
  await waitAnswered(page, opened, 'ranking', 2);
  await settle(page, `document.querySelectorAll('#ranking-list-body button').length > 0`, 'ranking rows');
  await wait(page, 200);
}

/** A versus match at NORMAL played by CPU players on both sides, which is not recorded. */
async function startVersus(page: Page, seed: number): Promise<void> {
  await page.evaluate(`window.__versus__.start({ seed: ${seed}, level: 'normal', autopilot: true })`);
}

// ---- Field geometry ----------------------------------------------------------

/** The page box of the field cells from (x0, y0) to (x1, y1), grown by `pad` CSS px. */
async function fieldClip(page: Page, x0: number, y0: number, x1: number, y1: number): Promise<Clip> {
  const r = await page.evaluate<{ left: number; top: number; width: number; height: number }>(
    `(() => { const r = document.getElementById('game-canvas').getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; })()`
  );
  const cw = r.width / GRID_WIDTH;
  const ch = r.height / GRID_HEIGHT;
  return { x: r.left + x0 * cw, y: r.top + y0 * ch, width: (x1 - x0) * cw, height: (y1 - y0) * ch };
}

/** A clip of `w`×`h` CSS px centred on field cell `at`, kept inside the field. */
async function clipAround(page: Page, at: { x: number; y: number }, w: number, h: number): Promise<Clip> {
  const field = await fieldClip(page, 0, 0, GRID_WIDTH, GRID_HEIGHT);
  const cx = field.x + ((at.x + 0.5) * field.width) / GRID_WIDTH;
  const cy = field.y + ((at.y + 0.5) * field.height) / GRID_HEIGHT;
  const x = Math.round(Math.min(Math.max(cx - w / 2, field.x - 8), field.x + field.width + 8 - w));
  const y = Math.round(Math.min(Math.max(cy - h / 2, field.y - 8), field.y + field.height + 8 - h));
  return { x, y, width: w, height: h };
}

/** The HUD row and the occupancy gauge under it, across the screen. */
async function hudClip(page: Page): Promise<Clip> {
  const box = await page.evaluate<{ top: number; bottom: number; width: number }>(
    `(() => { const row = document.getElementById('hud-row').getBoundingClientRect(); const gauge = document.getElementById('hud-gauge').getBoundingClientRect(); return { top: row.top, bottom: Math.max(row.bottom, gauge.bottom), width: document.documentElement.clientWidth }; })()`
  );
  return { x: 0, y: Math.floor(box.top), width: box.width, height: Math.ceil(box.bottom - box.top) + 2 };
}

// ---- Runs --------------------------------------------------------------------

// Seed 1: the Wisp starts on the right half of the field (x 122), so the
// left side is the safe one to claim first.

/** A fast cut down column 40: the left quarter becomes blue (a BIG CLAIM). `lives`: the run's lives, 5 on EASY. */
async function firstClaim(page: Page, lives = INITIAL_LIVES): Promise<Probe> {
  const p = await cutColumn(page, 40, 'Space');
  expect(p.occ > 0 && p.lives === lives, 'first claim', p);
  return p;
}

/** A slow cut up column 128 after the first claim: a red strip on the right. */
async function slowClaim(page: Page): Promise<Probe> {
  const before = await probe(page);
  await walkToX(page, 128);
  const p = await drawUntilClosed(page, 'up', 'Shift');
  expect(p.occ > before.occ && p.lives === 3, 'slow claim', p);
  return p;
}

/** Loses one life to the Igniter: a short stub into the field, then standing still on it. */
async function missToIgniter(page: Page, x: number): Promise<Probe> {
  const before = await probe(page);
  await walkToX(page, x);
  await drawTo(page, before.marker.y === 0 ? 'down' : 'up', before.marker.y === 0 ? 12 : GRID_HEIGHT - 13, 'Space');
  return waitFor(page, (p) => p.lives < before.lives, 20_000, 'the Igniter catches up');
}

/** Ends the run on lives: misses to the Igniter until GAME OVER. */
async function loseAllLives(page: Page): Promise<void> {
  for (let i = 0; i < 6; i++) {
    const p = await probe(page);
    if (p.status === 'gameover') break;
    await waitOutGrace(page);
    await missToIgniter(page, 70);
  }
  await waitFor(page, (p) => p.status === 'gameover', 5_000, 'GAME OVER');
}

const MODAL_SHOWN = `(() => { const m = document.getElementById('gameover-modal'); return m !== null && getComputedStyle(m).display !== 'none'; })()`;

/** On through the game-ending miss until the GAME OVER modal is up (it asks the board then). */
async function modalShown(page: Page): Promise<void> {
  for (let ms = 0; ms < 5_000; ms += 16) {
    if (await page.evaluate<boolean>(MODAL_SHOWN)) return;
    await page.clock.runFor(16);
  }
  throw new Error('no GAME OVER modal');
}

/** GAME OVER's count-up, highlight and best line all shown. */
async function finishGameOver(page: Page): Promise<void> {
  await modalShown(page);
  await wait(page, 1_500);
  await settle(page, `window.__game__.getGameOverResult().finished`, 'the GAME OVER result');
}

/**
 * Stage 1 cleared by full-height cuts, left to right, away from the Wisp:
 * ends on STAGE CLEAR with its result still counting.
 */
async function clearStage1(page: Page): Promise<Probe> {
  let p = await probe(page);
  for (const x of [40, 70, 95, 115, 135]) {
    if (p.status !== 'playing') break;
    if (p.wisps.every((w) => w.x > x + 6)) {
      p = await cutColumn(page, x, 'Space');
      log('cut', x, JSON.stringify(p));
    }
  }
  expect(p.status === 'stageclear', 'stage 1 clear', p);
  return p;
}

/**
 * A run in full swing: the left claimed by a fast line, the right by a slow
 * one, and, once an Ember pair is out, a line half drawn.
 */
async function midRun(page: Page): Promise<void> {
  await startRun(page);
  await firstClaim(page);
  await slowClaim(page);
  await walkToX(page, 100);
  await waitFor(page, (p) => p.embers.length > 0, 40_000, 'an Ember pair');
  await wait(page, 600);
  await drawTo(page, 'down', 55, 'Space');
  const p = await drawTo(page, 'left', 75, 'Space');
  expect(p.drawing && p.lives === 3 && p.embers.length > 0, 'a line half drawn, an Ember pair out', p);
}

// ---- The table ---------------------------------------------------------------

export const SHOTS: Shot[] = [
  // README
  {
    name: 'readme-title',
    server: 'preview',
    setup: () => base(README, { ranking: SHORT_BOARD, replayPayload: replayPayload(), holdReplays: true }),
    prepare: titleDemo,
  },
  {
    name: 'readme-playing',
    server: 'preview',
    setup: () => base(README),
    prepare: midRun,
  },
  {
    // The list over the still Title board: no replay is answered (the rows
    // still offer REPLAY), so the Title demo, which asks for one on the first
    // frame, turns off before the next, and the DEMO tag it showed while
    // trying has faded out before the picture.
    name: 'ranking-list',
    server: 'preview',
    setup: () => base(README, { ranking: SHORT_BOARD, settledAfterFirstFrame: `window.__game__.getTitleDemo().state === 'off'` }),
    prepare: async (page, opened) => {
      await openRanking(page, opened);
      await expectTitleDemoTag(page);
    },
  },
  {
    name: 'ranking-replay',
    server: 'preview',
    setup: () => base(README, { ranking: SHORT_BOARD, replayPayload: replayPayload(), holdReplays: true }),
    prepare: async (page, opened) => {
      await openRanking(page, opened);
      // The Title demo's request is never answered (no demo behind the
      // list; its DEMO tag, up while it waits, goes with the Title screen
      // once the replay opens); the REPLAY pressed next is.
      await waitRequested(opened, 1);
      opened.releaseReplays('drop');
      const asked = opened.answered.replay;
      await page.locator('#ranking-list-body button').first().click();
      await waitAnswered(page, opened, 'replay', asked + 1);
      // Read and being built: the rows give way to the loading line (or the
      // replay is already on) before the clock moves on.
      const built = `document.getElementById('replay-stage-label') && document.getElementById('replay-stage-label').offsetParent !== null`;
      await settle(page, `document.querySelectorAll('#ranking-list-body button').length === 0 || (${built})`, 'the replay read');
      const steps = await stepTimers(page, built, 'the replay is built');
      log(`  replay built in ${steps}ms`);
      // Board state from here on: the replay plays on the clock.
      const cleared = `document.getElementById('screen').innerText.includes('CLEAR!')`;
      let reached = false;
      for (let ms = 0; ms < 120_000 && !reached; ms += 16) {
        reached = await page.evaluate<boolean>(cleared);
        if (!reached) await page.clock.runFor(16);
      }
      expect(reached, 'the replay reaches STAGE 1 CLEAR! within 120s');
      await wait(page, 300);
      expect(await page.evaluate<boolean>(cleared), 'STAGE 1 CLEAR! still shown');
      await expectState(page, (p) => !p.demoShown && !p.demoLabelShown, 'no demo and no DEMO tag over the ranking replay');
    },
  },
  {
    name: 'ranking-submit',
    server: 'preview',
    setup: () => base(README, { ranking: SHORT_BOARD }),
    prepare: async (page, opened) => {
      await waitAnswered(page, opened, 'ranking', 1);
      await startRun(page);
      await firstClaim(page);
      await loseAllLives(page);
      await modalShown(page);
      await waitAnswered(page, opened, 'ranking', 2);
      // The form opens on game time: once the GAME OVER result has shown in
      // full and RANKING_OFFER_DELAY_TICKS more have passed.
      await advanceUntilShown(page, `document.getElementById('ranking-submit-panel') && document.getElementById('ranking-submit-panel').style.display !== 'none'`, 10_000, 'the submission form');
      await wait(page, 1_500);
      expect(await page.evaluate<boolean>(`window.__game__.getRankingOffer().panelShown`), 'the submission form still open');
    },
  },
  {
    name: 'readme-debug',
    server: 'dev',
    setup: () => base(DEBUG, { query: '?debug' }),
    prepare: async (page) => {
      await settle(page, `document.getElementById('debug-panel')`, 'the debug panel');
      await openDebugPanel(page);
      await page.locator('#debug-panel input[type=range]').first().fill('3');
      await page.evaluate(`(document.activeElement && document.activeElement.blur(), true)`);
      await startRun(page);
      // Once the stage's title and start cue are gone, so they do not cover the effects.
      await wait(page, 1_100);
      await page.getByRole('button', { name: 'TEST CLAIM L' }).click();
      await wait(page, 250);
      await page.getByRole('button', { name: 'TEST CLAIM L' }).click();
      await wait(page, 300);
      // The button press scrolled the panel down: back to its top, where the Wisp count slider is.
      await page.evaluate(`(document.getElementById('debug-panel').scrollTop = 0, true)`);
      await wait(page, 16);
      await expectState(page, (p) => playingFullLives(p) && p.wisps.length === 3, 'a run with 3 Wisps');
      expect(await page.evaluate<boolean>(STAGE_START_GONE), 'the stage title and the start cue gone');
    },
  },
  {
    name: 'readme-debug-sound',
    server: 'dev',
    setup: () => base(DEBUG, { query: '?debug' }),
    prepare: async (page) => {
      await settle(page, `document.getElementById('debug-panel')`, 'the debug panel');
      await openDebugPanel(page);
      await page.evaluate(`(() => { const panel = document.getElementById('debug-panel'); const section = document.getElementById('debug-sound-section'); panel.scrollTop = section.offsetTop - 8; return true; })()`);
      await wait(page, 100);
      await expectTitleDemoTag(page);
    },
  },

  // docs/how-to-play.md
  {
    name: 'title',
    server: 'preview',
    setup: () => base(TITLE),
    prepare: async (page) => {
      await wait(page, 1_000);
      await expectState(page, (p) => p.status === 'title', 'the Title screen');
      await expectTitleDemoTag(page);
    },
  },
  {
    // The Title screen after one press of MODE: the run waiting there is built again on EASY.
    name: 'title-mode',
    server: 'preview',
    setup: () => base(TITLE),
    prepare: async (page) => {
      await wait(page, 1_000);
      await page.locator('#difficulty-button').click();
      await wait(page, 500);
      await expectState(page, (p) => p.status === 'title' && p.lives === EASY_INITIAL_LIVES, 'the Title screen on EASY');
      const label = await page.evaluate<string>(`document.getElementById('difficulty-button').textContent`);
      expect(label === 'MODE: EASY', `the MODE button on EASY: ${label}`);
      const hud = await hudText(page);
      expect(hud.includes('EASY') && hud.includes('◆◆◆◆◆'), `the EASY HUD: ${hud}`);
      await expectTitleDemoTag(page);
    },
  },
  {
    name: 'how-to-play-panel',
    server: 'preview',
    setup: () => base(GUIDE),
    prepare: openHowToPlay,
  },
  {
    name: 'how-to-play-panel-ja',
    server: 'preview',
    setup: () => base(GUIDE, { locale: 'ja-JP' }),
    prepare: openHowToPlay,
  },
  {
    name: 'hud',
    server: 'preview',
    setup: () => base(README),
    prepare: async (page) => {
      await startRun(page);
      await firstClaim(page);
      await wait(page, 1_500);
      await expectState(page, playingFullLives, 'still playing after the first claim');
    },
    clip: hudClip,
  },
  {
    // hud's run on EASY (the MODE saved as EASY): the same line, 5 lives.
    name: 'hud-easy',
    server: 'preview',
    setup: () => base(README, { difficulty: 'easy' }),
    prepare: async (page) => {
      await startRun(page);
      await firstClaim(page, EASY_INITIAL_LIVES);
      await wait(page, 1_500);
      await expectState(page, playingWithLives(EASY_INITIAL_LIVES), 'still playing on EASY after the first claim');
      const hud = await hudText(page);
      expect(hud.includes('EASY') && hud.includes(`HI ${SAVED_BEST}`) && hud.includes('◆◆◆◆◆'), `the EASY HUD: ${hud}`);
    },
    clip: hudClip,
  },
  {
    name: 'mobile-playing',
    server: 'preview',
    setup: () => base(PORTRAIT),
    prepare: async (page) => {
      // A key, not a tap: the browser hands a tap's click to the page a
      // little later, on its own time, so the run could start a tick apart.
      await startRun(page);
      await firstClaim(page);
      await wait(page, 1_500);
      await expectState(page, playingFullLives, 'still playing after the first claim');
    },
  },
  {
    name: 'mobile-landscape',
    server: 'preview',
    setup: () => base(LANDSCAPE),
    prepare: async (page) => {
      await startRun(page);
      await firstClaim(page);
      await wait(page, 1_500);
      await expectState(page, playingFullLives, 'still playing after the first claim');
    },
  },
  {
    name: 'pause',
    server: 'preview',
    setup: () => base(GUIDE),
    prepare: async (page) => {
      await startRun(page);
      await firstClaim(page);
      await wait(page, 1_000);
      await page.keyboard.press('KeyP');
      await wait(page, 200);
      expect((await probe(page)).paused, 'paused');
    },
  },
  {
    name: 'hint-line',
    server: 'preview',
    setup: () => base(GUIDE, { hintsSeen: [] }),
    prepare: async (page) => {
      await startRun(page);
      await wait(page, 1_000);
      expect((await probe(page)).hint === 'draw', 'the draw hint');
      expect(await page.evaluate<boolean>(STAGE_START_GONE), 'the stage title and the start cue gone');
    },
  },
  {
    name: 'hint-line-ja',
    server: 'preview',
    setup: () => base(GUIDE, { hintsSeen: [], locale: 'ja-JP' }),
    prepare: async (page) => {
      await startRun(page);
      await wait(page, 1_000);
      expect((await probe(page)).hint === 'draw', 'the draw hint');
      expect(await page.evaluate<boolean>(STAGE_START_GONE), 'the stage title and the start cue gone');
    },
  },
  {
    // Stage 1's first ticks: its title over the field and the start cue's rings closing on the marker.
    name: 'stage-title',
    server: 'preview',
    setup: () => base(GUIDE),
    prepare: async (page) => {
      await startRun(page);
      await wait(page, 200);
      await expectState(page, (p) => playingFullLives(p) && p.stage === 1 && p.stageTicks < 30, 'stage 1 just started');
      const shown = await page.evaluate<boolean>(`window.__game__.getFxTextBoxes().stageTitle !== null && window.__game__.getStartCue() !== null`);
      expect(shown, 'the stage title and the start cue drawn');
    },
  },
  {
    name: 'border-move',
    server: 'preview',
    setup: () => base(GUIDE),
    prepare: async (page) => {
      await startRun(page);
      await walkToX(page, 50);
      // On past the stage's first second, its title and start cue.
      await waitFor(page, (p) => p.stageTicks >= 70, 2_000, 'the stage title gone');
      await expectState(page, (p) => playingFullLives(p) && !p.drawing && p.marker.y === 0, 'the marker on the top edge');
      expect(await page.evaluate<boolean>(STAGE_START_GONE), 'the stage title and the start cue gone');
    },
  },
  {
    name: 'line-drawing',
    server: 'preview',
    setup: () => base(GUIDE),
    prepare: async (page) => {
      await startRun(page);
      await walkToX(page, 50);
      await drawTo(page, 'down', 45, 'Space');
      const p = await drawTo(page, 'right', 70, 'Space');
      expect(p.drawing && p.lives === 3, 'a line half drawn', p);
    },
  },
  {
    name: 'claim-fast',
    server: 'preview',
    setup: () => base(GUIDE),
    prepare: async (page) => {
      await startRun(page);
      await firstClaim(page);
      await wait(page, 1_500);
      await expectState(page, playingFullLives, 'still playing after the first claim');
    },
  },
  {
    // claim-fast's claim just after it closes: BIG CLAIM by its points.
    name: 'big-claim',
    server: 'preview',
    setup: () => base(GUIDE),
    prepare: async (page) => {
      await startRun(page);
      await firstClaim(page);
      await wait(page, 300);
      await expectState(page, playingFullLives, 'still playing after the first claim');
      const tags = await page.evaluate<number>(`window.__game__.getFxTextBoxes().claimTags.length`);
      expect(tags > 0, 'BIG CLAIM drawn');
    },
    // The claimed strip with the praise, the points and BIG CLAIM over it
    // (the HUD's score is still counting up, so it is left out).
    clip: (page) => fieldClip(page, 0, 36, 64, 80),
  },
  {
    name: 'claim-slow',
    server: 'preview',
    setup: () => base(GUIDE),
    prepare: async (page) => {
      await startRun(page);
      await firstClaim(page);
      await slowClaim(page);
      await wait(page, 1_500);
      await expectState(page, playingFullLives, 'still playing after the slow claim');
    },
  },
  {
    name: 'retract-after',
    server: 'preview',
    setup: () => base(GUIDE),
    prepare: async (page) => {
      await startRun(page);
      await firstClaim(page);
      await walkToX(page, 70);
      await drawTo(page, 'up', 70, 'Space');
      await drawTo(page, 'right', 85, 'Space');
      // Back the way it came: the line is taken in from its end.
      await drawTo(page, 'left', 70, 'Space');
      const p = await drawTo(page, 'down', GRID_HEIGHT - 1, 'Space');
      expect(!p.drawing && p.marker.y === GRID_HEIGHT - 1, 'back on the border', p);
      await wait(page, 300);
    },
  },
  {
    name: 'wisp',
    server: 'preview',
    setup: () => base(GUIDE),
    prepare: async (page) => {
      await startRun(page);
      await wait(page, 1_200);
      await expectState(page, (p) => playingFullLives(p) && p.wisps.length === 1, 'the Wisp in play');
      expect(await page.evaluate<boolean>(STAGE_START_GONE), 'the stage title and the start cue gone');
    },
    clip: async (page) => clipAround(page, (await probe(page)).wisps[0], 350, 272),
  },
  {
    name: 'ember',
    server: 'preview',
    setup: () => base(GUIDE),
    prepare: async (page) => {
      await startRun(page);
      await firstClaim(page);
      await waitFor(page, (p) => p.embers.length > 0, 40_000, 'an Ember pair');
      await wait(page, 1_500);
      await expectState(page, (p) => playingFullLives(p) && p.embers.length > 0, 'an Ember on the border');
    },
    clip: async (page) => clipAround(page, (await probe(page)).embers[0], 200, 120),
  },
  {
    name: 'ember-blaze',
    server: 'preview',
    setup: () => base(GUIDE),
    prepare: async (page) => {
      await startRun(page);
      // A close-up with no HUD: an Ember pair every 2 seconds, and the first
      // two pairs cleared away, so a pair of Blazes (every spawn cycle from
      // the stage's second on makes Blazes) comes without minutes of play.
      // The overrides are dropped once it is due.
      await walkToX(page, 90);
      await page.evaluate(`window.__game__.session.applyDebugOverrides({ emberSpawnIntervalSec: 2 })`);
      await waitFor(page, (p) => p.embers.length > 0, 40_000, 'the first Ember pair');
      await page.evaluate(`window.__game__.session.applyDebugOverrides({ emberCount: 0 })`);
      await waitFor(page, (p) => p.embers.length > 0, 5_000, 'the second Ember pair');
      await page.evaluate(`(() => { const s = window.__game__.session; s.applyDebugOverrides({ emberCount: 0 }); s.resetDebugOverrides(); return true; })()`);
      // Wait on the border until a Blaze is close, then draw a slow line
      // down: it climbs the line from its root behind the marker.
      await waitFor(page, (p) => p.embers.some((e) => e.blaze && e.y === 0 && Math.abs(e.x - p.marker.x) <= 5), 20_000, 'a Blaze near the marker');
      await page.keyboard.down('Shift');
      await page.keyboard.down('ArrowDown');
      try {
        await waitFor(
          page,
          (p) => p.lives < 3 || p.marker.y >= 100 || p.embers.some((e) => e.blaze && e.x === p.marker.x && e.y >= 10 && p.marker.y - e.y <= 22),
          10_000,
          'the Blaze on the line'
        );
      } finally {
        await page.keyboard.up('ArrowDown');
        await page.keyboard.up('Shift');
      }
      const p = await probe(page);
      log(JSON.stringify(p));
      expect(p.lives === 3 && p.drawing && p.embers.some((e) => e.blaze && e.x === p.marker.x && e.y > 0), 'the Blaze climbing the line', p);
    },
    clip: async (page) => {
      const p = await probe(page);
      const blaze = p.embers.find((e) => e.blaze && e.x === p.marker.x)!;
      return clipAround(page, { x: p.marker.x, y: Math.round((p.marker.y + blaze.y) / 2) }, 240, 210);
    },
  },
  {
    name: 'igniter',
    server: 'preview',
    setup: () => base(GUIDE),
    prepare: async (page) => {
      await startRun(page);
      await walkToX(page, 60);
      await drawTo(page, 'down', 26, 'Space');
      await waitFor(page, (p) => p.igniter !== null, 3_000, 'the Igniter');
      await wait(page, 700);
      await expectState(page, (p) => playingFullLives(p) && p.drawing && p.igniter !== null, 'the Igniter on the line');
    },
    clip: async (page) => {
      const p = await probe(page);
      return clipAround(page, { x: p.marker.x, y: Math.round(p.marker.y / 2) }, 140, 200);
    },
  },
  {
    name: 'miss-reason',
    server: 'preview',
    setup: () => base(GUIDE),
    prepare: async (page) => {
      await startRun(page);
      await firstClaim(page);
      await missToIgniter(page, 70);
      await wait(page, 400);
      await expectState(page, (p) => p.status === 'playing' && p.lives === 2, 'just after the miss, 2 lives left');
    },
  },
  {
    name: 'miss-hud',
    server: 'preview',
    setup: () => base(README),
    prepare: async (page) => {
      await startRun(page);
      await firstClaim(page);
      await missToIgniter(page, 70);
      await waitOutGrace(page);
      await wait(page, 500);
      await expectState(page, (p) => p.status === 'playing' && p.lives === 2, 'after the miss, 2 lives left');
    },
    clip: hudClip,
  },
  {
    name: 'stageclear2',
    server: 'preview',
    setup: () => base(GUIDE),
    prepare: async (page) => {
      await startRun(page);
      await clearStage1(page);
      await wait(page, 5_000);
      await expectState(page, (p) => p.status === 'stageclear' && p.stage === 1, 'STAGE 1 CLEAR');
    },
  },
  {
    // Stage 3, the first with two Wisps, 1.5 seconds in.
    name: 'two-wisps-field',
    server: 'preview',
    setup: () => base(GUIDE, { seed: SURGE_RUN_SEED }),
    prepare: async (page) => {
      await installSurgeRun(page);
      await startRun(page);
      await playSurgeRunTo(page, (p) => p.status === 'playing' && p.stage === 3 && p.stageTicks >= 90, 'stage 3');
      await expectState(
        page,
        (p) => playingFullLives(p) && p.stage === 3 && p.wisps.length === 2 && p.multiplier === 1 && !p.drawing,
        'stage 3 with 2 Wisps'
      );
    },
  },
  {
    // Stage 3 cleared by a split: the clear screen under SPLIT!.
    name: 'split-clear',
    server: 'preview',
    setup: () => base(GUIDE, { seed: SURGE_RUN_SEED }),
    prepare: async (page) => {
      await installSurgeRun(page);
      await startRun(page);
      await playSurgeRunTo(page, (p) => p.status === 'stageclear' && p.stage === 3, 'stage 3 cleared');
      await wait(page, 400);
      await expectState(page, (p) => p.status === 'stageclear' && p.stage === 3 && p.multiplier === 2 && p.lives === 3, 'stage 3 cleared by a split');
      expect(await page.evaluate<boolean>(`window.__game__.session.getGame().getLastClearWasSplit() && window.__game__.fx.isSplitBannerActive()`), 'SPLIT! shown');
    },
  },
  {
    // Stage 6: the claim that raises the Wisp surge to level 2, its rings spreading from the heads.
    name: 'wisp-surge',
    server: 'preview',
    setup: () => base(GUIDE, { seed: SURGE_RUN_SEED }),
    prepare: async (page) => {
      await installSurgeRun(page);
      await startRun(page);
      await playSurgeRunTo(page, (p) => p.status === 'playing' && p.stage === 6 && p.surge === 2, 'stage 6 at surge level 2');
      await wait(page, 160);
      await expectState(page, (p) => playingFullLives(p) && p.stage === 6 && p.surge === 2, 'stage 6 still on, surge level 2');
      const draw = await page.evaluate<{ rings: unknown[]; headColors: string[] }>(`window.__game__.getWispSurgeDraw()`);
      expect(
        draw.rings.length > 0 && draw.headColors.length > 0 && draw.headColors.every((c) => c === COLOR_WISP_HEAD_SURGE_2),
        `the level 2 heads and rings: ${JSON.stringify(draw)}`
      );
    },
  },
  {
    name: 'gameover',
    server: 'preview',
    setup: () => base(GUIDE),
    prepare: async (page) => {
      await startRun(page);
      await firstClaim(page);
      await loseAllLives(page);
      await finishGameOver(page);
      const result = await gameOverBest(page);
      expect(result.best === 'to-best' && result.highlight !== null, `the highlight and the line to the best: ${JSON.stringify(result)}`);
    },
  },
  {
    name: 'gameover-new-record',
    server: 'preview',
    setup: () => base(GUIDE, { highScore: 1200 }),
    prepare: async (page) => {
      await startRun(page);
      await firstClaim(page);
      await loseAllLives(page);
      await finishGameOver(page);
      const result = await gameOverBest(page);
      expect(result.best === 'new-record', `a new record: ${JSON.stringify(result)}`);
    },
  },

  // VS CPU: a CPU player plays both sides, on a fixed seed. The panels are in
  // Japanese, like the guide that shows them; the match has no sentence on it.
  {
    name: 'versus-select',
    server: 'preview',
    setup: () => base(GUIDE, { locale: 'ja-JP', versusRecord: VERSUS_RECORD }),
    prepare: async (page) => {
      await page.locator('#versus-button').click();
      await wait(page, 200);
      expect(await page.locator('#versus-select-panel').isVisible(), 'the level select open');
      const levels = await page.locator('#versus-levels').innerText();
      expect(levels.includes('3勝 1敗') && levels.includes('2勝 3敗') && levels.includes('まだ対戦なし'), `the record by strength: ${levels}`);
      await expectTitleDemoTag(page);
    },
  },
  {
    // Both draw a line, with land of their own.
    name: 'versus-playing',
    server: 'preview',
    setup: () => base(GUIDE),
    prepare: async (page) => {
      await startVersus(page, 6);
      await advanceUntilShown(
        page,
        `(() => { const v = window.__versus__.getState(); return v.tick > 1300 && v.players[1].lineLength > 14 && v.players[2].lineLength > 8 && v.areas[1] > 900 && v.areas[2] > 900; })()`,
        60_000,
        'both drawing a line'
      );
      expect(await page.evaluate<boolean>(`window.__versus__.getState().phase === 'play'`), 'the match still on');
    },
  },
  {
    // The match itself is not recorded: the record shown is the saved one.
    name: 'versus-result',
    server: 'preview',
    setup: () => base(GUIDE, { locale: 'ja-JP', versusRecord: VERSUS_RECORD }),
    prepare: async (page) => {
      await startVersus(page, 33);
      await advanceUntilShown(page, `window.__versus__.getState().phase === 'result'`, 70_000, 'the result');
      await wait(page, 200);
      expect(await page.evaluate<boolean>(`window.__versus__.getState().result === 'win'`), 'a win');
      expect(await page.locator('#versus-result').isVisible(), 'the result shown');
      expect(await page.locator('#versus-share').isVisible(), 'POST TO X offered');
      const record = await page.locator('#versus-result-record').innerText();
      expect(record === '2勝 3敗', `the record at this strength: ${record}`);
    },
  },

  // public/og-image.png: the card shown when the site's URL is shared
  {
    // readme-playing's run, with the board, the title and the tagline laid over it (./ogImage.ts).
    name: 'og-image',
    out: 'public/og-image.png',
    server: 'preview',
    setup: () => base(OG_CARD),
    prepare: async (page) => {
      await midRun(page);
      await expectWispsClearOfBoard(page);
      await loadOgTaglineFont(page);
      await addOgOverlay(page);
      await expectOgTaglineInBoard(page);
    },
  },
];

async function openDebugPanel(page: Page): Promise<void> {
  const shown = await page.evaluate<boolean>(`getComputedStyle(document.getElementById('debug-panel')).display !== 'none'`);
  if (!shown) await page.locator('#debug-badge').click();
  await wait(page, 100);
}
