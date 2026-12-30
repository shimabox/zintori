// VS CPU: a match against the CPU for one shared board. This is all
// src/main.ts sees of it — the Title button, the level select over the Title
// screen, and a match that takes over the tick and the frame while it is on.
//
// It keeps apart from single play: the live run stays on Title behind a
// match, and nothing here reads or writes its score, play log, ranking or
// replays, or sends a request. Only the record against the CPU is kept
// (src/storage/versusRecord.ts), on this device. POST TO X on a win opens X's
// own page in another tab with the post filled in (share.ts).
import { bgmTrackForStage } from '../audio/bgmScore';
import type { SfxEngine } from '../audio/sfx';
import { GRID_HEIGHT, TICK_RATE } from '../config';
import { t, type MessageKey } from '../i18n';
import { PORTAL_BUILD } from '../portalBuild';
import { VersusRecordStore } from '../storage/versusRecord';
import type { HintBar } from '../ui/hintBar';
import { xPostUrl } from '../ui/xPost';
import {
  VERSUS_HINT_KEYS,
  VersusController,
  isHintAtTop,
  type VersusInput,
  type VersusMatchOptions,
  type VersusSound,
} from './controller';
import type { LevelId } from './core/levels';
import type { MatchResult, PlayerState } from './core/match';
import { BOARD_HEIGHT, type PlayerId } from './core/rules';
import { isBreakShown, textOpacity } from './fx';
import { versusLink, winPostText } from './share';
import { GOAL_BESIDE_BELOW_PX, HintBeside } from './ui/hintPlace';
import { VersusHud } from './ui/hud';
import { LevelSelect } from './ui/levelSelect';
import { VersusResultPanel } from './ui/resultPanel';
import { buildVersusTitleButton } from './ui/titleButton';
import {
  DRAW_AHEAD_WAITING_MS,
  SMALL_FIELD_TEXT_SCALE,
  VersusPhase,
  VersusRenderer,
  foreseenLooks,
  markerReach,
} from './view/renderer';
import { TextStamps, type TextLook } from './view/textStamps';
import { BOARD_UNITS_WIDTH } from './view/units';

/** The music of a match, from START! to the end: the first stage's tune. Null plays none. */
const VERSUS_BGM_TRACK: ReturnType<typeof bgmTrackForStage> | null = bgmTrackForStage(1);

/** A field shown narrower than this (CSS px) gets larger text and markers. */
const SMALL_FIELD_BELOW_PX = 600;

/** The board's rows by where the hint line is over the field with the marker on them. */
const BOARD_ROWS = Array.from({ length: BOARD_HEIGHT }, (_, row) => row);
const HINT_ROWS = { top: BOARD_ROWS.filter(isHintAtTop), bottom: BOARD_ROWS.filter((row) => !isHintAtTop(row)) };

export interface VersusModeOptions {
  canvas: HTMLCanvasElement;
  /** #canvas-wrap: the field's own box. */
  anchor: HTMLElement;
  /** The HUD's first line, written here while a match is on. */
  hudLine: HTMLElement;
  hintBar: HintBar;
  /** The SOUND button, which the result keeps off where it can. */
  soundButton: () => HTMLElement;
  sfx: SfxEngine;
  /** A touch device: the wording of the first hint. */
  touch: boolean;
  /** The seed of the next match. */
  nextSeed: () => number;
  /** The strength named by the link the page was opened by (share.ts), or null for none. */
  linkedLevel: LevelId | null;
  isReducedMotion: () => boolean;
  /** The level select is about to open (closes the Title screen's other panels). */
  onSelectOpen: () => void;
  /** A match is about to take the screen over, or (from the result) to start again. */
  onEnter: () => void;
  /** The match is over or left: back to the Title screen. */
  onExit: () => void;
  /** START!: the music starts from the top of `track`. */
  onMusicStart: (track: ReturnType<typeof bgmTrackForStage>) => void;
}

/** What a match is started with by window.__versus__.start(). */
export interface VersusStartOptions {
  seed?: number;
  level?: LevelId;
  autopilot?: boolean;
  ticks?: number;
}

