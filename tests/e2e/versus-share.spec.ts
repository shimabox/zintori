// POST TO X on a versus match won (src/versus/share.ts): when the result has
// the button, what the page it opens is given, what pressing it leaves alone,
// and its place on every size of screen; and the link that goes with the post,
// `?vs=<strength>`, which opens the level select. X itself is never reached:
// its page is answered here. On the faked page clock.
import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { hitAt, inside, type Box } from './support/titleMenu';
import { APP_URL, mockApi, openTitle, runStatus, startFromTitle, startVersus, untilPhase, versusState } from './support/versus';

const SHARE = '#versus-share';
/** Past the ticks in which no key and no tap retries (RETRY_GUARD_TICKS). */
const AFTER_GUARD_MS = 700;

// Matches the CPU players on both sides play to a known end.
const WIN = { seed: 34, level: 'normal', ticks: 300 } as const;
const LOSS = { seed: 1, level: 'normal', ticks: 300 } as const;
const DRAW = { seed: 33, level: 'normal', ticks: 120 } as const;
type Played = { seed: number; level: 'easy' | 'normal' | 'hard'; ticks: number };

/** Plays one to its result, and past the ticks in which no press retries. */
async function playTo(page: Page, result: 'win' | 'lose' | 'draw', played: Played): Promise<void> {
  await startVersus(page, { ...played, autopilot: true });
  await untilPhase(page, 'result', 20_000, 200);
  await page.clock.runFor(AFTER_GUARD_MS);
  expect((await versusState(page))!.result).toBe(result);
  await expect(page.locator('#versus-result')).toBeVisible();
}

/** Answers X's page here, and collects the address of every page opened. */
async function answerX(context: BrowserContext): Promise<string[]> {
  const opened: string[] = [];
  await context.route(/^https:\/\/(twitter|x)\.com\//, (route) => {
    opened.push(route.request().url());
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>stub</title>' });
  });
  return opened;
}

const boxOf = (page: Page, selector: string): Promise<Box> =>
  page.locator(selector).evaluate((el) => {
    const { left, top, right, bottom, width, height } = el.getBoundingClientRect();
    return { left, top, right, bottom, width, height };
  });

const storage = (page: Page): Promise<Record<string, string>> => page.evaluate(() => ({ ...localStorage }));

