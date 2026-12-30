// The effects of a versus match: which text, flash, breaking line, shake,
// stop and sound each event of the match gives, and how they age. Nothing is
// drawn or played here: view/renderer.ts draws the state, and the caller
// plays the cues. Ages count ticks.
import type { VersusCue } from '../audio/sfx';
import { COLOR_BORDER } from '../config';
import { t } from '../i18n';
import type { ClaimEvent, LineLostEvent, MatchEvent } from './core/events';
import { EROSION_SHARE, MAX_CLAIM_SHARE, PLAYER_IDS, PlayerId, cellX, cellY, opponentOf } from './core/rules';
import { OUTLINE_WIDTH, type TextLook } from './view/textStamps';
import {
  COLOR_CYAN,
  COLOR_MAX,
  COLOR_MAX_HALO,
  COLOR_STOPPED,
  COLOR_STOPPED_HALO,
  COLOR_TEXT,
  COLOR_WISP_RING,
  PLAYER_COLORS,
  PLAYER_LIGHT_COLORS,
} from './view/theme';
import { BOARD_UNITS_HEIGHT, BOARD_UNITS_WIDTH, CELL_UNITS, centerOf } from './view/units';

/** The person playing, and the CPU. */
const YOU: PlayerId = 1;
const CPU: PlayerId = 2;
const MAX_CLAIM_PERCENT = MAX_CLAIM_SHARE * 100;

/** Ticks the match stands still when one of the person's lines, or one they stopped, breaks. */
export const STOP_TICKS = 16;
const SHAKE_BIG_CLAIM = 8;
const SHAKE_STOPPED_BY_CPU = 10;
const SHAKE_STOPPED_CPU = 14;
/** A claim above this many percent shakes the board. */
const BIG_CLAIM_PERCENT = 12;
/** Text about a loss above this many percent is larger. */
const BIG_EROSION_PERCENT = 8;
/** Taking the lead from an opponent with less than this shows nothing: at first nearly every claim does. */
const OVERTAKE_FROM_PERCENT = 10;
/** The text and the sound of stops in a row grow up to this many after the first. */
const STREAK_STEPS = 4;
/** Semitones the stop sound goes up: by each stop in a row, and for taking the lead. */
const STREAK_LIFT = 2;
const OVERTAKE_LIFT = 5;

const TEXT_LIFE = 70;
const STOPPED_TEXT_LIFE = 50;
const TEXT_FADE_TICKS = 15;
/** A text this old no longer pushes away the new ones that do not give way. */
const TEXT_NEW_TICKS = 30;
const CLAIM_FLASH_LIFE = 24;
const EROSION_LIFE = 50;
const BREAK_LIFE = 80;
/** A lost line stands this long, then breaks up from where it was touched, a cell after the other. */
const BREAK_WAIT_TICKS = 8;
const BREAK_TICKS_PER_CELL = 0.6;
/** A piece has faded away this long after it came loose; the ring, this long after the line was lost. */
const BREAK_PIECE_LIFE = 34;
const BREAK_RING_LIFE = 26;

/** A text to show, where it would like to be (board units). */
export interface FxTextRequest extends TextLook {
  x: number;
  y: number;
  /** Font size in board units, before the scale for a small field. */
  size: number;
  /** Bounces in. */
  hop: boolean;
  /**
   * Gives way to the other texts: placed after those of its tick, whole on the
   * board with its outline (the glow may leave it) for as long as it is shown,
   * clear of every text shown and of FINISH!, and gone when FINISH! comes up
   * on it after all. A text without it goes where it would if no text gave way.
   */
  yields?: boolean;
  life: number;
}

/** A sound an event gives. `claim` and `miss` are the ones single play uses. */
export type FxCue = { kind: 'claim'; share: number } | { kind: 'miss' } | { kind: 'versus'; cue: VersusCue; lift?: number };

/** What one event gives besides the flash or the breaking line it always shows. */
export interface EventFx {
  texts: FxTextRequest[];
  cues: FxCue[];
  /** Ticks to stand still. */
  stop: number;
  /** Null leaves a shake under way alone. */
  shake: number | null;
}

/** Whole percents of the board, by player. */
export type Percents = Readonly<Record<PlayerId, number>>;

