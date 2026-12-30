// Where the hint line of a versus match goes on a field too small to hold it:
// beside the field — below it or above it, as it would be at the field's
// bottom or top — clear of the touch controls, the HUD and the buttons. Where
// nothing is free above the field, the line for its top goes next to the
// field's upper part, at its left or its right. The line is the game's own
// (src/ui/hintBar.ts), which shows it over the field; this tells whether it
// would cover the marker there, moves it beside the field and puts it back as
// it was. With it goes, in a line of its own, a sentence that would be drawn
// on the field too small to read.
import { TOUCH_DPAD_HIT_MARGIN } from '../../config';
import { BOARD_HEIGHT } from '../core/rules';

/**
 * On a field shown narrower than this (CSS px) the sentence on the goal,
 * drawn on the board, is too small to read: it goes with a hint line beside
 * the field.
 */
export const GOAL_BESIDE_BELOW_PX = 170;
/** Kept between the line and the field. */
const FIELD_GAP_PX = 6;
/** Kept between the line and anything else, and from the screen's edges. */
const GAP_PX = 4;
/** Between the two lines beside the field. */
const LINE_GAP_PX = 4;
/** What the line keeps off, where it is shown. */
const KEEP_OFF = '#touch-dpad, #touch-draw-buttons, #pause-button, #title-button, #mute-button, #versus-hud, #versus-gauge';

type Size = Pick<DOMRect, 'width' | 'height'>;
type Edges = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>;
type Rows = Pick<DOMRect, 'top' | 'bottom'>;
/** Next to the field's upper part, at one side of it. */
export type HintFlank = 'left' | 'right';
export type HintSide = 'below' | 'above' | HintFlank;
/** Where the game's own line is over the field (its data-position). */
export type HintPosition = 'top' | 'bottom';

const isFlank = (side: HintSide): side is HintFlank => side === 'left' || side === 'right';

/**
 * Whether a line over the field from `line.top` to `line.bottom` covers the
 * marker on one of the board's `rows`, wherever it is along the row. `reach`:
 * how far the marker reaches from the middle of its cell (CSS px).
 */
export function coversMarker(line: Rows, field: Rows, rows: readonly number[], reach: number): boolean {
  const cell = (field.bottom - field.top) / BOARD_HEIGHT;
  return rows.some((row) => {
    const middle = field.top + (row + 0.5) * cell;
    return line.top < middle + reach && middle - reach < line.bottom;
  });
}

/**
 * The sides to try beside the field, first the one the line is at over it.
 * The line for the field's top goes, before it goes below the field, next to
 * the field's upper part at `flank`.
 */
export function hintSides(position: HintPosition, flank: HintFlank): readonly HintSide[] {
  return position === 'top' ? ['above', flank, 'below'] : ['below', 'above'];
}

/** The side of the field with more room next to it; the right where both have as much. */
export function widerFlank(field: Edges, screen: Size, others: readonly Edges[]): HintFlank {
  const width = (flank: HintFlank): number => {
    const room = hintRoom(flank, field, screen, others);
    return room.right - room.left;
  };
  return width('left') > width('right') ? 'left' : 'right';
}

/**
 * The room next to the field at one side of it: the field's rows, from the
 * field to the edge of the screen — or to the nearest of `others` that
 * reaches into those rows there.
 */
function flankRoom(flank: HintFlank, field: Edges, screen: Size, others: readonly Edges[]): Edges {
  const room = {
    left: flank === 'left' ? GAP_PX : field.right + FIELD_GAP_PX,
    right: flank === 'left' ? field.left - FIELD_GAP_PX : screen.width - GAP_PX,
    top: field.top,
    bottom: field.bottom,
  };
  for (const other of others) {
    if (other.bottom <= room.top || room.bottom <= other.top) continue;
    if (other.right <= room.left || room.right <= other.left) continue;
    if (flank === 'left') room.left = Math.max(room.left, other.right);
    else room.right = Math.min(room.right, other.left);
  }
  return room;
}

/**
 * The room for the line on one side of the field: as wide as the screen has
 * free there, from the field on — or, where something sits right above or
 * below the field's middle (the HUD line), from beyond that. Next to the
 * field, at its left or right: the field's rows, as far as nothing reaches
 * into them. Without room, its edges cross. `others`: what the line keeps
 * off, each box with its gap.
 */
