// The packed portal build as a player meets it on a game portal
// (docs/portal-build.md): unpacked from the zip and served from a directory of
// its own (./support/server.mjs), in an iframe on another origin and opened
// directly.
import { test, expect, type BrowserContext, type Frame, type Locator, type Page } from '@playwright/test';
import { advancePastOfferTime, advanceUntil, finishGameOverResult, loseAllLivesToIgniter } from '../e2e/support/fakeClock';
import { leaveFromPause, startVersus, untilPhase } from '../e2e/support/versus';

// Must match PORT in playwright.portal.config.ts.
const PORT = 4390;
const PORTAL_URL = `http://localhost:${PORT}/`;
const GAME_DIR = `http://127.0.0.1:${PORT}/play/zintori/`;
const GAME_URL = `${GAME_DIR}index.html`;
const MAIN_SITE_URL = 'https://zintori.orukubami.sh/';

type Status = 'title' | 'playing' | 'stageclear' | 'gameover';

function getStatus(game: Page | Frame): Promise<Status> {
  return game.evaluate(() =>
    (window as unknown as { __game__: { session: { getStatus: () => Status } } }).__game__.session.getStatus()
  );
}

/** Every request of the context from now on, popups included, and what went wrong with any. */
function watchNetwork(context: BrowserContext): { urls: string[]; failures: string[] } {
  const seen = { urls: [] as string[], failures: [] as string[] };
  context.on('request', (request) => seen.urls.push(request.url()));
  context.on('requestfailed', (request) => seen.failures.push(`${request.url()}: ${request.failure()?.errorText}`));
  context.on('response', (response) => {
    if (response.status() >= 400) seen.failures.push(`${response.url()}: ${response.status()}`);
  });
  return seen;
}

function outsideGame(urls: string[]): string[] {
  return urls.filter((url) => !url.startsWith(GAME_DIR));
}

async function menuLabels(game: Page): Promise<string[]> {
  return game.locator('#title-menu button').allInnerTexts();
}

test('in an iframe on another origin: loads, fits, takes the keys after a click beside the field', async ({ page, context }) => {
  const network = watchNetwork(context);
  await page.goto(PORTAL_URL);
  const iframe = page.locator('#game');
  const inFrame = page.frameLocator('#game');
  await expect(inFrame.locator('#title-menu')).toBeVisible();
  const game = page.frames().find((frame) => frame.url() === GAME_URL)!;
  await game.evaluate(() => document.fonts.ready);

  // Everything the game asked for is in the zip.
  expect(outsideGame(network.urls)).toEqual([PORTAL_URL]);
  expect(network.urls.some((url) => url.endsWith('/fonts/Orbitron-wght.ttf'))).toBe(true);
  expect(network.failures).toEqual([]);

  // The field, the HUD and the menu fit in the frame.
  const frameBox = (await iframe.boundingBox())!;
  const expectInFrame = async (part: Locator, name: string) => {
    const box = (await part.boundingBox())!;
    expect(box.width * box.height, name).toBeGreaterThan(0);
    expect(box.x, name).toBeGreaterThanOrEqual(frameBox.x);
    expect(box.y, name).toBeGreaterThanOrEqual(frameBox.y);
    expect(box.x + box.width, name).toBeLessThanOrEqual(frameBox.x + frameBox.width);
    expect(box.y + box.height, name).toBeLessThanOrEqual(frameBox.y + frameBox.height);
  };
  await expectInFrame(inFrame.locator('#game-canvas'), 'field');
  await expectInFrame(inFrame.locator('#hud-row'), 'HUD');
  await expectInFrame(inFrame.locator('#title-menu'), 'menu');

  // The portal's page does scroll on the arrow keys while it has the focus.
  const scrollY = () => page.evaluate(() => window.scrollY);
  await page.locator('p').click();
  await page.keyboard.press('ArrowDown');
  await expect.poll(scrollY).toBeGreaterThan(0);
  // Let that (smooth) scroll come to rest before going back to the top, so
  // none of it is left to be taken for the game's keys below.
  let last = -1;
  await expect
    .poll(async () => {
      const before = last;
      last = await scrollY();
      return last === before;
    }, { intervals: [200] })
    .toBe(true);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));

  // A click beside the field, on nothing: it gives the frame the focus and
  // does not start a run (a click on the field would).
  const margin = { x: 4, y: 300 };
  const hit = await game.evaluate(({ x, y }) => {
    const el = document.elementFromPoint(x, y);
    return el?.closest('canvas, button, a, #canvas-wrap, #touch-controls') ? el.outerHTML : null;
  }, margin);
  expect(hit).toBeNull();
  await iframe.click({ position: margin });
  await page.waitForTimeout(300);
  expect(await getStatus(game)).toBe('title');
  expect(await scrollY()).toBe(0);

  await page.keyboard.press('Space');
  await expect.poll(() => getStatus(game)).toBe('playing');
  await expect(inFrame.locator('#title-menu')).toBeHidden();

  // The keys play the game and do not scroll the portal's page.
  for (const key of ['ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowRight', 'Space']) {
    await page.keyboard.press(key, { delay: 60 });
  }
  await page.waitForTimeout(300);
  expect(await scrollY()).toBe(0);
  expect(await getStatus(game)).toBe('playing');
  expect(outsideGame(network.urls)).toEqual([PORTAL_URL]);
  expect(network.failures).toEqual([]);
});

