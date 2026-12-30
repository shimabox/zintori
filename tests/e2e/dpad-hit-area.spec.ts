import { devices, expect, test, type CDPSession, type Page } from '@playwright/test';
import { leaveFromPause, mockApi, openTitle, runStatus, startVersus, untilPhase, versusState } from './support/versus';

declare global {
  interface Window {
    __keyLog: Array<{ type: string; code: string }>;
  }
}

const APP_URL = 'http://localhost:4173/';
const evidenceDir = process.env.E2E_EVIDENCE_DIR;
const MOVEMENT_CODES = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];

interface TouchPoint {
  x: number;
  y: number;
  id: number;
}

async function installKeyLog(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.__keyLog = [];
    window.addEventListener('keydown', (event) => {
      window.__keyLog.push({ type: event.type, code: event.code });
    });
    window.addEventListener('keyup', (event) => {
      window.__keyLog.push({ type: event.type, code: event.code });
    });
  });
}

async function keyLog(page: Page): Promise<Array<{ type: string; code: string }>> {
  return page.evaluate(() => window.__keyLog);
}

async function clearKeyLog(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.__keyLog = [];
  });
}

/** The movement keys that went down and have not come up again. */
async function heldCodes(page: Page): Promise<string[]> {
  const held = new Set<string>();
  for (const { type, code } of await keyLog(page)) {
    if (type === 'keydown') held.add(code);
    else held.delete(code);
  }
  return [...held].filter((code) => MOVEMENT_CODES.includes(code)).sort();
}

/** The d-pad buttons lit as pressed. */
async function litButtons(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('#touch-dpad button')]
      .filter((button) => button.style.background.replace(/\s/g, '').includes('rgba(0,255,65,'))
      .map((button) => button.dataset.code!)
      .sort(),
  );
}

async function dispatchTouch(
  cdp: CDPSession,
  type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel',
  touchPoints: TouchPoint[],
): Promise<void> {
  await cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
}

async function tap(cdp: CDPSession, point: TouchPoint): Promise<void> {
  await dispatchTouch(cdp, 'touchStart', [point]);
  await dispatchTouch(cdp, 'touchEnd', []);
}

async function centre(page: Page, selector: string): Promise<{ x: number; y: number }> {
  const box = await page.locator(selector).boundingBox();
  expect(box).not.toBeNull();
  return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };
}

async function expectLayout(page: Page, layout: 'bottom' | 'side'): Promise<void> {
  await expect(page.locator('body')).toHaveAttribute('data-touch-layout', layout);
}

