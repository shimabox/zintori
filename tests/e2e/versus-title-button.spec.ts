// The Title screen's framed VS CPU button (src/ui/titleMenu.ts): under the
// row of HOW TO PLAY, RANKING and MODE wherever it fits there — on a small
// field with the title text and the three moved up together to make the room —
// else at the row's right in the room beside the field. Nothing else about the
// three differs from what they are without it.
import { test, expect, type Page } from '@playwright/test';
import {
  TITLE_MENU_FRAME_PX,
  TITLE_MENU_PRIMARY_BOTTOM_PX,
  TITLE_MENU_PRIMARY_GAP_PX,
  TITLE_MENU_PRIMARY_HEIGHT_PX,
  TITLE_MENU_PRIMARY_MIN_BOTTOM_PX,
  TITLE_MENU_PRIMARY_MIN_GAP_PX,
  TITLE_MENU_PRIMARY_NARROW_GAP_PX,
  TITLE_MENU_PRIMARY_WIDE_FIELD_PX,
  TITLE_MENU_TEXT_TOP_PX,
} from '../../src/config';
import { hitAt, inside, mustAvoid, overlaps, titleLayout, type Box, type TitleLayout } from './support/titleMenu';
import { mockApi, openTitle } from './support/versus';

interface TitleSize {
  width: number;
  height: number;
  touch: boolean;
  place: 'below' | 'aside';
  /** Whether the title text and the three are moved up. */
  lifted: boolean;
  /** The height of the title text's lines (CSS px) instead of the font's own, which differs between systems. */
  linePx?: number;
}

const LAYOUTS: TitleSize[] = [
  { width: 1280, height: 800, touch: false, place: 'below', lifted: false },
  { width: 1024, height: 768, touch: true, place: 'below', lifted: false },
  { width: 932, height: 430, touch: true, place: 'below', lifted: false },
  { width: 430, height: 932, touch: true, place: 'below', lifted: true },
  { width: 390, height: 844, touch: true, place: 'below', lifted: true },
  { width: 844, height: 390, touch: true, place: 'below', lifted: true },
  { width: 375, height: 667, touch: true, place: 'below', lifted: true },
  { width: 360, height: 640, touch: true, place: 'below', lifted: true },
  { width: 320, height: 568, touch: true, place: 'below', lifted: true },
  // Taller lines: room for all of it, then less and less above VS CPU, then less under it too.
  { width: 320, height: 568, touch: true, place: 'below', lifted: true, linePx: 18 },
  { width: 320, height: 568, touch: true, place: 'below', lifted: true, linePx: 19 },
  { width: 320, height: 568, touch: true, place: 'below', lifted: true, linePx: 20 },
  { width: 320, height: 568, touch: true, place: 'below', lifted: true, linePx: 21 },
  { width: 667, height: 375, touch: true, place: 'below', lifted: false },
  { width: 568, height: 320, touch: true, place: 'below', lifted: false },
  { width: 740, height: 360, touch: true, place: 'aside', lifted: false },
  { width: 731, height: 375, touch: true, place: 'aside', lifted: false },
  { width: 640, height: 360, touch: true, place: 'aside', lifted: false },
  { width: 500, height: 450, touch: true, place: 'aside', lifted: false },
];

/** Lays the menu out again without VS CPU (or with it again), as if it were not there. */
const showPrimary = (page: Page, shown: boolean): Promise<void> =>
  page.evaluate((display) => {
    document.getElementById('versus-button')!.style.display = display;
    window.dispatchEvent(new Event('resize'));
  }, shown ? 'block' : 'none');

/**
 * The room above VS CPU and under it on the field, whatever the height of the
 * title text: the usual room for both as long as the text can still move up.
 * With the text as high as it goes, the room above closes by what is lacking —
 * so the one under it is still the usual one — and only with the least of it
 * left above does the one under it close too.
 */
