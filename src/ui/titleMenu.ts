// The Title screen's menu (#title-menu): HOW TO PLAY, RANKING and the MODE
// toggle in one row under the title text, left to right in that order (the
// DOM order too, so Tab goes the same way). Plain underlined text with no
// border or ground, quieter than the title text above it.
//
// The row takes the first of three shapes that fits the field's width: the
// roomy row (TITLE_MENU_FONT_PX), the small row (TITLE_BUTTON_COMPACT_FONT_PX,
// no side padding), or the small buttons stacked one under another. It then
// goes in the first of three places that holds it (placeTitleMenu()):
//
// 1. Under the title text, inside the field, clear of the DEMO tag's corner.
// 2. Just under the field, where the page still shows it whole.
// 3. Along the field's bottom edge, over the title text if need be; the DEMO
//    tag then moves to the field's top-left corner.
//
// Wherever it is, it keeps clear of the touch controls' hit areas (wider than
// the controls themselves) and the SOUND button. The place is decided again
// whenever the field is resized and whenever the title text changes.
//
// One more button, a framed one (setPrimaryButton()), goes under the row, and
// the row stays where it is without it — but on a field with too little room
// left under it, the title text and the row move up together by what is
// lacking. The framed button keeps its height: with less room still it moves
// closer to the row, and where it does not fit under it at all, it goes to the
// free room at the row's right, beside the field if need be (primaryAside()).
// Only where there is none of that either does it join the row at its right
// end — or, with the buttons stacked, at the bottom of the stack — and the row
// is placed again with it.
//
// A press on the row's own box (between or around its buttons), or around the
// framed button under or beside it, is taken by the row, so a near miss on a
// button never starts a run. While the ranking list is open, the buttons take
// no mouse or touch press (the row still takes them, so none reaches the
// field); the keyboard still reaches them.
//
// DOM-only, like the rest of src/ui/.
import {
  HUD_ACCENT_COLOR,
  HUD_FONT,
  TITLE_BUTTON_COMPACT_FONT_PX,
  TITLE_MENU_BELOW_GAP_PX,
  TITLE_MENU_BUTTON_GAP_PX,
  TITLE_MENU_COLUMN_GAP_PX,
  TITLE_MENU_COMPACT_BUTTON_GAP_PX,
  TITLE_MENU_FOCUS_OUTLINE_PX,
  TITLE_MENU_FONT_PX,
  TITLE_MENU_FRAME_PX,
  TITLE_MENU_GAP_PX,
  TITLE_MENU_INSET_PX,
  TITLE_MENU_MIN_TARGET_PX,
  TITLE_MENU_PADDING_X_PX,
  TITLE_MENU_PADDING_Y_PX,
  TITLE_MENU_PRIMARY_BOTTOM_PX,
  TITLE_MENU_PRIMARY_COMPACT_PADDING_X_PX,
  TITLE_MENU_PRIMARY_GAP_PX,
  TITLE_MENU_PRIMARY_HEIGHT_PX,
  TITLE_MENU_PRIMARY_MIN_BOTTOM_PX,
  TITLE_MENU_PRIMARY_MIN_GAP_PX,
  TITLE_MENU_PRIMARY_NARROW_GAP_PX,
  TITLE_MENU_PRIMARY_PADDING_X_PX,
  TITLE_MENU_PRIMARY_WIDE_FIELD_PX,
  TITLE_MENU_TEXT_TOP_PX,
  TITLE_MENU_UNDERLINE_OFFSET_PX,
  TITLE_MENU_UNDERLINE_THICKNESS_PX,
} from '../config';

/** The row's shape: roomy, small, or the small buttons stacked. */
export type TitleMenuShape = 'row' | 'compact-row' | 'column';
/** Where the row is: under the title text, under the field, or along the field's bottom edge. */
export type TitleMenuPlacement = 'under-text' | 'below-field' | 'field-bottom';

/** A box in page CSS px. */
export interface TitleMenuRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface TitleMenuPlacementInput {
  /** The field's box. */
  field: TitleMenuRect;
  /** The title text's box. */
  screen: TitleMenuRect;
  /** Where the DEMO tag sits in the field's bottom-left corner, kept free whether or not it shows. */
  demoReserve: TitleMenuRect;
  /** The part of the page shown unclipped: #game-root's box within the screen. */
  visible: TitleMenuRect;
  /** What the row must never cover: the touch controls' hit areas and the SOUND button. */
  avoid: readonly TitleMenuRect[];
  /** The row's width. */
  width: number;
  /** The row's height with its buttons at least TITLE_MENU_MIN_TARGET_PX tall. */
  targetHeight: number;
  /** The row's height with no such minimum, for the field's bottom edge. */
  edgeHeight: number;
}

