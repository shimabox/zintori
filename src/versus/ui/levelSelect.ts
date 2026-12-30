// The panel VS CPU opens on the Title screen: the goal, three small pictures
// of the rules, the three strengths with the record against each, CLOSE and
// START. The Title screen stays as it is behind it.
//
// Left / Right pick a strength, Enter or Space starts, Escape closes. As with
// HOW TO PLAY (src/ui/howToPlay.ts), a key pressed while the panel is open
// counts for the game again only once it is released: the arrow that picked a
// strength does not start the match, and the key that closed the panel does
// not start a run.
import {
  COLOR_BACKGROUND,
  COLOR_BORDER,
  COLOR_FX_TEXT_FILL,
  FX_TEXT_FONT_FAMILY,
  HUD_ACCENT_COLOR,
  HUD_FONT,
  HUD_TEXT_COLOR,
} from '../../config';
import { t, type MessageKey } from '../../i18n';
import { MOVE_KEYS } from '../../input/keys';
import type { VersusTally } from '../../storage/versusRecord';
import { HowToConfirmGuard } from '../../ui/howToPlay';
import { stopKeyPropagation } from '../../ui/ranking';
import { applySentenceFont, markEnglishOnly } from '../../ui/sentenceFont';
import { LEVEL_IDS, type LevelId } from '../core/levels';
import { COLOR_STOPPED, PLAYER_COLORS, PLAYER_LIGHT_COLORS } from '../view/theme';
import { panelButton } from './buttons';

export const LEVEL_NAME_KEYS: Readonly<Record<LevelId, MessageKey>> = {
  easy: 'versus.level.easy',
  normal: 'versus.level.normal',
  hard: 'versus.level.hard',
};

const PANEL_MARGIN_PX = 8;
/** A screen whose shorter side is below this is a phone's. */
const SMALL_SCREEN_BELOW_PX = 600;
const PICTURE_MAX_WIDTH_WIDE_PX = 120;
const PICTURE_MIN_WIDTH_PX = 48;
/** The panel's height besides the pictures on a phone held sideways: text, buttons and gaps. */
const WIDE_TEXT_ALLOWANCE_PX = 268;
const START_KEYS: readonly string[] = ['Enter', 'NumpadEnter', 'Space'];

export interface LevelSelectLayout {
  small: boolean;
  widthPx: number;
  /** The pictures' width at most; null for the full column. */
  pictureMaxWidthPx: number | null;
}

/** The panel's layout on a `width` x `height` screen: all of it is on screen at once. */
export function levelSelectLayout(width: number, height: number): LevelSelectLayout {
  const small = Math.min(width, height) < SMALL_SCREEN_BELOW_PX;
  const wide = small && width > height;
  const widthPx = Math.floor(Math.min(wide ? 640 : 600, width - PANEL_MARGIN_PX * 2));
  if (!wide) return { small, widthPx, pictureMaxWidthPx: null };
  const forPicture = ((height - PANEL_MARGIN_PX * 2 - WIDE_TEXT_ALLOWANCE_PX) * 4) / 3;
  const pictureMaxWidthPx = Math.floor(Math.min(PICTURE_MAX_WIDTH_WIDE_PX, Math.max(PICTURE_MIN_WIDTH_PX, forPicture)));
  return { small, widthPx, pictureMaxWidthPx };
}

/** The strength `step` places to the right of `level`; the ends stop. */
export function neighborLevel(level: LevelId, step: -1 | 1): LevelId {
  return LEVEL_IDS[LEVEL_IDS.indexOf(level) + step] ?? level;
}

export interface LevelSelectOptions {
  getTally: (level: LevelId) => Readonly<VersusTally>;
  /** The panel is about to open (closes the Title screen's other panels). */
  onOpen: () => void;
  /** START, once the panel has closed. */
  onStart: (level: LevelId) => void;
}

export class LevelSelect {
  private readonly backdrop = document.createElement('div');
  private readonly panel = document.createElement('div');
  private readonly body = document.createElement('div');
  private readonly goal = document.createElement('p');
  private readonly pictures = document.createElement('div');
  private readonly startButton: HTMLButtonElement;
  private readonly levelButtons = new Map<LevelId, { button: HTMLButtonElement; tally: HTMLElement }>();
  private readonly guard = new HowToConfirmGuard();
  // The key-downs kept from the keyboard input (keepsKeyDown()).
  private readonly keptKeyDowns = new WeakMap<Event, boolean>();
  private inerted: HTMLElement[] = [];
  private opened = false;
  /** NORMAL on every page load, unless open() is given another. */
  private level: LevelId = 'normal';

