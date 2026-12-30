// VS CPU on a phone, in both languages, and its music (src/versus/): the
// touch controls' places during a match and after it, the wording, and when
// the music plays. On the faked page clock.
import { test, expect, type Browser, type Page } from '@playwright/test';
import { TOUCH_BOTTOM_CONTROLS_PADDING_Y, TOUCH_DPAD_HIT_MARGIN } from '../../src/config';
import { installFakeAudio } from './support/fakeAudio';
import { hitAt, inside, overlaps, type Box } from './support/titleMenu';
import { leaveFromPause, mockApi, openTitle, startVersus, untilPhase, versusState } from './support/versus';

const boxOf = (page: Page, selector: string): Promise<Box | null> =>
  page.evaluate((s) => {
    const r = document.querySelector(s)?.getBoundingClientRect();
    return r && r.width > 0 && r.height > 0 ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height } : null;
  }, selector);

const PAUSE = '#pause-button';
/** The most that is kept free below the d-pad of a match on an upright phone (index.html). */
const PAD_MOST_BELOW_PX = 56;

async function phone(browser: Browser, width: number, height: number, lang = 'en'): Promise<Page> {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, locale: lang === 'ja' ? 'ja-JP' : 'en-US' });
  const page = await context.newPage();
  await mockApi(page);
  await openTitle(page, `?lang=${lang}`);
  return page;
}

for (const { name, width, height } of [
  { name: 'upright', width: 390, height: 844 },
  { name: 'sideways', width: 844, height: 390 },
]) {
  test(`a phone held ${name}: no FAST or SLOW in a match, the d-pad and PAUSE in place, all of it back afterwards`, async ({ browser }) => {
    const page = await phone(browser, width, height);
    const padOnTitle = (await boxOf(page, '#touch-dpad'))!;
    const drawOnTitle = await boxOf(page, '#touch-draw-buttons');
    const fieldOnTitle = await boxOf(page, '#game-canvas');
    expect(drawOnTitle).not.toBeNull();
    // Where PAUSE is in single play.
    await page.locator('#game-canvas').tap({ position: { x: 20, y: 40 } });
    await page.clock.runFor(300);
    const pauseInRun = await boxOf(page, PAUSE);
    expect(pauseInRun).not.toBeNull();
    await page.reload();
    await page.clock.runFor(200);

    await page.locator('#versus-button').tap();
    const panel = (await boxOf(page, '#versus-select-panel'))!;
    expect(inside(panel, { left: 0, top: 0, right: width, bottom: height, width, height })).toBe(true);
    for (const id of ['versus-level-easy', 'versus-level-hard', 'versus-close', 'versus-start']) {
      const button = (await boxOf(page, `#${id}`))!;
      expect(inside(button, panel), id).toBe(true);
      expect(button.height, id).toBeGreaterThanOrEqual(44);
    }
    await page.locator('#versus-start').tap();
    await page.clock.runFor(500);
    expect(await versusState(page)).toMatchObject({ phase: 'ready' });
    await expect(page.locator('#hint-bar')).toHaveText('PRESS A DIRECTION TO START');
    expect(await boxOf(page, '#touch-draw-buttons')).toBeNull();
    const pad = (await boxOf(page, '#touch-dpad'))!;
    if (width < height) {
      expect(Math.abs(pad.left + pad.width / 2 - width / 2)).toBeLessThanOrEqual(1);
      expect(height - padOnTitle.bottom).toBeCloseTo(TOUCH_BOTTOM_CONTROLS_PADDING_Y, 0);
      expect(height - pad.bottom).toBeCloseTo(PAD_MOST_BELOW_PX, 0);
    } else {
      expect(pad).toEqual(padOnTitle);
    }
    // One line of HUD: the field is no smaller for it.
    expect((await boxOf(page, '#game-canvas'))!.width).toBeGreaterThanOrEqual(fieldOnTitle!.width);

    // A direction button starts it.
    await page.touchscreen.tap(pad.left + pad.width - 32, pad.top + pad.height / 2);
    await page.clock.runFor(50);
    await startVersus(page, { seed: 33, level: 'normal', autopilot: true, ticks: 240 });
    await page.clock.runFor(200);
    const pause = (await boxOf(page, PAUSE))!;
    expect(pause).toEqual(pauseInRun);
    expect(overlaps(pause, pad)).toBe(false);
    await untilPhase(page, 'result', 20_000, 200);
    await page.clock.runFor(50);
    const result = (await boxOf(page, '#versus-result'))!;
    expect(inside(result, { left: 0, top: 0, right: width, bottom: height, width, height })).toBe(true);
    for (const id of ['versus-retry', 'versus-change-level', 'versus-title']) {
      const button = (await boxOf(page, `#${id}`))!;
      expect(inside(button, result), id).toBe(true);
      expect(button.height, id).toBeGreaterThanOrEqual(44);
    }
    await page.locator('#versus-title').tap();
    await page.clock.runFor(200);
    expect(await boxOf(page, '#touch-dpad')).toEqual(padOnTitle);
    expect(await boxOf(page, '#touch-draw-buttons')).toEqual(drawOnTitle);
    expect(await boxOf(page, '#game-canvas')).toEqual(fieldOnTitle);
    await page.context().close();
  });
}

