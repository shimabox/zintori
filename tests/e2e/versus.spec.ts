// VS CPU (src/versus/): the level select, a match from the first direction to
// the result, pausing and leaving it, and what it must leave alone — the
// single-player run behind it, its records and the network.
//
// On the faked page clock, so every wait is game time. A match that has to
// end is played against HARD by a person who stands still.
import { test, expect, type Page } from '@playwright/test';
import { HUD_TIME_WARNING_COLOR } from '../../src/config';
import type { PlayLogFile } from '../../src/playLog/record';
import { COLOR_STOPPED, COLOR_TEXT } from '../../src/versus/view/theme';
import { advanceUntil } from './support/fakeClock';
import { mockApi, openTitle, runStatus, startFromTitle, startVersus, untilPhase, versusState } from './support/versus';

const FRAME_MS = 16;
/** Past the ticks in which no press on the result retries (RETRY_GUARD_TICKS). */
const AFTER_GUARD_MS = 600;

/** A play log with one finished run (src/playLog/record.ts). */
const PLAY_LOG: PlayLogFile = {
  v: 1,
  runs: [
    {
      endedAt: 1_767_225_600_000,
      stage: 2,
      score: 4321,
      end: 'life',
      ticks: 5_400,
      stages: [
        { stage: 1, claims: 6, splits: 0, misses: { wisp: 1, ember: 0, igniter: 0 }, cleared: true },
        { stage: 2, claims: 2, splits: 0, misses: { wisp: 1, ember: 1, igniter: 0 }, cleared: false },
      ],
    },
  ],
};

const storage = (page: Page): Promise<Record<string, string>> => page.evaluate(() => ({ ...localStorage }));
const loopTicks = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { __game__: { getTitleDemo: () => { loopTicks: number } } }).__game__.getTitleDemo().loopTicks);

/** Starts the clock of a ready match with one press, then stands still until the result. */
async function loseByStandingStill(page: Page): Promise<void> {
  await page.keyboard.down('ArrowUp');
  await page.clock.runFor(50);
  await page.keyboard.up('ArrowUp');
  expect((await versusState(page))!.phase).toBe('play');
  await untilPhase(page, 'end');
  await untilPhase(page, 'result', 3_000, 100);
}

async function expectTitleThenRun(page: Page): Promise<void> {
  expect(await versusState(page)).toBeNull();
  await expect(page.locator('#title-menu')).toBeVisible();
  await expect(page.locator('#screen')).toContainText('ZINTORI');
  await expect(page.locator('#versus-hud')).toHaveCount(0);
  await expect(page.locator('#versus-gauge')).toBeHidden();
  await expect(page.locator('#hud-gauge')).toBeVisible();
  await expect(page.locator('#hud-line1')).toContainText('STAGE 1');
  // The menu is under the title text, not over it.
  const [text, menu] = await Promise.all(['#screen', '#title-menu'].map(async (s) => (await page.locator(s).boundingBox())!));
  expect(menu.y).toBeGreaterThanOrEqual(text.y + text.height);
  // The Title screen is running, and starts nothing by itself.
  const before = await loopTicks(page);
  await page.clock.runFor(1_000);
  expect(await loopTicks(page)).toBeGreaterThan(before + 50);
  expect(await runStatus(page)).toBe('title');
  await page.keyboard.press('Enter');
  await page.clock.runFor(200);
  expect(await runStatus(page)).toBe('playing');
  await expect(page.locator('#title-menu')).toBeHidden();
}