  constructor(private readonly options: LevelSelectOptions) {
    this.startButton = panelButton('versus-start', t('versus.start'), () => this.start(), true);
    this.build();
    window.addEventListener('resize', () => {
      if (this.opened) this.fit();
    });
    window.addEventListener('keydown', (event) => this.onKeyDown(event), true);
    window.addEventListener('keyup', (event) => this.guard.keyUp(event.code), true);
    window.addEventListener('blur', () => this.guard.releaseAll());
  }

  isOpen(): boolean {
    return this.opened;
  }

  getLevel(): LevelId {
    return this.level;
  }

  /** True for a key-down the keyboard input must not count as a press (see the module comment). */
  keepsKeyDown(event: Event): boolean {
    const known = this.keptKeyDowns.get(event);
    if (known !== undefined) return known;
    const { code, repeat } = event as KeyboardEvent;
    const kept = code !== 'Tab' && this.guard.keyDown(code, repeat);
    this.keptKeyDowns.set(event, kept);
    return kept;
  }

  /** One tick: true when this tick's confirm must be dropped, while open and just after. */
  dropsConfirm(): boolean {
    return this.guard.dropsConfirm();
  }

  /** With `level` picked: the one picked last unless given. */
  open(level = this.level): void {
    if (this.opened) return;
    this.options.onOpen();
    this.level = level;
    this.opened = true;
    this.guard.setOpen(true);
    this.sync();
    this.backdrop.style.display = 'flex';
    this.fit();
    for (const el of Array.from(document.body.children)) {
      if (el === this.backdrop || !(el instanceof HTMLElement) || el.inert) continue;
      el.inert = true;
      this.inerted.push(el);
    }
    this.startButton.focus({ preventScroll: true });
  }

  close(): void {
    if (!this.opened) return;
    this.opened = false;
    this.guard.setOpen(false);
    this.backdrop.style.display = 'none';
    for (const el of this.inerted) el.inert = false;
    this.inerted = [];
    if (document.activeElement instanceof HTMLElement && this.backdrop.contains(document.activeElement)) {
      document.activeElement.blur();
    }
  }

  private start(): void {
    if (!this.opened) return;
    this.close();
    this.options.onStart(this.level);
  }

  // Seen before anything else on the page. The key's own action is stopped —
  // it would press a focused button a second time — so a button is pressed
  // here instead. Shortcuts (Ctrl, Command, Alt) are left to the browser.
  private onKeyDown(event: KeyboardEvent): void {
    if (event.code === 'Tab' || event.ctrlKey || event.metaKey || event.altKey) return;
    const wasOpen = this.opened;
    if (this.keepsKeyDown(event)) event.preventDefault();
    if (!wasOpen || event.repeat) return;
    if (event.code === 'Escape') {
      this.close();
    } else if ((MOVE_KEYS.left as readonly string[]).includes(event.code)) {
      this.pick(neighborLevel(this.level, -1));
    } else if ((MOVE_KEYS.right as readonly string[]).includes(event.code)) {
      this.pick(neighborLevel(this.level, 1));
    } else if (START_KEYS.includes(event.code)) {
      const focused = event.target instanceof HTMLButtonElement && this.panel.contains(event.target) ? event.target : null;
      if (focused) focused.click();
      else this.start();
    }
  }

  private pick(level: LevelId): void {
    const levelHadFocus = Array.from(this.levelButtons.values()).some(({ button }) => button === document.activeElement);
    this.level = level;
    this.sync();
    if (levelHadFocus) this.levelButtons.get(level)!.button.focus({ preventScroll: true });
  }

  private sync(): void {
    for (const [level, { button, tally }] of this.levelButtons) {
      const { win, lose, draw } = this.options.getTally(level);
      tally.textContent = win + lose + draw > 0 ? t('versus.tally', win, lose, draw) : t('versus.noGames');
      const picked = level === this.level;
      button.setAttribute('aria-pressed', String(picked));
      button.style.color = picked ? HUD_TEXT_COLOR : HUD_ACCENT_COLOR;
      button.style.fontWeight = picked ? 'bold' : 'normal';
      button.style.background = picked ? 'rgba(0, 255, 65, 0.2)' : 'rgba(10, 14, 39, 0.7)';
      button.style.boxShadow = picked ? `inset 0 0 0 1px ${HUD_ACCENT_COLOR}` : 'none';
    }
  }