test.describe('Pixel 5 portrait d-pad hit area', () => {
  const { defaultBrowserType: _defaultBrowserType, ...pixel5 } = devices['Pixel 5'];
  test.use({ ...pixel5 });

  test.beforeEach(async ({ page }) => {
    await installKeyLog(page);
    await page.goto(APP_URL);
  });

  test('accepts a tap above the visible up circle', async ({ page }) => {
    const cdp = await page.context().newCDPSession(page);
    const box = await page.locator('#touch-dpad button[data-code="ArrowUp"]').boundingBox();
    expect(box).not.toBeNull();
    await tap(cdp, { x: box!.x + box!.width / 2, y: box!.y - 8, id: 1 });
    expect(await keyLog(page)).toEqual([
      { type: 'keydown', code: 'ArrowUp' },
      { type: 'keyup', code: 'ArrowUp' },
    ]);
  });

  test('resolves empty space between up and left by angle', async ({ page }) => {
    const cdp = await page.context().newCDPSession(page);
    const dpad = await centre(page, '#touch-dpad');

    await tap(cdp, { x: dpad.x - 30, y: dpad.y - 50, id: 1 });
    expect(await keyLog(page)).toEqual([
      { type: 'keydown', code: 'ArrowUp' },
      { type: 'keyup', code: 'ArrowUp' },
    ]);

    await clearKeyLog(page);
    await tap(cdp, { x: dpad.x - 50, y: dpad.y - 30, id: 2 });
    expect(await keyLog(page)).toEqual([
      { type: 'keydown', code: 'ArrowLeft' },
      { type: 'keyup', code: 'ArrowLeft' },
    ]);
  });

  test('does not dispatch movement from the centre dead zone', async ({ page }) => {
    const cdp = await page.context().newCDPSession(page);
    const dpad = await centre(page, '#touch-dpad');
    await tap(cdp, { ...dpad, id: 1 });
    expect((await keyLog(page)).filter(({ code }) => MOVEMENT_CODES.includes(code))).toEqual([]);
  });

  test('switches direction in keyup then keydown order while sliding', async ({ page }) => {
    const cdp = await page.context().newCDPSession(page);
    const up = await centre(page, '#touch-dpad button[data-code="ArrowUp"]');
    const right = await centre(page, '#touch-dpad button[data-code="ArrowRight"]');
    await dispatchTouch(cdp, 'touchStart', [{ ...up, id: 1 }]);
    await dispatchTouch(cdp, 'touchMove', [{ ...right, id: 1 }]);
    await dispatchTouch(cdp, 'touchEnd', []);
    expect(await keyLog(page)).toEqual([
      { type: 'keydown', code: 'ArrowUp' },
      { type: 'keyup', code: 'ArrowUp' },
      { type: 'keydown', code: 'ArrowRight' },
      { type: 'keyup', code: 'ArrowRight' },
    ]);
  });

  test('takes a second d-pad pointer at once, and goes back to the first when it is released', async ({ page }) => {
    const cdp = await page.context().newCDPSession(page);
    const right = { ...(await centre(page, '#touch-dpad button[data-code="ArrowRight"]')), id: 1 };
    const down = { ...(await centre(page, '#touch-dpad button[data-code="ArrowDown"]')), id: 2 };

    await dispatchTouch(cdp, 'touchStart', [right]);
    expect(await litButtons(page)).toEqual(['ArrowRight']);
    await dispatchTouch(cdp, 'touchStart', [right, down]);
    expect(await keyLog(page)).toEqual([
      { type: 'keydown', code: 'ArrowRight' },
      { type: 'keydown', code: 'ArrowDown' },
    ]);
    expect(await litButtons(page)).toEqual(['ArrowDown', 'ArrowRight']);
    await clearKeyLog(page);
    await dispatchTouch(cdp, 'touchEnd', [down]);
    expect(await keyLog(page)).toEqual([{ type: 'keyup', code: 'ArrowDown' }]);
    expect(await litButtons(page)).toEqual(['ArrowRight']);
    await dispatchTouch(cdp, 'touchEnd', [right]);
    expect(await keyLog(page)).toEqual([
      { type: 'keyup', code: 'ArrowDown' },
      { type: 'keyup', code: 'ArrowRight' },
    ]);
    expect(await litButtons(page)).toEqual([]);
  });

  test('two pointers on one direction hold it until both are released', async ({ page }) => {
    const cdp = await page.context().newCDPSession(page);
    const up = await centre(page, '#touch-dpad button[data-code="ArrowUp"]');
    const first = { x: up.x - 8, y: up.y, id: 1 };
    const second = { x: up.x + 8, y: up.y, id: 2 };
    await dispatchTouch(cdp, 'touchStart', [first]);
    await dispatchTouch(cdp, 'touchStart', [first, second]);
    await dispatchTouch(cdp, 'touchEnd', [first]);
    expect(await keyLog(page)).toEqual([{ type: 'keydown', code: 'ArrowUp' }]);
    expect(await litButtons(page)).toEqual(['ArrowUp']);
    await dispatchTouch(cdp, 'touchEnd', [second]);
    expect(await keyLog(page)).toEqual([
      { type: 'keydown', code: 'ArrowUp' },
      { type: 'keyup', code: 'ArrowUp' },
    ]);
    expect(await litButtons(page)).toEqual([]);
  });

  test('keeps the direction while sliding through the centre', async ({ page }) => {
    const cdp = await page.context().newCDPSession(page);
    const left = await centre(page, '#touch-dpad button[data-code="ArrowLeft"]');
    const right = await centre(page, '#touch-dpad button[data-code="ArrowRight"]');
    await dispatchTouch(cdp, 'touchStart', [{ ...left, id: 1 }]);
    await dispatchTouch(cdp, 'touchMove', [{ ...(await centre(page, '#touch-dpad')), id: 1 }]);
    expect(await keyLog(page)).toEqual([{ type: 'keydown', code: 'ArrowLeft' }]);
    expect(await litButtons(page)).toEqual(['ArrowLeft']);
    await dispatchTouch(cdp, 'touchMove', [{ ...right, id: 1 }]);
    await dispatchTouch(cdp, 'touchEnd', []);
    expect(await keyLog(page)).toEqual([
      { type: 'keydown', code: 'ArrowLeft' },
      { type: 'keyup', code: 'ArrowLeft' },
      { type: 'keydown', code: 'ArrowRight' },
      { type: 'keyup', code: 'ArrowRight' },
    ]);
  });

  for (const ending of ['cancelled', 'released off the d-pad', 'released after the d-pad is hidden', 'released after the screen is turned'] as const) {
    test(`leaves nothing held by two pointers ${ending}`, async ({ page }) => {
      const cdp = await page.context().newCDPSession(page);
      const right = { ...(await centre(page, '#touch-dpad button[data-code="ArrowRight"]')), id: 1 };
      const down = { ...(await centre(page, '#touch-dpad button[data-code="ArrowDown"]')), id: 2 };
      await dispatchTouch(cdp, 'touchStart', [right]);
      await dispatchTouch(cdp, 'touchStart', [right, down]);
      expect(await heldCodes(page)).toEqual(['ArrowDown', 'ArrowRight']);
      if (ending === 'released off the d-pad') {
        await dispatchTouch(cdp, 'touchMove', [{ ...right, y: 60 }, { ...down, y: 100 }]);
      } else if (ending === 'released after the d-pad is hidden') {
        await page.evaluate(() => {
          document.getElementById('touch-controls')!.style.display = 'none';
        });
      } else if (ending === 'released after the screen is turned') {
        await page.setViewportSize({ width: 851, height: 393 });
        await expectLayout(page, 'side');
      }
      await dispatchTouch(cdp, ending === 'cancelled' ? 'touchCancel' : 'touchEnd', []);
      expect(await heldCodes(page)).toEqual([]);
      expect(await litButtons(page)).toEqual([]);
    });
  }

  test('supports d-pad and FAST with separate simultaneous pointers', async ({ page }) => {
    const cdp = await page.context().newCDPSession(page);
    const up = await centre(page, '#touch-dpad button[data-code="ArrowUp"]');
    const fast = await centre(page, '#touch-actions button[data-code="Space"]');
    const first = { ...up, id: 1 };
    const second = { ...fast, id: 2 };
    await dispatchTouch(cdp, 'touchStart', [first]);
    await dispatchTouch(cdp, 'touchStart', [first, second]);
    const downs = (await keyLog(page)).filter(({ type }) => type === 'keydown');
    expect(downs).toContainEqual({ type: 'keydown', code: 'ArrowUp' });
    expect(downs).toContainEqual({ type: 'keydown', code: 'Space' });
    await dispatchTouch(cdp, 'touchEnd', [first]);
    await dispatchTouch(cdp, 'touchEnd', []);
  });

  test('keeps the expanded hit area below the canvas in bottom mode', async ({ page }) => {
    await expectLayout(page, 'bottom');
    const geometry = await page.evaluate(() => {
      const dpad = document.querySelector('#touch-dpad')!.getBoundingClientRect();
      const canvas = document.querySelector('#game-canvas')!.getBoundingClientRect();
      const margin = Number.parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue('--touch-dpad-hit-margin'),
      );
      return { hitTop: dpad.top - margin, canvasBottom: canvas.bottom };
    });
    expect(geometry.hitTop).toBeGreaterThanOrEqual(geometry.canvasBottom);
    if (evidenceDir) await page.screenshot({ path: `${evidenceDir}/dpad-pixel-5-portrait.png` });
  });
});

