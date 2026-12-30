// The pause screen: an opaque board-sized panel over the field while the live
// run is paused (src/pause.ts), in one of three views (PauseView):
//
// - PAUSED with a RESUME button and how to resume,
// - the same with a TITLE button beside RESUME, where the screen has no other
//   TITLE button to press,
// - the question whether to go back to the Title screen, with its two buttons
//   and nothing else.
//
// With two buttons, and in a match with RESUME alone too, the panel is larger
// than a field too small for what it shows. It hides the field completely — a
// paused run must not be studied with the clock stopped — while the HUD above
// it stays readable, showing the time standing still.
//
// Over everything on the field (the hint line, the effects, the GAME OVER
// modal and the ranking panels never share the screen with it) and under
// HOW TO PLAY. Showing it never moves the keyboard focus: a key pressed
// while a button has the focus is not counted by the game, and a key held
// through the pause must still count when the run resumes.
import {
  COLOR_BACKGROUND,
  COLOR_BORDER,
  HUD_ACCENT_COLOR,
  HUD_FONT,
  HUD_TEXT_COLOR,
  PAUSE_BUTTON_MIN_SIZE_PX,
  PAUSE_OVERLAY_HINT_FONT_COMPACT_PX,
  PAUSE_OVERLAY_HINT_FONT_PX,
  PAUSE_OVERLAY_LEAVE_FONT_COMPACT_PX,
  PAUSE_OVERLAY_LEAVE_FONT_PX,
  PAUSE_OVERLAY_TITLE_FONT_COMPACT_PX,
  PAUSE_OVERLAY_TITLE_FONT_PX,
} from '../config';
import { t } from '../i18n';
import { applySentenceFont, markEnglishOnly } from './sentenceFont';

/** What the panel shows: PAUSED and RESUME, those with TITLE, or the question whether to leave for the Title screen. */
export type PauseView = 'paused' | 'paused-with-title' | 'leave';

export interface PauseOverlayOptions {
  /** Where it is mounted: #canvas-wrap, the field's own box. */
  anchor: HTMLElement;
  /** A touch device: the hint says to tap RESUME rather than press a key. */
  touch: boolean;
  /** RESUME was pressed. */
  onResume: () => void;
  /** TITLE was pressed on the pause screen: asks whether to leave. */
  onTitle: () => void;
  /** The question's answers: leave for the Title screen, or play on. */
  onLeave: () => void;
  onStay: () => void;
}

const PANEL_PADDING_PX = 8;
/** At the sides of a button's label, and where two buttons leave less room for it. */
const BUTTON_PADDING_X_PX = 20;
const BUTTON_PADDING_X_NARROW_PX = 12;

function buildButton(id: string, label: string, onPress: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.id = id;
  button.type = 'button';
  button.textContent = label;
  button.style.font = HUD_FONT;
  button.style.fontSize = '1em';
  button.style.color = HUD_ACCENT_COLOR;
  button.style.background = 'rgba(10, 14, 39, 0.7)';
  button.style.border = `1px solid ${HUD_ACCENT_COLOR}`;
  button.style.borderRadius = '4px';
  button.style.padding = `0 ${BUTTON_PADDING_X_PX}px`;
  button.style.minWidth = `${PAUSE_BUTTON_MIN_SIZE_PX}px`;
  button.style.minHeight = `${PAUSE_BUTTON_MIN_SIZE_PX}px`;
  button.style.whiteSpace = 'nowrap';
  button.style.cursor = 'pointer';
  button.style.touchAction = 'manipulation';
  button.addEventListener('click', () => {
    // The focus goes back to the page, so the next keys reach the game.
    button.blur();
    onPress();
  });
  markEnglishOnly(button);
  return button;
}

function buildActions(buttons: HTMLButtonElement[]): HTMLDivElement {
  const actions = document.createElement('div');
  actions.style.display = 'flex';
  actions.style.gap = '10px';
  actions.append(...buttons);
  return actions;
}