for (const locale of ['en-US', 'ja-JP']) {
  test.describe(`opened directly (${locale})`, () => {
    test.use({ locale });

    test('has no ranking or share, retries, and links to the main site from the title', async ({ page, context }) => {
      const network = watchNetwork(context);
      await context.route(`${MAIN_SITE_URL}**`, (route) =>
        route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>main site</title>' })
      );
      const clockStart = new Date('2026-01-01T00:00:00Z');
      await page.clock.install({ time: clockStart });
      await page.goto(GAME_URL);
      await page.clock.pauseAt(new Date(clockStart.getTime() + 60_000));
      await page.clock.runFor(100);

      const menu = page.locator('#title-menu');
      const modal = page.locator('#gameover-modal');
      expect(await page.evaluate(() => document.documentElement.lang)).toBe(locale.slice(0, 2));
      expect(await menuLabels(page)).toEqual(['HOW TO PLAY', 'ONLINE RANKING', 'MODE: NORMAL', 'VS CPU']);
      await expect(page.locator('#ranking-button')).toHaveCount(0);
      // ONLINE RANKING is a button: nothing on the title is a link out of the game.
      await expect(page.locator('a[href]')).toHaveCount(0);
      // No demo ever plays, so no tag says one may.
      await expect(page.getByText('DEMO', { exact: true })).toBeHidden();

      const playToGameOver = async () => {
        await loseAllLivesToIgniter(page);
        await advanceUntil(page, () => modal.isVisible(), 3_000);
        await finishGameOverResult(page);
      };

      await page.keyboard.press('Space');
      await page.clock.runFor(100);
      expect(await getStatus(page)).toBe('playing');
      await expect(menu).toBeHidden();

      await playToGameOver();
      // Past the time a submission panel would have opened at.
      await advancePastOfferTime(page);
      await expect(page.locator('#gameover-share-button')).toBeHidden();
      await expect(page.locator('#ranking-submit-panel')).toHaveCount(0);
      await expect(menu).toBeHidden();

      await page.locator('#gameover-retry-button').click();
      await page.clock.runFor(100);
      expect(await getStatus(page)).toBe('playing');
      await expect(modal).toBeHidden();
      await expect(menu).toBeHidden();

      await playToGameOver();
      await page.locator('#gameover-back-button').click();
      await page.clock.runFor(100);
      expect(await getStatus(page)).toBe('title');
      await expect(menu).toBeVisible();

      expect(outsideGame(network.urls)).toEqual([]);

      const [popup] = await Promise.all([context.waitForEvent('page'), page.locator('#portal-home-link').click()]);
      await popup.waitForURL(MAIN_SITE_URL);
      await expect(popup).toHaveTitle('main site');
      expect(await popup.evaluate(() => window.opener)).toBeNull();
      await page.clock.runFor(100);
      // The game stays where it was, and the popup is the one request that left the zip.
      expect(await getStatus(page)).toBe('title');
      expect(outsideGame(network.urls)).toEqual([MAIN_SITE_URL]);
      expect(network.failures).toEqual([]);
    });
  });
}