/** What an event is in the course of the match. */
export interface EventTurn {
  /** A claim that put its player ahead of the opponent, who led until then. */
  overtakes: boolean;
  /** The CPU lines the person stopped since the CPU last stopped theirs, up to this one; 0 for any other event. */
  streak: number;
  /** The person's first stop after the CPU stopped them. */
  payback: boolean;
}
const NO_TURN: EventTurn = { overtakes: false, streak: 0, payback: false };

/** Whether a lost line counts as stopped by the opponent (rather than by the purple enemy or its owner). */
export function wasStopped(event: LineLostEvent): boolean {
  return event.why === 'cut' || event.why === 'swallow';
}

/** Index in the line of the cell it broke at: the touched one, or its end when no single cell was touched. */
export function breakIndex(event: LineLostEvent): number {
  return event.hit < 0 ? event.line.length - 1 : event.hit;
}

/** `lift` is in semitones. */
const versusCue = (cue: VersusCue, lift = 0): FxCue => (lift > 0 ? { kind: 'versus', cue, lift } : { kind: 'versus', cue });

/** Adds a sound to those of a tick. The sound of a stop is there once, as high as the highest asked for. */
function addCue(cues: FxCue[], cue: FxCue): void {
  const isStop = (one: FxCue) => one.kind === 'versus' && one.cue === 'versus-stop';
  const known = isStop(cue) ? cues.findIndex(isStop) : -1;
  if (known < 0) cues.push(cue);
  else if (liftOf(cue) > liftOf(cues[known])) cues[known] = cue;
}

const liftOf = (cue: FxCue): number => (cue.kind === 'versus' ? cue.lift ?? 0 : 0);

/** Territory worn off player `id`. */
const lossLook = (id: PlayerId, percent: number): TextLook => ({
  text: `\u2212${percent}%`,
  fill: PLAYER_LIGHT_COLORS[id],
  halo: PLAYER_COLORS[id],
  size: percent > BIG_EROSION_PERCENT ? 52 : 36,
});

const cpuGainLook = (percent: number): TextLook => ({
  text: `+${percent}%`,
  fill: PLAYER_LIGHT_COLORS[CPU],
  halo: PLAYER_COLORS[CPU],
  size: 36,
});

/** The larger the more was claimed, which `exact` has the fraction of. */
const yourGainLook = (percent: number, exact: number): TextLook => ({
  text: `+${percent}%`,
  fill: COLOR_TEXT,
  halo: COLOR_CYAN,
  size: Math.round(36 + Math.min(MAX_CLAIM_PERCENT, exact) * 3),
});

const maxLook = (): TextLook => ({ text: t('versus.max'), fill: COLOR_MAX, halo: COLOR_MAX_HALO, size: 56 });

const stoppedLook = (): TextLook => ({
  text: t('versus.stopped'),
  fill: COLOR_STOPPED,
  halo: COLOR_STOPPED_HALO,
  size: 92,
});

const paybackLook = (): TextLook => ({ ...stoppedLook(), text: t('versus.payback') });

/** The larger the more in a row. */
const streakLook = (count: number): TextLook => ({
  text: t('versus.streak', count),
  fill: COLOR_MAX,
  halo: COLOR_MAX_HALO,
  size: 56 + Math.min(count - 1, STREAK_STEPS) * 12,
});

const overtakeLook = (): TextLook => ({ text: t('versus.overtake'), fill: COLOR_TEXT, halo: COLOR_CYAN, size: 104 });

/** What went against the person, in the CPU's color. */
const setbackLook = (text: string, size: number): TextLook => ({
  text,
  fill: PLAYER_LIGHT_COLORS[CPU],
  halo: PLAYER_COLORS[CPU],
  size,
});
const overtakenLook = (): TextLook => setbackLook(t('versus.overtaken'), 72);
const blockedLook = (): TextLook => setbackLook(t('versus.blocked'), 48);
const hitByWispLook = (): TextLook => setbackLook(t('versus.hitByWisp'), 48);

/** A text that stays where it is, with its middle on the board (board units). */
export type PlacedLook = TextLook & { x: number; y: number };

/** FINISH!. It stays there, over a match just decided. */
export const finishText = (textScale: number): PlacedLook => ({
  text: t('versus.finish'),
  fill: COLOR_TEXT,
  halo: COLOR_BORDER,
  size: 92 * textScale,
  x: BOARD_UNITS_WIDTH / 2,
  y: 400,
});