  private fit(): void {
    const { small, widthPx, pictureMaxWidthPx } = levelSelectLayout(window.innerWidth, window.innerHeight);
    const gap = small ? '9px' : '12px';
    this.panel.style.width = `${widthPx}px`;
    this.panel.style.padding = small ? '12px' : '16px 18px';
    this.panel.style.gap = gap;
    this.body.style.gap = gap;
    this.goal.style.fontSize = small ? '16px' : '19px';
    this.pictures.style.gap = small ? '8px' : '12px';
    for (const svg of Array.from(this.pictures.querySelectorAll<SVGSVGElement>('svg'))) {
      svg.style.maxWidth = pictureMaxWidthPx === null ? '' : `${pictureMaxWidthPx}px`;
    }
    for (const caption of Array.from(this.pictures.querySelectorAll<HTMLElement>('figcaption'))) {
      caption.style.fontSize = small ? '12px' : '13px';
    }
  }

  private build(): void {
    const { backdrop, panel, body, goal, pictures } = this;
    backdrop.id = 'versus-select';
    backdrop.style.position = 'fixed';
    backdrop.style.inset = '0';
    backdrop.style.display = 'none';
    backdrop.style.alignItems = 'center';
    backdrop.style.justifyContent = 'center';
    backdrop.style.background = 'rgba(0, 0, 0, 0.6)';
    // Over everything, the touch controls included, like HOW TO PLAY.
    backdrop.style.zIndex = '40';
    backdrop.style.touchAction = 'none';
    // The press that closes it is not one on the field beneath.
    backdrop.addEventListener('pointerdown', (event) => {
      if (event.target !== backdrop) return;
      event.preventDefault();
      this.close();
    });
    stopKeyPropagation(backdrop);

    panel.id = 'versus-select-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', t('versus.button'));
    panel.style.boxSizing = 'border-box';
    panel.style.maxHeight = `calc(100vh - ${PANEL_MARGIN_PX * 2}px)`;
    panel.style.display = 'flex';
    panel.style.flexDirection = 'column';
    panel.style.background = 'rgba(10, 14, 39, 0.97)';
    panel.style.border = `1px solid ${HUD_ACCENT_COLOR}`;
    panel.style.borderRadius = '8px';
    panel.style.boxShadow = `0 0 16px ${HUD_ACCENT_COLOR}`;
    panel.style.color = HUD_TEXT_COLOR;
    panel.style.font = HUD_FONT;
    panel.style.textAlign = 'center';
    panel.style.userSelect = 'none';
    markEnglishOnly(panel);

    // Should a screen still be too low, only this part scrolls: the strengths
    // and the buttons stay in reach.
    body.style.flex = '0 1 auto';
    body.style.minHeight = '0';
    body.style.overflowY = 'auto';
    body.style.touchAction = 'pan-y';
    body.style.display = 'flex';
    body.style.flexDirection = 'column';

    const heading = document.createElement('h2');
    heading.textContent = t('versus.button');
    heading.style.fontSize = '18px';
    heading.style.lineHeight = '1.2';

    goal.id = 'versus-select-goal';
    goal.textContent = t('versus.goal');
    goal.style.fontWeight = 'bold';
    goal.style.lineHeight = '1.35';
    goal.style.color = COLOR_STOPPED;
    applySentenceFont(goal);

    pictures.style.display = 'grid';
    pictures.style.gridTemplateColumns = 'repeat(3, minmax(0, 1fr))';
    pictures.append(
      figure(CLAIM_PICTURE, 'versus.rule.claim'),
      figure(ERODE_PICTURE, 'versus.rule.erode'),
      figure(STOP_PICTURE, 'versus.rule.stop')
    );
    body.append(heading, goal, pictures);

    const levels = document.createElement('div');
    levels.id = 'versus-levels';
    levels.style.flex = '0 0 auto';
    levels.style.display = 'grid';
    levels.style.gridTemplateColumns = 'repeat(3, minmax(0, 1fr))';
    levels.style.gap = '10px';
    for (const level of LEVEL_IDS) {
      const button = panelButton(`versus-level-${level}`, t(LEVEL_NAME_KEYS[level]), () => this.pick(level));
      const tally = document.createElement('small');
      tally.style.display = 'block';
      tally.style.fontSize = '12px';
      tally.style.fontWeight = 'normal';
      tally.style.opacity = '0.85';
      tally.style.whiteSpace = 'normal';
      button.style.minHeight = '52px';
      button.style.padding = '4px';
      button.style.fontSize = '16px';
      button.style.lineHeight = '1.25';
      applySentenceFont(button);
      button.appendChild(tally);
      levels.appendChild(button);
      this.levelButtons.set(level, { button, tally });
    }