test.describe('the level select', () => {
  test('Left and Right pick, Escape and CLOSE close it, and none of the keys starts a run', async ({ page }) => {
    await mockApi(page);
    await openTitle(page);
    const panel = page.locator('#versus-select-panel');
    const picked = () => page.locator('#versus-levels button[aria-pressed="true"]').getAttribute('id');
    await page.locator('#versus-button').click();
    await expect(panel).toBeVisible();
    await expect(page.locator('#versus-select-goal')).toHaveText('CLAIM HALF THE FIELD FIRST TO WIN');
    for (const level of ['easy', 'normal', 'hard']) await expect(page.locator(`#versus-level-${level}`)).toContainText('NO GAMES YET');
    expect(await picked()).toBe('versus-level-normal');
    await page.keyboard.press('ArrowRight');
    expect(await picked()).toBe('versus-level-hard');
    await page.keyboard.press('ArrowRight');
    expect(await picked()).toBe('versus-level-hard');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    expect(await picked()).toBe('versus-level-easy');
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await page.clock.runFor(1_000);
    expect(await runStatus(page)).toBe('title');

    // What was picked stays picked; CLOSE by its own key.
    await page.locator('#versus-button').click();
    expect(await picked()).toBe('versus-level-easy');
    await page.locator('#versus-close').focus();
    await page.keyboard.press('Enter');
    await expect(panel).toBeHidden();
    await page.clock.runFor(1_000);
    expect(await versusState(page)).toBeNull();
    expect(await runStatus(page)).toBe('title');
    // The Title screen's own keys start a run as ever.
    await page.keyboard.press('Enter');
    await page.clock.runFor(200);
    expect(await runStatus(page)).toBe('playing');
  });

  test('an arrow still held from picking does not start the match; pressed again it does', async ({ page }) => {
    await mockApi(page);
    await openTitle(page);
    await page.locator('#versus-button').click();
    await page.keyboard.down('ArrowRight');
    await page.keyboard.press('Enter');
    await page.clock.runFor(1_500);
    expect(await versusState(page)).toMatchObject({ phase: 'ready', level: 'hard', tick: 0 });
    await page.keyboard.up('ArrowRight');
    await page.keyboard.down('ArrowRight');
    await page.clock.runFor(100);
    expect(await versusState(page)).toMatchObject({ phase: 'play' });
    await page.keyboard.up('ArrowRight');
  });

  test('one panel at a time over the Title screen', async ({ page }) => {
    await mockApi(page);
    await openTitle(page);
    await page.locator('#ranking-button').click();
    await page.clock.runFor(100);
    await expect(page.locator('#ranking-list-body')).toBeVisible();
    await page.locator('#versus-button').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#versus-select-panel')).toBeVisible();
    await expect(page.locator('#ranking-list-body')).toBeHidden();
  });
});

