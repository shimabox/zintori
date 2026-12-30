// The result of a versus match over the board: who won, both shares, why,
// the lines stopped, the record at this strength, and RETRY / CHANGE LEVEL /
// TITLE, with POST TO X beside them after a win. It takes no key itself: a
// key or a tap on the field retries through the game's own input
// (controller.ts), and a focused button takes its own.
import { HUD_ACCENT_COLOR, HUD_FONT, HUD_TEXT_COLOR } from '../../config';
import { t, type MessageKey } from '../../i18n';
import type { VersusTally } from '../../storage/versusRecord';
import { applySentenceFont, markEnglishOnly } from '../../ui/sentenceFont';
import type { LevelId } from '../core/levels';
import type { MatchResult } from '../core/match';
import { COLOR_STOPPED, PLAYER_COLORS, PLAYER_LIGHT_COLORS } from '../view/theme';
import { panelButton } from './buttons';
import { LEVEL_NAME_KEYS } from './levelSelect';

export interface VersusResultView {
  result: MatchResult;
  /** The time ran out before anyone held half. */
  timeUp: boolean;
  you: number;
  cpu: number;
  stops: number;
  stoppedBy: number;
  level: LevelId;
  tally: Readonly<VersusTally>;
}

/** The line on how the match ended. */
export function resultReasonKey(result: MatchResult, timeUp: boolean): MessageKey {
  if (result === 'draw') return 'versus.why.same';
  if (timeUp) return 'versus.why.time';
  return result === 'win' ? 'versus.why.win' : 'versus.why.lose';
}

const HEADING_STYLE: Readonly<Record<MatchResult, { color: string; glow: string }>> = {
  win: { color: COLOR_STOPPED, glow: COLOR_STOPPED },
  lose: { color: PLAYER_LIGHT_COLORS[2], glow: PLAYER_COLORS[2] },
  draw: { color: HUD_TEXT_COLOR, glow: HUD_ACCENT_COLOR },
};

const MIN_WIDTH_PX = 320;
/** Kept from the screen's edges. */
const SCREEN_MARGIN_PX = 4;
/** In the middle, the panel leaves this much of the field free at one side, or it is moved. */
const MIN_ROOM_PX = 27;
/** The part of the field a moved panel leaves free, so a finger can tap it. */
const TAP_ROOM_PX = 44;
/** Between the sides of a panel made narrower and what is in it. */
const NARROW_PADDING_PX = 8;
/** Between a label and its value in a panel made narrower. */
const NARROW_COLUMN_GAP_PX = 10;

type Size = Pick<DOMRect, 'width' | 'height'>;
type Edges = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>;
type Spot = Pick<DOMRect, 'left' | 'top'>;

interface Placing {
  spot: Spot;
  /** Out of the middle of the field. */
  moved: boolean;
  /** The widest strip of the field left free there, up to TAP_ROOM_PX. */
  room: number;
}

/**
 * Where the panel goes: the middle of the field, kept on the screen. Where
 * that leaves less than MIN_ROOM_PX of the field free on every side, it moves
 * sideways until TAP_ROOM_PX show, or up or down where that shows more of it;
 * of two ways as good, the one off the SOUND button, then the shorter.
 */
export function placeResult(field: Edges, panel: Size, screen: Size, soundButton: Edges): Spot {
  return placing(field, panel, screen, soundButton).spot;
}

/**
 * The width to make the panel, where at its own width no place leaves
 * TAP_ROOM_PX of the field free: what the screen has beside that much of the
 * field, at the side with more. Null where the panel keeps its width.
 */
export function narrowResultWidth(field: Edges, panel: Size, screen: Size, soundButton: Edges): number | null {
  const { moved, room } = placing(field, panel, screen, soundButton);
  if (!moved || room >= TAP_ROOM_PX) return null;
  const beside = Math.max(field.right - TAP_ROOM_PX, screen.width - field.left - TAP_ROOM_PX) - SCREEN_MARGIN_PX;
  return beside < panel.width ? Math.max(0, beside) : null;
}

