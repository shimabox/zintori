// The pause screen: an opaque board-sized panel over the field while the live
// run is paused (src/pause.ts), with PAUSED, a RESUME button (and TITLE, where
// leaving is offered; the panel is then larger than a field too small for
// both) and how to resume. It hides the field completely — a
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
  PAUSE_OVERLAY_TITLE_FONT_COMPACT_PX,
  PAUSE_OVERLAY_TITLE_FONT_PX,
} from '../config';
import { t } from '../i18n';
import { applySentenceFont, markEnglishOnly } from './sentenceFont';

export interface PauseOverlayOptions {
  /** Where it is mounted: #canvas-wrap, the field's own box. */
  anchor: HTMLElement;
  /** A touch device: the hint says to tap RESUME rather than press a key. */
  touch: boolean;
  /** RESUME was pressed. */
  onResume: () => void;
  /** TITLE was pressed. The button shows only when setShown() asks for it. */
  onTitle?: () => void;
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

export class PauseOverlay {
  private readonly el: HTMLDivElement;
  private readonly title: HTMLDivElement;
  private readonly resume: HTMLButtonElement;
  private readonly toTitle: HTMLButtonElement;
  private readonly actions: HTMLDivElement;
  private readonly hint: HTMLDivElement;
  private shown = false;
  private withTitle = false;
  private compact: boolean | null = null;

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
    el.appendChild(title);

    const actions = document.createElement('div');
    actions.style.display = 'flex';
    actions.style.gap = '10px';
    const resume = buildButton('pause-resume', t('pause.resume'), options.onResume);
    const toTitle = buildButton('pause-title-button', t('pause.toTitle'), () => options.onTitle?.());
    toTitle.style.display = 'none';
    actions.append(resume, toTitle);
    el.appendChild(actions);

    const hint = document.createElement('div');
    hint.id = 'pause-hint';
    hint.textContent = t(options.touch ? 'pause.hint.touch' : 'pause.hint.key');
    hint.style.opacity = '0.9';
    hint.style.maxWidth = '100%';
    applySentenceFont(hint);
    el.appendChild(hint);

    options.anchor.appendChild(el);
    this.el = el;
    this.title = title;
    this.resume = resume;
    this.toTitle = toTitle;
    this.actions = actions;
    this.hint = hint;
    this.setCompact(false);
  }

  /**
   * Shows or hides the panel, with the TITLE button beside RESUME or without;
   * a no-op unless showing changes. Hiding it takes the focus off its buttons.
   */
  setShown(shown: boolean, withTitle = false): void {
    if (shown === this.shown) return;
    this.shown = shown;
    this.withTitle = withTitle;
    this.toTitle.style.display = withTitle ? '' : 'none';
    this.el.style.display = shown ? 'flex' : 'none';
    this.fit();
    if (!shown && this.el.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  }

  isShown(): boolean {
    return this.shown;
  }

  /**
   * With both buttons, a small field may not hold them side by side: they take
   * less padding, then go one under the other. The panel still covers the
   * field, and grows below it (or, with no page left there, above it) by what
   * it lacks. RESUME alone leaves the panel the field's size.
   */
  private fit(): void {
    const { el, actions } = this;
    const both = this.shown && this.withTitle;
    el.style.top = '0';
    el.style.bottom = both ? 'auto' : '0';
    el.style.minHeight = both ? '100%' : '';
    el.style.minWidth = '';
    const arrange = (paddingX: number, stacked: boolean) => {
      for (const button of [this.resume, this.toTitle]) button.style.padding = `0 ${paddingX}px`;
      actions.style.flexDirection = stacked ? 'column' : 'row';
    };
    arrange(BUTTON_PADDING_X_PX, false);
    if (!both) return;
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
    for (const button of [this.resume, this.toTitle]) button.style.fontSize = compact ? '14px' : '1em';
    this.hint.style.fontSize = `${compact ? PAUSE_OVERLAY_HINT_FONT_COMPACT_PX : PAUSE_OVERLAY_HINT_FONT_PX}px`;
  }
}