/** YOU / CPU stay beside the markers this many ticks into the match, and START! on the board this many. */
export const NAME_TICKS = 150;
export const GO_TICKS = 40;

/** YOU or CPU beside its marker, which is shown at `marker` (cells). */
export const nameText = (id: PlayerId, marker: { x: number; y: number }, textScale: number): PlacedLook => ({
  text: t(id === YOU ? 'versus.you' : 'versus.cpu'),
  fill: '#ffffff',
  halo: PLAYER_COLORS[id],
  size: 30 * textScale,
  x: (marker.x + 0.5) * CELL_UNITS + (id === YOU ? 74 : -74) * textScale,
  y: (marker.y + 0.5) * CELL_UNITS - 44 * textScale,
});

export const goText = (textScale: number): PlacedLook => ({
  text: t('versus.go'),
  fill: COLOR_TEXT,
  halo: COLOR_BORDER,
  size: 84 * textScale,
  x: BOARD_UNITS_WIDTH / 2,
  y: 300,
});

/** The texts that stay on the board as a match begins, `tick` ticks into it, with each marker shown at `markerOf` (cells). */
export function openingTexts(tick: number, markerOf: (id: PlayerId) => { x: number; y: number }, textScale: number): PlacedLook[] {
  const texts = tick < NAME_TICKS ? PLAYER_IDS.map((id) => nameText(id, markerOf(id), textScale)) : [];
  if (tick < GO_TICKS) texts.push(goText(textScale));
  return texts;
}

/** Of the stops in a row, up to this many are drawn ahead. More are rare. */
const FORESEEN_STREAK = 5;

/**
 * The look on the board of every text that can be told before a match: all but
 * the person's own +N%, whose size follows the claim, except at the limit of
 * one claim, and long streaks. The largest come first, then the likeliest.
 */
export function foreseenTexts(textScale: number): TextLook[] {
  const looks = [
    overtakeLook(),
    stoppedLook(),
    paybackLook(),
    yourGainLook(MAX_CLAIM_PERCENT, MAX_CLAIM_PERCENT),
    streakLook(3),
    overtakenLook(),
    streakLook(2),
    maxLook(),
    blockedLook(),
    hitByWispLook(),
  ];
  // Rounded up: a part of a percent can be enough for the next whole one.
  const maxLoss = Math.ceil(MAX_CLAIM_PERCENT * EROSION_SHARE);
  for (let percent = 1; percent <= MAX_CLAIM_PERCENT; percent++) {
    looks.push(cpuGainLook(percent));
    if (percent <= maxLoss) looks.push(lossLook(CPU, percent), lossLook(YOU, percent));
  }
  for (let count = 4; count <= FORESEEN_STREAK; count++) looks.push(streakLook(count));
  return looks.map((look) => ({ ...look, size: look.size * textScale }));
}

/** `change` is what each player gained (or lost) in the event's tick. */
export function eventFx(event: MatchEvent, change: Percents, textScale: number, turn: EventTurn = NO_TURN): EventFx {
  return event.type === 'claim' ? claimFx(event, change, textScale, turn) : lineLostFx(event, textScale, turn);
}

function claimFx(event: ClaimEvent, change: Percents, textScale: number, { overtakes }: EventTurn): EventFx {
  const yours = event.who === YOU;
  const foe = opponentOf(event.who);
  const fx: EventFx = { texts: [], cues: [], stop: 0, shake: null };
  if (event.eroded.length > 0) {
    const lost = -change[foe];
    if (lost > 0) fx.texts.push({ ...lossLook(foe, lost), ...centerOf(event.eroded), hop: false, life: TEXT_LIFE });
    fx.cues.push(versusCue(yours ? 'versus-erode' : 'versus-eroded'));
  }
  const gained = change[event.who];
  if (gained > 0) {
    const { x, y } = centerOf(event.cells);
    const look = yours ? yourGainLook(gained, event.percent) : cpuGainLook(gained);
    fx.texts.push({ ...look, x, y, hop: yours, life: TEXT_LIFE });
    if (yours && event.capped) fx.texts.push({ ...maxLook(), x, y: y + 90 * textScale, hop: true, life: TEXT_LIFE });
  }
  if (yours) {
    fx.cues.push({ kind: 'claim', share: event.percent / 100 });
    if (event.percent > BIG_CLAIM_PERCENT) fx.shake = SHAKE_BIG_CLAIM;
  } else {
    fx.cues.push(versusCue('versus-cpu-claim'));
  }
  if (overtakes) {
    const { x, y } = centerOf(event.cells);
    const look = yours ? overtakeLook() : overtakenLook();
    fx.texts.push({ ...look, x, y: y - 100 * textScale, hop: yours, yields: true, life: TEXT_LIFE });
    fx.shake = yours ? SHAKE_STOPPED_CPU : SHAKE_STOPPED_BY_CPU;
    // The CPU's does not hold the match up: the person may be drawing a line.
    if (yours) {
      fx.cues.push(versusCue('versus-stop', OVERTAKE_LIFT));
      fx.stop = STOP_TICKS;
    }
  }
  return fx;
}