function placing(field: Edges, panel: Size, screen: Size, soundButton: Edges): Placing {
  const spot = (left: number, top: number): Spot => ({
    left: Math.max(SCREEN_MARGIN_PX, Math.min(left, screen.width - panel.width - SCREEN_MARGIN_PX)),
    top: Math.max(SCREEN_MARGIN_PX, Math.min(top, screen.height - panel.height - SCREEN_MARGIN_PX)),
  });
  // The boxes are fractions of a pixel: equal means equal to a hundredth.
  const round = (px: number): number => Math.round(px * 100) / 100;
  /** The widest strip of the field left free, up to what is needed. */
  const room = ({ left, top }: Spot): number =>
    Math.min(
      TAP_ROOM_PX,
      round(Math.max(left - field.left, field.right - left - panel.width, top - field.top, field.bottom - top - panel.height))
    );
  const middle = spot((field.left + field.right - panel.width) / 2, (field.top + field.bottom - panel.height) / 2);
  if (room(middle) >= MIN_ROOM_PX) return { spot: middle, moved: false, room: room(middle) };

  const hidesSound = ({ left, top }: Spot): number =>
    Number(
      left < soundButton.right &&
        soundButton.left < left + panel.width &&
        top < soundButton.bottom &&
        soundButton.top < top + panel.height
    );
  const moved = ({ left, top }: Spot): number => round(Math.abs(left - middle.left) + Math.abs(top - middle.top));
  const better = (a: Spot, b: Spot): Spot =>
    (room(a) - room(b) || hidesSound(b) - hidesSound(a) || moved(b) - moved(a)) >= 0 ? a : b;
  const sideways = better(
    spot(field.left + TAP_ROOM_PX, middle.top),
    spot(field.right - TAP_ROOM_PX - panel.width, middle.top)
  );
  const upOrDown = better(
    spot(middle.left, field.top + TAP_ROOM_PX),
    spot(middle.left, field.bottom - TAP_ROOM_PX - panel.height)
  );
  const spotMoved = room(upOrDown) > room(sideways) ? upOrDown : sideways;
  return { spot: spotMoved, moved: true, room: room(spotMoved) };
}

export interface VersusResultActions {
  onRetry: () => void;
  onChangeLevel: () => void;
  onTitle: () => void;
  /** POST TO X, offered after a win only; null offers it never. */
  onShare: (() => void) | null;
}

export class VersusResultPanel {
  private readonly el = document.createElement('div');
  private readonly heading = document.createElement('h2');
  private readonly you = document.createElement('span');
  private readonly cpu = document.createElement('span');
  private readonly shares = document.createElement('div');
  private readonly why = document.createElement('p');
  private readonly stops: HTMLElement;
  private readonly stoppedBy: HTMLElement;
  private readonly recordLabel: HTMLElement;
  private readonly record: HTMLElement;
  private readonly list = document.createElement('dl');
  /** The row under RETRY: CHANGE LEVEL, TITLE and, after a win, POST TO X. */
  private readonly others = document.createElement('div');
  private readonly changeLevel: HTMLButtonElement;
  private readonly title: HTMLButtonElement;
  private readonly share: HTMLButtonElement | null;
  private readonly hint = document.createElement('p');
  private shown = false;
  /** The result shown is a win to post. */
  private shareOffered = false;