export class PauseOverlay {
  private readonly el: HTMLDivElement;
  private readonly title: HTMLDivElement;
  private readonly resume: HTMLButtonElement;
  private readonly toTitle: HTMLButtonElement;
  private readonly actions: HTMLDivElement;
  private readonly hint: HTMLDivElement;
  private readonly leaveHeading: HTMLDivElement;
  private readonly leaveButtons: HTMLButtonElement[];
  private readonly leaveActions: HTMLDivElement;
  private view: PauseView | null = null;
  private compact: boolean | null = null;
  private growsAlone = false;

  constructor(options: PauseOverlayOptions) {
    const el = document.createElement('div');
    el.id = 'pause-overlay';
    el.style.position = 'absolute';
    el.style.inset = '0';
    el.style.display = 'none';
    el.style.flexDirection = 'column';
    el.style.alignItems = 'center';
    el.style.justifyContent = 'center';
    el.style.boxSizing = 'border-box';
    el.style.padding = `${PANEL_PADDING_PX}px`;
    el.style.overflow = 'hidden';
    el.style.background = COLOR_BACKGROUND;
    el.style.opacity = '1';
    // The field's own frame stays, so the panel reads as the field paused.
    el.style.border = `2px solid ${COLOR_BORDER}`;
    el.style.color = HUD_TEXT_COLOR;
    el.style.font = HUD_FONT;
    // #canvas-wrap's line-height is 0.
    el.style.lineHeight = '1.3';
    el.style.textAlign = 'center';
    el.style.userSelect = 'none';
    el.style.zIndex = '30';
    // A press on the panel is not a press on the field.
    el.addEventListener('pointerdown', (event) => {
      if (event.target === el) event.preventDefault();
    });

    const title = document.createElement('div');
    title.id = 'pause-title';
    title.textContent = t('pause.title');
    title.style.fontWeight = 'bold';
    title.style.letterSpacing = '0.15em';
    title.style.textShadow = `0 0 10px ${HUD_ACCENT_COLOR}, 0 0 20px ${HUD_ACCENT_COLOR}`;
    markEnglishOnly(title);

    this.resume = buildButton('pause-resume', t('pause.resume'), options.onResume);
    this.toTitle = buildButton('pause-title-button', t('pause.toTitle'), options.onTitle);
    this.actions = buildActions([this.resume, this.toTitle]);

    const hint = document.createElement('div');
    hint.id = 'pause-hint';
    hint.textContent = t(options.touch ? 'pause.hint.touch' : 'pause.hint.key');
    hint.style.opacity = '0.9';
    hint.style.maxWidth = '100%';
    applySentenceFont(hint);

    const leaveHeading = document.createElement('div');
    leaveHeading.id = 'leave-heading';
    leaveHeading.textContent = t('leave.heading');
    leaveHeading.style.fontWeight = 'bold';
    leaveHeading.style.textShadow = title.style.textShadow;
    // On a small field it breaks between its words only.
    leaveHeading.style.wordBreak = 'keep-all';
    applySentenceFont(leaveHeading);
    // Leaving is at the left: a second press in the place of the pause
    // screen's TITLE, at the right, is on the button that plays on.
    this.leaveButtons = [
      buildButton('leave-title-button', t('leave.title'), options.onLeave),
      buildButton('leave-resume-button', t('leave.resume'), options.onStay),
    ];
    for (const button of this.leaveButtons) applySentenceFont(button);
    this.leaveActions = buildActions(this.leaveButtons);

    el.append(title, this.actions, hint, leaveHeading, this.leaveActions);
    options.anchor.appendChild(el);
    this.el = el;
    this.title = title;
    this.hint = hint;
    this.leaveHeading = leaveHeading;
    this.setCompact(false);
  }