// Upright, the d-pad moves up from the bottom of the screen in a match, by
// what the screen has to spare, and the field is no smaller for it.
for (const { width, height, below } of [
  { width: 360, height: 613, below: PAD_MOST_BELOW_PX },
  { width: 390, height: 844, below: PAD_MOST_BELOW_PX },
  // A little to spare: 553 - 0.75 * 375 - 260.
  { width: 375, height: 553, below: 11.75 },
  // None: where it is on the Title screen.
  { width: 320, height: 454, below: TOUCH_BOTTOM_CONTROLS_PADDING_Y },
]) {
  test(`upright (${width}x${height}): ${below}px free below the d-pad in a match, the field as wide as without, nothing over the d-pad`, async ({ browser }) => {
    const page = await phone(browser, width, height);
    const padOnTitle = (await boxOf(page, '#touch-dpad'))!;
    expect(height - padOnTitle.bottom).toBeCloseTo(TOUCH_BOTTOM_CONTROLS_PADDING_Y, 1);
    await startVersus(page, { seed: 6, level: 'easy' });
    await page.clock.runFor(500);
    // Into the match, for the PAUSE button and the hint line of it.
    await page.keyboard.down('ArrowUp');
    await page.clock.runFor(800);
    await page.keyboard.up('ArrowUp');
    await page.clock.runFor(50);
    expect(await versusState(page)).toMatchObject({ phase: 'play' });
    await expect(page.locator('#hint-bar')).toHaveText('MOVE IN FROM THE BORDER TO DRAW A LINE');
    const pad = (await boxOf(page, '#touch-dpad'))!;
    const field = (await boxOf(page, '#game-canvas'))!;
    const pause = (await boxOf(page, PAUSE))!;
    expect(height - pad.bottom).toBeCloseTo(below, 1);
    const moved = below > TOUCH_BOTTOM_CONTROLS_PADDING_Y;
    // Where it moved up, not even its hit margin reaches the field.
    expect(pad.top - field.bottom).toBeGreaterThanOrEqual(moved ? TOUCH_DPAD_HIT_MARGIN : 0);
    expect(overlaps(pause, pad)).toBe(false);
    expect(height - pause.bottom, 'PAUSE in its corner').toBeCloseTo(8, 1);
    const margin = TOUCH_DPAD_HIT_MARGIN;
    const hint = (await boxOf(page, '#hint-bar'))!;
    expect(overlaps(hint, { ...pad, left: pad.left - margin, top: pad.top - margin, right: pad.right + margin, bottom: pad.bottom + margin }), 'the hint line off the d-pad').toBe(false);

    // The same field with the d-pad held where it is on the Title screen.
    await page.evaluate((px) => {
      document.getElementById('touch-controls')!.style.paddingBottom = `${px}px`;
      window.dispatchEvent(new Event('resize'));
    }, TOUCH_BOTTOM_CONTROLS_PADDING_Y);
    expect((await boxOf(page, '#touch-dpad'))!.bottom).toBeCloseTo(padOnTitle.bottom, 1);
    const fieldWithout = (await boxOf(page, '#game-canvas'))!;
    expect([field.width, field.height]).toEqual([fieldWithout.width, fieldWithout.height]);
    if (moved) expect(field.width).toBe(width);
    await page.context().close();
  });
}

test('sideways with the controls under the field (500x450): the d-pad stays at the left', async ({ browser }) => {
  const page = await phone(browser, 500, 450);
  const padOnTitle = await boxOf(page, '#touch-dpad');
  expect(padOnTitle).not.toBeNull();
  await startVersus(page, { seed: 6, level: 'normal', autopilot: true });
  await page.clock.runFor(200);
  expect(await boxOf(page, '#touch-draw-buttons')).toBeNull();
  expect(await boxOf(page, '#touch-dpad')).toEqual(padOnTitle);
  expect(overlaps((await boxOf(page, PAUSE))!, padOnTitle!)).toBe(false);
  await page.context().close();
});