  constructor(actions: VersusResultActions) {
    const el = this.el;
    el.id = 'versus-result';
    el.style.position = 'fixed';
    el.style.display = 'none';
    el.style.flexDirection = 'column';
    el.style.boxSizing = 'border-box';
    el.style.maxWidth = `calc(100vw - ${SCREEN_MARGIN_PX * 2}px)`;
    el.style.maxHeight = `calc(100vh - ${SCREEN_MARGIN_PX * 2}px)`;
    el.style.overflow = 'auto';
    el.style.background = 'rgba(10, 14, 39, 0.92)';
    el.style.border = `1px solid ${HUD_ACCENT_COLOR}`;
    el.style.borderRadius = '8px';
    el.style.boxShadow = `0 0 16px ${HUD_ACCENT_COLOR}`;
    el.style.color = HUD_TEXT_COLOR;
    el.style.font = HUD_FONT;
    el.style.lineHeight = '1.3';
    el.style.textAlign = 'center';
    el.style.textShadow = `0 0 8px ${HUD_ACCENT_COLOR}`;
    el.style.userSelect = 'none';
    el.style.zIndex = '10';
    markEnglishOnly(el);

    this.heading.id = 'versus-result-heading';
    this.heading.style.lineHeight = '1.15';
    applySentenceFont(this.heading);

    this.shares.style.display = 'flex';
    this.shares.style.justifyContent = 'center';
    this.shares.style.gap = '22px';
    this.shares.style.fontWeight = 'bold';
    this.you.id = 'versus-result-you';
    this.you.style.color = PLAYER_LIGHT_COLORS[1];
    this.you.style.textShadow = `0 0 8px ${PLAYER_COLORS[1]}`;
    this.cpu.id = 'versus-result-cpu';
    this.cpu.style.color = PLAYER_LIGHT_COLORS[2];
    this.cpu.style.textShadow = `0 0 8px ${PLAYER_COLORS[2]}`;
    this.shares.append(this.you, this.cpu);

    this.why.id = 'versus-result-why';
    this.why.style.fontSize = '14px';
    applySentenceFont(this.why);

    const list = this.list;
    list.style.display = 'grid';
    list.style.gridTemplateColumns = 'auto max-content';
    list.style.flexDirection = 'column';
    list.style.gap = '4px 18px';
    list.style.margin = '4px 0';
    list.style.fontSize = '14px';
    list.style.lineHeight = '1.5';
    list.style.textAlign = 'start';
    applySentenceFont(list);
    const row = (id: string): [HTMLElement, HTMLElement] => {
      // No box of its own while the list is a grid: the label and the value are its cells.
      const line = document.createElement('div');
      line.style.display = 'contents';
      line.style.justifyContent = 'space-between';
      line.style.columnGap = `${NARROW_COLUMN_GAP_PX}px`;
      const label = document.createElement('dt');
      const value = document.createElement('dd');
      value.id = id;
      value.style.flex = 'none';
      value.style.fontWeight = 'bold';
      value.style.textAlign = 'end';
      value.style.fontVariantNumeric = 'tabular-nums';
      line.append(label, value);
      list.appendChild(line);
      return [label, value];
    };
    const [stopsLabel, stops] = row('versus-result-stops');
    stopsLabel.textContent = t('versus.stops');
    this.stops = stops;
    const [stoppedByLabel, stoppedBy] = row('versus-result-stopped-by');
    stoppedByLabel.textContent = t('versus.stoppedBy');
    this.stoppedBy = stoppedBy;
    [this.recordLabel, this.record] = row('versus-result-record');

    const retry = panelButton('versus-retry', t('versus.retry'), actions.onRetry, true);
    this.others.style.display = 'flex';
    this.changeLevel = panelButton('versus-change-level', t('versus.changeLevel'), actions.onChangeLevel);
    this.title = panelButton('versus-title', t('versus.title'), actions.onTitle);
    this.share = actions.onShare && panelButton('versus-share', t('versus.share'), actions.onShare);
    this.others.append(this.changeLevel, this.title);
    if (this.share) this.others.append(this.share);

    this.hint.id = 'versus-result-hint';
    this.hint.textContent = t('gameOver.hintRetry');
    this.hint.style.fontSize = '11px';
    this.hint.style.opacity = '0.75';
    applySentenceFont(this.hint);

    el.append(this.heading, this.shares, this.why, list, retry, this.others, this.hint);
    // On the page itself: a phone's field is lower than the panel.
    document.body.appendChild(el);
  }

  isShown(): boolean {
    return this.shown;
  }