// The marker itself, on the faked page clock: down held, right pressed as
// well, then either of them released.
test.describe('turning with a second finger', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  type Point = { x: number; y: number };

  async function turn(page: Page, position: () => Promise<Point>, also: string[] = []): Promise<void> {
    const cdp = await page.context().newCDPSession(page);
    const finger = async (code: string, id: number): Promise<TouchPoint> => ({
      ...(await centre(page, `#touch-controls button[data-code="${code}"]`)),
      id,
    });
    const others: TouchPoint[] = [];
    for (const code of also) {
      others.push(await finger(code, 3 + others.length));
      await dispatchTouch(cdp, 'touchStart', others);
    }
    const down = await finger('ArrowDown', 1);
    const right = await finger('ArrowRight', 2);
    const go = async (): Promise<Point> => {
      const from = await position();
      // Short, to be done before an enemy comes near the line.
      await page.clock.runFor(150);
      const to = await position();
      return { x: Math.sign(to.x - from.x), y: Math.sign(to.y - from.y) };
    };
    await dispatchTouch(cdp, 'touchStart', [...others, down]);
    expect(await go()).toEqual({ x: 0, y: 1 });
    await dispatchTouch(cdp, 'touchStart', [...others, down, right]);
    expect(await go(), 'right pressed as well').toEqual({ x: 1, y: 0 });
    await dispatchTouch(cdp, 'touchEnd', [right]);
    expect(await go(), 'right released').toEqual({ x: 0, y: 1 });
    await dispatchTouch(cdp, 'touchStart', [...others, down, right]);
    await dispatchTouch(cdp, 'touchEnd', [down]);
    expect(await go(), 'down released first').toEqual({ x: 1, y: 0 });
    await dispatchTouch(cdp, 'touchEnd', []);
  }

  test('single play: the marker turns at once, drawing a line with FAST held', async ({ page }) => {
    await mockApi(page);
    await openTitle(page, '?seed=1');
    await page.locator('#game-canvas').tap();
    await page.clock.runFor(1_000);
    const position = (): Promise<Point> =>
      page.evaluate(() => {
        const game = (window as unknown as {
          __game__: { session: { getGame: () => { getMarker: () => { getPosition: () => { x: number; y: number } } } } };
        }).__game__.session.getGame();
        const { x, y } = game.getMarker().getPosition();
        return { x, y };
      });
    await turn(page, position, ['Space']);
  });

  test('versus: the marker turns at once', async ({ page }) => {
    await mockApi(page);
    await openTitle(page);
    await startVersus(page, { seed: 6, level: 'easy' });
    await page.clock.runFor(500);
    await turn(page, async () => {
      const { x, y } = (await versusState(page))!.players[1];
      return { x, y };
    });
  });
});