const HINT_WORDS = {
  en: {
    goal: 'CLAIM HALF THE FIELD FIRST TO WIN',
    go: 'PRESS A DIRECTION TO START',
    draw: 'MOVE IN FROM THE BORDER TO DRAW A LINE',
    join: 'REACH THE BORDER OR YOUR TERRITORY TO CLAIM',
  },
  ja: { goal: '先に盤面の半分を取ったら勝ち', go: '方向ボタンを押すとスタート', draw: '枠から内側へ動くと、線を引ける', join: '枠か自分の陣地までつなぐと、囲んだところが取れる' },
};

/** Every box of a selector. */
const boxesOf = (page: Page, selector: string): Promise<Box[]> =>
  page.evaluate(
    (s) =>
      [...document.querySelectorAll(s)]
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0)
        .map(({ left, top, right, bottom, width, height }) => ({ left, top, right, bottom, width, height })),
    selector
  );

for (const { width, height } of [
  { width: 540, height: 320 },
  { width: 568, height: 320 },
  { width: 640, height: 360 },
  { width: 667, height: 375 },
  { width: 500, height: 450 },
]) {
  test(`a small field (${width}x${height}): the whole HUD line in a match`, async ({ browser }) => {
    const page = await phone(browser, width, height);
    const hudOnTitle = await boxOf(page, '#hud-row');
    await startVersus(page, { seed: 6, level: 'normal', autopilot: true });
    await page.clock.runFor(200);
    const shown = (await boxOf(page, '#hud-line1'))!;
    const parts = await boxesOf(page, '#versus-hud b');
    expect(parts).toHaveLength(3);
    const field = (await boxOf(page, '#game-canvas'))!;
    const others = [...(await boxesOf(page, '#touch-dpad button')), (await boxOf(page, '#mute-button'))!, (await boxOf(page, PAUSE))!, field];
    expect(others).toHaveLength(7);
    others.push((await boxOf(page, '#title-button'))!);
    for (const part of parts) {
      expect(inside(part, { ...shown, top: part.top, bottom: part.bottom }), 'not cut off').toBe(true);
      expect(inside(part, { left: 0, top: 0, right: width, bottom: height, width, height }), 'on screen').toBe(true);
      for (const other of others) expect(overlaps(part, other)).toBe(false);
    }
    // As it was again on the Title screen.
    await page.keyboard.press('KeyP');
    await page.clock.runFor(50);
    await leaveFromPause(page, (selector) => page.locator(selector).tap());
    await page.clock.runFor(100);
    expect(await boxOf(page, '#hud-row')).toEqual(hudOnTitle);
    await page.context().close();
  });

  for (const lang of ['en', 'ja']) {
    test(`a small field (${width}x${height}, ${lang}): RESUME whole on the pause screen, TITLE outside it, both pressable`, async ({ browser }) => {
      const page = await phone(browser, width, height, lang);
      await startVersus(page, { seed: 6, level: 'normal', autopilot: true });
      await page.clock.runFor(200);
      const pause = async (): Promise<void> => {
        await page.locator(PAUSE).tap();
        await page.clock.runFor(50);
        await expect(page.locator('#pause-overlay')).toBeVisible();
      };
      await pause();
      const panel = (await boxOf(page, '#pause-overlay'))!;
      expect(inside((await boxOf(page, '#game-canvas'))!, panel), 'the field hidden').toBe(true);
      expect(inside(panel, { left: 0, top: 0, right: width, bottom: height, width, height }), 'on screen').toBe(true);
      for (const other of [...(await boxesOf(page, '#touch-dpad button')), ...(await boxesOf(page, '#versus-hud b'))]) expect(overlaps(panel, other)).toBe(false);
      for (const id of ['pause-title', 'pause-hint', 'pause-resume']) {
        expect(inside((await boxOf(page, `#${id}`))!, panel), id).toBe(true);
      }
      await expect(page.locator('#pause-title-button')).toBeHidden();
      expect(overlaps((await boxOf(page, '#title-button'))!, panel)).toBe(false);
      for (const id of ['pause-resume', 'title-button']) {
        const button = (await boxOf(page, `#${id}`))!;
        // TITLE outside the panel is as tall as the sound button beside it.
        if (id === 'pause-resume') expect(Math.min(button.width, button.height), id).toBeGreaterThanOrEqual(44);
        expect(await page.locator(`#${id}`).evaluate((el) => el.scrollWidth <= el.clientWidth), `${id}: its label whole`).toBe(true);
        for (const [x, y] of [
          [button.left + 3, button.top + 3],
          [button.right - 3, button.bottom - 3],
        ]) {
          expect(await hitAt(page, x, y), id).toBe(id);
        }
      }
      await page.locator('#pause-resume').tap();
      await page.clock.runFor(100);
      await expect(page.locator('#pause-overlay')).toBeHidden();
      await pause();
      await leaveFromPause(page, (selector) => page.locator(selector).tap());
      await page.clock.runFor(100);
      expect(await versusState(page)).toBeNull();
      await page.context().close();
    });
  }
}