test.describe('POST TO X', () => {
  for (const { lang, level, seed, ticks, name } of [
    { lang: 'en', level: 'hard', seed: 38, ticks: 300, name: 'HARD' },
    { lang: 'ja', level: 'easy', seed: 5, ticks: 600, name: 'よわい' },
    { lang: 'ja', level: 'normal', seed: 34, ticks: 300, name: 'ふつう' },
  ] as const) {
    test(`a win at ${level} (${lang}): X's page, in another tab, with the strength, the shares, the board and the link`, async ({ page, context }) => {
      await mockApi(page);
      const opened = await answerX(context);
      await openTitle(page, `?lang=${lang}`);
      await playTo(page, 'win', { seed, level, ticks });
      await expect(page.locator(SHARE)).toHaveText('POST TO X');
      const [you, cpu] = await Promise.all(['you', 'cpu'].map(async (id) => (await page.locator(`#versus-result-${id}`).textContent())!.split(' ')[1]));
      expect(you).toMatch(/^\d+%$/);

      const [popup] = await Promise.all([context.waitForEvent('page'), page.locator(SHARE).click()]);
      await popup.waitForURL(/^https:\/\/twitter\.com\/intent\/tweet/);
      expect(await popup.evaluate(() => window.opener)).toBeNull();
      expect(opened).toHaveLength(1);
      const url = new URL(opened[0]);
      expect(url.pathname).toBe('/intent/tweet');
      // The link is the text's last line, not given apart: X would put it beside the hashtag.
      expect([...url.searchParams.keys()]).toEqual(['text']);
      const lines = url.searchParams.get('text')!.split('\n');
      expect(lines).toHaveLength(11);
      expect(lines[0]).toBe(lang === 'en' ? `I beat the CPU (${name}) in ZINTORI!` : `ZINTORI の VS CPU（${name}）で勝ちました！`);
      expect(lines[1]).toBe(`🟦 ${you} - ${cpu} 🟥`);
      expect(lines[2]).toBe('');
      const picture = lines.slice(3, 9);
      for (const line of picture) expect(line).toMatch(/^[⬛🟦🟥]{8}$/u);
      // The board of this match: about as much of it blue as the share says.
      const blue = [...picture.join('')].filter((mark) => mark === '🟦').length;
      expect(Math.abs((blue / 48) * 100 - Number.parseInt(you, 10))).toBeLessThanOrEqual(10);
      expect(lines[9]).toBe('#ZINTORI');
      expect(lines[10]).toBe(`${APP_URL}?vs=${level}`);
      await popup.close();
    });
  }

  for (const [result, played] of [
    ['lose', LOSS],
    ['draw', DRAW],
  ] as const) {
    test(`not on a ${result}, whose panel is the same before a win and after one`, async ({ page }) => {
      await mockApi(page);
      await openTitle(page);
      for (const size of [{ width: 1280, height: 800 }, { width: 540, height: 320 }]) {
        await page.setViewportSize(size);
        const look = async (): Promise<string> => {
          await playTo(page, result, played);
          await expect(page.locator(SHARE)).toBeHidden();
          return page.locator('#versus-result').evaluate((panel) =>
            JSON.stringify(
              [panel, ...panel.querySelectorAll('*:not(#versus-share)')].map((el) => {
                const { left, top, width, height } = el.getBoundingClientRect();
                const { fontSize, padding, whiteSpace } = getComputedStyle(el);
                return [el.id, left, top, width, height, fontSize, padding, whiteSpace];
              })
            )
          );
        };
        const before = await look();
        await playTo(page, 'win', WIN);
        await expect(page.locator(SHARE)).toBeVisible();
        expect(await look()).toBe(before);
      }
    });
  }

  test('leaves the match, the record and the server alone; a key or a tap right after it does not retry, a later one does', async ({ page, context }) => {
    const requests: string[] = [];
    await mockApi(page);
    const opened = await answerX(context);
    await page.addInitScript(() => localStorage.setItem('zintori.versus.record', JSON.stringify({ version: 1, levels: { normal: { win: 2, lose: 3, draw: 0 } } })));
    await openTitle(page);
    await page.clock.runFor(2_000);
    await playTo(page, 'win', WIN);
    await expect(page.locator('#versus-result-record')).toHaveText('2W 3L');
    const [state, saved] = [await versusState(page), await storage(page)];
    page.on('request', (request) => requests.push(request.url()));

    const press = async (how: () => Promise<void>): Promise<void> => {
      const [popup] = await Promise.all([context.waitForEvent('page'), how()]);
      await popup.waitForURL(/^https:\/\/twitter\.com\/intent\/tweet/);
      await popup.close();
    };
    const field = await boxOf(page, '#game-canvas');
    const expectStill = async (): Promise<void> => {
      const { age: _, ...now } = (await versusState(page))!;
      const { age: __, ...then } = state!;
      expect(now).toEqual(then);
      await expect(page.locator('#versus-result')).toBeVisible();
      await expect(page.locator('#versus-result-record')).toHaveText('2W 3L');
      expect(await storage(page)).toEqual(saved);
    };

    await press(() => page.locator(SHARE).click());
    await page.keyboard.press('KeyA');
    await page.clock.runFor(150);
    await page.mouse.click(field.left + 30, field.top + 30);
    await page.clock.runFor(150);
    await expectStill();
    // Dropped, not kept for later.
    await page.clock.runFor(AFTER_GUARD_MS);
    await expectStill();

    // By a key, held: neither its repeat nor letting it go retries.
    await press(async () => {
      await page.locator(SHARE).focus();
      await page.keyboard.down('Enter');
    });
    for (let i = 0; i < 20; i++) {
      await page.keyboard.down('Enter');
      await page.clock.runFor(50);
    }
    await page.keyboard.up('Enter');
    await page.clock.runFor(200);
    await expectStill();
    expect(opened).toHaveLength(2);
    expect(requests).toEqual([]);

    await page.keyboard.press('Enter');
    await page.clock.runFor(100);
    expect(await versusState(page)).toMatchObject({ phase: 'ready', tick: 0, result: null });
    await expect(page.locator('#versus-result')).toBeHidden();
  });

  test('pressed by Enter, held on into X\'s tab and back: its auto-repeat does not retry, Enter pressed afresh does', async ({ page, context }) => {
    await mockApi(page);
    await answerX(context);
    await openTitle(page);
    await playTo(page, 'win', WIN);
    // The key-downs that reach the page itself, to be sure the repeat does.
    await page.evaluate(() => {
      const w = window as unknown as { __onPage__: boolean[] };
      w.__onPage__ = [];
      window.addEventListener('keydown', (e) => e.target === document.body && w.__onPage__.push(e.repeat));
    });
    const onPage = (): Promise<boolean[]> => page.evaluate(() => (window as unknown as { __onPage__: boolean[] }).__onPage__);

    await page.locator(SHARE).focus();
    const [popup] = await Promise.all([context.waitForEvent('page'), page.keyboard.down('Enter')]);
    await popup.waitForURL(/^https:\/\/twitter\.com\/intent\/tweet/);
    // The window's own blur, whether or not the browser under test sends one.
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await popup.close();
    await page.bringToFront();

    await page.clock.runFor(AFTER_GUARD_MS);
    expect(await onPage()).toEqual([]);
    for (let i = 1; i <= 3; i++) {
      await page.keyboard.down('Enter');
      await page.clock.runFor(100);
      expect(await onPage()).toEqual(Array(i).fill(true));
      expect(await versusState(page)).toMatchObject({ phase: 'result', result: 'win' });
      await expect(page.locator('#versus-result')).toBeVisible();
    }
    await page.keyboard.up('Enter');
    await page.clock.runFor(200);
    expect(await versusState(page)).toMatchObject({ phase: 'result', result: 'win' });

    await page.keyboard.press('Enter');
    await page.clock.runFor(100);
    expect(await versusState(page)).toMatchObject({ phase: 'ready', tick: 0, result: null });
    await expect(page.locator('#versus-result')).toBeHidden();
  });
});