test.describe('fingers held since before a versus match began or was left', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('after a retry they start nothing, not even when a later finger is lifted, until pressed afresh', async ({ page }) => {
    await mockApi(page);
    await openTitle(page);
    await startVersus(page, { level: 'normal', seed: 33, autopilot: true, ticks: 120 });
    await untilPhase(page, 'end', 5_000, 16);
    const cdp = await page.context().newCDPSession(page);
    const button = (code: string) => centre(page, `#touch-dpad button[data-code="${code}"]`);
    const right = { ...(await button('ArrowRight')), id: 1 };
    const down = { ...(await button('ArrowDown')), id: 2 };
    await dispatchTouch(cdp, 'touchStart', [right]);
    await dispatchTouch(cdp, 'touchStart', [right, down]);
    await untilPhase(page, 'result', 3_000, 16);
    await page.clock.runFor(600);

    // A tap on the field retries.
    const canvas = (await page.locator('#game-canvas').boundingBox())!;
    const field = { x: canvas.x + 20, y: canvas.y + 20, id: 3 };
    await dispatchTouch(cdp, 'touchStart', [right, down, field]);
    await dispatchTouch(cdp, 'touchEnd', [field]);
    await page.clock.runFor(50);
    expect(await versusState(page)).toMatchObject({ phase: 'ready', tick: 0 });
    expect(await litButtons(page)).toEqual([]);

    // A short press of right, over before a direction counts.
    const again = { ...right, x: right.x + 8, id: 4 };
    await dispatchTouch(cdp, 'touchStart', [right, down, again]);
    expect(await litButtons(page)).toEqual(['ArrowRight']);
    await page.clock.runFor(50);
    await dispatchTouch(cdp, 'touchEnd', [again]);
    await page.clock.runFor(1_000);
    expect(await versusState(page)).toMatchObject({ phase: 'ready', tick: 0 });
    expect(await litButtons(page)).toEqual([]);

    // Nor does one of the held fingers sliding to another direction.
    const slid = { ...(await button('ArrowUp')), id: 1 };
    await dispatchTouch(cdp, 'touchMove', [slid, down]);
    await page.clock.runFor(200);
    expect(await versusState(page)).toMatchObject({ phase: 'ready', tick: 0 });

    await dispatchTouch(cdp, 'touchEnd', []);
    await dispatchTouch(cdp, 'touchStart', [right]);
    await page.clock.runFor(100);
    expect(await versusState(page)).toMatchObject({ phase: 'play' });
    await dispatchTouch(cdp, 'touchEnd', []);
  });

  test('FAST held through a match is not lit on the Title screen, and pressed afresh starts a run', async ({ page }) => {
    await mockApi(page);
    await openTitle(page);
    const cdp = await page.context().newCDPSession(page);
    const button = page.locator('#touch-draw-buttons button[data-code="Space"]');
    const fast = { ...(await centre(page, '#touch-draw-buttons button[data-code="Space"]')), id: 1 };
    const lit = () => button.evaluate((el) => el.style.background.replace(/\s/g, '').includes('rgba(0,255,65,'));
    await dispatchTouch(cdp, 'touchStart', [fast]);
    expect(await lit()).toBe(true);
    await startVersus(page, { level: 'normal', seed: 6, autopilot: true });
    await page.clock.runFor(500);
    await page.keyboard.press('KeyP');
    await page.clock.runFor(100);
    await leaveFromPause(page, (selector) => page.locator(selector).press('Enter'));
    await page.clock.runFor(500);
    expect(await versusState(page)).toBeNull();
    expect(await runStatus(page)).toBe('title');
    expect(await lit()).toBe(false);

    await dispatchTouch(cdp, 'touchStart', [fast, { ...fast, x: fast.x + 8, id: 2 }]);
    await page.clock.runFor(200);
    expect(await runStatus(page)).toBe('playing');
    await dispatchTouch(cdp, 'touchEnd', []);
  });
});