function expectRoomOnField(l: TitleLayout, lifted: boolean): void {
  const usualAbove = l.field.width >= TITLE_MENU_PRIMARY_WIDE_FIELD_PX ? TITLE_MENU_PRIMARY_GAP_PX : TITLE_MENU_PRIMARY_NARROW_GAP_PX;
  const above = l.primary!.top - l.menu!.bottom;
  const under = l.field.bottom - TITLE_MENU_FRAME_PX - l.primary!.bottom;
  const textCanRise = l.screen.top - l.field.top - TITLE_MENU_FRAME_PX - TITLE_MENU_TEXT_TOP_PX;
  expect(textCanRise, 'the title text under the top of the field').toBeGreaterThanOrEqual(-0.5);
  if (textCanRise > 0.5 || above >= usualAbove - 0.5) {
    expect(Math.abs(above - usualAbove), 'the usual room above').toBeLessThanOrEqual(0.5);
    expect(under, 'the usual room under it').toBeGreaterThanOrEqual(TITLE_MENU_PRIMARY_BOTTOM_PX - 0.5);
    // Moved up by whole pixels, and by no more than what is lacking.
    if (lifted) expect(under, 'moved up no further than needed').toBeLessThanOrEqual(TITLE_MENU_PRIMARY_BOTTOM_PX + 1.5);
  } else if (above > TITLE_MENU_PRIMARY_MIN_GAP_PX + 0.5) {
    expect(Math.abs(under - TITLE_MENU_PRIMARY_BOTTOM_PX), 'less above by just what is lacking').toBeLessThanOrEqual(0.5);
  } else {
    expect(above, 'the least room above').toBeGreaterThanOrEqual(TITLE_MENU_PRIMARY_MIN_GAP_PX - 0.5);
    expect(under, 'the least room under it').toBeGreaterThanOrEqual(TITLE_MENU_PRIMARY_MIN_BOTTOM_PX - 0.5);
    expect(under, 'no more than the usual room under it').toBeLessThanOrEqual(TITLE_MENU_PRIMARY_BOTTOM_PX + 0.5);
  }
}

/** Has the title text's lines `px` tall, and the menu laid out for them. */
async function setLineHeight(page: Page, px: number): Promise<void> {
  await page.addStyleTag({ content: `#screen { line-height: ${px}px !important; }` });
  await page.evaluate(() => window.dispatchEvent(new Event('resize')));
}

for (const { width, height, touch, place, lifted, linePx } of LAYOUTS) {
  for (const lang of ['en', 'ja']) {
    test(`at ${width}x${height} (${lang}${linePx ? `, lines ${linePx}px tall` : ''}): ${place}${lifted ? ' with the text moved up' : ''}, whole, pressable, clear of the rest`, async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, locale: lang === 'ja' ? 'ja-JP' : 'en-US' });
      const page = await context.newPage();
      await mockApi(page);
      await openTitle(page, `?lang=${lang}`);
      if (linePx) await setLineHeight(page, linePx);
      const l = await titleLayout(page);
      const button = l.primary!;
      expect(l.primaryPlace).toBe(place);
      expect(Math.abs(button.height - TITLE_MENU_PRIMARY_HEIGHT_PX)).toBeLessThanOrEqual(0.5);
      if (place !== 'aside') expect(inside(button, l.root), 'inside #game-root').toBe(true);
      expect(inside(button, l.viewport), 'on screen').toBe(true);
      for (const other of [...l.buttons, ...mustAvoid(l), l.screen, l.hud!]) expect(overlaps(button, other)).toBe(false);
      if (place === 'below') for (const b of l.buttons) expect(button.top).toBeGreaterThanOrEqual(b.bottom - 0.5);
      else for (const b of l.buttons) expect(button.left).toBeGreaterThanOrEqual(b.right - 0.5);
      if (place === 'aside') {
        // Beside the row, and not across the field's frame.
        expect(button.top).toBeLessThan(l.menu!.bottom);
        expect(button.bottom).toBeGreaterThan(l.menu!.top);
        expect(overlaps(button, l.field)).toBe(false);
      }
      const onField = place === 'below' && button.top < l.field.bottom;
      if (lifted) expect(onField).toBe(true);
      if (onField) expectRoomOnField(l, lifted);
      // All of it shows and presses, out of the field's column too.
      const middle = button.top + button.height / 2;
      for (const [x, y] of [
        [button.left + 3, middle],
        [button.left + button.width / 2, button.top + 3],
        [button.left + button.width / 2, button.bottom - 3],
        [button.right - 3, middle],
      ]) {
        expect(await hitAt(page, x, y)).toBe('versus-button');
      }

      // The title text and the three: as without it, or all up by the same.
      await showPrimary(page, false);
      const without = await titleLayout(page);
      const lift = without.menu!.top - l.menu!.top;
      if (lifted) expect(lift).toBeGreaterThan(0);
      else expect(lift).toBe(0);
      const before = [without.screen!, without.menu!, ...without.buttons];
      [l.screen!, l.menu!, ...l.buttons].forEach((box, i) => {
        expect(Math.abs(before[i].top - box.top - lift)).toBeLessThanOrEqual(0.05);
        expect(Math.abs(before[i].left - box.left)).toBeLessThanOrEqual(0.05);
        expect(Math.abs(before[i].width - box.width)).toBeLessThanOrEqual(0.05);
        expect(Math.abs(before[i].height - box.height)).toBeLessThanOrEqual(0.05);
      });
      await context.close();
    });
  }
}