test.describe('a match', () => {
  test('from the first direction to FINISH!, the result and the record, which a reload keeps', async ({ page }) => {
    await mockApi(page);
    await openTitle(page);
    await startFromTitle(page, 'hard');
    await expect(page.locator('#title-menu')).toBeHidden();
    await expect(page.locator('#hud-gauge')).toBeHidden();
    await expect(page.locator('#versus-hud')).toHaveText('YOU  0%  CPU  0%  TIME 1:00.0');
    await expect(page.locator('#hint-bar')).toHaveText('PRESS AN ARROW KEY TO START');
    // Nothing runs until a direction is pressed.
    await page.clock.runFor(3_000);
    expect(await versusState(page)).toMatchObject({ phase: 'ready', tick: 0 });

    await loseByStandingStill(page);
    const state = (await versusState(page))!;
    expect(state.result).toBe('lose');
    await expect(page.locator('#versus-result')).toBeVisible();
    await expect(page.locator('#versus-result-heading')).toHaveText('YOU LOSE');
    await expect(page.locator('#versus-result-you')).toHaveText(`YOU ${state.percents[1]}%`);
    await expect(page.locator('#versus-result-cpu')).toHaveText(`CPU ${state.percents[2]}%`);
    await expect(page.locator('#versus-result-why')).toHaveText(/THE CPU CLAIMED HALF FIRST|TIME UP\. LARGER TERRITORY WINS/);
    await expect(page.locator('#versus-result-stops')).toHaveText(String(state.stops[1]));
    await expect(page.locator('#versus-result-stopped-by')).toHaveText(String(state.stops[2]));
    const tally = (await page.locator('#versus-result-record').textContent())!;
    expect(tally).toContain('1');

    // CHANGE LEVEL: the level select over the Title screen, with the record.
    await page.locator('#versus-change-level').click();
    await expect(page.locator('#versus-select-panel')).toBeVisible();
    await expect(page.locator('#versus-level-hard')).toContainText(tally);
    await expect(page.locator('#versus-level-normal')).toContainText('NO GAMES YET');
    expect(await versusState(page)).toBeNull();

    await page.reload();
    await page.clock.runFor(200);
    await page.locator('#versus-button').click();
    await expect(page.locator('#versus-level-hard')).toContainText(tally);
    // NORMAL again on every page load.
    await expect(page.locator('#versus-level-normal')).toHaveAttribute('aria-pressed', 'true');
  });

  test('leaves the high score, the play log and the server alone, and a run starts after it', async ({ page }) => {
    const requests = await mockApi(page);
    const saved = { 'zintori.highScore': '4321', 'zintori.playLog': JSON.stringify(PLAY_LOG) };
    await page.addInitScript((values) => {
      for (const [key, value] of Object.entries(values)) localStorage.setItem(key, value);
    }, saved);
    await openTitle(page);
    await page.clock.runFor(2_000);
    // Both are in use, not dropped as unreadable.
    await expect(page.locator('#screen')).toContainText('4321');
    expect(await page.evaluate(() => (window as unknown as { __game__: { getPlayLog: () => unknown } }).__game__.getPlayLog())).toEqual(PLAY_LOG.runs);
    const before = await storage(page);
    expect(before).toMatchObject(saved);
    requests.length = 0;
    await startFromTitle(page, 'hard');
    await loseByStandingStill(page);
    await page.clock.runFor(AFTER_GUARD_MS);
    expect(await runStatus(page)).toBe('title');
    await page.locator('#versus-title').click();
    await page.clock.runFor(100);
    expect(requests).toEqual([]);
    const after = await storage(page);
    expect(after).toMatchObject(saved);
    expect(Object.keys(after).filter((key) => after[key] !== before[key])).toEqual(['zintori.versus.record']);
    await expectTitleThenRun(page);
  });

  test('the last ten seconds: the time in the warning color', async ({ page }) => {
    await mockApi(page);
    await openTitle(page);
    await startVersus(page, { level: 'easy', seed: 3, ticks: 660, autopilot: true });
    const time = page.locator('#versus-hud b').last();
    const color = () => time.evaluate((el) => getComputedStyle(el).color);
    await page.clock.runFor(100);
    const calm = await color();
    await advanceUntil(page, async () => (await versusState(page))!.remainingTicks <= 590, 3_000, 100);
    const warning = await page.evaluate((value) => {
      const probe = document.createElement('i');
      probe.style.color = value;
      document.body.appendChild(probe);
      const read = getComputedStyle(probe).color;
      probe.remove();
      return read;
    }, HUD_TIME_WARNING_COLOR);
    expect(calm).not.toBe(warning);
    expect(await color()).toBe(warning);
    await expect(time).toHaveText(/^TIME 0:0\d\.\d$/);
  });

  test('the territories are painted only when they change, and a match started from the hook is not recorded', async ({ page }) => {
    await mockApi(page);
    await openTitle(page);
    await startVersus(page, { level: 'normal', seed: 33, autopilot: true });
    await untilPhase(page, 'result');
    const state = (await versusState(page))!;
    expect(state.tick).toBeGreaterThan(1_000);
    expect(state.boardPaints).toBeLessThan(state.tick / 10);
    expect((await storage(page))['zintori.versus.record']).toBeUndefined();
    await expect(page.locator('#versus-result-record')).toHaveText('NO GAMES YET');
  });
});

/** How many canvas pixels have a color, on the whole field and in the columns at its very edges. */
const pixelsOf = (page: Page, color: string): Promise<{ all: number; edges: number }> =>
  page.evaluate((hex) => {
    const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    const copy = document.createElement('canvas');
    copy.width = canvas.width;
    copy.height = canvas.height;
    const ctx = copy.getContext('2d')!;
    ctx.drawImage(canvas, 0, 0);
    const { data, width } = ctx.getImageData(0, 0, copy.width, copy.height);
    const wanted = Number.parseInt(hex.slice(1), 16);
    let [all, edges] = [0, 0];
    for (let i = 0; i < data.length; i += 4) {
      if (((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]) !== wanted) continue;
      all++;
      const x = (i / 4) % width;
      if (x < 2 || x >= width - 2) edges++;
    }
    return { all, edges };
  }, color);