export interface TitleMenuPlacementResult {
  placement: TitleMenuPlacement;
  /** The row's box. */
  rect: TitleMenuRect;
}

const EPSILON = 0.5;

export function rectsOverlap(a: TitleMenuRect, b: TitleMenuRect): boolean {
  return a.left < b.right - EPSILON && b.left < a.right - EPSILON && a.top < b.bottom - EPSILON && b.top < a.bottom - EPSILON;
}

function rectInside(a: TitleMenuRect, b: TitleMenuRect): boolean {
  return a.left >= b.left - EPSILON && a.right <= b.right + EPSILON && a.top >= b.top - EPSILON && a.bottom <= b.bottom + EPSILON;
}

function isEmpty(r: TitleMenuRect): boolean {
  return r.right - r.left <= 0 || r.bottom - r.top <= 0;
}

/**
 * The first place that holds the row, in order: under the title text, under
 * the field, along the field's bottom edge (see the module comment). The row
 * is always centred on the field.
 */
export function placeTitleMenu(input: TitleMenuPlacementInput): TitleMenuPlacementResult {
  const { field, screen, demoReserve, visible, avoid, width } = input;
  const left = (field.left + field.right) / 2 - width / 2;
  const at = (top: number, height: number): TitleMenuRect => ({ left, top, right: left + width, bottom: top + height });
  const clearOfAvoid = (r: TitleMenuRect) => avoid.every((a) => isEmpty(a) || !rectsOverlap(r, a));

  const underText = at(screen.bottom + TITLE_MENU_GAP_PX, input.targetHeight);
  const inField: TitleMenuRect = {
    left: field.left + TITLE_MENU_INSET_PX,
    top: field.top,
    right: field.right - TITLE_MENU_INSET_PX,
    bottom: field.bottom - TITLE_MENU_INSET_PX,
  };
  if (rectInside(underText, inField) && !rectsOverlap(underText, demoReserve) && clearOfAvoid(underText)) {
    return { placement: 'under-text', rect: underText };
  }

  const belowField = at(field.bottom + TITLE_MENU_BELOW_GAP_PX, input.targetHeight);
  if (rectInside(belowField, visible) && !rectsOverlap(belowField, screen) && clearOfAvoid(belowField)) {
    return { placement: 'below-field', rect: belowField };
  }

  // Along the bottom edge, raised above whatever reaches up into it from
  // below (the d-pad's wider hit area).
  let bottom = field.bottom - TITLE_MENU_INSET_PX;
  for (let i = 0; i < avoid.length + 1; i++) {
    const r = at(bottom - input.edgeHeight, input.edgeHeight);
    const hit = avoid.filter((a) => !isEmpty(a) && rectsOverlap(r, a));
    if (hit.length === 0) break;
    bottom = Math.min(...hit.map((a) => a.top));
  }
  return { placement: 'field-bottom', rect: at(bottom - input.edgeHeight, input.edgeHeight) };
}

export interface PrimaryGapInput extends Pick<TitleMenuPlacementInput, 'field' | 'screen' | 'visible' | 'avoid'> {
  /** The row as placed without the framed button. */
  row: TitleMenuPlacementResult;
  /** The framed button's width. */
  width: number;
}

/**
 * The room between the row and the framed button under it: the usual one, or
 * as much of it as there is — within the field for a row under the title text,
 * within the page for a row under the field. For a row along the field's bottom
 * edge the button goes just under the field, or under the title text where that
 * reaches out of it. `lift` is how far the title text and the row move up to
 * make the room: only a row under the text does, and only by what is lacking.
 * Null when it does not fit there.
 */
