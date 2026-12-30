import { beforeEach, describe, expect, it } from 'vitest';
import type { MatchResult } from './core/match';
import {
  END_TICKS,
  READY_GUARD_TICKS,
  RETRY_GUARD_TICKS,
  VersusController,
  moveOf,
  type VersusInput,
  type VersusMatchOptions,
  type VersusSound,
} from './controller';
import { type FxText, finishText, hopScale, openingTexts, textRise } from './fx';
import { OUTLINE_WIDTH } from './view/textStamps';

const NONE: VersusInput = { dx: 0, dy: 0, confirm: false };
const RIGHT: VersusInput = { dx: 1, dy: 0, confirm: true };
const DOWN: VersusInput = { dx: 0, dy: 1, confirm: true };
const UP: VersusInput = { dx: 0, dy: -1, confirm: true };

let sounds: VersusSound[];
let decided: { result: MatchResult; options: VersusMatchOptions }[];
let goes: number;
let controller: VersusController;

const cues = (cue: string) => sounds.filter((sound) => sound.kind === 'versus' && sound.cue === cue).length;

function run(ticks: number, input: VersusInput = NONE): void {
  for (let i = 0; i < ticks; i++) controller.tick(() => input);
}

function runUntil(phase: string, input: VersusInput = NONE, limit = 8000): void {
  for (let i = 0; i < limit && controller.phase !== phase; i++) controller.tick(() => input);
  expect(controller.phase).toBe(phase);
}

/**
 * What the effects of the match just started are told of FINISH!: for every tick with events, the ticks left then
 * (0 once it is decided) and the ticks until FINISH! as told; and the ticks of the match at which it is said to be up.
 */
function toldOfFinish(): { ticks: Array<[left: number, finishIn: number | undefined]>; ups: number[] } {
  const { fx, match } = controller;
  const told: ReturnType<typeof toldOfFinish> = { ticks: [], ups: [] };
  const apply = fx.apply.bind(fx);
  fx.apply = (events, percents, textScale, finishIn, still) => {
    told.ticks.push([match.result === null ? match.timeLimit - match.tick : 0, finishIn]);
    return apply(events, percents, textScale, finishIn, still);
  };
  const finish = fx.finish.bind(fx);
  fx.finish = (textScale) => {
    told.ups.push(match.tick);
    finish(textScale);
  };
  return told;
}

/** Board units of FINISH! a text covers as it is drawn now, outlines and all, the way it covers less. */
function onFinish({ text, size, fit, hop, age, x, y }: FxText): number {
  const finish = finishText(1);
  const scale = fit * (hop ? hopScale(age) : 1);
  // No letter is higher than the font size.
  const [width, height] = [text.length * size, size].map((side) => (side + size * OUTLINE_WIDTH) * scale);
  const [finishWidth, finishHeight] = [finish.text.length * finish.size, finish.size].map((side) => side + finish.size * OUTLINE_WIDTH);
  const wide = (width + finishWidth) / 2 - Math.abs(x - finish.x);
  const high = (height + finishHeight) / 2 - Math.abs(y - textRise(age) - finish.y);
  return Math.max(0, Math.min(wide, high));
}

beforeEach(() => {
  sounds = [];
  decided = [];
  goes = 0;
  controller = new VersusController({
    playSound: (sound) => sounds.push(sound),
    measureText: (text, size) => text.length * size,
    textScale: () => 1,
    onGo: () => goes++,
    onDecided: (result, options) => decided.push({ result, options }),
  });
});

describe('moveOf', () => {
  it('reads a direction, sideways first, and none', () => {
    expect(moveOf({ dx: 1, dy: 0 })).toBe(0);
    expect(moveOf({ dx: 0, dy: 1 })).toBe(1);
    expect(moveOf({ dx: -1, dy: 0 })).toBe(2);
    expect(moveOf({ dx: 0, dy: -1 })).toBe(3);
    expect(moveOf({ dx: -1, dy: 1 })).toBe(2);
    expect(moveOf({ dx: 0, dy: 0 })).toBe(-1);
  });
});

describe('ready', () => {
  beforeEach(() => controller.start({ level: 'normal', seed: 6, counted: true }));

  it('waits for a direction, with the clock standing still', () => {
    run(300);
    expect(controller.phase).toBe('ready');
    expect(controller.match.tick).toBe(0);
    expect(controller.currentHint()?.textKey).toBe('versus.hint.go.key');
    expect(controller.currentHint()?.top).toBe(false);
    expect(goes).toBe(0);
  });

  it('is not started by a key that is no direction', () => {
    run(60, { dx: 0, dy: 0, confirm: true });
    expect(controller.phase).toBe('ready');
  });

  it('is not started by a direction in its first ticks', () => {
    run(READY_GUARD_TICKS, RIGHT);
    expect(controller.phase).toBe('ready');
    run(1, RIGHT);
    expect(controller.phase).toBe('play');
    expect(controller.match.tick).toBe(1);
    expect(cues('versus-go')).toBe(1);
    expect(goes).toBe(1);
  });
});