test.describe('what a match says on the board', () => {
  for (const { lang, said } of [
    { lang: 'en', said: ['BLOCKED', 'PAYBACK!', 'YOU LEAD!', 'HIT BY THE WISP', 'OVERTAKEN!', '2 IN A ROW!', '3 IN A ROW!'] },
    { lang: 'ja', said: ['止められた', 'お返し！', '逆転！', '敵に触られた', '逆転された！', '2回連続！', '3回連続！'] },
  ]) {
    test(`stops, paybacks, stops in a row and the lead changing hands (${lang})`, async ({ page }) => {
      await mockApi(page);
      await openTitle(page, `?lang=${lang}`);
      await startVersus(page, { level: 'normal', seed: 1, autopilot: true });
      // In the order this match has them.
      for (const text of said) {
        await advanceUntil(page, async () => (await versusState(page))!.texts.includes(text), 20_000, 100);
        if (text !== said[1]) continue;
        // Drawn, too: the color of a stop.
        await page.clock.runFor(300);
        expect((await pixelsOf(page, COLOR_STOPPED)).all).toBeGreaterThan(500);
      }
    });
  }

  test('on the smallest field, the longest of them is drawn within it all the while it bounces in', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 480, height: 300 }, hasTouch: true });
    const page = await context.newPage();
    await mockApi(page);
    await openTitle(page);
    await startVersus(page, { level: 'hard', seed: 37, autopilot: true });
    await advanceUntil(page, async () => (await versusState(page))!.texts.includes('YOU LEAD!'), 20_000, FRAME_MS);
    let most = 0;
    for (let i = 0; i < 20; i++) {
      const { all, edges } = await pixelsOf(page, COLOR_TEXT);
      most = Math.max(most, all);
      expect(edges).toBe(0);
      await page.clock.runFor(FRAME_MS);
    }
    expect(most).toBeGreaterThan(500);
    await context.close();
  });
});

/** How many canvas pixels have a territory's color, away from the text, the markers and the enemy of a match not begun. */
const territoryPixels = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    // From a copy: reading the game's own canvas back may change how the browser draws to it.
    const copy = document.createElement('canvas');
    copy.width = canvas.width;
    copy.height = canvas.height;
    const ctx = copy.getContext('2d')!;
    ctx.drawImage(canvas, 0, 0);
    const top = Math.round(canvas.height * 0.65);
    const { data } = ctx.getImageData(0, top, canvas.width, canvas.height - top);
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
      const color = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
      // PLAYER_COLORS in src/versus/view/theme.ts.
      if (color === 0x4a7fff || color === 0xff1555) count++;
    }
    return count;
  });

for (const { by, deviceScaleFactor } of [
  { by: 'RETRY', deviceScaleFactor: 3 },
  { by: 'TITLE and START', deviceScaleFactor: 1 },
]) {
  test(`another match, by ${by}, starts on an empty board`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor, hasTouch: true });
    const page = await context.newPage();
    await mockApi(page);
    await openTitle(page);
    await startVersus(page, { level: 'normal', seed: 33, autopilot: true, ticks: 900 });
    await untilPhase(page, 'result', 20_000);
    expect(await territoryPixels(page)).toBeGreaterThan(1_000);
    await page.locator(by === 'RETRY' ? '#versus-retry' : '#versus-title').tap();
    await page.clock.runFor(100);
    if (by !== 'RETRY') await startFromTitle(page);
    expect(await versusState(page)).toMatchObject({ phase: 'ready', tick: 0 });
    expect(await territoryPixels(page)).toBe(0);
    await context.close();
  });
}

test('the images of a match are kept from the level select on, and none on the Title screen without it', async ({ page }) => {
  await mockApi(page);
  await page.addInitScript(() => {
    const canvases: HTMLCanvasElement[] = [];
    const create = document.createElement.bind(document);
    document.createElement = ((name: string, options?: ElementCreationOptions) => {
      const el = create(name, options);
      if (el instanceof HTMLCanvasElement) canvases.push(el);
      return el;
    }) as typeof document.createElement;
    // Of the canvases that are not on the page.
    Object.assign(window, {
      heldPixels: () => canvases.filter((canvas) => !canvas.isConnected).reduce((sum, { width, height }) => sum + width * height, 0),
    });
  });
  await openTitle(page);
  const held = () => page.evaluate(() => (window as unknown as { heldPixels: () => number }).heldPixels());
  // One match first: a few tiny canvases stay, and the board's begins at a canvas's default size.
  await startVersus(page, { level: 'normal', seed: 6, autopilot: true });
  await page.clock.runFor(200);
  await page.keyboard.press('KeyP');
  await page.clock.runFor(100);
  const inMatch = await held();
  await page.locator('#pause-title-button').click();
  await page.clock.runFor(100);
  const onTitle = await held();
  expect(inMatch).toBeGreaterThan(onTitle + 1_000_000);

  for (const close of [
    () => page.keyboard.press('Escape'),
    () => page.locator('#versus-close').click(),
    () => page.mouse.click(3, 3),
  ]) {
    await page.locator('#versus-button').click();
    await page.clock.runFor(500);
    expect(await held()).toBeGreaterThan(onTitle + 300_000);
    await close();
    await expect(page.locator('#versus-select-panel')).toBeHidden();
    await page.clock.runFor(100);
    expect(await held()).toBe(onTitle);
  }
});