// The hint line: over the field at its bottom, or at its top with the marker
// on row 51 or lower — but beside the field, below or above it the same way,
// where over it the line would cover the marker on a row it is shown for.
// `goalBeside`: the field is too small to read the sentence on the goal on it.
// `atTop`: where the line of a small field goes with the marker on row 51 or
// lower: above the field, or — with the HUD line right over the field, at the
// top of the screen — next to the field's upper part, at its right.
for (const { width, height, beside, goalBeside, atTop } of [
  { width: 540, height: 320, beside: true, goalBeside: true, atTop: 'above' },
  { width: 568, height: 320, beside: true, goalBeside: true, atTop: 'above' },
  { width: 640, height: 360, beside: true, goalBeside: false, atTop: 'above' },
  { width: 540, height: 360, beside: true, goalBeside: true, atTop: 'right' },
  // The smallest such field, 61x46: the line has to be lower than that.
  { width: 480, height: 300, beside: true, goalBeside: true, atTop: 'right' },
  // The least room at the field's right, and the sentence on the goal on the board.
  { width: 480, height: 400, beside: true, goalBeside: false, atTop: 'right' },
  { width: 667, height: 375, beside: false, goalBeside: false, atTop: 'above' },
  { width: 844, height: 390, beside: false, goalBeside: false, atTop: 'above' },
  { width: 390, height: 844, beside: false, goalBeside: false, atTop: 'above' },
] as const) {
  for (const lang of ['en', 'ja'] as const) {
    test(`the hint line (${width}x${height}, ${lang}): ${beside ? 'beside the small field, off the controls and the HUD' : 'over the field'}, clear of the marker, at the top from row 51 on`, async ({ browser }) => {
      const page = await phone(browser, width, height, lang);
      const screen = { left: 0, top: 0, right: width, bottom: height, width, height };
      const hold = async (key: string, ms: number): Promise<void> => {
        await page.keyboard.down(key);
        await page.clock.runFor(ms);
        await page.keyboard.up(key);
        await page.clock.runFor(50);
      };
      const row = async (): Promise<number> => (await versusState(page))!.players[1].y;
      /** Walks along the border to row `target`, a tick or two at a time. */
      const walkTo = async (key: string, target: number): Promise<void> => {
        await page.keyboard.down(key);
        for (let i = 0; i < 200 && (await row()) !== target; i++) await page.clock.runFor(16);
        await page.keyboard.up(key);
        await page.clock.runFor(50);
        expect(await row()).toBe(target);
      };
      const check = async (text: string, side: 'top' | 'bottom'): Promise<void> => {
        const where = `${text} (row ${await row()})`;
        await expect(page.locator('#hint-bar')).toHaveText(text);
        const hint = (await boxOf(page, '#hint-bar'))!;
        const field = (await boxOf(page, '#game-canvas'))!;
        expect(inside(hint, screen), `${where}: on screen`).toBe(true);
        expect(await page.locator('#hint-bar').evaluate((el) => el.scrollWidth <= el.clientWidth), `${where}: whole`).toBe(true);
        // The marker's rows on screen: a diamond with its outline, larger on a
        // field shown small (src/versus/view/renderer.ts).
        const reach = ((field.width < 600 ? 15 * 1.4 : 15) + 3) * (field.width / 1152);
        const marker = (await versusState(page))!.players[1];
        const middle = field.top + ((marker.y + 0.5) / 72) * field.height;
        const center = field.left + ((marker.x + 0.5) / 96) * field.width;
        const clear = hint.bottom <= middle - reach || middle + reach <= hint.top || hint.right <= center - reach || center + reach <= hint.left;
        expect(clear, `${where}: clear of the marker`).toBe(true);
        expect(await page.locator('#hint-bar').getAttribute('data-position'), `${where}: its side`).toBe(side);
        // No word of a sentence with spaces is cut in two.
        const cut = await page.locator('#hint-bar').evaluate((el) => {
          const node = el.firstChild;
          if (!(node instanceof Text)) return [];
          const words: string[] = [];
          for (const found of node.data.matchAll(/[^ ]+/g)) {
            const range = document.createRange();
            range.setStart(node, found.index);
            range.setEnd(node, found.index + found[0].length);
            if (range.getClientRects().length > 1) words.push(found[0]);
          }
          return words;
        });
        if (lang === 'en') expect(cut, `${where}: no word cut in two`).toEqual([]);
        const placed = await page.locator('#hint-bar').evaluate((el) => [el.style.left, el.style.transform, el.style.maxWidth, el.style.wordBreak, el.dataset.beside ?? null]);
        if (!beside) {
          expect(inside(hint, field), `${where}: over the field`).toBe(true);
          expect(hint.top + hint.bottom > field.top + field.bottom, `${where}: in its lower part`).toBe(side === 'bottom');
          expect(placed, `${where}: as the game's own line places it`).toEqual(['50%', 'translateX(-50%)', '92%', '', null]);
          return;
        }
        const at = side === 'bottom' ? 'below' : atTop;
        if (at === 'below') expect(hint.top, `${where}: below the field`).toBeGreaterThanOrEqual(field.bottom);
        else if (at === 'above') expect(hint.bottom, `${where}: above the field`).toBeLessThanOrEqual(field.top);
        else {
          // Next to the field, from its top on, with its middle in the field's upper half.
          expect(hint.left, `${where}: at the right of the field`).toBeGreaterThanOrEqual(field.right);
          expect(Math.abs(hint.top - field.top), `${where}: its top at the field's`).toBeLessThanOrEqual(0.5);
          expect(hint.top + hint.bottom, `${where}: in the field's upper half`).toBeLessThan(field.top + field.bottom);
        }
        expect(placed[4], `${where}: beside the field`).toBe(at);
        // Below and above the field its lines break as ever.
        if (at === 'below' || at === 'above') expect(placed[3], `${where}: its lines broken as ever`).toBe('');
        // The d-pad with the margin in which a touch still counts as its.
        const pad = (await boxOf(page, '#touch-dpad'))!;
        const margin = TOUCH_DPAD_HIT_MARGIN;
        const others = [
          { left: pad.left - margin, top: pad.top - margin, right: pad.right + margin, bottom: pad.bottom + margin, width: pad.width + 2 * margin, height: pad.height + 2 * margin },
          field,
          ...(await boxesOf(page, '#versus-hud b')),
          ...(await boxesOf(page, '#versus-gauge, #title-button, #mute-button, #pause-button')),
        ];
        expect(others.length).toBeGreaterThanOrEqual(7);
        for (const other of others) expect(overlaps(hint, other), `${where}: off everything else`).toBe(false);
      };
      const words = HINT_WORDS[lang];

      await startVersus(page, { seed: 6, level: 'easy' });
      await page.clock.runFor(500);
      await check(words.go, 'bottom');
      // The sentence on the goal, too small to read on such a field, in a line of its own with it.
      const goal = page.locator('#versus-goal-line');
      if (goalBeside) {
        await expect(goal).toHaveText(words.goal);
        const [line, hint, field] = [(await boxOf(page, '#versus-goal-line'))!, (await boxOf(page, '#hint-bar'))!, (await boxOf(page, '#game-canvas'))!];
        expect(inside(line, screen), 'the goal: on screen').toBe(true);
        expect(await goal.evaluate((el) => el.scrollWidth <= el.clientWidth), 'the goal: whole').toBe(true);
        const others = [hint, field, ...(await boxesOf(page, '#touch-dpad button, #versus-hud b, #versus-gauge, #mute-button'))];
        expect(others.length).toBeGreaterThanOrEqual(10);
        for (const other of others) expect(overlaps(line, other), 'the goal: off everything else').toBe(false);
      } else {
        await expect(goal).toBeHidden();
      }
      // Along the border, short of the corner: nothing drawn yet.
      await hold('ArrowUp', 800);
      await expect(goal).toBeHidden();
      await check(words.draw, 'bottom');
      // Into the field from its upper part.
      await hold('ArrowRight', 200);
      await check(words.join, 'bottom');

      // Down the border past row 51, and back across it: the line changes sides there.
      await startVersus(page, { seed: 6, level: 'easy' });
      await page.clock.runFor(500);
      await hold('ArrowDown', 600);
      await page.clock.runFor(100);
      expect(await row()).toBeGreaterThan(51);
      await check(words.draw, 'top');
      await walkTo('ArrowUp', 51);
      await check(words.draw, 'top');
      await walkTo('ArrowUp', 50);
      await check(words.draw, 'bottom');
      await walkTo('ArrowDown', 51);
      await check(words.draw, 'top');
      // Into the field from row 51, and from row 50.
      await hold('ArrowRight', 200);
      expect(await row()).toBe(51);
      await check(words.join, 'top');
      await startVersus(page, { seed: 6, level: 'easy' });
      await page.clock.runFor(500);
      await walkTo('ArrowDown', 50);
      await hold('ArrowRight', 200);
      expect(await row()).toBe(50);
      await check(words.join, 'bottom');

      // Back in single play, the line is over the field as ever.
      await page.keyboard.press('KeyP');
      await page.clock.runFor(50);
      await leaveFromPause(page, (selector) => page.locator(selector).tap());
      // Past the ticks in which no press starts a run.
      await page.clock.runFor(400);
      await page.keyboard.press('Enter');
      await page.clock.runFor(300);
      await expect(page.locator('#hint-bar')).toBeVisible();
      const [hint, field] = [(await boxOf(page, '#hint-bar'))!, (await boxOf(page, '#game-canvas'))!];
      expect(hint.left, 'single play: within the field').toBeGreaterThanOrEqual(field.left);
      expect(hint.right, 'single play: within the field').toBeLessThanOrEqual(field.right);
      expect(hint.left + hint.right, 'single play: in its middle').toBeCloseTo(field.left + field.right, 0);
      expect(hint.width, 'single play: no wider than ever').toBeLessThanOrEqual(field.width * 0.92 + 0.01);
      expect(
        await page.locator('#hint-bar').evaluate((el) => [el.style.left, el.style.transform, el.style.maxWidth, el.style.wordBreak, el.dataset.beside ?? null]),
        'single play: placed as ever'
      ).toEqual(['50%', 'translateX(-50%)', '92%', '', null]);
      await expect(page.locator('#versus-goal-line')).toBeHidden();
      await page.context().close();
    });
  }
}

