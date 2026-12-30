// Leaving a run or a match midway (src/main.ts, src/ui/pauseOverlay.ts): the
// TITLE button left of the sound button, the question it opens over the
// stopped run, and the Title screen it goes back to. Where TITLE stands on
// every size of screen, what it must not move, and where the pause screen has
// it instead. On the faked page clock, so every wait is game time.
import { test, expect, type Browser, type BrowserContextOptions, type Page } from '@playwright/test';
import { COLOR_EMBER, LEAVE_CONFIRM_GUARD_MS, LEAVE_TITLE_GUARD_TICKS } from '../../src/config';
import { installFakeAudio, setPageHidden } from './support/fakeAudio';
import { advancePastOfferTime, advanceUntil, loseAllLivesToIgniter, rankingOffer } from './support/fakeClock';
import { hitAt, inside, overlaps, type Box } from './support/titleMenu';
import { APP_URL, mockApi, startVersus, untilPhase, versusState } from './support/versus';

const CLOCK_START = new Date('2026-01-01T00:00:00Z');
const FRAME_MS = 16;
const TITLE = '#title-button';
/** The pause screen's own, where TITLE has no place. */
const ON_PAUSE = '#pause-title-button';
const LEAVE = '#leave-title-button';
const STAY = '#leave-resume-button';
/** Past the moments in which the question's buttons take no press. */
const AFTER_ASKED_MS = LEAVE_CONFIRM_GUARD_MS + 50;
/** Past the Title screen's ticks in which no press starts a run. */
const AFTER_LEFT_MS = Math.ceil((LEAVE_TITLE_GUARD_TICKS + 2) * (1000 / 60));

const WORDS = {
  en: { heading: 'BACK TO TITLE?', leave: 'TITLE', stay: 'RESUME' },
  ja: { heading: 'タイトルに\u200b戻りますか？', leave: '戻る', stay: '続ける' },
};

type Hook = {
  isPaused: () => boolean;
  getHint: () => { glow: string | null } | null;
  getHintMarks: () => unknown;
  getPlayLog: () => unknown[];
  getBgmState: () => { playing: boolean };
  getTitleDemo: () => { loopTicks: number };
  sfx: { isDrawingToneActive: () => boolean };
  session: {
    getStatus: () => string;
    getTotalTicks: () => number;
    getRemainingTicks: () => number;
    getScore: () => number;
    getHighScore: () => number;
    getStage: () => number;
    getLives: () => number;
    getSeed: () => number;
    applyDebugOverrides: (overrides: { requiredOccupancy: number }) => void;
    getGame: () => { getMarker: () => { getPosition: () => { x: number; y: number } }; getWisps: () => { getPosition: () => { x: number; y: number } }[] };
  };
};

const probe = (page: Page) =>
  page.evaluate(() => {
    const hook = (window as unknown as { __game__: Hook }).__game__;
    const { session } = hook;
    return {
      paused: hook.isPaused(),
      status: session.getStatus(),
      ticks: session.getTotalTicks(),
      remaining: session.getRemainingTicks(),
      score: session.getScore(),
      high: session.getHighScore(),
      stage: session.getStage(),
      lives: session.getLives(),
      seed: session.getSeed(),
      marker: session.getGame().getMarker().getPosition(),
      wisps: session.getGame().getWisps().map((w) => w.getPosition()),
    };
  });

/** The box of a selector's element that shows (not hidden either way), or null. */
const boxOf = (page: Page, selector: string): Promise<Box | null> =>
  page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el || !el.checkVisibility({ visibilityProperty: true })) return null;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height } : null;
  }, selector);

/** Everything TITLE and the question must leave where it is. */
const layout = (page: Page) =>
  page.evaluate(() => {
    const box = (el: Element | null) => {
      const r = el!.getBoundingClientRect();
      return [r.left, r.top, r.width, r.height].map((v) => Math.round(v * 100) / 100);
    };
    return {
      field: box(document.getElementById('game-canvas')),
      hudLines: document.getElementById('hud-line2')!.style.display === 'none' ? 1 : 3,
      sound: box(document.getElementById('mute-button')),
      controls: [...document.querySelectorAll('#touch-dpad button, #touch-draw-buttons button')].map(box),
    };
  });

const screenBox = (page: Page): Box => {
  const { width, height } = page.viewportSize()!;
  return { left: 0, top: 0, right: width, bottom: height, width, height };
};

async function open(page: Page, query = ''): Promise<string[]> {
  const requests = await mockApi(page);
  await page.clock.install({ time: CLOCK_START });
  await page.goto(`${APP_URL}${query}`);
  await page.clock.pauseAt(new Date(CLOCK_START.getTime() + 60_000));
  await page.clock.runFor(100);
  return requests;
}