  /**
   * Shows the panel in `view`, or hides it (null); a no-op unless that
   * changes. A button it takes away loses the focus.
   */
  setView(view: PauseView | null): void {
    if (view === this.view) return;
    this.view = view;
    const leave = view === 'leave';
    for (const part of [this.title, this.hint]) part.style.display = leave ? 'none' : '';
    this.leaveHeading.style.display = leave ? '' : 'none';
    this.actions.style.display = leave ? 'none' : 'flex';
    this.leaveActions.style.display = leave ? 'flex' : 'none';
    this.toTitle.style.display = view === 'paused-with-title' ? '' : 'none';
    this.el.style.display = view === null ? 'none' : 'flex';
    if (leave) {
      this.el.setAttribute('role', 'dialog');
      this.el.setAttribute('aria-labelledby', this.leaveHeading.id);
    } else {
      this.el.removeAttribute('role');
      this.el.removeAttribute('aria-labelledby');
    }
    this.fit();
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && this.el.contains(focused) && focused.getClientRects().length === 0) focused.blur();
  }

  /**
   * Whether the panel grows past a small field with RESUME alone too (see
   * fit()): a match's does, a run's keeps the field's size.
   */
  setGrowsAlone(growsAlone: boolean): void {
    this.growsAlone = growsAlone;
    this.fit();
  }

  /**
   * With two buttons, a small field may not hold them side by side: they take
   * less padding, then go one under the other. The panel still covers the
   * field, and grows below it (or, with no page left there, above it) by what
   * it lacks. RESUME alone leaves the panel the field's size, unless it grows
   * then too (setGrowsAlone()).
   */
  private fit(): void {
    const { el, view } = this;
    const grows = view === 'paused-with-title' || view === 'leave' || (view === 'paused' && this.growsAlone);
    const actions = view === 'leave' ? this.leaveActions : this.actions;
    const buttons = view === 'leave' ? this.leaveButtons : [this.resume, this.toTitle];
    el.style.top = '0';
    el.style.bottom = grows ? 'auto' : '0';
    el.style.minHeight = grows ? '100%' : '';
    el.style.minWidth = '';
    const arrange = (paddingX: number, stacked: boolean) => {
      for (const button of buttons) button.style.padding = `0 ${paddingX}px`;
      actions.style.flexDirection = stacked ? 'column' : 'row';
    };
    arrange(BUTTON_PADDING_X_PX, false);
    if (!grows) return;
    const tooWide = () => actions.scrollWidth > el.clientWidth - PANEL_PADDING_PX * 2;
    if (tooWide()) arrange(BUTTON_PADDING_X_NARROW_PX, false);
    if (tooWide()) arrange(BUTTON_PADDING_X_NARROW_PX, true);
    el.style.minWidth = 'min-content';
    const past = el.getBoundingClientRect().bottom - window.innerHeight;
    if (past > 0) el.style.top = `${-Math.ceil(past)}px`;
  }

  /** Smaller text and room on a small field, so everything stays on the panel. Called whenever the field is resized. */
  setCompact(compact: boolean): void {
    if (compact !== this.compact) this.applyCompact(compact);
    this.fit();
  }

  private applyCompact(compact: boolean): void {
    this.compact = compact;
    this.el.style.gap = compact ? '6px' : '14px';
    this.title.style.fontSize = `${compact ? PAUSE_OVERLAY_TITLE_FONT_COMPACT_PX : PAUSE_OVERLAY_TITLE_FONT_PX}px`;
    for (const button of [this.resume, this.toTitle, ...this.leaveButtons]) button.style.fontSize = compact ? '14px' : '1em';
    this.hint.style.fontSize = `${compact ? PAUSE_OVERLAY_HINT_FONT_COMPACT_PX : PAUSE_OVERLAY_HINT_FONT_PX}px`;
    this.leaveHeading.style.fontSize = `${compact ? PAUSE_OVERLAY_LEAVE_FONT_COMPACT_PX : PAUSE_OVERLAY_LEAVE_FONT_PX}px`;
  }
}