// Next to the field the line is narrow. A browser that can tell the phrases of
// a sentence written without spaces breaks it between them; one that cannot
// breaks it only after its comma where both parts fit a line each, and as
// ever where they do not — never so that a line begins with the comma.
for (const { width, height } of [
  { width: 540, height: 360 },
  { width: 480, height: 400 },
]) {
  for (const phrases of [true, false]) {
    test(`the hint line next to the field (${width}x${height}, ja), in a browser ${phrases ? 'that tells' : 'that cannot tell'} phrases: no line begins with a comma`, async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, locale: 'ja-JP' });
      const page = await context.newPage();
      if (!phrases) {
        await page.addInitScript(() => {
          const supports = CSS.supports.bind(CSS) as (...args: string[]) => boolean;
          CSS.supports = (...args: string[]) => !args.includes('auto-phrase') && supports(...args);
        });
      }
      await mockApi(page);
      await openTitle(page, '?lang=ja');
      await startVersus(page, { seed: 6, level: 'easy' });
      await page.clock.runFor(500);
      // Down the border to row 51, and into the field from there.
      await page.keyboard.down('ArrowDown');
      for (let i = 0; i < 200 && (await versusState(page))!.players[1].y !== 51; i++) await page.clock.runFor(16);
      await page.keyboard.up('ArrowDown');
      // Until the first hint of the match is up.
      await page.clock.runFor(400);
      expect((await versusState(page))!.players[1].y).toBe(51);
      for (const [key, text] of [
        [null, HINT_WORDS.ja.draw],
        ['ArrowRight', HINT_WORDS.ja.join],
      ] as const) {
        if (key !== null) {
          await page.keyboard.down(key);
          await page.clock.runFor(200);
          await page.keyboard.up(key);
          await page.clock.runFor(50);
        }
        await expect(page.locator('#hint-bar')).toHaveText(text);
        const line = await page.locator('#hint-bar').evaluate((el) => {
          const node = el.firstChild as Text;
          const lines: string[] = [];
          let last = -Infinity;
          for (let i = 0; i < node.data.length; i++) {
            const range = document.createRange();
            range.setStart(node, i);
            range.setEnd(node, i + 1);
            const { top } = range.getBoundingClientRect();
            if (top > last + 2) lines.push('');
            last = top;
            lines[lines.length - 1] += node.data[i];
          }
          return { lines, wordBreak: el.style.wordBreak, beside: el.dataset.beside, whole: el.scrollWidth <= el.clientWidth };
        });
        expect(line.beside, text).toBe('right');
        expect(line.whole, `${text}: whole`).toBe(true);
        expect(line.lines.join(''), text).toBe(text);
        for (const each of line.lines) expect(each.startsWith('、'), `${text}: ${line.lines.join(' / ')}`).toBe(false);
        if (phrases) expect(line.wordBreak, text).toBe('auto-phrase');
        else expect(['keep-all', ''], text).toContain(line.wordBreak);
        // Kept whole between its commas: broken nowhere else.
        if (line.wordBreak === 'keep-all') for (const each of line.lines.slice(0, -1)) expect(each.endsWith('、'), `${text}: ${line.lines.join(' / ')}`).toBe(true);
      }
      await context.close();
    });
  }
}