    const actions = document.createElement('div');
    actions.style.flex = '0 0 auto';
    actions.style.display = 'flex';
    actions.style.gap = '10px';
    const close = panelButton('versus-close', t('versus.close'), () => this.close());
    close.style.flex = '1 1 0';
    this.startButton.style.flex = '2 1 0';
    actions.append(close, this.startButton);

    panel.append(body, levels, actions);
    backdrop.appendChild(panel);
    // On the page itself: #game-root clips its overflow.
    document.body.appendChild(backdrop);
  }
}

function figure(picture: string, caption: MessageKey): HTMLElement {
  const el = document.createElement('figure');
  el.style.margin = '0';
  el.style.display = 'grid';
  el.style.gap = '5px';
  el.style.alignContent = 'start';
  el.innerHTML = `<svg viewBox="0 0 160 120" aria-hidden="true" style="width:100%;display:block;margin:auto">${picture}</svg>`;
  const text = document.createElement('figcaption');
  text.textContent = t(caption);
  text.style.lineHeight = '1.4';
  text.style.setProperty('text-wrap', 'balance');
  text.style.setProperty('word-break', 'auto-phrase');
  applySentenceFont(text);
  el.appendChild(text);
  return el;
}

// The rules as pictures, each the field as a 160x120 box in the match's colors.
const [YOU, CPU] = [PLAYER_COLORS[1], PLAYER_COLORS[2]];
const GROUND = `<rect width="160" height="120" fill="${COLOR_BACKGROUND}"/>`;
const FRAME = `<rect x="2" y="2" width="156" height="116" fill="none" stroke="${COLOR_BORDER}" stroke-width="4"/>`;
const marker = (d: string, color: string): string => `<path d="${d}" fill="${color}" stroke="#fff" stroke-width="2.5"/>`;

/** A closed corner of the field, claimed. */
const CLAIM_PICTURE =
  `${GROUND}<rect x="3" y="3" width="72" height="66" fill="${YOU}"/>` +
  `<path d="M75 3v66H3" fill="none" stroke="${COLOR_BORDER}" stroke-width="3"/>${FRAME}` +
  marker('M3 61l8 8-8 8-8-8z', YOU) +
  `<text x="39" y="43" text-anchor="middle" style='font-family:${FX_TEXT_FONT_FAMILY}' font-weight="900" font-size="19" ` +
  `fill="${COLOR_FX_TEXT_FILL}" stroke="${COLOR_BACKGROUND}" stroke-width="4" paint-order="stroke">+25%</text>`;

/** The CPU's territory crumbling on the side of a claim. */
const ERODE_PICTURE =
  `${GROUND}<rect x="3" y="3" width="50" height="114" fill="${YOU}"/><path d="M118 3h39v114h-39z" fill="${CPU}"/>` +
  `<path d="M53 3v114M118 3v114" stroke="${COLOR_BORDER}" stroke-width="3"/><g fill="${CPU}">` +
  '<rect x="100" y="14" width="11" height="11"/><rect x="88" y="31" width="9" height="9" opacity=".8"/>' +
  '<rect x="101" y="46" width="11" height="11"/><rect x="85" y="60" width="8" height="8" opacity=".6"/>' +
  `<rect x="100" y="77" width="10" height="10" opacity=".9"/><rect x="89" y="94" width="8" height="8" opacity=".7"/></g>${FRAME}`;

/** The CPU's line breaking where the marker touches it. */
const STOP_PICTURE =
  `${GROUND}<path d="M157 60h-54" stroke="${CPU}" stroke-width="6"/><g fill="#fff">` +
  '<rect x="92" y="57" width="6" height="6"/><rect x="81" y="51" width="5" height="5" opacity=".8"/>' +
  '<rect x="54" y="66" width="5" height="5" opacity=".8"/><rect x="43" y="57" width="6" height="6"/></g>' +
  `<path d="M70 117V72" stroke="${YOU}" stroke-width="6"/>` +
  `<circle cx="70" cy="60" r="21" fill="none" stroke="${PLAYER_LIGHT_COLORS[1]}" stroke-width="3"/>` +
  marker('M70 50l10 10-10 10-10-10z', YOU) +
  marker('M36 50l10 10-10 10-10-10z', CPU) +
  FRAME;