describe('play', () => {
  it('is decided once, then shows FINISH! and the result', () => {
    controller.start({ level: 'hard', seed: 1, counted: true });
    const told = toldOfFinish();
    run(READY_GUARD_TICKS);
    runUntil('end', DOWN);
    // By half the board, well before the time is up: FINISH! is told to be up in the tick it is, not before.
    expect(controller.isTimeUp()).toBe(false);
    expect(told.ticks.length).toBeGreaterThan(1);
    for (const [left, finishIn] of told.ticks) expect(finishIn).toBe(left);
    expect(told.ticks.at(-1)).toEqual([0, 0]);
    expect(told.ups).toEqual([controller.match.tick]);
    expect(decided).toHaveLength(1);
    expect(decided[0].result).toBe(controller.match.result);
    expect(decided[0].options.counted).toBe(true);
    expect(cues('versus-win') + cues('versus-lose')).toBe(1);
    run(END_TICKS - 1);
    expect(controller.phase).toBe('end');
    run(1);
    expect(controller.phase).toBe('result');
    expect(decided).toHaveLength(1);
  });

  it('tells the effects of the names beside the markers and of START! for as long as they are drawn, where they are drawn', () => {
    // The person's line is touched by the enemy 100 ticks in.
    controller.start({ level: 'normal', seed: 1103, counted: false, autopilot: true });
    const { fx, match, glide } = controller;
    const told: Array<[tick: number, texts: string[]]> = [];
    const apply = fx.apply.bind(fx);
    fx.apply = (events, percents, textScale, finishIn, still) => {
      told.push([match.tick, still!.map((text) => text.text)]);
      expect(still).toEqual(openingTexts(match.tick, (id) => glide.position(id), 1));
      return apply(events, percents, textScale, finishIn, still);
    };
    runUntil('end');
    expect(told[0]).toEqual([100, ['YOU', 'CPU']]);
    expect(told.at(-1)![1]).toEqual([]);
    for (const [tick, texts] of told) expect(texts.length > 0).toBe(tick < 150);
  });

  it('has the lead taken in its last tick told clear of FINISH!, which it would run into in a longer match', () => {
    const finish = finishText(1);
    /** How far apart the middles are in height, and how far they would have to be. */
    const leadAt = (ticks?: number): { apart: number; needed: number } => {
      controller.start({ level: 'hard', seed: 30, ticks, autopilot: true, counted: false });
      while (controller.match.tick < 182) run(1);
      const lead = controller.fx.texts.find((text) => text.text === 'YOU LEAD!')!;
      expect(lead.age).toBe(0);
      // At the height of its bounce.
      return { apart: Math.abs(lead.y - finish.y), needed: lead.drawnHalfHeight * hopScale(5) + finish.size / 2 };
    };
    const longer = leadAt();
    expect(controller.phase).toBe('play');
    expect(longer.apart).toBeLessThan(longer.needed);
    const decided = leadAt(182);
    expect(controller.phase).toBe('end');
    expect(decided.apart).toBeGreaterThan(decided.needed);
  });

  // Both come up in the last ticks, and the match stands still for 16 ticks with them.
  it.each([
    [19, 'HIT BY THE WISP', 25],
    [30, 'YOU LEAD!', 34],
  ] as const)('has a text that is still shown when the time runs out clear of FINISH! from the beginning (seed %d)', (seed, said, age) => {
    /** The text when the match has gone on for 200 ticks. */
    const textAt200 = (ticks: number) => {
      controller.start({ level: 'hard', seed, ticks, autopilot: true, counted: false });
      const told = toldOfFinish();
      while (controller.match.tick < 200) run(1);
      for (const [left, finishIn] of told.ticks) expect(finishIn).toBe(left);
      expect(told.ups).toEqual(ticks === 200 ? [200] : []);
      return controller.fx.texts.find((text) => text.text === said)!;
    };
    const longer = textAt200(800);
    expect(controller.phase).toBe('play');
    expect(longer.age).toBe(age);
    expect(onFinish(longer)).toBeGreaterThan(0);
    const decided = textAt200(200);
    expect(controller.phase).toBe('end');
    expect(controller.isTimeUp()).toBe(true);
    expect(decided.age).toBe(age);
    for (; controller.fx.texts.includes(decided); run(1)) expect(onFinish(decided)).toBe(0);
    expect(controller.phase).toBe('end');
  });

  it('counts the last ten seconds down, once each, to a result by time', () => {
    controller.start({ level: 'easy', seed: 3, ticks: 660, counted: true });
    run(READY_GUARD_TICKS);
    runUntil('end', DOWN);
    expect(controller.match.tick).toBe(660);
    expect(controller.isTimeUp()).toBe(true);
    expect(controller.remainingTicks()).toBe(0);
    expect(sounds.filter((sound) => sound.kind === 'countdown')).toHaveLength(10);
  });

  it('stands still on a stop, without reading the input', () => {
    controller.start({ level: 'normal', seed: 19, autopilot: true, counted: false });
    let stood = 0;
    for (let i = 0; i < 4000 && controller.phase === 'play'; i++) {
      const before = controller.match.tick;
      let reads = 0;
      controller.tick(() => {
        reads++;
        return NONE;
      });
      if (controller.match.tick !== before) continue;
      stood++;
      expect(reads).toBe(0);
    }
    expect(stood).toBeGreaterThan(0);
  });

  it('counts the lines each side stopped', () => {
    controller.start({ level: 'normal', seed: 19, autopilot: true, counted: false });
    runUntil('end');
    expect(controller.stops[1] + controller.stops[2]).toBeGreaterThan(0);
    expect(cues('versus-stop')).toBeGreaterThanOrEqual(controller.stops[1] > 0 ? 1 : 0);
  });

  it('starts at once when a CPU player plays the person\'s side, the same way for the same seed', () => {
    const play = (): string => {
      controller.start({ level: 'normal', seed: 33, autopilot: true, counted: false });
      expect(controller.phase).toBe('play');
      runUntil('end');
      const { match } = controller;
      return [match.tick, match.result, match.percent(1), match.percent(2), controller.stops[1], controller.stops[2]].join();
    };
    expect(play()).toBe(play());
  });

  it('keeps its hint out of the marker\'s way: at the top while it is low on the board, else at the bottom', () => {
    controller.start({ level: 'normal', seed: 6, counted: true });
    run(READY_GUARD_TICKS);
    const tops = new Set<boolean>();
    for (let i = 0; i < 400 && controller.phase !== 'end'; i++) {
      controller.tick(() => (i < 100 ? UP : DOWN));
      const hint = controller.currentHint();
      if (!hint || controller.phase !== 'play') continue;
      expect(hint.top).toBe(controller.match.player(1).y > 50);
      tops.add(hint.top);
    }
    expect(tops).toEqual(new Set([false, true]));
  });
});