/**
 * How much of the field stays free beside the result where it had to be moved
 * from the middle: a finger's width, with the panel narrower where the screen
 * has no room for it otherwise.
 */
const TAP_ROOM_PX = 44;
for (const { width, height, room } of [
  { width: 500, height: 450, room: TAP_ROOM_PX },
  { width: 540, height: 320, room: TAP_ROOM_PX },
  { width: 568, height: 320, room: TAP_ROOM_PX },
  { width: 640, height: 360, room: TAP_ROOM_PX },
  { width: 320, height: 568, room: TAP_ROOM_PX },
  // In the middle, with this much at the left and the right.
  { width: 390, height: 844, room: 35 },
  { width: 844, height: 390, room: 30 },
]) {
  for (const lang of ['en', 'ja']) {
    test(`the result (${width}x${height}, ${lang}): ${room}px of the field free, where a tap retries, and its buttons whole and pressable`, async ({ browser }) => {
      const page = await phone(browser, width, height, lang);
      const toResult = async (): Promise<void> => {
        await startVersus(page, { seed: 33, level: 'normal', autopilot: true, ticks: 120 });
        await untilPhase(page, 'result', 8_000, 100);
        // Past the 30 ticks in which no press retries.
        await page.clock.runFor(700);
      };
      await toResult();
      const field = (await boxOf(page, '#game-canvas'))!;
      const panel = (await boxOf(page, '#versus-result'))!;
      expect(inside(panel, { left: 4, top: 4, right: width - 4, bottom: height - 4, width, height }), 'on screen, with its margin').toBe(true);
      expect(await page.locator('#versus-result').evaluate((el) => el.scrollHeight <= el.clientHeight), 'nothing to scroll to').toBe(true);
      for (const id of ['versus-retry', 'versus-change-level', 'versus-title']) {
        const button = (await boxOf(page, `#${id}`))!;
        expect(inside(button, panel), id).toBe(true);
        expect(button.height, id).toBeGreaterThanOrEqual(44);
        for (const [x, y] of [
          [button.left + 3, button.top + 3],
          [button.right - 3, button.bottom - 3],
        ]) {
          expect(await hitAt(page, x, y), id).toBe(id);
        }
      }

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
      expect(await versusState(page)).toMatchObject({ phase: 'ready', tick: 0, result: null });

      await toResult();
      await page.locator('#versus-retry').tap();
      await page.clock.runFor(100);
      expect(await versusState(page)).toMatchObject({ phase: 'ready' });
      await toResult();
      await page.locator('#versus-change-level').tap();
      await expect(page.locator('#versus-select-panel')).toBeVisible();
      await page.locator('#versus-close').tap();
      await page.clock.runFor(1_000);
      await toResult();
      await page.locator('#versus-title').tap();
      await page.clock.runFor(100);
      expect(await versusState(page)).toBeNull();
      await page.context().close();
    });
  }
}