test.describe('Pixel 5 landscape d-pad hit area', () => {
  const { defaultBrowserType: _defaultBrowserType, ...pixel5Landscape } =
    devices['Pixel 5 landscape'];
  test.use({ ...pixel5Landscape });

  test('stays clear of the canvas in side mode', async ({ page }) => {
    await page.goto(APP_URL);
    await expectLayout(page, 'side');
    const geometry = await page.evaluate(() => {
      const dpad = document.querySelector('#touch-dpad')!.getBoundingClientRect();
      const canvas = document.querySelector('#game-canvas')!.getBoundingClientRect();
      const margin = Number.parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue('--touch-dpad-hit-margin'),
      );
      return { hitRight: dpad.right + margin, canvasLeft: canvas.left };
    });
    expect(geometry.hitRight).toBeLessThanOrEqual(geometry.canvasLeft);
    if (evidenceDir) await page.screenshot({ path: `${evidenceDir}/dpad-pixel-5-landscape.png` });
  });
});

test.describe('side layout minimum width', () => {
  test.use({ viewport: { width: 704, height: 300 }, hasTouch: true, isMobile: true });

  test('uses side at 704px without extending the d-pad over the canvas', async ({ page }) => {
    await installKeyLog(page);
    await page.goto(APP_URL);
    await expectLayout(page, 'side');
    const geometry = await page.evaluate(() => {
      const dpad = document.querySelector('#touch-dpad')!.getBoundingClientRect();
      const canvas = document.querySelector('#game-canvas')!.getBoundingClientRect();
      const margin = Number.parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue('--touch-dpad-hit-margin'),
      );
      return { hitRight: dpad.right + margin, canvasLeft: canvas.left };
    });
    expect(geometry.hitRight).toBeLessThanOrEqual(geometry.canvasLeft);

    const cdp = await page.context().newCDPSession(page);
    await tap(cdp, { x: geometry.canvasLeft + 2, y: 150, id: 1 });
    expect((await keyLog(page)).filter(({ code }) => MOVEMENT_CODES.includes(code))).toEqual([]);
    if (evidenceDir) await page.screenshot({ path: `${evidenceDir}/dpad-704x300.png` });

    // Below 704px the layout with the larger field wins: side for a short
    // landscape, bottom when there is enough height below the field.
    await page.setViewportSize({ width: 703, height: 300 });
    await expectLayout(page, 'side');
    await page.setViewportSize({ width: 640, height: 480 });
    await expectLayout(page, 'bottom');
  });
});