async function openAt(browser: Browser, options: BrowserContextOptions, query = ''): Promise<Page> {
  const context = await browser.newContext({ locale: 'en-US', ...options });
  const page = await context.newPage();
  await open(page, query);
  return page;
}

async function startRun(page: Page): Promise<void> {
  await page.keyboard.press('Enter');
  await page.clock.runFor(500);
  expect((await probe(page)).status).toBe('playing');
}

async function expectAsked(page: Page): Promise<void> {
  await expect(page.locator('#leave-heading')).toBeVisible();
  expect((await probe(page)).paused).toBe(true);
}

/** TITLE, and past the moments in which the question takes no answer. */
async function ask(page: Page, button = TITLE): Promise<void> {
  await page.locator(button).click();
  await page.clock.runFor(AFTER_ASKED_MS);
  await expectAsked(page);
}

/** The question and its two buttons whole on screen, the field behind them, each button pressable to its corners. */
async function expectQuestionFits(page: Page): Promise<void> {
  const panel = (await boxOf(page, '#pause-overlay'))!;
  expect(inside(panel, screenBox(page)), 'on screen').toBe(true);
  expect(inside((await boxOf(page, '#game-canvas'))!, panel), 'the field hidden').toBe(true);
  expect(inside((await boxOf(page, '#leave-heading'))!, panel), 'the heading').toBe(true);
  for (const selector of [LEAVE, STAY]) {
    const button = (await boxOf(page, selector))!;
    expect(inside(button, panel), selector).toBe(true);
    expect(Math.min(button.width, button.height), selector).toBeGreaterThanOrEqual(44);
    expect(await page.locator(selector).evaluate((el) => el.scrollWidth <= el.clientWidth), `${selector}: its label whole`).toBe(true);
    for (const [x, y] of [
      [button.left + 3, button.top + 3],
      [button.right - 3, button.bottom - 3],
    ]) {
      expect(await hitAt(page, x, y), selector).toBe(selector.slice(1));
    }
  }
}

const SCREENS = [
  { width: 1280, height: 800, hasTouch: false },
  { width: 390, height: 844, hasTouch: true },
  { width: 844, height: 390, hasTouch: true },
  { width: 667, height: 375, hasTouch: true },
];

for (const { width, height, hasTouch } of SCREENS) {
  for (const lang of ['en', 'ja'] as const) {
    test(`${width}x${height} ${lang}: TITLE left of the sound button while playing only, and nothing moves for it or the question`, async ({ browser }) => {
      const page = await openAt(browser, { viewport: { width, height }, hasTouch }, `?seed=7&lang=${lang}`);
      const onTitle = await layout(page);
      await expect(page.locator(TITLE)).toBeHidden();

      await startRun(page);
      expect(await layout(page)).toEqual(onTitle);
      await expect(page.locator(TITLE)).toHaveText('TITLE');
      const title = (await boxOf(page, TITLE))!;
      const sound = (await boxOf(page, '#mute-button'))!;
      expect(sound.left - title.right).toBeCloseTo(8, 1);
      expect([title.top, title.height]).toEqual([sound.top, sound.height]);
      const pause = await boxOf(page, '#pause-button');
      expect(pause !== null).toBe(hasTouch);
      const corner = pause ? [pause, title, sound] : [title, sound];
      const others = [(await boxOf(page, '#hud'))!, (await boxOf(page, '#game-canvas'))!];
      corner.forEach((box, i) => {
        expect(inside(box, screenBox(page)), 'on screen').toBe(true);
        for (const other of [...corner.slice(i + 1), ...others]) expect(overlaps(box, other)).toBe(false);
      });

      await ask(page);
      expect(await layout(page)).toEqual(onTitle);
      // The heading and the two answers, and nothing else.
      const words = WORDS[lang];
      const shown = await page.locator('#pause-overlay').evaluate((el) =>
        [...el.querySelectorAll('*')].filter((child) => child.childElementCount === 0 && child.checkVisibility()).map((child) => child.textContent)
      );
      expect(shown).toEqual([words.heading, words.leave, words.stay]);
      await expect(page.getByRole('dialog', { name: lang === 'en' ? words.heading : /タイトルに.?戻りますか/ })).toBeVisible();
      await expectQuestionFits(page);

      await page.locator(LEAVE).click();
      await page.clock.runFor(100);
      expect((await probe(page)).status).toBe('title');
      expect(await layout(page)).toEqual(onTitle);
      await expect(page.locator(TITLE)).toBeHidden();
      await expect(page.locator('#pause-overlay')).toBeHidden();
      await page.context().close();
    });
  }
}