function lineLostFx(event: LineLostEvent, textScale: number, { streak, payback }: EventTurn): EventFx {
  const yours = event.who === YOU;
  const stopped = wasStopped(event);
  const youStopped = !yours && stopped;
  const fx: EventFx = { texts: [], cues: [], stop: yours || youStopped ? STOP_TICKS : 0, shake: null };
  if (stopped) fx.shake = youStopped ? SHAKE_STOPPED_CPU : SHAKE_STOPPED_BY_CPU;
  const cell = event.line[breakIndex(event)];
  const x = cellX(cell) * CELL_UNITS;
  const y = cellY(cell) * CELL_UNITS;
  if (yours) {
    fx.cues.push({ kind: 'miss' });
    const look = stopped ? blockedLook() : event.why === 'wisp' ? hitByWispLook() : null;
    if (look !== null) fx.texts.push({ ...look, x, y: y - 50, hop: false, yields: true, life: STOPPED_TEXT_LIFE });
  } else if (youStopped) {
    const main = payback ? paybackLook() : stoppedLook();
    fx.texts.push({ ...main, x, y: y - 70, hop: true, yields: payback, life: STOPPED_TEXT_LIFE });
    if (streak > 1) {
      const look = streakLook(streak);
      const below = (main.size + look.size) * HALF_HEIGHT * HOP_PEAK * textScale + 6;
      fx.texts.push({ ...look, x, y: y - 70 + below, hop: true, yields: true, life: TEXT_LIFE });
    }
    fx.cues.push(versusCue('versus-stop', Math.min(streak - 1, STREAK_STEPS) * STREAK_LIFT));
  }
  return fx;
}

/** A text on the board: placed, its `size` scaled for the field. */
export interface FxText extends FxTextRequest {
  /** It is drawn at this share of its `size`: below 1 for a text too wide for the board. */
  fit: number;
  /**
   * The room it takes among the texts that do not give way: its letters at the full `size`, whatever `fit`, with
   * some for the bounce.
   */
  halfWidth: number;
  halfHeight: number;
  /** As it is drawn once it has bounced in, outline and all; what a text that gives way goes by. */
  drawnHalfWidth: number;
  drawnHalfHeight: number;
  age: number;
}

/** Cells lighting up (a claim) or falling away (territory worn off). */
export interface FxFlash {
  cells: readonly number[];
  color: string;
  falling: boolean;
  life: number;
  age: number;
}

export interface FxBreak {
  line: readonly number[];
  /** Index in `line` the break spreads from. */
  origin: number;
  color: string;
  ringColor: string;
  age: number;
}

/** The width of a text in board units at a font size in board units. */
export type MeasureText = (text: string, size: number) => number;

// Where a text goes. There are two kinds:
// - One that does not give way (+N%, −N%, MAX!, STOPPED!) goes where it would like to be, inside the board, and
//   above or below the ones of its kind that are still new. The other kind is not there for it, so it never moves
//   for one, and may come up on one shown since an earlier tick.
// - One that gives way (`yields`) is placed after all of the first kind in its tick: where it would like to be if
//   it is on nothing there, else at the nearest place it is on nothing, else where it covers the least. In its way
//   is every text shown, of either kind and however old, as the two are drawn for as long as both are shown; the
//   texts a match begins with (the names by the markers, START!), where they are then; and FINISH! when that is to
//   come up before the text is gone. Its places are those it stays whole on the board at until it is gone: bouncing
//   in, going up, and shaken with the board. Where it would like to be is the nearest of them.

