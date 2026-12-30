import { describe, expect, it } from 'vitest';
import {
  placeTitleMenu,
  primaryAside,
  primaryGapBelow,
  rectsOverlap,
  type PrimaryAsideInput,
  type PrimaryGapInput,
  type TitleMenuPlacementInput,
  type TitleMenuRect,
} from './titleMenu';
import {
  TITLE_MENU_BELOW_GAP_PX,
  TITLE_MENU_BUTTON_GAP_PX,
  TITLE_MENU_FRAME_PX,
  TITLE_MENU_GAP_PX,
  TITLE_MENU_INSET_PX,
  TITLE_MENU_PRIMARY_BOTTOM_PX,
  TITLE_MENU_PRIMARY_GAP_PX,
  TITLE_MENU_PRIMARY_HEIGHT_PX,
  TITLE_MENU_PRIMARY_MIN_BOTTOM_PX,
  TITLE_MENU_PRIMARY_MIN_GAP_PX,
  TITLE_MENU_PRIMARY_NARROW_GAP_PX,
  TITLE_MENU_TEXT_TOP_PX,
} from '../config';

const rect = (left: number, top: number, width: number, height: number): TitleMenuRect => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
});

// A 400x300 field at (100, 50) with the title text in its middle, the DEMO
// tag's corner bottom-left, and the page showing a good deal below it.
function input(overrides: Partial<TitleMenuPlacementInput> = {}): TitleMenuPlacementInput {
  return {
    field: rect(100, 50, 400, 300),
    screen: rect(200, 160, 200, 60),
    demoReserve: rect(108, 330, 34, 12),
    visible: rect(100, 0, 400, 500),
    avoid: [],
    width: 280,
    targetHeight: 28,
    edgeHeight: 16,
    ...overrides,
  };
}

describe('placeTitleMenu', () => {
  it('puts the row under the title text, centred on the field, when it fits there', () => {
    const { placement, rect: r } = placeTitleMenu(input());
    expect(placement).toBe('under-text');
    expect(r.top).toBe(220 + TITLE_MENU_GAP_PX);
    expect(r.bottom - r.top).toBe(28);
    expect((r.left + r.right) / 2).toBe(300);
    expect(r.right - r.left).toBe(280);
  });

  it('goes under the field when the text leaves no room under it inside the field', () => {
    const { placement, rect: r } = placeTitleMenu(input({ screen: rect(200, 120, 200, 200) }));
    expect(placement).toBe('below-field');
    expect(r.top).toBe(350 + TITLE_MENU_BELOW_GAP_PX);
    expect(r.bottom - r.top).toBe(28);
  });

  it('keeps the field\'s bottom inset free under the text', () => {
    // The row would end exactly on the field's bottom edge.
    const screenBottom = 350 - 28 - TITLE_MENU_GAP_PX;
    expect(placeTitleMenu(input({ screen: rect(200, 200, 200, screenBottom - 200), demoReserve: rect(0, 0, 0, 0) })).placement).toBe('below-field');
    const fits = screenBottom - TITLE_MENU_INSET_PX;
    expect(placeTitleMenu(input({ screen: rect(200, 200, 200, fits - 200), demoReserve: rect(0, 0, 0, 0) })).placement).toBe('under-text');
  });

  it('keeps clear of the DEMO tag\'s corner, shown or not', () => {
    const wide = input({ width: 390, screen: rect(200, 200, 200, 100) });
    expect(placeTitleMenu({ ...wide, demoReserve: rect(108, 400, 34, 12) }).placement).toBe('under-text');
    expect(placeTitleMenu(wide).placement).toBe('below-field');
  });

  it('keeps clear of a touch control\'s hit area', () => {
    const avoid = [rect(250, 230, 100, 20)];
    expect(placeTitleMenu(input({ avoid })).placement).toBe('below-field');
  });

  it('does not go under the field where the page would clip it, or over text reaching below the field', () => {
    const tall = rect(200, 120, 200, 200);
    expect(placeTitleMenu(input({ screen: tall, visible: rect(100, 0, 400, 370) })).placement).toBe('field-bottom');
    expect(placeTitleMenu(input({ screen: rect(200, 120, 200, 240) })).placement).toBe('field-bottom');
    // Wider than the column it would sit in.
    expect(placeTitleMenu(input({ screen: tall, visible: rect(170, 0, 260, 500) })).placement).toBe('field-bottom');
    // Over a touch control's hit area.
    expect(placeTitleMenu(input({ screen: tall, avoid: [rect(0, 370, 200, 100)] })).placement).toBe('field-bottom');
  });

  it('along the field\'s bottom edge, sits on the inset, raised above a hit area reaching up into the field', () => {
    const base = input({ screen: rect(200, 120, 200, 200), visible: rect(100, 0, 400, 350) });
    const plain = placeTitleMenu(base);
    expect(plain.placement).toBe('field-bottom');
    expect(plain.rect.bottom).toBe(350 - TITLE_MENU_INSET_PX);
    expect(plain.rect.bottom - plain.rect.top).toBe(16);

    const hit = rect(0, 344, 224, 216);
    const raised = placeTitleMenu({ ...base, avoid: [hit] });
    expect(raised.placement).toBe('field-bottom');
    expect(raised.rect.bottom).toBe(344);
    expect(rectsOverlap(raised.rect, hit)).toBe(false);
  });

  it('ignores an empty box among what it must avoid', () => {
    expect(placeTitleMenu(input({ avoid: [rect(0, 0, 0, 0), rect(250, 240, 0, 10)] })).placement).toBe('under-text');
  });
});