/** Draws a small box down from the top border, left of the start. */
async function claimBox(page: Page): Promise<void> {
  const until = (reached: (m: { x: number; y: number }) => boolean) =>
    advanceUntil(page, async () => reached((await probe(page)).marker), 4_000, FRAME_MS);
  await page.keyboard.down('ArrowLeft');
  await until((m) => m.x <= 30);
  await page.keyboard.up('ArrowLeft');
  await page.keyboard.down('Space');
  await page.keyboard.down('ArrowDown');
  await until((m) => m.y >= 25);
  await page.keyboard.up('ArrowDown');
  await page.keyboard.down('ArrowRight');
  await until((m) => m.x >= 55);
  await page.keyboard.up('ArrowRight');
  await page.keyboard.down('ArrowUp');
  await advanceUntil(page, async () => (await probe(page)).score > 0, 4_000, FRAME_MS);
  await page.keyboard.up('ArrowUp');
  await page.keyboard.up('Space');
}

test('no TITLE on STAGE CLEAR and GAME OVER', async ({ page }) => {
  await open(page, '?seed=1');
  await startRun(page);
  await page.evaluate(() => (window as unknown as { __game__: Hook }).__game__.session.applyDebugOverrides({ requiredOccupancy: 0.01 }));
  await claimBox(page);
  await page.clock.runFor(100);
  expect((await probe(page)).status).toBe('stageclear');
  await expect(page.locator(TITLE)).toBeHidden();

  await page.reload();
  await page.clock.runFor(100);
  await startRun(page);
  await expect(page.locator(TITLE)).toBeVisible();
  await loseAllLivesToIgniter(page);
  await page.clock.runFor(100);
  expect((await probe(page)).status).toBe('gameover');
  await expect(page.locator(TITLE)).toBeHidden();
});

/** The longest texts of the HUD's lines (src/hudText.ts), put into the lines on screen; whether each stands whole. */
const longestTextsFit = (page: Page, prefix: string, lives: string) =>
  page.evaluate(
    ({ prefix, lives }) => {
      const texts =
        document.getElementById('hud-line2')!.style.display === 'none'
          ? [`${prefix}STAGE 999  SCORE 999999  TO BEST 999999  TIME 3:00.0  10%/90% 80% LEFT  ${lives}  x9`]
          : ['STAGE 999  SCORE 999999  HI 999999', `10%/90% 80% LEFT  ${lives}  x9`, prefix ? `${prefix}TIME 3:00.0` : 'TIME 3:00.0  TO BEST 999999'];
      return texts.map((text, i) => {
        const line = document.getElementById(`hud-line${i + 1}`)!;
        line.textContent = text;
        return line.scrollWidth <= line.clientWidth;
      });
    },
    { prefix, lives }
  );

for (const { width, height, hasTouch, placed } of [
  // Too narrow for TITLE beside the longest line.
  { width: 320, height: 568, hasTouch: true, placed: false },
  { width: 360, height: 640, hasTouch: true, placed: true },
  { width: 375, height: 667, hasTouch: true, placed: true },
  { width: 390, height: 844, hasTouch: true, placed: true },
  { width: 844, height: 390, hasTouch: true, placed: true },
  { width: 667, height: 375, hasTouch: true, placed: true },
  { width: 1280, height: 800, hasTouch: false, placed: true },
  { width: 800, height: 700, hasTouch: false, placed: true },
]) {
  test(`${width}x${height}: the longest HUD texts stand whole, ${placed ? 'beside TITLE' : 'with TITLE on the pause screen instead'}`, async ({ browser }) => {
    for (const { query, prefix, easy } of [
      { query: '', prefix: '', easy: false },
      { query: '?seed=4294967295', prefix: 'SEED 4294967295  ', easy: false },
      { query: '?seed=4294967295', prefix: 'EASY  SEED 4294967295  ', easy: true },
    ]) {
      const page = await openAt(browser, { viewport: { width, height }, hasTouch }, query);
      if (easy) {
        await page.locator('#difficulty-button').click();
        await page.clock.runFor(100);
      }
      await startRun(page);
      expect((await boxOf(page, TITLE)) !== null, prefix).toBe(placed);
      await page.keyboard.press('KeyP');
      await page.clock.runFor(50);
      await expect(page.locator('#pause-title-button')).toBeVisible({ visible: !placed });
      if (!placed) {
        await ask(page, '#pause-title-button');
        await expectQuestionFits(page);
      }
      expect(await longestTextsFit(page, prefix, easy ? '◆◆◆◆◇' : '◆◆◇'), prefix).not.toContain(false);
      await page.context().close();
    }
  });
}