/** Texts keep this far inside the board (board units). */
const EDGE_X = 12;
const EDGE_TOP = 70;
const EDGE_BOTTOM = 14;
/** One moved off another may go up to here, and is this far from the other. */
const EDGE_TOP_MOVED = 20;
const TEXT_GAP = 4;
/** What the outline of a text that gives way keeps free at every side: the farthest a shake moves the board and its texts. */
const SHAKE_ROOM = Math.max(SHAKE_BIG_CLAIM, SHAKE_STOPPED_BY_CPU, SHAKE_STOPPED_CPU) / 2;
/** Half the room a text takes in height, as a share of its size. */
const HALF_HEIGHT = 0.62;
/** The largest a text gets as it bounces in, and the ticks until it has come to rest. */
const HOP_PEAK = 1.35;
const HOP_TICKS = 17;
/** What is kept free for the bounce among the texts that do not give way. */
const HOP_ROOM = 1.15;

export class VersusFx {
  texts: FxText[] = [];
  flashes: FxFlash[] = [];
  breaks: FxBreak[] = [];
  private shake = 0;
  private age = 0;
  private seen: Percents = { 1: 0, 2: 0 };
  /** Who was last ahead, by whole percents. */
  private leader: PlayerId | null = null;
  /** CPU lines stopped since the CPU last stopped the person. */
  private streak = 0;
  /** The CPU was the last to stop a line. */
  private owesPayback = false;

  constructor(private readonly measure: MeasureText) {}

  /** One tick older. Called on every tick, the ones the match stands still too. */
  advance(): void {
    this.age++;
    for (const list of [this.texts, this.flashes, this.breaks]) for (const item of list) item.age++;
    this.texts = this.texts.filter((text) => text.age < text.life);
    this.flashes = this.flashes.filter((flash) => flash.age < flash.life);
    this.breaks = this.breaks.filter((broken) => broken.age < BREAK_LIFE);
    if (this.shake > 0) this.shake--;
  }

  /**
   * Takes in what happened in a tick, with the percents held after it, the
   * ticks until FINISH! comes up if nobody gets half the board before (0 in the
   * tick that decided the match), and the other texts that stay on the board
   * now (openingTexts()).
   * Returns the ticks to stand still and the sounds to play.
   */
  apply(
    events: readonly MatchEvent[],
    percents: Percents,
    textScale: number,
    finishIn = Infinity,
    still: readonly PlacedLook[] = []
  ): { stop: number; cues: FxCue[] } {
    const change = { 1: 0, 2: 0 };
    for (const id of PLAYER_IDS) change[id] = percents[id] - this.seen[id];
    const before = this.seen;
    this.seen = { ...percents };
    const cues: FxCue[] = [];
    const yielding: FxText[] = [];
    let stop = 0;
    for (const event of events) {
      this.addShapes(event);
      const fx = eventFx(event, change, textScale, this.takeTurn(event, before, percents));
      for (const request of fx.texts) {
        const text = this.sized(request, textScale);
        if (text.yields) yielding.push(text);
        else this.texts.push({ ...text, ...this.standingPlace(text) });
      }
      for (const cue of fx.cues) addCue(cues, cue);
      stop = Math.max(stop, fx.stop);
      if (fx.shake !== null) this.shake = fx.shake;
    }
    // Once the others of the tick have their places.
    for (const text of yielding) {
      // FINISH! too when it comes up before the text is gone: the ticks the match stands still in between only put it off.
      const inWay = finishIn < text.life ? [...still, finishText(textScale)] : still;
      this.texts.push({ ...text, ...this.clearPlace(text, inWay) });
    }
    // While they hold the same, the one who was ahead still counts as leading.
    if (percents[YOU] !== percents[CPU]) this.leader = percents[YOU] > percents[CPU] ? YOU : CPU;
    return { stop, cues };
  }

  /**
   * FINISH! comes up. A text that gives way and would be on it, now or on its
   * way up, is gone: one from before anyone could tell, or one with no room left.
   */
  finish(textScale: number): void {
    const finish = this.boxOf(finishText(textScale));
    this.texts = this.texts.filter((text) => !text.yields || !meets(text, finish));
  }

