// The course of a versus match: ready (waiting for the first direction), play,
// end (FINISH!) and result, one tick at a time. No DOM: it holds the match,
// the CPU player and the effects, and tells its host which sounds to play and
// when the match is decided.
import { mulberry32 } from '../core/rng';
import { HitStop } from '../fx/hitStop';
import type { MessageKey } from '../i18n';
import { Bot } from './core/bot';
import { LEVELS, LEVEL_WISP_SPEED, LevelId, botSeed } from './core/levels';
import { Match, MatchResult } from './core/match';
import { BOARD_HEIGHT, Move, PlayerId, opponentOf } from './core/rules';
import { FxCue, MeasureText, VersusFx, openingTexts, wasStopped } from './fx';
import { Glide, WispTail } from './view/glide';
import type { VersusPhase } from './view/renderer';

/** Ticks before a direction starts the match, so the press that opened it does not. */
export const READY_GUARD_TICKS = 20;
/** FINISH! stays this long before the result. */
export const END_TICKS = 80;
/** Ticks before a key or a tap on the field retries, so one meant for the match, or for POST TO X, does not. */
export const RETRY_GUARD_TICKS = 30;
/** The last seconds each get a beep. */
const COUNTDOWN_TICKS = 600;
const TICKS_PER_SECOND = 60;
/** The hint to draw a first line waits this long. */
const DRAW_HINT_TICKS = 40;
/** Below this share of the board's height the marker would be under the line of text at the bottom. */
const LOWER_PART = 0.7;

/** Whether the hint line of a running match goes to the top for a marker on `row`: from row 51 on. */
export function isHintAtTop(row: number): boolean {
  return row > BOARD_HEIGHT * LOWER_PART;
}

export interface VersusMatchOptions {
  level: LevelId;
  seed: number;
  /** Length of the match in ticks (60 seconds when left out). */
  ticks?: number;
  /** Has a CPU player play the person's side too, from the first tick. */
  autopilot?: boolean;
  /** Counts toward the record. */
  counted: boolean;
}

export type VersusSound = FxCue | { kind: 'countdown' };

export interface VersusControllerHost {
  playSound: (sound: VersusSound) => void;
  measureText: MeasureText;
  /** How much larger text is drawn for a small field. */
  textScale: () => number;
  /** START!: the clock runs from here to the end of the match. */
  onGo: () => void;
  /** The match has just been decided. */
  onDecided: (result: MatchResult, options: VersusMatchOptions) => void;
}

/** What a tick reads of the game's input. */
export interface VersusInput {
  dx: -1 | 0 | 1;
  dy: -1 | 0 | 1;
  /** A key, or a tap on the field, was pressed. */
  confirm: boolean;
}

export function moveOf(input: Pick<VersusInput, 'dx' | 'dy'>): Move {
  if (input.dx !== 0) return input.dx > 0 ? 0 : 2;
  if (input.dy !== 0) return input.dy > 0 ? 1 : 3;
  return -1;
}

/** Every hint a match shows: how to start, how to draw and to claim a first line, and the guard. */
export const VERSUS_HINT_KEYS = ['versus.hint.go.key', 'versus.hint.draw', 'versus.hint.join', 'versus.hint.safe'] as const satisfies readonly MessageKey[];

export interface VersusHint {
  textKey: MessageKey;
  /** At the top of the field, out of the marker's way. */
  top: boolean;
  /** Ticks since this hint came up. */
  age: number;
}

export class VersusController {
  match!: Match;
  fx!: VersusFx;
  glide!: Glide;
  wispTail!: WispTail;
  phase: VersusPhase = 'ready';
  /** Ticks since the phase began. */
  age = 0;
  /** Changes with every territory change and every new match. */
  boardVersion = 0;
  /** Lines each player stopped. */
  stops: Record<PlayerId, number> = { 1: 0, 2: 0 };
  options!: VersusMatchOptions;

  private cpu!: Bot;
  private autopilot: Bot | null = null;
  private readonly hitStop = new HitStop();
  /** The person has claimed once: how to draw needs no more telling. */
  private hasClaimed = false;
  private hint: VersusHint | null = null;
  /** On the result, the age past which a key or a tap retries. */
  private retryAfter = RETRY_GUARD_TICKS;

  constructor(private readonly host: VersusControllerHost) {}