test.describe('the result', () => {
  test.beforeEach(async ({ page }) => {
    await mockApi(page);
    await openTitle(page);
    await startVersus(page, { level: 'normal', seed: 33, autopilot: true, ticks: 120 });
    await untilPhase(page, 'end', 5_000, FRAME_MS);
  });

  test('a key retries, but not at once, nor one held from the match', async ({ page }) => {
    await page.keyboard.down('ArrowRight');
    await untilPhase(page, 'result', 3_000, FRAME_MS);
    await page.keyboard.press('Space');
    await page.clock.runFor(200);
    // Too early: dropped, not kept for later.
    await page.clock.runFor(AFTER_GUARD_MS);
    expect((await versusState(page))!.phase).toBe('result');
    await page.keyboard.up('ArrowRight');
    await page.keyboard.press('Tab');
    await page.clock.runFor(100);
    expect((await versusState(page))!.phase).toBe('result');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('KeyA');
    await page.clock.runFor(100);
    expect(await versusState(page)).toMatchObject({ phase: 'ready', tick: 0, result: null });
    await expect(page.locator('#versus-result')).toBeHidden();
  });

  test('a tap on the field retries', async ({ page }) => {
    await untilPhase(page, 'result', 3_000, FRAME_MS);
    await page.clock.runFor(AFTER_GUARD_MS);
    const field = (await page.locator('#game-canvas').boundingBox())!;
    await page.mouse.click(field.x + 30, field.y + 30);
    await page.clock.runFor(100);
    expect(await versusState(page)).toMatchObject({ phase: 'ready' });
  });

  test('a key on a focused button does that button\'s work only', async ({ page }) => {
    await untilPhase(page, 'result', 3_000, FRAME_MS);
    await page.clock.runFor(AFTER_GUARD_MS);
    await page.locator('#versus-title').focus();
    await page.keyboard.press('Enter');
    await page.clock.runFor(500);
    expect(await versusState(page)).toBeNull();
    expect(await runStatus(page)).toBe('title');
  });

  test('the Enter that pressed CHANGE LEVEL, let go over the level select, starts a run when pressed again on Title', async ({ page }) => {
    await untilPhase(page, 'result', 3_000, FRAME_MS);
    await page.clock.runFor(AFTER_GUARD_MS);
    await page.locator('#versus-change-level').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#versus-select-panel')).toBeVisible();
    await page.locator('#versus-close').click();
    await page.clock.runFor(1_000);
    expect(await versusState(page)).toBeNull();
    expect(await runStatus(page)).toBe('title');
    await page.keyboard.press('Enter');
    await page.clock.runFor(200);
    expect(await runStatus(page)).toBe('playing');
  });

  test('RETRY starts another match at once', async ({ page }) => {
    await untilPhase(page, 'result', 3_000, FRAME_MS);
    await page.locator('#versus-retry').click();
    await page.clock.runFor(100);
    expect(await versusState(page)).toMatchObject({ phase: 'ready', tick: 0 });
  });
});