describe('primaryGapBelow', () => {
  // An 800x600 field with the title text well below its top and the row under
  // it, `room` px free under the row down to the field's frame.
  const under = (room: number, overrides: Partial<PrimaryGapInput> = {}): PrimaryGapInput => ({
    row: { placement: 'under-text', rect: rect(360, 650 - TITLE_MENU_FRAME_PX - room - 28, 280, 28) },
    field: rect(100, 50, 800, 600),
    screen: rect(400, 200, 200, 90),
    visible: rect(100, 0, 800, 700),
    avoid: [],
    width: 110,
    ...overrides,
  });

  it('is the usual room where there is plenty, less on a narrow field', () => {
    expect(primaryGapBelow(under(200))).toEqual({ gap: TITLE_MENU_PRIMARY_GAP_PX, lift: 0 });
    const narrow = under(200, { field: rect(100, 50, 390, 600), row: { placement: 'under-text', rect: rect(155, 400, 280, 28) } });
    expect(primaryGapBelow(narrow)).toEqual({ gap: TITLE_MENU_PRIMARY_NARROW_GAP_PX, lift: 0 });
  });

  it('has the title text and the row move up by what is lacking, and not at all where nothing is', () => {
    const enough = TITLE_MENU_PRIMARY_GAP_PX + TITLE_MENU_PRIMARY_HEIGHT_PX + TITLE_MENU_PRIMARY_BOTTOM_PX;
    expect(primaryGapBelow(under(enough))).toEqual({ gap: TITLE_MENU_PRIMARY_GAP_PX, lift: 0 });
    expect(primaryGapBelow(under(enough - 1))).toEqual({ gap: TITLE_MENU_PRIMARY_GAP_PX, lift: 1 });
    expect(primaryGapBelow(under(0))).toEqual({ gap: TITLE_MENU_PRIMARY_GAP_PX, lift: enough });
  });

  it('keeps the title text off the field\'s top: then the room above the button closes up, then the one under it', () => {
    const enough = TITLE_MENU_PRIMARY_GAP_PX + TITLE_MENU_PRIMARY_HEIGHT_PX + TITLE_MENU_PRIMARY_BOTTOM_PX;
    // The title text can move up by 10px.
    const screen = rect(400, 50 + TITLE_MENU_FRAME_PX + TITLE_MENU_TEXT_TOP_PX + 10, 200, 400);
    const lacking = (px: number) => primaryGapBelow(under(enough - px, { screen }));
    const spareAbove = TITLE_MENU_PRIMARY_GAP_PX - TITLE_MENU_PRIMARY_MIN_GAP_PX;
    const spareUnder = TITLE_MENU_PRIMARY_BOTTOM_PX - TITLE_MENU_PRIMARY_MIN_BOTTOM_PX;
    expect(lacking(10)).toEqual({ gap: TITLE_MENU_PRIMARY_GAP_PX, lift: 10 });
    expect(lacking(14)).toEqual({ gap: TITLE_MENU_PRIMARY_GAP_PX - 4, lift: 10 });
    expect(lacking(10 + spareAbove + spareUnder)).toEqual({ gap: TITLE_MENU_PRIMARY_MIN_GAP_PX, lift: 10 });
    expect(lacking(10 + spareAbove + spareUnder + 1)).toBeNull();
  });

  it('uses the page under the field for a row that is there', () => {
    const below = { placement: 'below-field' as const, rect: rect(360, 654, 280, 28) };
    expect(primaryGapBelow(under(0, { row: below, visible: rect(100, 0, 800, 682 + 58) }))).toEqual({
      gap: 58 - TITLE_MENU_INSET_PX - TITLE_MENU_PRIMARY_HEIGHT_PX,
      lift: 0,
    });
    expect(primaryGapBelow(under(0, { row: below, visible: rect(100, 0, 800, 682 + 40) }))).toBeNull();
  });

  it('goes just under the field for a row along its bottom edge, or nowhere', () => {
    const row = { placement: 'field-bottom' as const, rect: rect(360, 648 - 16, 280, 16) };
    const visible = (bottom: number) => rect(100, 0, 800, bottom);
    expect(primaryGapBelow(under(0, { row, visible: visible(750) }))).toEqual({ gap: TITLE_MENU_INSET_PX + TITLE_MENU_BELOW_GAP_PX, lift: 0 });
    // Under a title text that reaches out of the field.
    expect(primaryGapBelow(under(0, { row, screen: rect(400, 30, 200, 640), visible: visible(750) }))).toEqual({
      gap: 20 + TITLE_MENU_INSET_PX + TITLE_MENU_BELOW_GAP_PX,
      lift: 0,
    });
    expect(primaryGapBelow(under(0, { row, visible: visible(690) }))).toBeNull();
    expect(primaryGapBelow(under(0, { row, visible: visible(750), avoid: [rect(300, 660, 200, 80)] }))).toBeNull();
  });

  it('stays above a touch control under it, and passes one beside it', () => {
    const row = under(200).row.rect;
    const control = rect(480, row.bottom + TITLE_MENU_PRIMARY_HEIGHT_PX + 10, 40, 100);
    expect(primaryGapBelow(under(200, { avoid: [control] }))).toEqual({ gap: TITLE_MENU_PRIMARY_GAP_PX, lift: TITLE_MENU_PRIMARY_GAP_PX - 10 });
    const passed = primaryGapBelow(under(200, { avoid: [rect(100, row.bottom + 10, 100, 100), rect(480, row.bottom, 0, 0)] }));
    expect(passed).toEqual({ gap: TITLE_MENU_PRIMARY_GAP_PX, lift: 0 });
  });

  it('does not stick out at the sides', () => {
    expect(primaryGapBelow(under(200, { width: 800 }))).toBeNull();
  });
});