export function primaryGapBelow({ row, field, screen, visible, avoid, width }: PrimaryGapInput): { gap: number; lift: number } | null {
  const room = row.placement === 'under-text' ? field : visible;
  const left = (field.left + field.right) / 2 - width / 2;
  const right = left + width;
  if (left < room.left + TITLE_MENU_INSET_PX - EPSILON || right > room.right - TITLE_MENU_INSET_PX + EPSILON) return null;
  const under = avoid.filter((a) => !isEmpty(a) && a.left < right && left < a.right && a.bottom > row.rect.bottom);
  // The most room there is above the button when it ends `inset` px above the bottom.
  const gapDownTo = (inset: number) =>
    Math.min(room.bottom - inset, ...under.map((a) => a.top)) - row.rect.bottom - TITLE_MENU_PRIMARY_HEIGHT_PX;
  const usual = field.right - field.left >= TITLE_MENU_PRIMARY_WIDE_FIELD_PX ? TITLE_MENU_PRIMARY_GAP_PX : TITLE_MENU_PRIMARY_NARROW_GAP_PX;
  if (row.placement === 'under-text') {
    const lacking = usual - gapDownTo(TITLE_MENU_FRAME_PX + TITLE_MENU_PRIMARY_BOTTOM_PX);
    if (lacking <= 0) return { gap: usual, lift: 0 };
    const above = Math.max(0, screen.top - field.top - TITLE_MENU_FRAME_PX - TITLE_MENU_TEXT_TOP_PX);
    const lift = Math.min(Math.ceil(lacking), above);
    const gap = Math.max(TITLE_MENU_PRIMARY_MIN_GAP_PX, usual - Math.max(0, lacking - lift));
    return gap <= gapDownTo(TITLE_MENU_FRAME_PX + TITLE_MENU_PRIMARY_MIN_BOTTOM_PX) + lift ? { gap, lift } : null;
  }
  const most = gapDownTo(TITLE_MENU_INSET_PX);
  if (row.placement === 'field-bottom') {
    const underField = Math.max(field.bottom, screen.bottom) + TITLE_MENU_BELOW_GAP_PX - row.rect.bottom;
    return underField <= most ? { gap: underField, lift: 0 } : null;
  }
  const gap = Math.min(usual, most);
  return gap >= TITLE_MENU_COLUMN_GAP_PX ? { gap, lift: 0 } : null;
}

export interface PrimaryAsideInput extends Pick<TitleMenuPlacementInput, 'field' | 'screen' | 'demoReserve' | 'avoid'> {
  /** The row as placed without the framed button. */
  row: TitleMenuPlacementResult;
  /** The whole page: the button may leave the field and its column. */
  page: TitleMenuRect;
  /** The framed button's width. */
  width: number;
}

/**
 * The framed button's box in the free room at the row's right: on the field
 * where it fits there whole, else outside the field, never across its frame.
 * Level with the row's middle, or just above or below what is in the way there
 * as long as it stays beside the row. Null when there is no such room.
 */
export function primaryAside({ row, field, screen, demoReserve, avoid, page, width }: PrimaryAsideInput): TitleMenuRect | null {
  const besideRow = row.rect.right + TITLE_MENU_BUTTON_GAP_PX;
  const underField = row.placement === 'below-field';
  const onField = besideRow + width <= field.right - TITLE_MENU_BUTTON_GAP_PX;
  const left = onField || underField ? besideRow : field.right + TITLE_MENU_BUTTON_GAP_PX;
  const right = left + width;
  if (right > page.right - TITLE_MENU_INSET_PX + EPSILON) return null;

  const inTheWay = [...avoid, screen, demoReserve, ...(underField ? [field] : [])].filter(
    (r) => !isEmpty(r) && r.left < right && left < r.right
  );
  const height = TITLE_MENU_PRIMARY_HEIGHT_PX;
  const level = (row.rect.top + row.rect.bottom - height) / 2;
  const tops = [level, ...inTheWay.flatMap((r) => [r.top - TITLE_MENU_BELOW_GAP_PX - height, r.bottom + TITLE_MENU_BELOW_GAP_PX])]
    .filter((top) => Math.abs(top - level) <= height / 2)
    .sort((a, b) => Math.abs(a - level) - Math.abs(b - level));
  for (const top of tops) {
    const rect = { left, top, right, bottom: top + height };
    if (top < page.top + TITLE_MENU_INSET_PX || rect.bottom > page.bottom - TITLE_MENU_INSET_PX) continue;
    if (!inTheWay.some((r) => rectsOverlap(rect, r))) return rect;
  }
  return null;
}