test('the text moved up on the title is back in the field\'s middle on the other screens', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, locale: 'en-US' });
  const page = await context.newPage();
  await mockApi(page);
  await openTitle(page, '?lang=en');
  const top = () => page.evaluate(() => document.getElementById('screen')!.style.top);
  expect(await top()).toContain('calc');
  await page.keyboard.press('Enter');
  await page.clock.runFor(100);
  await expect(page.locator('#title-menu')).toBeHidden();
  expect(await top()).toBe('50%');
  await context.close();
});

/** The boxes of the title text's own lines. */
const textLines = (page: Page): Promise<Box[]> =>
  page.evaluate(() => {
    const range = document.createRange();
    range.selectNodeContents(document.getElementById('screen')!);
    return [...range.getClientRects()]
      .filter((r) => r.width > 0 && r.height > 0)
      .map(({ left, top, right, bottom, width, height }) => ({ left, top, right, bottom, width, height }));
  });

/** How much of the title text the buttons shown cover (square CSS px). */
async function coveredText(page: Page): Promise<number> {
  const l = await titleLayout(page);
  const shared = (from: number, to: number) => Math.max(0, to - from);
  let area = 0;
  for (const line of await textLines(page)) {
    for (const b of l.primary ? [...l.buttons, l.primary] : l.buttons) {
      area += shared(Math.max(line.left, b.left), Math.min(line.right, b.right)) * shared(Math.max(line.top, b.top), Math.min(line.bottom, b.bottom));
    }
  }
  return area;
}

const SIZES = {
  mouse: [[1920, 1080], [1280, 800], [1000, 750], [1024, 600]],
  touch: [
    [1024, 768], [768, 1024], [430, 932], [932, 430], [896, 414], [390, 844], [390, 780], [844, 390], [375, 667], [667, 375],
    [568, 320], [360, 640], [320, 568], [740, 360], [731, 375], [640, 360], [500, 450],
  ],
} as const;

for (const [pointer, sizes] of Object.entries(SIZES)) {
  for (const lang of ['en', 'ja']) {
    test(`with a ${pointer} (${lang}), on every size: VS CPU has no more of the title text covered than without it`, async ({ browser }) => {
      const context = await browser.newContext({ hasTouch: pointer === 'touch', locale: lang === 'ja' ? 'ja-JP' : 'en-US' });
      const page = await context.newPage();
      await mockApi(page);
      await openTitle(page, `?lang=${lang}`);
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        await expect.poll(() => page.evaluate(() => `${window.innerWidth}x${window.innerHeight}`)).toBe(`${width}x${height}`);
        const at = `${width}x${height}`;
        await showPrimary(page, true);
        const l = await titleLayout(page);
        expect(l.primary, at).not.toBeNull();
        expect(inside(l.primary!, l.viewport), at).toBe(true);
        const covered = await coveredText(page);
        await showPrimary(page, false);
        expect(covered, at).toBeLessThanOrEqual((await coveredText(page)) + 0.5);
      }
      await context.close();
    });
  }
}