  /** How far the board is off its place (board units), in a fixed pattern over the ticks. */
  shakeOffset(): { x: number; y: number } {
    return {
      x: (((this.age * 7) % 5) / 4 - 0.5) * this.shake,
      y: (((this.age * 3 + 1) % 5) / 4 - 0.5) * this.shake,
    };
  }

  /** Takes an event into the course of the match; `before` and `after` are what is held around its tick. */
  private takeTurn(event: MatchEvent, before: Percents, after: Percents): EventTurn {
    const foe = opponentOf(event.who);
    if (event.type === 'claim') {
      const overtakes = this.leader === foe && before[foe] >= OVERTAKE_FROM_PERCENT && after[event.who] > after[foe];
      return { ...NO_TURN, overtakes };
    }
    if (!wasStopped(event)) return NO_TURN;
    const payback = event.who === CPU && this.owesPayback;
    this.owesPayback = event.who === YOU;
    this.streak = event.who === YOU ? 0 : this.streak + 1;
    return { ...NO_TURN, streak: this.streak, payback };
  }

  private addShapes(event: MatchEvent): void {
    const foe = opponentOf(event.who);
    if (event.type === 'lose') {
      this.breaks.push({
        line: event.line,
        origin: breakIndex(event),
        color: PLAYER_LIGHT_COLORS[event.who],
        ringColor: event.why === 'wisp' ? COLOR_WISP_RING : PLAYER_LIGHT_COLORS[foe],
        age: 0,
      });
      return;
    }
    if (event.cells.length > 0) {
      this.flashes.push({ cells: event.cells, color: '#ffffff', falling: false, life: CLAIM_FLASH_LIFE, age: 0 });
    }
    if (event.eroded.length > 0) {
      this.flashes.push({ cells: event.eroded, color: PLAYER_COLORS[foe], falling: true, life: EROSION_LIFE, age: 0 });
    }
  }

  /** A text at the size it is shown at, still where it would like to be. */
  private sized(request: FxTextRequest, textScale: number): FxText {
    const size = request.size * textScale;
    const width = this.measure(request.text, size);
    const peak = request.hop ? HOP_PEAK : 1;
    const outlined = width + size * OUTLINE_WIDTH;
    let fit = Math.min(1, (BOARD_UNITS_WIDTH - 2 * EDGE_X) / (width * peak));
    if (request.yields) fit = Math.min(fit, (BOARD_UNITS_WIDTH - 2 * SHAKE_ROOM) / (outlined * peak));
    return {
      ...request,
      size,
      fit,
      halfWidth: (width / 2) * (request.hop ? HOP_ROOM : 1),
      halfHeight: size * HALF_HEIGHT,
      drawnHalfWidth: (outlined / 2) * fit,
      drawnHalfHeight: size * fit * HALF_HEIGHT,
      age: 0,
    };
  }

  /**
   * The place of a text that does not give way: inside the board, and above each one of its kind that is still new
   * and in its way (or below it when there is no room above), one after the other. It goes by the room each takes
   * (`halfWidth`, `halfHeight`), not by how they are drawn.
   */
  private standingPlace(text: FxText): { x: number; y: number } {
    const { halfWidth, halfHeight } = text;
    const x = clamp(text.x, EDGE_X + halfWidth, BOARD_UNITS_WIDTH - EDGE_X - halfWidth);
    let y = clamp(text.y, EDGE_TOP + halfHeight, BOARD_UNITS_HEIGHT - EDGE_BOTTOM - halfHeight);
    for (const other of this.texts) {
      if (other.yields || other.age >= TEXT_NEW_TICKS) continue;
      if (Math.abs(other.x - x) >= halfWidth + other.halfWidth) continue;
      if (Math.abs(other.y - y) >= halfHeight + other.halfHeight) continue;
      const apart = halfHeight + other.halfHeight + TEXT_GAP;
      y = other.y - apart > EDGE_TOP_MOVED + halfHeight ? other.y - apart : other.y + apart;
    }
    return { x, y };
  }