for (const { width, height } of [
  { width: 480, height: 300 },
  { width: 568, height: 320 },
  { width: 320, height: 568 },
]) {
  for (const lang of ['en', 'ja'] as const) {
    test(`a small field (${width}x${height}, ${lang}): a way to the question, its answers whole and pressable`, async ({ browser }) => {
      const page = await openAt(browser, { viewport: { width, height }, hasTouch: true }, `?seed=7&lang=${lang}`);
      const onTitle = await layout(page);
      const hudChildren = await page.locator('#hud-row > *').evaluateAll((els) => els.map((el) => el.id));
      await startRun(page);
      if (hudChildren.length === 1) {
        // The controls beside the field: TITLE is in the corner, out of the HUD row.
        const [hud, field] = [(await boxOf(page, '#hud'))!, (await boxOf(page, '#game-canvas'))!];
        expect(hud.width).toBeCloseTo(field.width, 1);
        expect(await page.locator('#hud').evaluate((el) => getComputedStyle(el).fontSize)).toBe('10px');
        await page.locator(TITLE).tap();
      } else {
        await expect(page.locator(TITLE)).toBeHidden();
        await page.locator('#pause-button').tap();
        await page.clock.runFor(50);
        const [panel, title] = [(await boxOf(page, '#pause-overlay'))!, (await boxOf(page, '#pause-title-button'))!];
        expect(inside(panel, screenBox(page))).toBe(true);
        expect(inside(title, panel)).toBe(true);
        expect(await hitAt(page, title.right - 3, title.bottom - 3)).toBe('pause-title-button');
        await page.locator('#pause-title-button').tap();
      }
      await page.clock.runFor(AFTER_ASKED_MS);
      await expectAsked(page);
      await expectQuestionFits(page);
      expect(await layout(page)).toEqual(onTitle);
      await page.locator(STAY).tap();
      await page.clock.runFor(100);
      expect(await probe(page)).toMatchObject({ paused: false, status: 'playing' });
      expect(await layout(page)).toEqual(onTitle);
      await page.context().close();
    });
  }
}

test('the answer that plays on, P, Escape and PAUSE resume from the very tick TITLE stopped at', async ({ browser }) => {
  const page = await openAt(browser, { viewport: { width: 390, height: 844 }, hasTouch: true }, '?seed=7');
  await startRun(page);
  for (const resume of [
    () => page.locator(STAY).tap(),
    () => page.keyboard.press('KeyP'),
    () => page.keyboard.press('Escape'),
    () => page.locator('#pause-button').tap(),
  ]) {
    await page.locator(TITLE).tap();
    const stopped = await probe(page);
    expect(stopped.paused).toBe(true);
    await page.clock.runFor(3_000);
    await expectAsked(page);
    expect(await probe(page)).toEqual(stopped);
    await resume();
    await page.clock.runFor(FRAME_MS);
    const resumed = await probe(page);
    expect(resumed.paused).toBe(false);
    expect(resumed.ticks - stopped.ticks).toBeLessThanOrEqual(1);
    // Not the pause screen in between.
    await expect(page.locator('#pause-overlay')).toBeHidden();
    await page.clock.runFor(500);
    expect((await probe(page)).ticks).toBeGreaterThan(stopped.ticks + 20);
  }
  await page.context().close();
});