for (const { width, height } of [
  { width: 375, height: 667 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
  { width: 932, height: 430 },
  { width: 1024, height: 768 },
]) {
  test(`the result (${width}x${height}): in the middle of a field that shows around it, a tap at the left or the right retries`, async ({ browser }) => {
    const page = await phone(browser, width, height);
    for (const side of ['left', 'right'] as const) {
      await startVersus(page, { seed: 33, level: 'normal', autopilot: true, ticks: 120 });
      await untilPhase(page, 'result', 8_000, 100);
      // Past the 30 ticks in which no press retries.
      await page.clock.runFor(700);
      const [field, panel] = [(await boxOf(page, '#game-canvas'))!, (await boxOf(page, '#versus-result'))!];
      expect(panel.left + panel.right).toBeCloseTo(field.left + field.right, 1);
      expect(panel.top + panel.bottom).toBeCloseTo(field.top + field.bottom, 1);
      await page.touchscreen.tap((field[side] + panel[side]) / 2, (field.top + field.bottom) / 2);
      await page.clock.runFor(100);
      expect(await versusState(page), side).toMatchObject({ phase: 'ready', tick: 0 });
    }
    await page.context().close();
  });
}

test('a direction button starts the match', async ({ browser }) => {
  const page = await phone(browser, 390, 844);
  await page.locator('#versus-button').tap();
  await page.locator('#versus-start').tap();
  await page.clock.runFor(500);
  const pad = (await boxOf(page, '#touch-dpad'))!;
  const [x, y] = [pad.left + pad.width - 32, pad.top + pad.height / 2];
  const press = (type: string) =>
    page.evaluate(
      ({ type, x, y }) =>
        document.elementFromPoint(x, y)!.dispatchEvent(
          new PointerEvent(type, { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, bubbles: true, cancelable: true })
        ),
      { type, x, y }
    );
  await press('pointerdown');
  await page.clock.runFor(200);
  await press('pointerup');
  expect(await versusState(page)).toMatchObject({ phase: 'play' });
  await page.context().close();
});

const WORDS = {
  en: { goal: 'CLAIM HALF THE FIELD FIRST TO WIN', easy: 'EASY', hint: 'PRESS AN ARROW KEY TO START', result: /YOU WIN!|YOU LOSE|DRAW/, stops: 'CPU LINES STOPPED' },
  ja: { goal: '先に盤面の半分を取ったら勝ち', easy: 'よわい', hint: '矢印キーを押すとスタート', result: /勝ち！|負け|引き分け/, stops: '止めた回数' },
};

for (const lang of ['en', 'ja'] as const) {
  test(`?lang=${lang}: sentences in the page's language, short labels in English`, async ({ page }) => {
    const words = WORDS[lang];
    await mockApi(page);
    await openTitle(page, `?lang=${lang}`);
    await expect(page.locator('#versus-button')).toHaveText('VS CPU');
    await page.locator('#versus-button').click();
    await expect(page.locator('#versus-select-goal')).toHaveText(words.goal);
    await expect(page.locator('#versus-level-easy')).toContainText(words.easy);
    await expect(page.locator('#versus-close')).toHaveText('CLOSE');
    await expect(page.locator('#versus-start')).toHaveText('START');
    await page.locator('#versus-start').click();
    await page.clock.runFor(100);
    await expect(page.locator('#hint-bar')).toHaveText(words.hint);
    await expect(page.locator('#versus-hud')).toHaveText('YOU  0%  CPU  0%  TIME 1:00.0');
    await startVersus(page, { seed: 33, level: 'normal', autopilot: true, ticks: 120 });
    await untilPhase(page, 'result', 8_000, 100);
    await page.clock.runFor(50);
    await expect(page.locator('#versus-result-heading')).toHaveText(words.result);
    await expect(page.locator('#versus-result')).toContainText(words.stops);
    await expect(page.locator('#versus-retry')).toHaveText('RETRY');
    await expect(page.locator('#versus-change-level')).toHaveText('CHANGE LEVEL');
    await expect(page.locator('#versus-title')).toHaveText('TITLE');
  });
}

test('the music: from START! to FINISH!, not while paused or with the sound off, and not on Title', async ({ page }) => {
  type Bgm = { playing: boolean; generation: number; track: string; intensity: number };
  const bgm = (): Promise<Bgm> =>
    page.evaluate(() => (window as unknown as { __game__: { getBgmState: () => Bgm } }).__game__.getBgmState());
  await installFakeAudio(page);
  await mockApi(page);
  await openTitle(page);
  await page.locator('#mute-button').click();
  await expect(page.locator('#mute-button')).toHaveText('SOUND: ON');
  await page.locator('#versus-button').click();
  await page.locator('#versus-start').click();
  await page.clock.runFor(1_000);
  expect(await versusState(page)).toMatchObject({ phase: 'ready' });
  expect((await bgm()).playing).toBe(false);

  await page.keyboard.down('ArrowRight');
  await page.clock.runFor(300);
  await page.keyboard.up('ArrowRight');
  // The stage 1 tune, already at the level of its last 90 seconds.
  expect(await bgm()).toMatchObject({ playing: true, track: 'tense', intensity: 2 });

  await page.keyboard.press('KeyP');
  await page.clock.runFor(200);
  expect((await bgm()).playing).toBe(false);
  await page.keyboard.press('KeyP');
  await page.clock.runFor(200);
  expect((await bgm()).playing).toBe(true);
  await page.locator('#mute-button').click();
  await page.clock.runFor(100);
  expect((await bgm()).playing).toBe(false);
  await page.locator('#mute-button').click();
  await page.clock.runFor(100);
  expect((await bgm()).playing).toBe(true);

  await page.keyboard.press('KeyP');
  await page.clock.runFor(100);
  await leaveFromPause(page);
  await page.clock.runFor(500);
  expect((await bgm()).playing).toBe(false);

  // Half the match on: the liveliest. Over with the match.
  await startVersus(page, { seed: 33, level: 'normal', autopilot: true, ticks: 1_500 });
  await page.clock.runFor(300);
  expect(await bgm()).toMatchObject({ playing: true, intensity: 3 });
  await untilPhase(page, 'end', 30_000, 200);
  await page.clock.runFor(200);
  expect((await bgm()).playing).toBe(false);
});