  /**
   * The place of a text that gives way: where it would like to be, whole on the board, when it is on nothing there,
   * and else the nearest place it is on nothing at. In its way is every text placed before it and still shown, and
   * those of `still`, which stay where they are: FINISH! is one of them when it comes up before the text is gone.
   * With no room left it goes where it covers the least.
   */
  private clearPlace(text: FxText, still: readonly PlacedLook[]): { x: number; y: number } {
    const { drawnHalfHeight } = text;
    const peak = text.hop ? HOP_PEAK : 1;
    const outline = (text.size * text.fit * OUTLINE_WIDTH) / 2;
    // The letters keep off the side, and the outline as far as a shake goes. One as wide as the board is in its middle.
    const reach = text.drawnHalfWidth * peak + Math.max(EDGE_X - outline * peak, SHAKE_ROOM);
    const fromEdge = Math.min(reach, BOARD_UNITS_WIDTH / 2);
    // How far it gets above and below its place until it is gone: at the height of its bounce, and on its way up.
    let above = 0;
    let below = 0;
    for (let age = 0; age < text.life; age++) {
      const half = drawnHalfHeight * drawnScale(text, age);
      above = Math.max(above, half + textRise(age));
      below = Math.max(below, half - textRise(age));
    }
    const highest = SHAKE_ROOM + above;
    const lowest = BOARD_UNITS_HEIGHT - Math.max(EDGE_BOTTOM + drawnHalfHeight, SHAKE_ROOM + below);
    const x = clamp(text.x, fromEdge, BOARD_UNITS_WIDTH - fromEdge);
    const y = clamp(text.y, Math.max(EDGE_TOP + drawnHalfHeight, highest), lowest);
    const obstacles = [
      ...this.texts.map((other) => obstacleFor(text, other)),
      ...still.map((look) => this.stillObstacle(text, look)),
    ];
    const coveredAt = (atX: number, atY: number): number =>
      obstacles.reduce((sum, other) => sum + coveredArea(other, atX, atY), 0);
    let best = { x, y };
    let least = coveredAt(x, y);
    // Every place right by another text or at an edge is looked at: the one covering the least is taken, clear if any
    // is, and of those the nearest, rather up or down than to the side. With no room left, the places right against
    // the others too: the gap would only have it cover more of what is on its other side.
    for (const gap of [TEXT_GAP, 0]) {
      if (least === 0) break;
      const beside = (at: number, apart: number): number[] => [at - apart - gap, at + apart + gap];
      const xs = [fromEdge, BOARD_UNITS_WIDTH - fromEdge, ...obstacles.flatMap((other) => beside(other.x, other.apartX))];
      const ys = [highest, lowest, ...obstacles.flatMap((other) => beside(other.y, other.apartY))];
      for (const place of [x, ...xs].flatMap((atX) => [y, ...ys].map((atY) => ({ x: atX, y: atY })))) {
        if (place.x < fromEdge || place.x > BOARD_UNITS_WIDTH - fromEdge || place.y < highest || place.y > lowest) continue;
        const covered = coveredAt(place.x, place.y);
        const nearer = Math.abs(place.x - x) - Math.abs(best.x - x) || Math.abs(place.y - y) - Math.abs(best.y - y);
        if (covered > least || (covered === least && nearer >= 0)) continue;
        best = place;
        least = covered;
      }
    }
    return best;
  }

  /**
   * A text that stays where it is in the way of `text`, for as long as that is shown. It does not go up as `text`
   * does, so it reaches down by as much as that will.
   */
  private stillObstacle(text: FxText, look: PlacedLook): Obstacle {
    const box = this.boxOf(look);
    const halfRise = textRise(text.life) / 2;
    const peak = text.hop ? HOP_PEAK : 1;
    const apart = { x: text.drawnHalfWidth * peak + box.halfWidth, y: text.drawnHalfHeight * peak + box.halfHeight + halfRise };
    return obstacle(box.x, box.y + halfRise, [apart]);
  }

  /** A text that stays where it is, as it is drawn, outline and all. */
  private boxOf({ x, y, text, size }: PlacedLook): Box {
    return { x, y, halfWidth: (this.measure(text, size) + size * OUTLINE_WIDTH) / 2, halfHeight: size * HALF_HEIGHT };
  }
}

interface Box {
  x: number;
  y: number;
  halfWidth: number;
  halfHeight: number;
}