export interface TitleMenuOptions {
  /** #canvas-wrap: the field's own box, and the row's parent. */
  anchor: HTMLElement;
  /** #screen: the title text the row sits under. */
  getScreen: () => HTMLElement;
  /** The DEMO tag: its corner is kept free, and it moves to the top-left corner when the row takes the bottom edge. */
  getDemoLabel: () => HTMLElement;
  /** Puts the DEMO tag in the field's top-left (true) or bottom-left (false) corner. */
  placeDemoLabel: (atTop: boolean) => void;
  /** The part of the page shown unclipped (#game-root's box within the screen). */
  getVisibleRect: () => TitleMenuRect;
  /** What the row must not cover (see TitleMenuPlacementInput.avoid). */
  getAvoidRects: () => TitleMenuRect[];
  /** Lets the framed button show outside getVisibleRect() (true), or has the page clip there again. */
  setUnclipped: (unclipped: boolean) => void;
}

const SHAPES: readonly TitleMenuShape[] = ['row', 'compact-row', 'column'];
const STYLE_ID = 'title-menu-style';

function toRect(r: DOMRect): TitleMenuRect {
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
}

export class TitleMenu {
  private readonly options: TitleMenuOptions;
  private readonly row: HTMLDivElement;
  // Between the row and the framed button, and around that one under the row:
  // takes the presses there.
  private readonly primaryGround: HTMLDivElement;
  private buttons: HTMLButtonElement[] = [];
  private primary: HTMLButtonElement | null = null;
  /** The framed button's own text size. */
  private primaryFontSize = '';
  private hidden = false;
  private unclipped = false;
  private beforeMeasure: () => void = () => {};
  private shown = false;
  private lastKey: string | null = null;

  constructor(options: TitleMenuOptions) {
    this.options = options;
    const row = document.createElement('div');
    row.id = 'title-menu';
    row.style.position = 'absolute';
    row.style.left = '50%';
    row.style.transform = 'translateX(-50%)';
    row.style.width = 'max-content';
    row.style.display = 'none';
    row.style.alignItems = 'center';
    row.style.justifyContent = 'center';
    row.style.pointerEvents = 'auto';
    row.style.touchAction = 'manipulation';
    row.style.zIndex = '5';
    // A press on the row itself, between or around its buttons, stops here:
    // the field beneath never sees it.
    row.addEventListener('pointerdown', (event) => {
      if (event.target === row || event.target === ground) event.preventDefault();
    });
    const ground = document.createElement('div');
    ground.style.position = 'absolute';
    ground.style.display = 'none';
    row.appendChild(ground);
    options.anchor.appendChild(row);
    this.row = row;
    this.primaryGround = ground;
    if (!document.getElementById(STYLE_ID)) {
      const style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent =
        `#title-menu button:focus-visible { outline: ${TITLE_MENU_FOCUS_OUTLINE_PX}px solid ${HUD_ACCENT_COLOR}; ` +
        `outline-offset: ${TITLE_MENU_FOCUS_OUTLINE_PX}px; }`;
      document.head.appendChild(style);
    }
  }

  getElement(): HTMLDivElement {
    return this.row;
  }

  /**
   * The row's buttons, left to right: they are moved into it in this order
   * and given its look. `beforeMeasure` runs once their size is set and
   * before the row is measured (the MODE toggle reserves its longer label's
   * width).
   */
  setButtons(buttons: HTMLButtonElement[], beforeMeasure: () => void): void {
    this.buttons = buttons;
    this.beforeMeasure = beforeMeasure;
    for (const button of buttons) {
      const s = button.style;
      s.position = 'static';
      s.flex = '0 0 auto';
      s.boxSizing = 'border-box';
      s.font = HUD_FONT;
      s.color = HUD_ACCENT_COLOR;
      s.background = 'transparent';
      s.border = '0';
      s.borderRadius = '0';
      s.textDecorationLine = 'underline';
      s.textDecorationThickness = `${TITLE_MENU_UNDERLINE_THICKNESS_PX}px`;
      s.textUnderlineOffset = `${TITLE_MENU_UNDERLINE_OFFSET_PX}px`;
      s.whiteSpace = 'nowrap';
      s.cursor = 'pointer';
      s.userSelect = 'none';
      s.pointerEvents = 'auto';
      this.row.appendChild(button);
    }
    this.lastKey = null;
  }

  /** The framed button, after the others. It brings its own look; the menu gives it its place and side padding. */
  setPrimaryButton(button: HTMLButtonElement): void {
    this.primary = button;
    this.primaryFontSize = button.style.fontSize;
    button.style.flex = '0 0 auto';
    button.style.pointerEvents = 'auto';
    this.row.appendChild(button);
    this.lastKey = null;
  }