test.describe('going back', () => {
  /** The seeds of normal runs, in turn, instead of random ones. */
  async function countSeeds(page: Page): Promise<void> {
    await page.addInitScript(() => {
      const real = crypto.getRandomValues.bind(crypto);
      let seed = 0;
      crypto.getRandomValues = ((array: ArrayBufferView | null) => {
        if (!(array instanceof Uint32Array) || array.length !== 1) return real(array as never);
        array[0] = ++seed;
        return array;
      }) as Crypto['getRandomValues'];
    });
  }

  test('a new run waits on a clean Title screen, with the best beaten on the way kept, and nothing else of the run', async ({ page }) => {
    await countSeeds(page);
    await installFakeAudio(page);
    await page.addInitScript(() => {
      localStorage.setItem('zintori.muted', 'false');
      if (localStorage.getItem('zintori.highScore') === null) localStorage.setItem('zintori.highScore', '10');
    });
    const requests = await open(page);
    const first = await probe(page);
    expect(first.seed).toBe(1);
    await startRun(page);
    await claimBox(page);
    await page.clock.runFor(1_000);
    const run = await probe(page);
    expect(run.status).toBe('playing');
    expect(run.score).toBeGreaterThan(10);
    // Drawing, off the claimed area's edge, with the music on.
    await page.keyboard.down('ArrowRight');
    await page.clock.runFor(200);
    await page.keyboard.up('ArrowRight');
    await page.keyboard.down('Space');
    await page.keyboard.down('ArrowDown');
    await page.clock.runFor(200);
    const sound = () =>
      page.evaluate(() => {
        const hook = (window as unknown as { __game__: Hook }).__game__;
        return { music: hook.getBgmState().playing, line: hook.sfx.isDrawingToneActive() };
      });
    expect(await sound()).toEqual({ music: true, line: true });
    const asked = requests.length;

    await ask(page);
    expect(await sound()).toEqual({ music: false, line: false });
    await page.locator(LEAVE).click();
    await page.clock.runFor(500);
    expect(await sound()).toEqual({ music: false, line: false });
    const back = await probe(page);
    expect(back).toMatchObject({ status: 'title', paused: false, score: 0, stage: 1, lives: 3, ticks: 0, seed: 2, high: run.score });
    await expect(page.locator('#screen')).toContainText(String(run.score));
    await expect(page.locator('#hud')).toContainText('SCORE 0');
    expect(await page.evaluate(() => localStorage.getItem('zintori.highScore'))).toBe(String(run.score));
    // Neither kept in the play log nor offered to the ranking.
    await page.clock.runFor(5_000);
    expect(await page.evaluate(() => (window as unknown as { __game__: Hook }).__game__.getPlayLog())).toEqual([]);
    expect(await rankingOffer(page)).toEqual({ checkPending: false, waiting: false, panelShown: false });
    expect(requests.slice(asked)).toEqual([]);

    // The run after it plays to its own GAME OVER, and is the one that is kept.
    await page.keyboard.up('Space');
    await page.keyboard.up('ArrowDown');
    await startRun(page);
    await loseAllLivesToIgniter(page);
    await advanceUntil(page, () => page.locator('#gameover-modal').isVisible(), 3_000);
    await advancePastOfferTime(page);
    expect(await page.evaluate(() => (window as unknown as { __game__: Hook }).__game__.getPlayLog().length)).toBe(1);
    expect(requests.length).toBeGreaterThan(asked);
  });

  test('?seed= has the same board again, and its best is shown but not stored', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('zintori.highScore', '10'));
    await open(page, '?seed=1');
    const before = await probe(page);
    await startRun(page);
    await claimBox(page);
    const { score } = await probe(page);
    await ask(page);
    await page.locator(LEAVE).click();
    await page.clock.runFor(100);
    const back = await probe(page);
    expect(score).toBeGreaterThan(10);
    expect(back).toEqual({ ...before, high: score });
    expect(await page.evaluate(() => localStorage.getItem('zintori.highScore'))).toBe('10');
  });

  test('an EASY run leaves the best alone, and EASY stays picked', async ({ page }) => {
    await countSeeds(page);
    await page.addInitScript(() => localStorage.setItem('zintori.highScore', '10'));
    await open(page);
    await page.locator('#difficulty-button').click();
    await page.clock.runFor(100);
    await startRun(page);
    await claimBox(page);
    expect((await probe(page)).score).toBeGreaterThan(10);
    await ask(page);
    await page.locator(LEAVE).click();
    await page.clock.runFor(100);
    expect(await probe(page)).toMatchObject({ status: 'title', high: 10, lives: 5 });
    await expect(page.locator('#difficulty-button')).toHaveText('MODE: EASY');
    expect(await page.evaluate(() => localStorage.getItem('zintori.highScore'))).toBe('10');
  });

  test('no hint, mark or glowing button is left from the first frame on', async ({ browser }) => {
    const page = await openAt(browser, { viewport: { width: 390, height: 844 }, hasTouch: true }, '?seed=7');
    const hints = () =>
      page.evaluate(() => {
        const hook = (window as unknown as { __game__: Hook }).__game__;
        return {
          hint: hook.getHint() !== null,
          line: document.getElementById('hint-bar')!.style.display !== 'none',
          glowing: document.querySelectorAll('[data-hint-glow]').length,
          mark: hook.getHintMarks() !== null,
        };
      });
    await startRun(page);
    // Moving along the border until a touch button glows for the next hint.
    await page.keyboard.down('ArrowRight');
    await advanceUntil(page, async () => (await hints()).glowing > 0, 20_000, 100);
    await page.keyboard.up('ArrowRight');
    expect(await hints()).toMatchObject({ hint: true, line: true, glowing: 1 });
    await ask(page);
    const ticks = () => page.evaluate(() => (window as unknown as { __game__: Hook }).__game__.getTitleDemo().loopTicks);
    const before = await ticks();
    await page.locator(LEAVE).tap();
    await page.clock.runFor(FRAME_MS);
    // A frame drawn before the first tick.
    await expect(page.locator('#title-menu')).toBeVisible();
    expect(await ticks()).toBe(before);
    expect(await hints()).toEqual({ hint: false, line: false, glowing: 0, mark: false });
    await page.context().close();
  });

  test('the ring of an Ember that has just gone is not drawn over the next board', async ({ page }) => {
    await open(page, '?seed=7');
    await startRun(page);
    await page.evaluate((color) => {
      // The only strokes in the Ember's color here are the rings.
      const w = window as unknown as { __rings__: number };
      w.__rings__ = 0;
      const stroke = CanvasRenderingContext2D.prototype.stroke as (...args: unknown[]) => void;
      CanvasRenderingContext2D.prototype.stroke = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
        if (this.strokeStyle === color) w.__rings__++;
        stroke.apply(this, args);
      };
      // Queued where the core queues the place an Ember has gone from.
      const { session } = (window as unknown as { __game__: { session: unknown } }).__game__;
      (session as { despawnedEmberPositions: { push: (at: { x: number; y: number }) => void } }).despawnedEmberPositions.push({ x: 40, y: 60 });
    }, COLOR_EMBER);
    /** The rings drawn over the next `ms`. */
    const rings = async (ms: number) => {
      await page.evaluate(() => void ((window as unknown as { __rings__: number }).__rings__ = 0));
      await page.clock.runFor(ms);
      return page.evaluate(() => (window as unknown as { __rings__: number }).__rings__);
    };
    await advanceUntil(page, async () => (await rings(FRAME_MS)) > 0, 200, FRAME_MS);
    await page.locator(TITLE).click();
    // As soon as the question takes an answer, the ring is still there.
    await page.clock.runFor(LEAVE_CONFIRM_GUARD_MS - FRAME_MS);
    expect(await rings(FRAME_MS)).toBeGreaterThan(0);
    await page.locator(LEAVE).click();
    expect(await rings(500)).toBe(0);
    expect((await probe(page)).status).toBe('title');
  });
});