/** Whether a text is on `box` as it is drawn, outline and all, at any time from now until it is gone. */
function meets(text: FxText, box: Box): boolean {
  for (let age = text.age; age < text.life; age++) {
    const scale = drawnScale(text, age);
    const wide = text.drawnHalfWidth * scale + box.halfWidth - Math.abs(text.x - box.x);
    const high = text.drawnHalfHeight * scale + box.halfHeight - Math.abs(text.y - textRise(age) - box.y);
    if (wide > 0 && high > 0) return true;
  }
  return false;
}

/** How far apart the middles of two things have to be for them not to meet, each way. */
interface Apart {
  x: number;
  y: number;
}

/** Something a text that gives way keeps clear of. */
interface Obstacle {
  /** Its middle. */
  x: number;
  y: number;
  /** One for every size the two are seen at together. */
  apart: readonly Apart[];
  /** The farthest of them each way: beyond it the text is clear whatever the size. */
  apartX: number;
  apartY: number;
}

function obstacle(x: number, y: number, apart: readonly Apart[]): Obstacle {
  return { x, y, apart, apartX: Math.max(...apart.map((one) => one.x)), apartY: Math.max(...apart.map((one) => one.y)) };
}

/**
 * `other` in the way of `text`, which is about to come up: the two as they are drawn, outline and all, tick by tick
 * for as long as both are shown. They go up alike, so their middles stay as far apart as they are now.
 */
function obstacleFor(text: FxText, other: FxText): Obstacle {
  const together = Math.min(text.life, other.life - other.age);
  const apart: Apart[] = [];
  // Past the bounce of both nothing changes.
  for (let tick = 0; tick < together && tick <= HOP_TICKS; tick++) {
    const own = drawnScale(text, tick);
    const theirs = drawnScale(other, other.age + tick);
    apart.push({
      x: text.drawnHalfWidth * own + other.drawnHalfWidth * theirs,
      y: text.drawnHalfHeight * own + other.drawnHalfHeight * theirs,
    });
  }
  return obstacle(other.x, other.y - textRise(other.age), apart);
}

/** The most of an obstacle that a text with its middle at `x`, `y` covers at a time. */
function coveredArea(obstacle: Obstacle, x: number, y: number): number {
  const offX = Math.abs(x - obstacle.x);
  const offY = Math.abs(y - obstacle.y);
  if (offX >= obstacle.apartX || offY >= obstacle.apartY) return 0;
  return Math.max(...obstacle.apart.map((apart) => Math.max(0, apart.x - offX) * Math.max(0, apart.y - offY)));
}

/** The scale a text is drawn at, `age` ticks old, besides its `fit`. */
function drawnScale(text: Pick<FxText, 'hop'>, age: number): number {
  return text.hop ? hopScale(age) : 1;
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

/** The scale of a text that bounces in, `age` ticks old. */
export function hopScale(age: number): number {
  if (age < 5) return 0.3 + age * 0.21;
  if (age < 13) return HOP_PEAK - (age - 5) * 0.05;
  if (age < HOP_TICKS) return 0.95 + (age - 13) * 0.0125;
  return 1;
}

/** How far a text has gone up from its place, `age` ticks old (board units). */
export function textRise(age: number): number {
  return age * 0.6;
}

export function textOpacity(text: Pick<FxText, 'age' | 'life'>): number {
  return Math.min(1, (text.life - text.age) / TEXT_FADE_TICKS);
}

/** Ticks since the piece at `index` of a breaking line came loose; below 0 while it is still in place. */
export function breakPieceAge(broken: Pick<FxBreak, 'age' | 'origin'>, index: number): number {
  return broken.age - BREAK_WAIT_TICKS - Math.abs(index - broken.origin) * BREAK_TICKS_PER_CELL;
}

export function breakPieceOpacity(pieceAge: number): number {
  return pieceAge < 0 ? 1 : Math.max(0, 1 - pieceAge / BREAK_PIECE_LIFE);
}

/** The ring where the line was touched. */
export function breakRingOpacity(broken: Pick<FxBreak, 'age'>): number {
  return Math.max(0, 1 - broken.age / BREAK_RING_LIFE);
}

/** Whether anything of a breaking line is still to be seen: a short one is gone well before its time is up. */
export function isBreakShown(broken: Pick<FxBreak, 'age' | 'origin' | 'line'>): boolean {
  return (
    breakRingOpacity(broken) > 0 || broken.line.some((_, index) => breakPieceOpacity(breakPieceAge(broken, index)) > 0)
  );
}