/** A match as it is now, for tests and screenshots. */
export interface VersusState {
  phase: VersusPhase;
  age: number;
  level: LevelId;
  seed: number;
  tick: number;
  remainingTicks: number;
  result: MatchResult | null;
  percents: Record<PlayerId, number>;
  areas: Record<PlayerId, number>;
  stops: Record<PlayerId, number>;
  players: Record<PlayerId, Pick<PlayerState, 'x' | 'y' | 'stun' | 'guarded'> & { lineLength: number }>;
  /** The texts to be seen on the board now, and how many lines are seen breaking up. */
  texts: string[];
  breaks: number;
  /** How often the territories have been painted. */
  boardPaints: number;
}

declare global {
  interface Window {
    /** Reads the versus match and starts one directly; such a match is not recorded. */
    __versus__?: {
      /** Null while no match is on. */
      getState: () => VersusState | null;
      start: (options?: VersusStartOptions) => void;
    };
  }
}

export class VersusMode {
  private readonly controller: VersusController;
  private readonly renderer: VersusRenderer;
  private readonly stamps: TextStamps;
  /** The texts drawn before they are needed, by the scale they are for. */
  private readonly foreseen = new Map<number, TextLook[]>();
  private readonly hud: VersusHud;
  private readonly select: LevelSelect;
  private readonly result: VersusResultPanel;
  private readonly hintBeside: HintBeside;
  private readonly button: HTMLButtonElement;
  private readonly record = new VersusRecordStore();
  private active = false;
  private allowed = false;
  private placedFor = '';
  /** options.linkedLevel until the level select has opened for it, once a page load. */
  private linkedLevel: LevelId | null;

  constructor(private readonly options: VersusModeOptions) {
    this.linkedLevel = options.linkedLevel;
    const stamps = new TextStamps({ pixelsPerUnit: () => options.canvas.width / BOARD_UNITS_WIDTH });
    this.stamps = stamps;
    this.controller = new VersusController({
      playSound: (sound) => this.playSound(sound),
      measureText: (text, size) => stamps.measure(text, size),
      textScale: () => textScaleFor(this.isSmallField()),
      onGo: () => {
        if (VERSUS_BGM_TRACK !== null) options.onMusicStart(VERSUS_BGM_TRACK);
      },
      onDecided: (result, match) => {
        if (match.counted) this.record.add(match.level, result);
      },
    });
    this.renderer = new VersusRenderer(options.canvas, stamps);
    this.hud = new VersusHud(options.anchor);
    this.hintBeside = new HintBeside(options.hintBar.getElement());
    this.select = new LevelSelect({
      getTally: (level) => this.record.get(level),
      onOpen: options.onSelectOpen,
      onStart: () => this.startCounted(),
    });
    this.result = new VersusResultPanel({
      onRetry: () => this.startCounted(),
      onChangeLevel: () => {
        this.exit();
        this.select.open();
      },
      onTitle: () => this.exit(),
      // The portal build offers no post, as after a single-player run.
      onShare: PORTAL_BUILD ? null : () => openPost(this.controller),
    });
    this.button = buildVersusTitleButton(() => {
      if (this.allowed) this.select.open();
    });
    window.__versus__ = {
      getState: () => (this.active ? this.state() : null),
      start: ({ seed = options.nextSeed(), level = this.select.getLevel(), autopilot, ticks } = {}) =>
        this.start({ seed, level, autopilot, ticks, counted: false }),
    };
  }

  /** The Title screen's VS CPU button. */
  getButton(): HTMLButtonElement {
    return this.button;
  }

  /**
   * Once on every frame outside a match. Offers VS CPU only where the other
   * Title buttons are, and closes the level select elsewhere.
   */
  syncAvailability(allowed: boolean): void {
    if (allowed !== this.allowed) {
      this.allowed = allowed;
      this.button.style.display = allowed ? 'block' : 'none';
      if (!allowed) this.select.close();
    }
    if (allowed && this.linkedLevel !== null) {
      const level = this.linkedLevel;
      this.linkedLevel = null;
      this.select.open(level);
    }
    if (this.select.isOpen()) {
      // While the person picks a strength there is time to draw what the match will need.
      this.prepareTexts(this.isSmallField());
      this.stamps.drawAhead(DRAW_AHEAD_WAITING_MS);
    } else {
      // However the level select was closed or the match left. START and
      // CHANGE LEVEL have no such frame in between, so there they are kept.
      this.renderer.releaseImages();
    }
  }