/** Whether all of a button's label is within its border, and in how many lines. */
const labelOf = (page: Page, selector: string): Promise<{ whole: boolean; lines: number }> =>
  page.locator(selector).evaluate((button) => {
    const range = document.createRange();
    range.selectNodeContents(button);
    const box = button.getBoundingClientRect();
    const rects = [...range.getClientRects()];
    return {
      whole: rects.every((r) => r.left >= box.left + 2 && r.right <= box.right - 2 && r.top >= box.top + 1 && r.bottom <= box.bottom - 1),
      lines: new Set(rects.map((r) => Math.round(r.top))).size,
    };
  });

// The same rooms of the field as beside a result without it
// (versus-screens.spec.ts). `narrow`: CHANGE LEVEL in two lines.
for (const { width, height, room, narrow } of [
  { width: 1280, height: 800, room: 44, narrow: false },
  { width: 1024, height: 768, room: 44, narrow: false },
  { width: 932, height: 430, room: 35, narrow: false },
  { width: 844, height: 390, room: 30, narrow: false },
  { width: 640, height: 360, room: 44, narrow: false },
  { width: 568, height: 320, room: 44, narrow: false },
  { width: 540, height: 320, room: 44, narrow: true },
  { width: 500, height: 450, room: 44, narrow: false },
  { width: 390, height: 844, room: 35, narrow: false },
  { width: 375, height: 667, room: 27, narrow: false },
  { width: 320, height: 568, room: 44, narrow: false },
]) {
  for (const lang of ['en', 'ja']) {
    test(`a win (${width}x${height}, ${lang}): four whole buttons on screen, POST TO X at the right, and room for a tap that retries`, async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, locale: lang === 'ja' ? 'ja-JP' : 'en-US' });
      const page = await context.newPage();
      await mockApi(page);
      await openTitle(page, `?lang=${lang}`);
      await playTo(page, 'win', WIN);
      const panel = await boxOf(page, '#versus-result');
      const field = await boxOf(page, '#game-canvas');
      expect(inside(panel, { left: 4, top: 4, right: width - 4, bottom: height - 4, width, height }), 'on screen, with its margin').toBe(true);
      expect(await page.locator('#versus-result').evaluate((el) => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth), 'nothing to scroll to').toBe(true);

      const [retry, change, title, share] = await Promise.all(['#versus-retry', '#versus-change-level', '#versus-title', SHARE].map((id) => boxOf(page, id)));
      for (const [id, button] of Object.entries({ 'versus-retry': retry, 'versus-change-level': change, 'versus-title': title, 'versus-share': share })) {
        expect(inside(button, panel), id).toBe(true);
        expect(button.height, id).toBeGreaterThanOrEqual(44);
        expect(button.width, id).toBeGreaterThanOrEqual(44);
        const label = await labelOf(page, `#${id}`);
        expect(label.whole, `${id}: its label whole`).toBe(true);
        expect(label.lines, `${id}: the lines of its label`).toBe(narrow && id === 'versus-change-level' ? 2 : 1);
        for (const [x, y] of [
          [button.left + 3, button.top + 3],
          [button.right - 3, button.bottom - 3],
        ]) {
          expect(await hitAt(page, x, y), id).toBe(id);
        }
      }
      expect([title.top, share.top]).toEqual([change.top, change.top]);
      expect(change.right).toBeLessThan(title.left);
      expect(title.right).toBeLessThan(share.left);
      expect(retry.bottom).toBeLessThan(change.top);
      expect(retry.left).toBeCloseTo(change.left, 1);
      expect(retry.right).toBeCloseTo(share.right, 1);

      const { left, right, top, bottom } = field;
      const free = [
        { left, top, right: panel.left, bottom },
        { left: panel.right, top, right, bottom },
        { left, top, right, bottom: panel.top },
        { left, top: panel.bottom, right, bottom },
      ].sort((a, b) => Math.min(b.right - b.left, b.bottom - b.top) - Math.min(a.right - a.left, a.bottom - a.top))[0];
      expect(Math.min(free.right - free.left, free.bottom - free.top)).toBeGreaterThanOrEqual(room - 0.5);
      const [x, y] = [(free.left + free.right) / 2, (free.top + free.bottom) / 2];
      expect(await hitAt(page, x, y)).toBe('game-canvas');
      await page.touchscreen.tap(x, y);
      await page.clock.runFor(100);
      expect(await versusState(page)).toMatchObject({ phase: 'ready', tick: 0 });
      await context.close();
    });
  }
}