test.describe('presses that must do nothing', () => {
  test('TITLE twice in a row, and again later: the question stays open', async ({ page }) => {
    await open(page, '?seed=7');
    await startRun(page);
    await page.locator(TITLE).dblclick();
    await page.clock.runFor(1_000);
    await expectAsked(page);
    await page.locator(TITLE).click();
    await page.clock.runFor(1_000);
    await expectAsked(page);
    expect((await probe(page)).status).toBe('playing');
  });

  for (const lang of ['en', 'ja']) {
    test(`TITLE twice in a row on the pause screen (${lang}): neither back nor on`, async ({ browser }) => {
      const page = await openAt(browser, { viewport: { width: 320, height: 568 }, hasTouch: true }, `?seed=7&lang=${lang}`);
      await startRun(page);
      await page.locator('#pause-button').tap();
      await page.clock.runFor(50);
      const title = (await boxOf(page, '#pause-title-button'))!;
      const [x, y] = [title.left + title.width / 2, title.top + title.height / 2];
      await page.touchscreen.tap(x, y);
      await page.clock.runFor(100);
      // The second lands on the answer that plays on, which goes back to nothing.
      expect(await hitAt(page, x, y)).toBe(STAY.slice(1));
      await page.touchscreen.tap(x, y);
      await page.clock.runFor(1_000);
      await expectAsked(page);
      await page.context().close();
    });
  }

  test('Enter, Space and a press on the field do not answer the question', async ({ page }) => {
    await open(page, '?seed=7');
    await startRun(page);
    await ask(page);
    const stopped = await probe(page);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    const field = (await boxOf(page, '#game-canvas'))!;
    await page.mouse.click(field.left + 20, field.top + 20);
    await page.clock.runFor(1_000);
    await expectAsked(page);
    expect(await probe(page)).toEqual(stopped);
    // They are no presses of the run either.
    await page.locator(STAY).click();
    await page.clock.runFor(FRAME_MS);
    expect((await probe(page)).marker).toEqual(stopped.marker);
  });

  test('Enter held down on the answer that goes back starts no run; let go and pressed again it does', async ({ page }) => {
    await open(page, '?seed=7');
    await startRun(page);
    await ask(page);
    await page.locator(LEAVE).focus();
    await page.keyboard.down('Enter');
    for (let i = 0; i < 20; i++) {
      await page.clock.runFor(50);
      await page.keyboard.down('Enter');
    }
    expect(await probe(page)).toMatchObject({ status: 'title', paused: false });
    await page.keyboard.up('Enter');
    await page.clock.runFor(200);
    expect((await probe(page)).status).toBe('title');
    await page.keyboard.press('Enter');
    await page.clock.runFor(100);
    expect((await probe(page)).status).toBe('playing');
  });

  test('quick taps after the answer that goes back start no run; one after a moment does', async ({ browser }) => {
    const page = await openAt(browser, { viewport: { width: 390, height: 844 }, hasTouch: true }, '?seed=7');
    await startRun(page);
    await ask(page);
    await page.locator(LEAVE).tap();
    const field = (await boxOf(page, '#game-canvas'))!;
    const tapField = async () => {
      expect(await hitAt(page, field.left + 20, field.top + 40)).toBe('game-canvas');
      await page.touchscreen.tap(field.left + 20, field.top + 40);
    };
    await page.clock.runFor(FRAME_MS);
    await tapField();
    await page.clock.runFor(150);
    await tapField();
    await page.clock.runFor(1_000);
    expect((await probe(page)).status).toBe('title');
    await tapField();
    await page.clock.runFor(100);
    expect((await probe(page)).status).toBe('playing');
    await page.context().close();
  });
});