  closeSelect(): void {
    this.select.close();
  }

  /** True for a key-down that belongs to the level select (src/input/keyboard.ts's filter). */
  keepsKeyDown(event: Event): boolean {
    return this.select.keepsKeyDown(event);
  }

  /** One Title tick: true when its confirm must be dropped, with the level select open or just closed. */
  dropsConfirm(): boolean {
    return this.select.dropsConfirm();
  }

  /** The clock is running: the match can be paused, and its music plays. */
  isPlaying(): boolean {
    return this.active && this.controller.phase === 'play';
  }

  /** The running match's music, or null for none. */
  getMusic(): { track: ReturnType<typeof bgmTrackForStage>; remainingSec: number } | null {
    if (VERSUS_BGM_TRACK === null || !this.isPlaying()) return null;
    return { track: VERSUS_BGM_TRACK, remainingSec: this.controller.remainingTicks() / TICK_RATE };
  }

  /** What the HUD line needs to show whole (CSS px). */
  getHudWidth(): number {
    return this.hud.getWidth();
  }

  tick(readInput: () => VersusInput): void {
    // The wait after the level select closed runs out during the match.
    this.select.dropsConfirm();
    if (this.controller.tick(readInput)) this.startCounted();
  }

  /** Leaves the match, decided or not, for the Title screen. */
  exit(): void {
    if (!this.active) return;
    this.active = false;
    this.hud.hide();
    this.result.hide();
    this.hintBeside.restore();
    this.options.hintBar.hide();
    this.options.onExit();
  }

  /** Draws the match: the board, the HUD, the hint line and the result. */
  render(paused: boolean): void {
    const { controller, options } = this;
    const { match, phase, options: matchOptions } = controller;
    const field = options.canvas.getBoundingClientRect();
    const small = this.isSmallField();
    const reducedMotion = options.isReducedMotion();
    const you = match.percent(1);
    const cpu = match.percent(2);
    this.hud.render({ you, cpu, remainingTicks: controller.remainingTicks(), playing: phase === 'play' }, reducedMotion);

    const hint = paused ? null : controller.currentHint();
    options.hintBar.render(
      {
        view: hint && {
          textKey: this.hintKey(hint.textKey),
          age: hint.age,
          remaining: null,
          glow: null,
        },
        // The line goes by the single-player field's rows: its last, or its first.
        markerY: hint?.top ? GRID_HEIGHT - 1 : 0,
        fieldCssWidth: field.width,
        fieldCssHeight: field.height,
        reducedMotion,
      },
      () => null
    );
    // Where the line over the field would cover the marker, it goes beside the
    // field, and with it the sentence on the goal where that is too small to
    // read on the board.
    const reach = (markerReach(small) * field.width) / BOARD_UNITS_WIDTH;
    if (hint !== null && this.hintBeside.coversMarker(field, this.hintTexts(), HINT_ROWS, reach)) {
      this.hintBeside.place(field, phase, phase === 'ready' && field.width < GOAL_BESIDE_BELOW_PX ? t('versus.goal') : null);
    } else {
      this.hintBeside.restore();
    }

    this.prepareTexts(small);
    this.renderer.render({
      match,
      phase,
      age: controller.age,
      boardVersion: controller.boardVersion,
      glide: controller.glide,
      wispTail: controller.wispTail,
      fx: controller.fx,
      goalBeside: this.hintBeside.showsGoal(),
      small,
      reducedMotion,
    });

    if (phase !== 'result' || match.result === null) {
      this.result.hide();
      return;
    }
    const placedFor = [field.left, field.top, field.width, window.innerWidth, window.innerHeight].join('|');
    if (this.result.isShown() && placedFor === this.placedFor) return;
    this.placedFor = placedFor;
    this.result.show({
      result: match.result,
      timeUp: controller.isTimeUp(),
      you,
      cpu,
      stops: controller.stops[1],
      stoppedBy: controller.stops[2],
      level: matchOptions.level,
      tally: this.record.get(matchOptions.level),
    });
    this.result.place(field, small, options.soundButton().getBoundingClientRect());
  }