  start(options: VersusMatchOptions): void {
    const { level, seed, ticks, autopilot } = options;
    this.options = options;
    this.match = new Match(mulberry32(seed), { wispSpeed: LEVEL_WISP_SPEED[level], ticks });
    this.cpu = new Bot(2, LEVELS[level], mulberry32(botSeed(seed)));
    this.autopilot = autopilot ? new Bot(1, LEVELS.hard, mulberry32(seed ^ 77)) : null;
    this.fx = new VersusFx(this.host.measureText);
    this.glide = new Glide(this.match);
    this.wispTail = new WispTail(this.match.wisp);
    this.stops = { 1: 0, 2: 0 };
    this.hitStop.clear();
    this.hasClaimed = false;
    this.hint = null;
    this.boardVersion++;
    this.enter('ready');
    if (this.autopilot) this.go();
  }

  /** One tick. Returns true when the person asked for another match (on the result). */
  tick(readInput: () => VersusInput): boolean {
    this.age++;
    this.fx.advance();
    let retry = false;
    if (this.phase === 'play') {
      // While the match stands still nothing is read, so a turn is not lost.
      if (!this.hitStop.consume()) this.play(moveOf(readInput()));
    } else {
      // The markers slide on to where the match left them.
      this.glide.update(this.match);
      const input = readInput();
      if (this.phase === 'ready' && this.age > READY_GUARD_TICKS && moveOf(input) >= 0) {
        this.go();
        this.play(moveOf(input));
      } else if (this.phase === 'end' && this.age >= END_TICKS) {
        this.enter('result');
      } else if (this.phase === 'result') {
        retry = input.confirm && this.age > this.retryAfter;
      }
    }
    this.updateHint();
    return retry;
  }

  /** On the result: no key and no tap retries for RETRY_GUARD_TICKS from now, as when it came up. */
  holdRetry(): void {
    this.retryAfter = this.age + RETRY_GUARD_TICKS;
  }

  remainingTicks(): number {
    return Math.max(0, this.match.timeLimit - this.match.tick);
  }

  /** The time ran out before anyone held half. */
  isTimeUp(): boolean {
    return this.match.tick >= this.match.timeLimit;
  }

  currentHint(): Readonly<VersusHint> | null {
    return this.hint;
  }

  private enter(phase: VersusPhase): void {
    this.phase = phase;
    this.age = 0;
    this.retryAfter = RETRY_GUARD_TICKS;
  }

  private go(): void {
    this.enter('play');
    this.host.playSound({ kind: 'versus', cue: 'versus-go' });
    this.host.onGo();
  }

  private play(move: Move): void {
    const { match } = this;
    this.glide.update(match);
    match.step(this.autopilot ? this.autopilot.decide(match) : move, this.cpu.decide(match));
    this.wispTail.update(match.wisp);
    this.takeEvents();
    const left = this.remainingTicks();
    if (left > 0 && left <= COUNTDOWN_TICKS && left % TICKS_PER_SECOND === 0) this.host.playSound({ kind: 'countdown' });
    if (match.result === null) return;
    this.fx.finish(this.host.textScale());
    this.enter('end');
    this.host.playSound({ kind: 'versus', cue: match.result === 'win' ? 'versus-win' : 'versus-lose' });
    this.host.onDecided(match.result, this.options);
  }

  private takeEvents(): void {
    const events = this.match.drainEvents();
    if (events.length === 0) return;
    for (const event of events) {
      if (event.type === 'claim') {
        this.boardVersion++;
        if (event.who === 1) this.hasClaimed = true;
      } else if (wasStopped(event)) {
        this.stops[opponentOf(event.who)]++;
      }
    }
    const percents = { 1: this.match.percent(1), 2: this.match.percent(2) };
    // FINISH! is up at once when the match is decided, and when the time is up at the latest.
    const finishIn = this.match.result === null ? this.remainingTicks() : 0;
    const textScale = this.host.textScale();
    // The names are where this tick's frame draws them: the markers were moved on before the match stepped.
    const still = openingTexts(this.match.tick, (id) => this.glide.position(id), textScale);
    const { stop, cues } = this.fx.apply(events, percents, textScale, finishIn, still);
    this.hitStop.request(stop);
    for (const cue of cues) this.host.playSound(cue);
  }

  private updateHint(): void {
    const textKey = this.hintKey();
    if (textKey === null) {
      this.hint = null;
      return;
    }
    const top = this.phase === 'play' && isHintAtTop(this.match.player(1).y);
    const age = this.hint?.textKey === textKey ? this.hint.age + 1 : 0;
    this.hint = { textKey, top, age };
  }

  private hintKey(): MessageKey | null {
    if (this.phase === 'ready') return 'versus.hint.go.key';
    if (this.phase !== 'play') return null;
    const you = this.match.player(1);
    if (you.guarded) return 'versus.hint.safe';
    if (this.hasClaimed) return null;
    if (you.line.length > 0) return 'versus.hint.join';
    return this.match.tick > DRAW_HINT_TICKS ? 'versus.hint.draw' : null;
  }
}