describe('primaryAside', () => {
  // A 240x180 field at (200, 60) with a 192px row along its bottom edge, on a
  // 700x400 page.
  const beside = (overrides: Partial<PrimaryAsideInput> = {}): PrimaryAsideInput => ({
    row: { placement: 'field-bottom', rect: rect(224, 222, 192, 16) },
    field: rect(200, 60, 240, 180),
    screen: rect(220, 100, 200, 90),
    demoReserve: rect(204, 230, 24, 10),
    avoid: [],
    page: rect(0, 0, 700, 400),
    width: 110,
    ...overrides,
  });

  it('goes outside the field, level with the row, rather than across its frame', () => {
    expect(primaryAside(beside())).toEqual(rect(440 + TITLE_MENU_BUTTON_GAP_PX, 230 - TITLE_MENU_PRIMARY_HEIGHT_PX / 2, 110, TITLE_MENU_PRIMARY_HEIGHT_PX));
  });

  it('stays on the field where the row leaves room for it there', () => {
    const wide = beside({ field: rect(100, 60, 500, 180) });
    expect(primaryAside(wide)!.left).toBe(416 + TITLE_MENU_BUTTON_GAP_PX);
    // Not over the title text there: just under it.
    const below = primaryAside({ ...wide, screen: rect(220, 100, 340, 115) })!;
    expect(below.top).toBe(215 + TITLE_MENU_BELOW_GAP_PX);
  });

  it('is right of a stack under the field, below the field\'s own bottom edge', () => {
    const stack = { placement: 'below-field' as const, rect: rect(290, 244, 60, 88) };
    expect(primaryAside(beside({ row: stack }))).toEqual(rect(350 + TITLE_MENU_BUTTON_GAP_PX, 266, 110, TITLE_MENU_PRIMARY_HEIGHT_PX));
    const row = { placement: 'below-field' as const, rect: rect(224, 244, 192, 28) };
    expect(primaryAside(beside({ row }))!.top).toBe(240 + TITLE_MENU_BELOW_GAP_PX);
  });

  it('makes way for a touch control up or down, no further than beside the row', () => {
    const top = 230 - TITLE_MENU_PRIMARY_HEIGHT_PX / 2;
    const control = (y: number) => [rect(480, y, 64, 64)];
    expect(primaryAside(beside({ avoid: control(top + 40) }))!.top).toBe(top + 40 - TITLE_MENU_BELOW_GAP_PX - TITLE_MENU_PRIMARY_HEIGHT_PX);
    expect(primaryAside(beside({ avoid: control(top - 60) }))!.top).toBe(top + 4 + TITLE_MENU_BELOW_GAP_PX);
    expect(primaryAside(beside({ avoid: control(top - 10) }))).toBeNull();
    // One it does not reach is no matter.
    expect(primaryAside(beside({ avoid: [rect(600, top, 64, 64), rect(480, top, 0, 0)] }))!.top).toBe(top);
  });

  it('does not leave the page', () => {
    expect(primaryAside(beside({ page: rect(0, 0, 563, 400) }))).toBeNull();
    expect(primaryAside(beside({ page: rect(0, 0, 700, 250) }))).toBeNull();
  });
});