  /** A match at the picked level that counts toward the record: START, RETRY. */
  private startCounted(): void {
    this.start({ seed: this.options.nextSeed(), level: this.select.getLevel(), counted: true });
  }

  private start(match: VersusMatchOptions): void {
    // Only from the Title screen, or again from a match.
    if (!this.allowed) return;
    this.options.onSelectOpen();
    this.select.close();
    this.result.hide();
    this.active = true;
    this.hud.show(this.options.hudLine);
    this.options.onEnter();
    // From a press on the panel or the field, a user gesture: the sound may start.
    this.options.sfx.resume();
    this.playSound({ kind: 'versus', cue: 'versus-start' });
    this.controller.start(match);
  }

  /** The hint as worded on this device: the first one names the direction buttons on a touch device. */
  private hintKey(key: MessageKey): MessageKey {
    return key === 'versus.hint.go.key' && this.options.touch ? 'versus.hint.go.touch' : key;
  }

  /** Every hint a match shows, as it reads here. */
  private hintTexts(): string[] {
    return VERSUS_HINT_KEYS.map((key) => t(this.hintKey(key)));
  }

  private isSmallField(): boolean {
    return this.options.canvas.getBoundingClientRect().width < SMALL_FIELD_BELOW_PX;
  }

  /** Has the texts a match can show drawn ahead, at the size they have on this field. */
  private prepareTexts(small: boolean): void {
    const scale = textScaleFor(small);
    let texts = this.foreseen.get(scale);
    if (texts === undefined) {
      texts = foreseenLooks(scale);
      this.foreseen.set(scale, texts);
    }
    this.stamps.prepare(texts);
  }

  private playSound(sound: VersusSound): void {
    const { sfx } = this.options;
    if (sound.kind === 'versus') sfx.playVersusCue(sound.cue, sound.lift);
    else if (sound.kind === 'claim') sfx.playClaim({ share: sound.share, speed: 'fast' });
    else if (sound.kind === 'miss') sfx.handleEvents(['miss']);
    else sfx.playTimeWarning('beep');
  }

  private state(): VersusState {
    const { match, phase, age, stops, options, fx } = this.controller;
    const player = (id: PlayerId): VersusState['players'][PlayerId] => {
      const { x, y, stun, guarded, line } = match.player(id);
      return { x, y, stun, guarded, lineLength: line.length };
    };
    return {
      phase,
      age,
      level: options.level,
      seed: options.seed,
      tick: match.tick,
      remainingTicks: this.controller.remainingTicks(),
      result: match.result,
      percents: { 1: match.percent(1), 2: match.percent(2) },
      areas: { 1: match.player(1).area, 2: match.player(2).area },
      stops: { ...stops },
      players: { 1: player(1), 2: player(2) },
      texts: fx.texts.filter((text) => textOpacity(text) > 0).map((text) => text.text),
      breaks: fx.breaks.filter(isBreakShown).length,
      boardPaints: this.renderer.getBoardPaints(),
    };
  }
}

/**
 * Opens X's page for a post on the match just won, in another tab. Not a
 * method, so the portal build, which never calls it, leaves it out.
 */
function openPost(controller: VersusController): void {
  const { match, options } = controller;
  const text = winPostText({ cells: match.cells, level: options.level, you: match.percent(1), cpu: match.percent(2) });
  const siteUrl = `${window.location.origin}${import.meta.env.BASE_URL}`;
  // A key or a tap right after the press, or on coming back, does not start another match.
  controller.holdRetry();
  window.open(xPostUrl(text, versusLink(siteUrl, options.level)), '_blank', 'noopener');
}

/** How much larger text is drawn on a field shown small. */
function textScaleFor(small: boolean): number {
  return small ? SMALL_FIELD_TEXT_SCALE : 1;
}

export function createVersusMode(options: VersusModeOptions): VersusMode {
  return new VersusMode(options);
}