test('VS CPU plays a match with no request, and goes back to the title', async ({ page, context }) => {
  const network = watchNetwork(context);
  const clockStart = new Date('2026-01-01T00:00:00Z');
  await page.clock.install({ time: clockStart });
  await page.goto(GAME_URL);
  await page.clock.pauseAt(new Date(clockStart.getTime() + 60_000));
  await page.clock.runFor(100);
  await page.locator('#versus-button').click();
  await expect(page.locator('#versus-select-panel')).toBeVisible();
  await page.locator('#versus-start').click();
  await page.clock.runFor(500);
  await expect(page.locator('#versus-hud')).toContainText('TIME 1:00.0');
  const before = network.urls.length;
  await page.keyboard.down('ArrowRight');
  await page.clock.runFor(2_000);
  await page.keyboard.up('ArrowRight');
  await expect(page.locator('#versus-hud')).toContainText(/TIME 0:58/);
  await page.keyboard.press('KeyP');
  await page.clock.runFor(100);
  await leaveFromPause(page);
  await page.clock.runFor(100);
  await expect(page.locator('#title-menu')).toBeVisible();
  expect(await getStatus(page)).toBe('title');
  expect(network.urls.slice(before)).toEqual([]);
  expect(outsideGame(network.urls)).toEqual([]);
  expect(network.failures).toEqual([]);
});

test('TITLE leaves a run midway with no request: the question first, then the title, and a new run from there', async ({ page, context }) => {
  const network = watchNetwork(context);
  const clockStart = new Date('2026-01-01T00:00:00Z');
  await page.clock.install({ time: clockStart });
  await page.goto(GAME_URL);
  await page.clock.pauseAt(new Date(clockStart.getTime() + 60_000));
  await page.clock.runFor(100);
  const before = network.urls.length;
  await expect(page.locator('#title-button')).toBeHidden();
  await page.keyboard.press('Space');
  await page.clock.runFor(500);
  expect(await getStatus(page)).toBe('playing');
  // Playing on, then going back.
  for (const answer of ['#leave-resume-button', '#leave-title-button']) {
    await page.locator('#title-button').click();
    await page.clock.runFor(500);
    await expect(page.locator('#leave-heading')).toHaveText('BACK TO TITLE?');
    expect(await getStatus(page)).toBe('playing');
    await page.locator(answer).click();
    await page.clock.runFor(500);
    await expect(page.locator('#pause-overlay')).toBeHidden();
  }
  expect(await getStatus(page)).toBe('title');
  await expect(page.locator('#title-menu')).toBeVisible();
  await expect(page.locator('#title-button')).toBeHidden();
  await page.keyboard.press('Space');
  await page.clock.runFor(100);
  expect(await getStatus(page)).toBe('playing');
  expect(network.urls.slice(before)).toEqual([]);
  expect(outsideGame(network.urls)).toEqual([]);
  expect(network.failures).toEqual([]);
});

test('VS CPU won: no POST TO X, and no level select from an address that names a strength', async ({ page }) => {
  const clockStart = new Date('2026-01-01T00:00:00Z');
  await page.clock.install({ time: clockStart });
  await page.goto(`${GAME_URL}?vs=hard`);
  await page.clock.pauseAt(new Date(clockStart.getTime() + 60_000));
  await page.clock.runFor(1_000);
  await expect(page.locator('#versus-button')).toBeVisible();
  await expect(page.locator('#versus-select-panel')).toBeHidden();
  // A short match the CPU players on both sides play to a win.
  await startVersus(page, { seed: 34, level: 'normal', ticks: 300, autopilot: true });
  await untilPhase(page, 'result', 20_000, 200);
  await page.clock.runFor(100);
  await expect(page.locator('#versus-result-heading')).toHaveText('YOU WIN!');
  await expect(page.locator('#versus-title')).toBeVisible();
  await expect(page.locator('#versus-share')).toHaveCount(0);
});

test('plays where the portal keeps the storage from it', async ({ page }) => {
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Access is denied for this document.', 'SecurityError');
      },
    });
  });
  await page.goto(GAME_URL);
  expect(
    await page.evaluate(() => {
      try {
        return window.localStorage === undefined;
      } catch {
        return 'throws';
      }
    })
  ).toBe('throws');
  await expect(page.locator('#title-menu')).toBeVisible();
  expect(await getStatus(page)).toBe('title');
  await page.keyboard.press('Space');
  await expect.poll(() => getStatus(page)).toBe('playing');
  expect(errors).toEqual([]);
});