export function hintRoom(side: HintSide, field: Edges, screen: Size, others: readonly Edges[]): Edges {
  if (isFlank(side)) return flankRoom(side, field, screen, others);
  const middle = (field.left + field.right) / 2;
  const room = {
    left: GAP_PX,
    right: screen.width - GAP_PX,
    top: side === 'below' ? field.bottom + FIELD_GAP_PX : GAP_PX,
    bottom: side === 'below' ? screen.height - GAP_PX : field.top - FIELD_GAP_PX,
  };
  const beside = others.filter((other) => !(other.left < middle && middle < other.right));
  for (const other of others) {
    if (beside.includes(other)) continue;
    if (side === 'below' && other.bottom > field.bottom) room.top = Math.max(room.top, other.bottom);
    if (side === 'above' && other.top < field.top) room.bottom = Math.min(room.bottom, other.top);
  }
  for (const other of beside) {
    if (other.bottom <= room.top || room.bottom <= other.top) continue;
    if (other.right <= middle) room.left = Math.max(room.left, other.right);
    else room.right = Math.min(room.right, other.left);
  }
  return room;
}

/**
 * The line's place in `room`: under (or over) the field's middle, moved
 * sideways to stay in the room, next to the field. At the field's left or
 * right: next to it, its top at the field's — as long as its middle is in the
 * field's upper half, or it would not be at the top. Null where it does not
 * fit.
 */
export function placeHint(side: HintSide, field: Edges, room: Edges, line: Size): { left: number; top: number } | null {
  if (line.width > room.right - room.left || line.height > room.bottom - room.top) return null;
  if (isFlank(side)) {
    if (line.height >= field.bottom - field.top) return null;
    return { left: Math.round(side === 'left' ? room.right - line.width : room.left), top: Math.round(field.top) };
  }
  const centered = (field.left + field.right - line.width) / 2;
  return {
    left: Math.round(Math.max(room.left, Math.min(centered, room.right - line.width))),
    top: Math.round(side === 'below' ? room.top : room.bottom - line.height),
  };
}

/** The boxes on screen of what the line keeps off, each with the gap it is owed. */
function keptOff(): Edges[] {
  const boxes: Edges[] = [];
  for (const el of document.querySelectorAll(KEEP_OFF)) {
    const { left, top, right, bottom, width, height } = el.getBoundingClientRect();
    if (width === 0 || height === 0) continue;
    // Around the d-pad, the margin in which a touch still counts as its.
    const gap = el.id === 'touch-dpad' ? TOUCH_DPAD_HIT_MARGIN : GAP_PX;
    boxes.push({ left: left - gap, top: top - gap, right: right + gap, bottom: bottom + gap });
  }
  return boxes;
}

const MOVED = ['left', 'transform', 'maxWidth', 'wordBreak'] as const;
const POSITIONS = ['bottom', 'top'] as const;

/**
 * Moves the shown hint line (`el`, placed by its own top or bottom) beside a
 * small field, and shows a sentence the field is too small for in a line of
 * its own over it.
 */
export class HintBeside {
  private readonly goal = document.createElement('div');
  private goalShown = false;
  private saved: Record<(typeof MOVED)[number], string> | null = null;
  private key = '';
  private coverKey = '';
  private covers = false;

  constructor(private readonly el: HTMLElement) {
    this.goal.id = 'versus-goal-line';
    this.goal.style.display = 'none';
    document.body.appendChild(this.goal);
  }

  /** The sentence given to place() is shown beside the field. */
  showsGoal(): boolean {
    return this.goalShown;
  }

  /**
   * Whether the shown line, over the field where the game's own has it, would
   * cover the marker on a row it is shown for there: at the field's bottom for
   * `rows.bottom`, at its top for `rows.top`. True if it would with any of
   * `texts` — all a match can show — so that the line keeps to one place
   * through a match. `reach`: how far the marker reaches from the middle of
   * its cell (CSS px). Cheap when nothing changed.
   */
  coversMarker(field: DOMRect, texts: readonly string[], rows: Record<HintPosition, readonly number[]>, reach: number): boolean {
    const { el } = this;
    const key = [texts.join('\n'), el.style.fontSize, field.width, field.height, reach].join('|');
    if (key === this.coverKey) return this.covers;
    this.coverKey = key;
    // Measured on the line itself, for a moment as the game's own shows it,
    // at the bottom and at the top; then as it was, before anything is drawn.
    const { top, bottom, left, transform, maxWidth, wordBreak } = el.style;
    const text = el.textContent;
    const offset = top || bottom;
    if (this.saved !== null) for (const name of MOVED) el.style[name] = this.saved[name];
    this.covers = false;
    for (const position of POSITIONS) {
      el.style.top = position === 'top' ? offset : '';
      el.style.bottom = position === 'top' ? '' : offset;
      for (const each of texts) {
        el.textContent = each;
        if (coversMarker(el.getBoundingClientRect(), field, rows[position], reach)) this.covers = true;
      }
    }
    el.textContent = text;
    Object.assign(el.style, { top, bottom, left, transform, maxWidth, wordBreak });
    return this.covers;
  }