  /** Takes the whole menu off the screen (true) until it is given back (false), whatever its buttons show. */
  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    this.shown = false;
    // The title text may have been written anew meanwhile.
    this.lastKey = null;
    if (hidden) this.hideRow();
  }

  private hideRow(): void {
    this.row.style.display = 'none';
    this.setUnclipped(false);
    // The element shows the other screens' text too, in the field's middle.
    this.liftScreen(0);
  }

  // The title text `px` above the field's middle.
  private liftScreen(px: number): void {
    this.options.getScreen().style.top = px > 0 ? `calc(50% - ${px}px)` : '50%';
  }

  private setUnclipped(unclipped: boolean): void {
    if (unclipped === this.unclipped) return;
    this.unclipped = unclipped;
    this.options.setUnclipped(unclipped);
  }

  /**
   * While the ranking list is open its buttons take no mouse or touch press;
   * the row itself still does, so none reaches the field beneath.
   */
  setPointerBlocked(blocked: boolean): void {
    for (const button of this.primary ? [...this.buttons, this.primary] : this.buttons) button.style.pointerEvents = blocked ? 'none' : 'auto';
  }

  /**
   * Once per rendered frame, after the title text is written: shows the row
   * while any of its buttons shows, and places it again when it has just
   * shown or the title text (`screenKey`) has changed.
   */
  sync(screenKey: string): void {
    if (this.hidden) return;
    const shown = this.buttons.some((b) => b.style.display !== 'none');
    if (!shown) {
      if (this.shown) {
        this.shown = false;
        this.hideRow();
      }
      return;
    }
    if (!this.shown || screenKey !== this.lastKey) {
      this.shown = true;
      this.lastKey = screenKey;
      this.layout();
    }
  }

  /** Places the row for the field and the title text as they are now (a resize calls it). */
  layout(): void {
    if (this.hidden || !this.buttons.some((b) => b.style.display !== 'none')) return;
    this.shown = true;
    this.row.style.display = 'flex';
    // First without the framed button, which then goes under the row as it is.
    this.liftScreen(0);
    this.placePrimary('below', 0);
    const { result: row, field, screen, demoReserve } = this.placeRow();
    this.setUnclipped(false);
    const { primary } = this;
    if (!primary || primary.style.display === 'none') return;
    const visible = this.options.getVisibleRect();
    const avoid = this.options.getAvoidRects();
    const page = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
    // Smaller where only its width is in the way.
    for (const compact of [false, true]) {
      this.sizePrimary(compact);
      const below = primaryGapBelow({ row, field, screen, visible, avoid, width: primary.getBoundingClientRect().width });
      if (below === null) continue;
      this.placePrimary('below', below.gap);
      this.liftScreen(below.lift);
      this.row.style.top = `${row.rect.top - field.top - below.lift}px`;
      if (rectsOverlap(toRect(primary.getBoundingClientRect()), demoReserve)) this.options.placeDemoLabel(true);
      return;
    }
    for (const compact of [false, true]) {
      this.sizePrimary(compact);
      const rect = primaryAside({ row, field, screen, demoReserve, avoid, page, width: primary.getBoundingClientRect().width });
      if (rect === null) continue;
      this.placePrimaryAside(rect);
      this.setUnclipped(!rectInside(rect, visible));
      return;
    }
    this.placePrimary('beside', 0);
    if (this.placeRow().shape === 'column') primary.dataset.placement = 'stacked';
  }

  // Shapes and places the row for the buttons in it now.
  private placeRow(): {
    shape: TitleMenuShape;
    result: TitleMenuPlacementResult;
    field: TitleMenuRect;
    screen: TitleMenuRect;
    demoReserve: TitleMenuRect;
  } {
    const field = toRect(this.options.anchor.getBoundingClientRect());
    const room = field.right - field.left - TITLE_MENU_INSET_PX * 2;
    let shape: TitleMenuShape = 'column';
    let width = 0;
    for (shape of SHAPES) {
      this.applyShape(shape, TITLE_MENU_MIN_TARGET_PX);
      width = this.row.getBoundingClientRect().width;
      if (width <= room + EPSILON) break;
    }
    const targetHeight = this.row.getBoundingClientRect().height;
    this.applyMinHeight(0);
    const edgeHeight = this.row.getBoundingClientRect().height;

    this.options.placeDemoLabel(false);
    const demoReserve = this.measureDemoLabel();
    const screen = toRect(this.options.getScreen().getBoundingClientRect());
    const result = placeTitleMenu({
      field,
      screen,
      demoReserve,
      visible: this.options.getVisibleRect(),
      avoid: this.options.getAvoidRects(),
      width,
      targetHeight,
      edgeHeight,
    });
    if (result.placement !== 'field-bottom') this.applyMinHeight(TITLE_MENU_MIN_TARGET_PX);
    this.row.style.top = `${result.rect.top - field.top}px`;
    this.options.placeDemoLabel(result.placement === 'field-bottom');
    return { shape, result, field, screen, demoReserve };
  }

  // Puts the framed button under the row, out of its flow so that the row
  // keeps its own box, or into the row after the others.
  private placePrimary(placement: 'below' | 'beside', gap: number): void {
    const { primary, primaryGround: ground } = this;
    if (!primary) return;
    const below = placement === 'below';
    primary.dataset.placement = placement;
    primary.style.position = below ? 'absolute' : 'static';
    primary.style.top = below ? `calc(100% + ${gap}px)` : '';
    primary.style.left = below ? '50%' : '';
    primary.style.transform = below ? 'translateX(-50%)' : '';
    ground.style.display = below && primary.style.display !== 'none' ? 'block' : 'none';
    ground.style.top = '100%';
    ground.style.left = '0';
    ground.style.width = '100%';
    ground.style.height = `${gap + TITLE_MENU_PRIMARY_HEIGHT_PX}px`;
  }

  // Puts the framed button at `rect`, at the row's right and out of its flow.
  private placePrimaryAside(rect: TitleMenuRect): void {
    const { primary, primaryGround: ground } = this;
    if (!primary) return;
    const row = this.row.getBoundingClientRect();
    const top = `${rect.top - row.top}px`;
    primary.dataset.placement = 'aside';
    primary.style.position = 'absolute';
    primary.style.top = top;
    primary.style.left = `${rect.left - row.left}px`;
    primary.style.transform = '';
    ground.style.display = 'block';
    ground.style.top = top;
    ground.style.left = '100%';
    ground.style.width = `${rect.left - row.right}px`;
    ground.style.height = `${TITLE_MENU_PRIMARY_HEIGHT_PX}px`;
  }

  private sizePrimary(compact: boolean): void {
    if (!this.primary) return;
    this.primary.style.fontSize = compact ? `${TITLE_MENU_FONT_PX}px` : this.primaryFontSize;
    this.primary.style.padding = `0 ${compact ? TITLE_MENU_PRIMARY_COMPACT_PADDING_X_PX : TITLE_MENU_PRIMARY_PADDING_X_PX}px`;
  }

  private applyShape(shape: TitleMenuShape, minHeight: number): void {
    const compact = shape !== 'row';
    if (this.primary?.style.position === 'static') this.sizePrimary(compact);
    this.row.style.flexDirection = shape === 'column' ? 'column' : 'row';
    this.row.style.gap = `${shape === 'row' ? TITLE_MENU_BUTTON_GAP_PX : shape === 'compact-row' ? TITLE_MENU_COMPACT_BUTTON_GAP_PX : TITLE_MENU_COLUMN_GAP_PX}px`;
    for (const button of this.buttons) {
      button.style.fontSize = `${compact ? TITLE_BUTTON_COMPACT_FONT_PX : TITLE_MENU_FONT_PX}px`;
      button.style.padding = `${TITLE_MENU_PADDING_Y_PX}px ${compact ? 0 : TITLE_MENU_PADDING_X_PX}px`;
    }
    this.applyMinHeight(minHeight);
    this.beforeMeasure();
  }

  private applyMinHeight(px: number): void {
    for (const button of this.buttons) button.style.minHeight = `${px}px`;
  }

  // The DEMO tag's box in its bottom-left corner, measured unseen when it is
  // not showing.
  private measureDemoLabel(): TitleMenuRect {
    const label = this.options.getDemoLabel();
    if (label.style.display !== 'none') return toRect(label.getBoundingClientRect());
    const { display, visibility } = label.style;
    label.style.visibility = 'hidden';
    label.style.display = 'block';
    const rect = toRect(label.getBoundingClientRect());
    label.style.display = display;
    label.style.visibility = visibility;
    return rect;
  }
}