test('a hidden page keeps the question, and pauses a run without it', async ({ page }) => {
  await open(page, '?seed=7');
  await startRun(page);
  await setPageHidden(page, true);
  await setPageHidden(page, false);
  await page.clock.runFor(100);
  expect((await probe(page)).paused).toBe(true);
  await expect(page.locator('#pause-title')).toBeVisible();
  await expect(page.locator('#leave-heading')).toBeHidden();

  // TITLE stays there while paused, and asks from there too.
  await ask(page);
  await expect(page.locator('#pause-title')).toBeHidden();
  const stopped = await probe(page);
  await setPageHidden(page, true);
  await page.clock.runFor(1_000);
  await setPageHidden(page, false);
  await page.clock.runFor(100);
  await expectAsked(page);
  expect(await probe(page)).toEqual(stopped);
});

test('the phone turned while the question is open: it fits either way, and TITLE goes along with the sound button', async ({ browser }) => {
  const page = await openAt(browser, { viewport: { width: 667, height: 375 }, hasTouch: true }, '?seed=7&lang=ja');
  await startRun(page);
  await ask(page);
  for (const [width, height] of [
    [375, 667],
    [667, 375],
    [320, 568],
    [568, 320],
  ]) {
    // The event comes some time after the size is set, and the question fits
    // itself to the new field on the frame after it.
    const resized = page.evaluate(
      () => new Promise<void>((resolve) => window.addEventListener('resize', () => resolve(), { once: true })),
    );
    await page.setViewportSize({ width, height });
    await resized;
    await page.clock.runFor(100);
    await expectAsked(page);
    await expectQuestionFits(page);
    const [title, sound] = [await boxOf(page, TITLE), (await boxOf(page, '#mute-button'))!];
    if (width === 320) expect(title).toBeNull();
    else expect(sound.left - title!.right).toBeCloseTo(8, 1);
  }
  await page.locator(LEAVE).tap();
  await page.clock.runFor(100);
  expect((await probe(page)).status).toBe('title');
  await page.context().close();
});