  /**
   * Puts the line, as it reads now, beside `field`: below it when the game's
   * own has it at the field's bottom, above it when at the top — or, with no
   * room above, next to the field's upper part where there is more room — or
   * else on the other side; where none has room it stays over the field. `goal`:
   * a sentence to show with it, in a line like it, where both fit. `state`:
   * whatever else changes what is on screen. Cheap when nothing changed.
   */
  place(field: DOMRect, state: string, goal: string | null): void {
    const { el } = this;
    const key = [el.textContent, goal, el.dataset.position, el.style.fontSize, field.left, field.top, field.width, window.innerWidth, window.innerHeight, state].join('|');
    if (key === this.key) return;
    this.restore();
    this.key = key;
    const saved = { left: el.style.left, transform: el.style.transform, maxWidth: el.style.maxWidth, wordBreak: el.style.wordBreak };
    const screen = { width: window.innerWidth, height: window.innerHeight };
    const others = keptOff();
    const sides = hintSides(el.dataset.position === 'top' ? 'top' : 'bottom', widerFlank(field, screen, others));
    for (const withGoal of goal === null ? [false] : [true, false]) {
      for (const side of sides) {
        const room = hintRoom(side, field, screen, others);
        if (room.right <= room.left) continue;
        // From its box's own corner, as wide as the room lets it be.
        el.style.left = '0';
        el.style.transform = 'none';
        el.style.maxWidth = `${room.right - room.left}px`;
        if (isFlank(side)) this.breakForColumn();
        const box = el.getBoundingClientRect();
        const over = withGoal && goal !== null ? this.measureGoal(goal) : null;
        const down = over === null ? 0 : over.height + LINE_GAP_PX;
        const spot = placeHint(side, field, room, { width: Math.max(box.width, over?.width ?? 0), height: box.height + down });
        if (spot !== null) {
          this.goal.style.left = `${spot.left}px`;
          this.goal.style.top = `${spot.top}px`;
          el.style.transform = `translate(${spot.left - box.left}px, ${spot.top + down - box.top}px)`;
          el.dataset.beside = side;
          this.saved = saved;
          this.goalShown = over !== null;
          return;
        }
        this.goal.style.display = 'none';
        for (const name of MOVED) el.style[name] = saved[name];
      }
    }
  }

  /** The line over the field again, as the game's own shows it. */
  restore(): void {
    this.key = '';
    this.goalShown = false;
    this.goal.style.display = 'none';
    if (this.saved === null) return;
    for (const name of MOVED) this.el.style[name] = this.saved[name];
    delete this.el.dataset.beside;
    this.saved = null;
  }

  /**
   * How the line breaks in the narrow column next to the field, where a
   * sentence written without spaces would be cut in the middle of a word:
   * between its phrases, where the browser can tell them; or else only after
   * its commas, where each part between them fits a line; or else as ever.
   */
  private breakForColumn(): void {
    const { el } = this;
    if (CSS.supports('word-break', 'auto-phrase')) {
      el.style.wordBreak = 'auto-phrase';
      return;
    }
    // With its parts kept whole: does one of them stick out of the line?
    const { wordBreak, overflowWrap } = el.style;
    el.style.wordBreak = 'keep-all';
    el.style.overflowWrap = 'normal';
    const text = document.createRange();
    text.selectNodeContents(el);
    const style = window.getComputedStyle(el);
    const edges = [style.paddingLeft, style.paddingRight, style.borderLeftWidth, style.borderRightWidth];
    const inner = el.getBoundingClientRect().width - edges.reduce((sum, edge) => sum + parseFloat(edge), 0);
    if (text.getBoundingClientRect().width > inner + 0.01) el.style.wordBreak = wordBreak;
    el.style.overflowWrap = overflowWrap;
  }

  /** Shows `text` in a line that looks as the hint line does now, at the screen's corner, and returns its box. */
  private measureGoal(text: string): DOMRect {
    const { goal, el } = this;
    goal.style.cssText = el.style.cssText;
    goal.style.position = 'fixed';
    goal.style.top = '0';
    goal.style.bottom = '';
    goal.style.opacity = '1';
    goal.lang = el.lang;
    goal.textContent = text;
    return goal.getBoundingClientRect();
  }
}