test.describe('the link of a post', () => {
  const panel = (page: Page) => page.locator('#versus-select-panel');
  const picked = (page: Page) => page.locator('#versus-levels button[aria-pressed="true"]').getAttribute('id');

  for (const level of ['easy', 'normal', 'hard'] as const) {
    test(`?vs=${level} opens the level select with it picked, and starts nothing; closed, it stays closed`, async ({ page }) => {
      await mockApi(page);
      await openTitle(page, `?vs=${level}`);
      await expect(panel(page)).toBeVisible();
      expect(await picked(page)).toBe(`versus-level-${level}`);
      await page.clock.runFor(3_000);
      expect(await versusState(page)).toBeNull();
      expect(await runStatus(page)).toBe('title');
      await page.locator('#versus-close').click();
      await page.clock.runFor(3_000);
      await expect(panel(page)).toBeHidden();
      expect(await runStatus(page)).toBe('title');
      // The Title screen's own keys start a run as ever.
      await page.keyboard.press('Enter');
      await page.clock.runFor(200);
      expect(await runStatus(page)).toBe('playing');
      await expect(panel(page)).toBeHidden();
    });
  }

  test('START plays at that strength, and back on the Title screen it does not open again', async ({ page }) => {
    await mockApi(page);
    await openTitle(page, '?vs=hard');
    await page.locator('#versus-start').click();
    await page.clock.runFor(500);
    expect(await versusState(page)).toMatchObject({ phase: 'ready', level: 'hard' });
    await page.keyboard.down('ArrowRight');
    await page.clock.runFor(500);
    await page.keyboard.up('ArrowRight');
    await page.keyboard.press('KeyP');
    await page.clock.runFor(100);
    await page.locator('#pause-title-button').click();
    await page.clock.runFor(3_000);
    expect(await versusState(page)).toBeNull();
    await expect(panel(page)).toBeHidden();
    // By the button it opens as ever.
    await startFromTitle(page, 'easy');
  });

  for (const query of ['?vs=', '?vs', '?vs=expert', '?vs=HARD', '?seed=5']) {
    test(`${query}: the Title screen as ever`, async ({ page }) => {
      await mockApi(page);
      await openTitle(page, query);
      await page.clock.runFor(1_000);
      await expect(panel(page)).toBeHidden();
      await page.locator('#versus-button').click();
      expect(await picked(page)).toBe('versus-level-normal');
    });
  }

  test('with the page\'s other parameters: each does its own work', async ({ page }) => {
    await mockApi(page);
    await openTitle(page, '?seed=33&vs=hard&lang=ja&debug');
    await expect(panel(page)).toBeVisible();
    await expect(page.locator('#debug-badge')).toBeAttached();
    await expect(page.locator('#versus-level-hard')).toContainText('つよい');
    expect(await picked(page)).toBe('versus-level-hard');
    await page.locator('#versus-start').click();
    await page.clock.runFor(500);
    expect(await versusState(page)).toMatchObject({ phase: 'ready', level: 'hard', seed: 33 });
  });
});