  show(view: VersusResultView): void {
    this.shown = true;
    this.heading.textContent = t(`versus.result.${view.result}`);
    const { color, glow } = HEADING_STYLE[view.result];
    this.heading.style.color = color;
    this.heading.style.textShadow = `0 0 12px ${glow}`;
    this.you.textContent = `${t('versus.you')} ${view.you}%`;
    this.cpu.textContent = `${t('versus.cpu')} ${view.cpu}%`;
    this.why.textContent = t(resultReasonKey(view.result, view.timeUp));
    this.stops.textContent = String(view.stops);
    this.stoppedBy.textContent = String(view.stoppedBy);
    this.recordLabel.textContent = t('versus.record', t(LEVEL_NAME_KEYS[view.level]));
    const { win, lose, draw } = view.tally;
    this.record.textContent = win + lose + draw > 0 ? t('versus.tally', win, lose, draw) : t('versus.noGames');
    this.shareOffered = this.share !== null && view.result === 'win';
    this.el.style.display = 'flex';
  }

  hide(): void {
    if (!this.shown) return;
    this.shown = false;
    this.el.style.display = 'none';
    if (this.el.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  }

  /**
   * Puts the panel over the field (see placeResult()). `small`: the tighter
   * layout, without the line on keys. Where the screen is too narrow for the
   * panel beside a finger's width of the field, the panel is made narrower:
   * its text as large and its buttons as tall, with less around them.
   */
  place(field: DOMRect, small: boolean, soundButton: DOMRect): void {
    const el = this.el;
    const screen = { width: window.innerWidth, height: window.innerHeight };
    this.layOut(small, null);
    const narrow = narrowResultWidth(field, el.getBoundingClientRect(), screen, soundButton);
    if (narrow !== null) this.layOut(small, narrow);
    const { left, top } = placeResult(field, el.getBoundingClientRect(), screen, soundButton);
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  }

  /** Sizes the panel, at the screen's corner: `narrow` wide (CSS px) or, with null, as wide as it likes. */
  private layOut(small: boolean, narrow: number | null): void {
    const el = this.el;
    el.style.padding = `${small ? 10 : 18}px ${narrow !== null ? NARROW_PADDING_PX : small ? 16 : 26}px`;
    el.style.gap = narrow !== null ? '4px' : small ? '5px' : '8px';
    // Narrow, it is still as wide as its buttons' labels and its longest word.
    el.style.width = narrow !== null ? `${narrow}px` : '';
    el.style.minWidth = narrow !== null ? 'min-content' : `${Math.min(MIN_WIDTH_PX, window.innerWidth - SCREEN_MARGIN_PX * 2)}px`;
    // Each label then has its own line's width, whatever the longest value takes, and breaks between its words.
    this.list.style.display = narrow !== null ? 'flex' : 'grid';
    this.list.style.margin = narrow !== null ? '0' : '4px 0';
    for (const line of this.list.children) {
      (line as HTMLElement).style.display = narrow !== null ? 'flex' : 'contents';
      (line.firstElementChild as HTMLElement).style.wordBreak = narrow !== null ? 'keep-all' : '';
    }
    this.layOutOthers(small, narrow !== null);
    this.heading.style.fontSize = small ? '24px' : '32px';
    this.shares.style.fontSize = small ? '17px' : '20px';
    this.hint.style.display = small ? 'none' : '';
    // From the corner, so its last place does not narrow it.
    el.style.left = '0';
    el.style.top = '0';
  }

  /**
   * Two buttons share the row evenly. Three are as wide as their labels need,
   * closer together in the small layout, so the panel is no larger for the
   * third there. In a row still too narrow CHANGE LEVEL breaks into two lines
   * before another label does, which a button is tall enough for.
   */
  private layOutOthers(small: boolean, narrow: boolean): void {
    const { others, changeLevel, title, share, shareOffered: three } = this;
    const tight = three && small;
    others.style.gap = tight ? '6px' : '10px';
    if (share) share.style.display = three ? '' : 'none';
    for (const button of [changeLevel, title, ...(share ? [share] : [])]) {
      button.style.flex = three ? `1 ${button === changeLevel ? 1000 : 1} auto` : '1 1 0';
      button.style.minWidth = three || narrow ? 'min-content' : '0';
      button.style.whiteSpace = three ? 'normal' : 'nowrap';
      button.style.padding = tight ? '2px 5px' : '4px 8px';
    }
  }
}