test.describe('a match', () => {
  /** The paused match's one TITLE button: `selector`'s, pressable to its corners. */
  async function expectOneTitle(page: Page, selector: string): Promise<void> {
    await expect(page.locator('#pause-title')).toBeVisible();
    for (const each of [TITLE, ON_PAUSE]) await expect(page.locator(each)).toBeVisible({ visible: each === selector });
    const box = (await boxOf(page, selector))!;
    expect(inside(box, screenBox(page)), 'on screen').toBe(true);
    expect(await hitAt(page, box.left + 3, box.top + 3)).toBe(selector.slice(1));
    expect(await hitAt(page, box.right - 3, box.bottom - 3)).toBe(selector.slice(1));
  }

  for (const { width, height, hasTouch } of SCREENS) {
    test(`${width}x${height}: TITLE from START! to the end only; the question goes back or plays on, and moves nothing`, async ({ browser }) => {
      const page = await openAt(browser, { viewport: { width, height }, hasTouch });
      const onTitle = await layout(page);
      await startVersus(page, { seed: 6, level: 'easy' });
      await page.clock.runFor(500);
      expect(await versusState(page)).toMatchObject({ phase: 'ready' });
      await expect(page.locator(TITLE)).toBeHidden();
      await page.keyboard.down('ArrowUp');
      await page.clock.runFor(300);
      await page.keyboard.up('ArrowUp');
      expect(await versusState(page)).toMatchObject({ phase: 'play' });
      const inMatch = await layout(page);

      const title = (await boxOf(page, TITLE))!;
      const [sound, pause] = [(await boxOf(page, '#mute-button'))!, await boxOf(page, '#pause-button')];
      expect(sound.left - title.right).toBeCloseTo(8, 1);
      for (const other of [sound, (await boxOf(page, '#versus-hud'))!, (await boxOf(page, '#game-canvas'))!, ...(pause ? [pause] : [])]) {
        expect(overlaps(title, other)).toBe(false);
      }

      // By the HUD's TITLE, and on.
      await ask(page);
      const { tick } = (await versusState(page))!;
      await expectQuestionFits(page);
      expect(await layout(page)).toEqual(inMatch);
      await page.locator(STAY).click();
      await page.clock.runFor(200);
      expect((await versusState(page))!.tick).toBeGreaterThan(tick);
      await expect(page.locator('#pause-overlay')).toBeHidden();

      // While paused, pressed twice, and back.
      await page.keyboard.press('KeyP');
      await page.clock.runFor(50);
      await expectOneTitle(page, TITLE);
      expect(await boxOf(page, TITLE)).toEqual(title);
      for (let i = 0; i < 2; i++) {
        await page.mouse.click(title.left + title.width / 2, title.top + title.height / 2);
        await page.clock.runFor(100);
      }
      await expect(page.locator('#leave-heading')).toBeVisible();
      await page.clock.runFor(AFTER_ASKED_MS);
      await page.locator(LEAVE).click();
      await page.clock.runFor(FRAME_MS);
      expect(await versusState(page)).toBeNull();
      await page.keyboard.press('Enter');
      await page.clock.runFor(AFTER_LEFT_MS);
      expect((await probe(page)).status).toBe('title');
      expect(await layout(page)).toEqual(onTitle);
      await expect(page.locator(TITLE)).toBeHidden();

      // None on the result, which has its own.
      await startVersus(page, { seed: 33, level: 'normal', autopilot: true, ticks: 120 });
      await untilPhase(page, 'result', 8_000, 100);
      await page.clock.runFor(50);
      await expect(page.locator(TITLE)).toBeHidden();
      await page.context().close();
    });
  }

  test('sideways where the HUD line reaches as far as PAUSE beside TITLE (704x300): TITLE on the pause screen only', async ({ browser }) => {
    const page = await openAt(browser, { viewport: { width: 704, height: 300 }, hasTouch: true });
    await startVersus(page, { seed: 6, level: 'normal', autopilot: true });
    await page.clock.runFor(200);
    await expect(page.locator(TITLE)).toBeHidden();
    const [pause, hud] = [(await boxOf(page, '#pause-button'))!, (await boxOf(page, '#versus-hud'))!];
    expect(overlaps(pause, hud)).toBe(false);
    await page.locator('#pause-button').tap();
    await page.clock.runFor(50);
    await expectOneTitle(page, ON_PAUSE);
    await ask(page, ON_PAUSE);
    await expectQuestionFits(page);
    await page.context().close();
  });

  test('the phone turned while paused: TITLE goes to the pause screen and back, always one, and asks from either', async ({ browser }) => {
    const page = await openAt(browser, { viewport: { width: 568, height: 300 }, hasTouch: true });
    await startVersus(page, { seed: 6, level: 'normal', autopilot: true });
    await page.clock.runFor(200);
    await page.locator('#pause-button').tap();
    await page.clock.runFor(50);
    await expectOneTitle(page, TITLE);
    const { tick } = (await versusState(page))!;
    const turn = async (width: number, height: number): Promise<void> => {
      const resized = page.evaluate(
        () => new Promise<void>((resolve) => window.addEventListener('resize', () => resolve(), { once: true })),
      );
      await page.setViewportSize({ width, height });
      await resized;
      await page.clock.runFor(100);
    };
    for (const [width, height, selector] of [
      [300, 568, ON_PAUSE],
      [568, 300, TITLE],
      [300, 568, ON_PAUSE],
    ] as const) {
      // The button that goes away has the focus.
      await page.locator(selector === TITLE ? ON_PAUSE : TITLE).focus();
      await turn(width, height);
      await expectOneTitle(page, selector);
      expect(await page.evaluate(() => document.activeElement === document.body), 'no focus left on it').toBe(true);
      const panel = (await boxOf(page, '#pause-overlay'))!;
      expect(inside(panel, screenBox(page)), 'on screen').toBe(true);
      expect(inside((await boxOf(page, '#game-canvas'))!, panel), 'the field hidden').toBe(true);
      expect(inside((await boxOf(page, '#pause-resume'))!, panel), 'RESUME').toBe(true);
    }
    expect((await versusState(page))!.tick).toBe(tick);
    await ask(page, ON_PAUSE);
    await page.locator(STAY).tap();
    await turn(568, 300);
    await page.locator('#pause-button').tap();
    await page.clock.runFor(50);
    await expectOneTitle(page, TITLE);
    await ask(page);
    await page.locator(LEAVE).tap();
    await page.clock.runFor(100);
    expect(await versusState(page)).toBeNull();
    await page.context().close();
  });
});