test.describe('paused', () => {
  for (const keys of ['no key', 'a key pressed', 'a key held'] as const) {
    test(`TITLE with ${keys} meanwhile: back on a running Title screen, nothing recorded`, async ({ page }) => {
      await mockApi(page);
      await openTitle(page);
      await startFromTitle(page);
      await page.keyboard.down('ArrowRight');
      await page.clock.runFor(1_000);
      await page.keyboard.up('ArrowRight');
      await page.keyboard.press('KeyP');
      await page.clock.runFor(100);
      await expect(page.locator('#pause-overlay')).toBeVisible();
      await expect(page.locator('#hint-bar')).toBeHidden();
      const tick = (await versusState(page))!.tick;
      await page.clock.runFor(1_000);
      expect((await versusState(page))!.tick).toBe(tick);
      if (keys === 'a key pressed') await page.keyboard.press('Space');
      if (keys === 'a key held') await page.keyboard.down('Space');
      await page.locator('#pause-title-button').click();
      await page.clock.runFor(500);
      await expect(page.locator('#pause-overlay')).toBeHidden();
      expect(await runStatus(page)).toBe('title');
      if (keys === 'a key held') await page.keyboard.up('Space');
      expect((await storage(page))['zintori.versus.record']).toBeUndefined();
      await expectTitleThenRun(page);
    });
  }

  for (const key of ['KeyP', 'Escape']) {
    test(`TITLE with the ${key} that paused it still held: its auto-repeat starts no run, pressed afresh it does`, async ({ page }) => {
      await mockApi(page);
      await openTitle(page);
      await startVersus(page, { level: 'normal', seed: 6, autopilot: true });
      await page.clock.runFor(500);
      await page.keyboard.down(key);
      await page.clock.runFor(100);
      await expect(page.locator('#pause-overlay')).toBeVisible();
      await page.locator('#pause-title-button').click();
      expect(await versusState(page)).toBeNull();
      // Down again without an up in between is what a held key sends.
      for (let i = 0; i < 10; i++) {
        await page.keyboard.down(key);
        await page.clock.runFor(50);
      }
      expect(await runStatus(page)).toBe('title');
      await page.keyboard.up(key);
      await page.clock.runFor(200);
      expect(await runStatus(page)).toBe('title');
      await page.keyboard.press(key);
      await page.clock.runFor(200);
      expect(await runStatus(page)).toBe('playing');
    });
  }

  // Each of these keeps a key let go over it from the page's other listeners.
  const overs: ReadonlyArray<{ name: string; open: (page: Page) => Promise<void>; close: (page: Page) => Promise<void> }> = [
    {
      name: 'the level select',
      open: async (page) => {
        await page.locator('#versus-button').click();
        await expect(page.locator('#versus-select-panel')).toBeVisible();
      },
      close: (page) => page.locator('#versus-close').click(),
    },
    {
      name: 'HOW TO PLAY',
      open: async (page) => {
        await page.locator('#how-to-play-button').click();
        await expect(page.locator('#how-to-play-panel')).toBeVisible();
      },
      close: (page) => page.locator('#how-to-play-close').click(),
    },
    {
      name: 'a focused Title button',
      open: (page) => page.locator('#ranking-button').focus(),
      close: (page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur()),
    },
  ];
  for (const { name, open, close } of overs) {
    for (const startKey of ['KeyP', 'Enter']) {
      test(`TITLE with the P that paused it held, let go over ${name}: ${startKey} then starts a run, and P pauses it`, async ({ page }) => {
        await mockApi(page);
        await openTitle(page);
        await startVersus(page, { level: 'normal', seed: 6, autopilot: true });
        await page.clock.runFor(500);
        await page.keyboard.down('KeyP');
        await page.clock.runFor(100);
        await expect(page.locator('#pause-overlay')).toBeVisible();
        await page.locator('#pause-title-button').click();
        await page.clock.runFor(100);
        expect(await versusState(page)).toBeNull();
        expect(await runStatus(page)).toBe('title');
        await open(page);
        await page.keyboard.up('KeyP');
        await close(page);
        await page.clock.runFor(1_000);
        expect(await runStatus(page)).toBe('title');

        await page.keyboard.press(startKey);
        await page.clock.runFor(200);
        expect(await runStatus(page)).toBe('playing');
        await page.keyboard.press('KeyP');
        await page.clock.runFor(100);
        await expect(page.locator('#pause-overlay')).toBeVisible();
      });
    }
  }

  test('P resumes it where it was; a hidden page pauses it', async ({ page }) => {
    await mockApi(page);
    await openTitle(page);
    await startVersus(page, { level: 'normal', seed: 6, autopilot: true });
    await page.clock.runFor(500);
    await page.keyboard.press('KeyP');
    await page.clock.runFor(2_000);
    const tick = (await versusState(page))!.tick;
    await page.keyboard.press('KeyP');
    await page.clock.runFor(200);
    const resumed = (await versusState(page))!.tick;
    expect(resumed).toBeGreaterThan(tick);
    expect(resumed).toBeLessThanOrEqual(tick + 13);
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.clock.runFor(100);
    await expect(page.locator('#pause-overlay')).toBeVisible();
  });
});