describe('result', () => {
  beforeEach(() => {
    controller.start({ level: 'normal', seed: 33, autopilot: true, counted: true });
    runUntil('result');
  });

  it('asks for another match on a press, but not in its first ticks', () => {
    for (let i = 0; i < RETRY_GUARD_TICKS; i++) expect(controller.tick(() => RIGHT)).toBe(false);
    expect(controller.tick(() => NONE)).toBe(false);
    expect(controller.tick(() => RIGHT)).toBe(true);
  });

  it('holds such a press back for as many ticks again when told to, on this result only', () => {
    run(200);
    controller.holdRetry();
    for (let i = 0; i < RETRY_GUARD_TICKS; i++) expect(controller.tick(() => RIGHT)).toBe(false);
    // Dropped, not kept for later.
    expect(controller.tick(() => NONE)).toBe(false);
    expect(controller.tick(() => RIGHT)).toBe(true);

    controller.holdRetry();
    controller.start({ level: 'normal', seed: 33, autopilot: true, counted: true });
    runUntil('result');
    run(RETRY_GUARD_TICKS);
    expect(controller.tick(() => RIGHT)).toBe(true);
  });

  it('starts again from nothing', () => {
    controller.start({ level: 'normal', seed: 5, counted: true });
    expect(controller.phase).toBe('ready');
    expect(controller.stops).toEqual({ 1: 0, 2: 0 });
    expect(controller.match.tick).toBe(0);
    expect(controller.match.result).toBeNull();
    expect(controller.fx.texts).toHaveLength(0);
  });

  it('with the stops in a row, a payback owed and the lead forgotten', () => {
    const texts = (seed: number, ticks: number): string[] => {
      const seen = new Set<object>();
      controller.start({ level: 'hard', seed, ticks, autopilot: true, counted: false });
      const shown: string[] = [];
      while (controller.phase === 'play') {
        run(1);
        for (const text of controller.fx.texts) if (!seen.has(text)) shown.push(text.text);
        for (const text of controller.fx.texts) seen.add(text);
      }
      return shown;
    };
    // The first line stopped in it is the CPU's, and it ends with two in a row.
    const first = texts(37, 900);
    expect(first).toContain('2 IN A ROW!');
    expect(first).not.toContain('BLOCKED');
    expect(texts(37, 900)).toEqual(first);
    // This one ends before the person paid a stop back.
    const owing = texts(34, 300);
    expect(owing).toContain('BLOCKED');
    expect(owing).not.toContain('PAYBACK!');
    expect(texts(37, 900)).toEqual(first);
  });
});
