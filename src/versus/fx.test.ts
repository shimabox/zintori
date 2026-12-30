import { afterEach, describe, expect, it } from 'vitest';
import { mulberry32 } from '../core/rng';
import { setLocale, t } from '../i18n';
import fixture from './core/__fixtures__/prototype-matches.json';
import { Bot } from './core/bot';
import type { ClaimEvent, LineLostEvent, MatchEvent } from './core/events';
import { LEVELS, LEVEL_WISP_SPEED, type LevelId, botSeed } from './core/levels';
import { Match } from './core/match';
import { MATCH_TICKS, type Move, cellAt, type PlayerId } from './core/rules';
import {
  GO_TICKS,
  NAME_TICKS,
  STOP_TICKS,
  type FxText,
  type FxTextRequest,
  type MeasureText,
  type PlacedLook,
  VersusFx,
  breakPieceAge,
  breakPieceOpacity,
  breakRingOpacity,
  eventFx,
  finishText,
  foreseenTexts,
  goText,
  hopScale,
  isBreakShown,
  nameText,
  openingTexts,
  textOpacity,
  textRise,
} from './fx';
import { Glide, type Position } from './view/glide';
import { OUTLINE_WIDTH, type TextLook } from './view/textStamps';

const claim = (over: Partial<ClaimEvent> = {}): ClaimEvent => ({
  type: 'claim',
  who: 1,
  cells: [cellAt(40, 30), cellAt(41, 30)],
  eroded: [],
  capped: false,
  percent: 5,
  x: 40,
  y: 30,
  ...over,
});

const lose = (over: Partial<LineLostEvent> = {}): LineLostEvent => ({
  type: 'lose',
  who: 2,
  why: 'cut',
  line: [cellAt(50, 40), cellAt(51, 40), cellAt(52, 40)],
  hit: 1,
  x: 52,
  y: 40,
  from: { x: 49, y: 40 },
  ...over,
});

const texts = (fx: { texts: { text: string }[] }): string[] => fx.texts.map((text) => text.text);
const shownTexts = ({ shown }: { shown: { text: string }[] }): string[] => texts({ texts: shown });
const none = { 1: 0, 2: 0 };

type DrawnText = Pick<FxText, 'text' | 'size' | 'fit' | 'hop' | 'age' | 'x' | 'y'>;

/**
 * Board units two texts share as they are drawn now, outlines and all, the way they share less.
 * No letter is higher than the font size; `letter` is its height as a share of that.
 */
function drawnOverlap(a: DrawnText, b: DrawnText, measure: MeasureText, letter = 1): number {
  const [boxA, boxB] = [a, b].map(({ text, size, fit, hop, age, x, y }) => {
    const scale = fit * (hop ? hopScale(age) : 1);
    const [width, height] = [measure(text, size), size * letter].map((side) => (side + size * OUTLINE_WIDTH) * scale);
    return { x, y: y - textRise(age), width, height };
  });
  const wide = (boxA.width + boxB.width) / 2 - Math.abs(boxA.x - boxB.x);
  const high = (boxA.height + boxB.height) / 2 - Math.abs(boxA.y - boxB.y);
  return Math.max(0, Math.min(wide, high));
}

/** A letter of the game's font is about this wide, a Japanese one as wide as it is high. */
const wide: MeasureText = (text, size) => text.length * size * (/[ぁ-ん一-龠]/.test(text) ? 1 : 0.8);
/** Both languages, on a board shown at its size and on one shown small. */
const sizes = [['en', 1], ['en', 1.5], ['ja', 1], ['ja', 1.5]] as const;

/** A text that stays where it is, as one to look at beside those that go up. */
const stillText = (look: PlacedLook): DrawnText => ({ ...look, fit: 1, hop: false, age: 0 });

/**
 * How far a text gets from its place until it is gone, outline and all: up, and down. It bounces in, and goes up.
 * `letter` as for drawnOverlap(); left out, with the little room more that is kept free above and below a letter.
 */
function reach({ size, fit, hop, life }: Pick<FxText, 'size' | 'fit' | 'hop' | 'life'>, letter = 1.04): { above: number; below: number } {
  const half = ((size * letter + size * OUTLINE_WIDTH) / 2) * fit;
  const ages = Array.from({ length: life }, (_, age) => age);
  return {
    above: Math.max(...ages.map((age) => half * (hop ? hopScale(age) : 1) + textRise(age))),
    below: Math.max(...ages.map((age) => half * (hop ? hopScale(age) : 1) - textRise(age))),
  };
}

/** A whole match: the ticks something happened in, with the percents held after each. */
interface Played {
  ticks: Map<number, { events: MatchEvent[]; percents: Record<PlayerId, number> }>;
  /** By tick, while the names are shown: where the markers are drawn (cells). */
  markers: Array<Record<PlayerId, Position>>;
  end: number;
  limit: number;
}
type Rival = { level?: LevelId; inputs?: number[][] };
const played = new Map<string, Played>();

/** Plays a match of two CPU players, or of one against recorded moves, once; `rival` plays the person. */
function play(seed: number, level: LevelId, rival: Rival): Played {
  const key = JSON.stringify([seed, level, rival]);
  const known = played.get(key);
  if (known) return known;
  const match = new Match(mulberry32(seed), { wispSpeed: LEVEL_WISP_SPEED[level] });
  const cpu = new Bot(2, LEVELS[level], mulberry32(botSeed(seed)));
  const person = rival.level ? new Bot(1, LEVELS[rival.level], mulberry32(seed ^ fixture.rivalSeedXor)) : null;
  const moves = (rival.inputs ?? []).flatMap(([move, ticks]) => Array.from({ length: ticks }, () => move as Move));
  const ticks: Played['ticks'] = new Map();
  const glide = new Glide(match);
  const markers: Played['markers'] = [];
  for (let i = 0; i < MATCH_TICKS && match.result === null; i++) {
    // As the controller does: the markers move on, then the match steps.
    glide.update(match);
    match.step(person ? person.decide(match) : moves[i] ?? -1, cpu.decide(match));
    if (match.tick < NAME_TICKS) markers[match.tick] = { 1: { ...glide.position(1) }, 2: { ...glide.position(2) } };
    const events = match.drainEvents();
    if (events.length > 0) ticks.set(match.tick, { events, percents: { 1: match.percent(1), 2: match.percent(2) } });
  }
  const whole = { ticks, markers, end: match.tick, limit: match.timeLimit };
  played.set(key, whole);
  return whole;
}

/** One of the matches of core/__fixtures__/prototype-matches.json. */
function playRecorded(name: string): Played {
  const { seed, level, rival } = fixture.matches.find((match) => match.name === name)!;
  return play(seed, level as LevelId, rival as Rival);
}

/** The names and START! as they are shown `tick` ticks into a match. */
const openingOf = (match: Played, tick: number, scale: number): PlacedLook[] =>
  openingTexts(tick, (id) => match.markers[tick][id], scale);

/**
 * Shows a match as the controller does, the ticks it stands still for too. `seen` is called on every one of them:
 * with what came up, the tick of the match, the ticks until FINISH! at the latest, and the names and START! if
 * shown, or with nothing while the match stands still.
 */
function show(
  match: Played,
  fx: VersusFx,
  scale: number,
  seen: (added: FxText[], tick?: number, finishIn?: number, still?: PlacedLook[]) => void
): void {
  let stop = 0;
  for (let tick = 1; tick <= match.end; tick++) {
    for (; stop > 0; stop--) {
      fx.advance();
      seen([]);
    }
    fx.advance();
    const known = new Set(fx.texts);
    const now = match.ticks.get(tick);
    const finishIn = tick === match.end ? 0 : match.limit - tick;
    const still = openingOf(match, tick, scale);
    if (now) stop = fx.apply(now.events, now.percents, scale, finishIn, still).stop;
    if (tick === match.end) fx.finish(scale);
    seen(fx.texts.filter((text) => !known.has(text)), tick, finishIn, still);
  }
}

/** The places a text that gives way may be at: whole on the board until it is gone, shaken by 7 too. */
function placesFor(text: FxText): { fromEdge: number; highest: number; lowest: number } {
  const peak = text.hop ? hopScale(5) : 1;
  const letters = (wide(text.text, text.size) / 2) * text.fit;
  const { above, below } = reach(text);
  return {
    fromEdge: Math.min(576, Math.max(12 + letters * peak, 7 + text.drawnHalfWidth * peak)),
    highest: 7 + above,
    lowest: 864 - Math.max(14 + text.drawnHalfHeight, 7 + below),
  };
}

/** Half of what a text takes at the most, each way, with the little room more that is kept free above and below a letter. */
function mostOf(one: DrawnText): [number, number] {
  const largest = one.fit * (one.hop ? hopScale(5) : 1);
  return [((wide(one.text, one.size) + one.size * OUTLINE_WIDTH) / 2) * largest, ((one.size * 1.04 + one.size * OUTLINE_WIDTH) / 2) * largest];
}

/**
 * The most of `other` that `text`, about to come up at `x`, `y`, covers at a time (an area), for as long as both are
 * shown. `other` is a text shown then, or one that stays where it is (`stays`): that is there until `text` is gone.
 */
function coveredOf(text: FxText, x: number, y: number, other: DrawnText & { life?: number }, stays: boolean): number {
  const [ownWidth, ownHeight] = mostOf(text);
  const [width, height] = mostOf(other);
  // Too far apart at their largest, they never meet. Two texts that go up do so alike.
  if (Math.abs(x - other.x) >= ownWidth + width) return 0;
  if (!stays && Math.abs(y - other.y + textRise(other.age)) >= ownHeight + height) return 0;
  // Past the bounce of both nothing changes between two texts that go up.
  const ticks = stays ? text.life : Math.min(18, text.life, other.life! - other.age);
  let most = 0;
  for (let tick = 0; tick < ticks; tick++) {
    const [a, b] = [{ ...text, x, y, age: tick }, stays ? other : { ...other, age: other.age + tick }].map((one) => {
      const scale = one.fit * (one.hop ? hopScale(one.age) : 1);
      const halfWidth = ((wide(one.text, one.size) + one.size * OUTLINE_WIDTH) / 2) * scale;
      const halfHeight = ((one.size * 1.04 + one.size * OUTLINE_WIDTH) / 2) * scale;
      return { x: one.x, y: one.y - textRise(one.age), halfWidth, halfHeight };
    });
    const across = a.halfWidth + b.halfWidth - Math.abs(a.x - b.x);
    const down = a.halfHeight + b.halfHeight - Math.abs(a.y - b.y);
    if (across > 0 && down > 0) most = Math.max(most, across * down);
  }
  return most;
}

/** What is in the way of a text that gives way: the texts shown as it came up (as they were then), and what stays where it is. */
interface InWay {
  others: readonly FxText[];
  /** The names and START!, and FINISH! if that was to come up on it. */
  still: readonly PlacedLook[];
}

const inWayOf = (others: readonly FxText[], finishIn: number, life: number, scale: number, still: readonly PlacedLook[] = []): InWay => ({
  others,
  still: finishIn < life ? [...still, finishText(scale)] : still,
});

/** All a text that gives way covers at a place, of what is in its way. */
function coveredAt(text: FxText, x: number, y: number, { others, still }: InWay): number {
  const ofOthers = others.reduce((sum, other) => sum + coveredOf(text, x, y, other, false), 0);
  return still.reduce((sum, look) => sum + coveredOf(text, x, y, stillText(look), true), ofOthers);
}

/** The least a text that gives way could cover of what is in its way, anywhere it may be: looks every `step` units. */
function leastCovered(text: FxText, inWay: InWay, step = 8): number {
  const { fromEdge, highest, lowest } = placesFor(text);
  let least = Infinity;
  for (let y = highest; y <= lowest && least > 0; y += step) {
    for (let x = fromEdge; x <= 1152 - fromEdge && least > 0; x += step) least = Math.min(least, coveredAt(text, x, y, inWay));
  }
  return least;
}

/** Whether a text that gives way had a place on the board clear of what was in its way as it came up. */
const hadRoom = (text: FxText, inWay: InWay): boolean => leastCovered(text, inWay) === 0;

afterEach(() => setLocale('en'));

describe('what a claim shows', () => {
  it('yours: +N% bouncing in, larger the more was taken', () => {
    const small = eventFx(claim({ percent: 5 }), { 1: 5, 2: 0 }, 1);
    const large = eventFx(claim({ percent: 20 }), { 1: 20, 2: 0 }, 1);
    expect(texts(small)).toEqual(['+5%']);
    expect(small.texts[0]).toMatchObject({ size: 51, hop: true });
    expect(large.texts[0]).toMatchObject({ text: '+20%', size: 96, hop: true });
    expect(small.cues).toEqual([{ kind: 'claim', share: 0.05 }]);
    expect(small.shake).toBeNull();
    expect(large.shake).toBe(8);
    expect(large.stop).toBe(0);
  });

  it('yours at the limit of one claim: MAX! under it', () => {
    const fx = eventFx(claim({ percent: 25, capped: true }), { 1: 25, 2: 0 }, 1);
    expect(texts(fx)).toEqual(['+25%', 'MAX!']);
    expect(fx.texts[1].y - fx.texts[0].y).toBe(90);
  });

  it('the CPU\'s: +N% in its own color, always the same size, and never MAX!', () => {
    const fx = eventFx(claim({ who: 2, percent: 25, capped: true }), { 1: 0, 2: 25 }, 1);
    expect(texts(fx)).toEqual(['+25%']);
    expect(fx.texts[0]).toMatchObject({ size: 36, hop: false, fill: '#ff9db4' });
    expect(fx.cues).toEqual([{ kind: 'versus', cue: 'versus-cpu-claim' }]);
    expect(fx.shake).toBeNull();
  });

  it('wearing territory off: −N% in the loser\'s color, with a sound for each side', () => {
    const eroded = [cellAt(60, 30)];
    const yours = eventFx(claim({ eroded }), { 1: 5, 2: -2 }, 1);
    expect(texts(yours)).toEqual(['−2%', '+5%']);
    expect(yours.texts[0]).toMatchObject({ fill: '#ff9db4', size: 36 });
    expect(yours.cues[0]).toEqual({ kind: 'versus', cue: 'versus-erode' });

    const theirs = eventFx(claim({ who: 2, eroded }), { 1: -9, 2: 18 }, 1);
    expect(texts(theirs)).toEqual(['−9%', '+18%']);
    expect(theirs.texts[0]).toMatchObject({ fill: '#a9c4ff', size: 52 });
    expect(theirs.cues[0]).toEqual({ kind: 'versus', cue: 'versus-eroded' });
  });

  it('too little for a whole percent: no number', () => {
    expect(texts(eventFx(claim({ eroded: [cellAt(60, 30)] }), none, 1))).toEqual([]);
  });
});

describe('what a lost line shows', () => {
  it.each(['cut', 'swallow'] as const)('the CPU\'s, stopped by you (%s): the text, a stop, a shake and the sound', (why) => {
    const fx = eventFx(lose({ why, hit: why === 'cut' ? 1 : -1 }), none, 1);
    expect(texts(fx)).toEqual(['STOPPED!']);
    expect(fx.texts[0].x).toBe((why === 'cut' ? 51 : 52) * 12);
    expect(fx).toMatchObject({ stop: STOP_TICKS, shake: 14, cues: [{ kind: 'versus', cue: 'versus-stop' }] });
  });

  it('says it in Japanese on a Japanese page', () => {
    setLocale('ja');
    expect(texts(eventFx(lose(), none, 1))).toEqual(['止めた！']);
  });

  it.each(['cut', 'swallow'] as const)('yours, stopped by the CPU (%s): BLOCKED, a stop, a shake and the miss sound', (why) => {
    const fx = eventFx(lose({ who: 1, why, hit: why === 'cut' ? 1 : -1 }), none, 1);
    expect(texts(fx)).toEqual(['BLOCKED']);
    expect(fx.texts[0]).toMatchObject({ x: (why === 'cut' ? 51 : 52) * 12, y: 40 * 12 - 50, size: 48, hop: false, fill: '#ff9db4' });
    expect(fx).toMatchObject({ stop: STOP_TICKS, shake: 10, cues: [{ kind: 'miss' }] });
  });

  it('yours, touched by the enemy: HIT BY THE WISP, a stop and no shake', () => {
    const fx = eventFx(lose({ who: 1, why: 'wisp' }), none, 1);
    expect(texts(fx)).toEqual(['HIT BY THE WISP']);
    expect(fx).toMatchObject({ stop: STOP_TICKS, shake: null, cues: [{ kind: 'miss' }] });
  });

  it('yours, by your own line: no text and no shake', () => {
    expect(eventFx(lose({ who: 1, why: 'stuck' }), none, 1)).toEqual({
      texts: [],
      stop: STOP_TICKS,
      shake: null,
      cues: [{ kind: 'miss' }],
    });
  });

  it.each(['wisp', 'stuck'] as const)('the CPU\'s own failure (%s): no text, no stop, no sound', (why) => {
    expect(eventFx(lose({ why }), none, 1)).toEqual({ texts: [], stop: 0, shake: null, cues: [] });
  });
});

describe('VersusFx', () => {
  const measure = (text: string, size: number): number => text.length * size * 0.7;

  it('counts percents as the change since the last event', () => {
    const fx = new VersusFx(measure);
    fx.apply([claim()], { 1: 5, 2: 0 }, 1);
    fx.apply([claim()], { 1: 12, 2: 0 }, 1);
    expect(fx.texts.map((text) => text.text)).toEqual(['+5%', '+7%']);
  });

  it('keeps every text inside the board', () => {
    const fx = new VersusFx(measure);
    fx.apply([claim({ cells: [cellAt(1, 1)], percent: 25, capped: true })], { 1: 25, 2: 0 }, 1.5);
    fx.apply([lose({ line: [cellAt(94, 70)], hit: 0 })], { 1: 25, 2: 0 }, 1.5);
    for (const text of fx.texts) {
      expect(text.x - text.halfWidth).toBeGreaterThanOrEqual(12);
      expect(text.x + text.halfWidth).toBeLessThanOrEqual(1140);
      expect(text.y - text.halfHeight).toBeGreaterThanOrEqual(0);
      expect(text.y + text.halfHeight).toBeLessThanOrEqual(864);
    }
  });

  it('moves a text off one that is still new', () => {
    const fx = new VersusFx(measure);
    fx.apply([claim()], { 1: 5, 2: 0 }, 1);
    fx.apply([claim()], { 1: 10, 2: 0 }, 1);
    const [first, second] = fx.texts;
    expect(second.x).toBe(first.x);
    expect(first.y - second.y).toBeCloseTo(first.halfHeight + second.halfHeight + 4);
  });

  // The text on the lead comes with up to three others, and with FINISH! when the claim decides the match.
  it.each(sizes)('keeps the text on the lead on the board, off FINISH!, and off the rest of its claim unless there is no room, wherever that is (%s, texts x%d)', (locale, scale) => {
    setLocale(locale);
    const cells = [1, 48, 94].flatMap((x) => [1, 24, 48, 70].map((y) => cellAt(x, y)));
    const finish: DrawnText = { ...finishText(scale), fit: 1, hop: false, age: 0 };
    const withRoom: string[] = [];
    let clashes = 0;
    for (const taken of cells) {
      for (const worn of cells) {
        for (const [who, percent] of [[1, 25], [1, 12], [2, 25]] as const) {
          for (const finishIn of [Infinity, 0]) {
            const fx = new VersusFx(wide);
            const foe = who === 1 ? 2 : 1;
            fx.apply([claim({ who: foe, cells: [cellAt(48, 36)] })], { ...none, [foe]: 40 }, scale);
            for (let i = 0; i < 70; i++) fx.advance();
            const held = { [who]: 52, [foe]: 31 } as Record<PlayerId, number>;
            fx.apply([claim({ who, cells: [taken], eroded: [worn], percent, capped: percent === 25 })], held, scale, finishIn);
            expect(fx.texts).toHaveLength(who === 1 && percent === 25 ? 4 : 3);
            const lead = fx.texts.at(-1)!;
            expect(lead.text).toBe(t(who === 1 ? 'versus.overtake' : 'versus.overtaken'));
            expect(lead.y - lead.drawnHalfHeight).toBeGreaterThanOrEqual(20 - 1e-9);
            expect(lead.y + lead.drawnHalfHeight).toBeLessThanOrEqual(850 + 1e-9);
            if (finishIn === 0) fx.finish(scale);
            expect(fx.texts).toContain(lead);
            const [self, ...others] = [lead, ...fx.texts.slice(0, -1)].map((text) => ({ ...text }));
            let covers = false;
            let onFinish = 0;
            // The texts go up alike: past their bounce they are on each other or not as before. FINISH! stays.
            for (; fx.texts.includes(lead) && (finishIn === 0 || lead.age <= 17); fx.advance()) {
              if (finishIn === 0) onFinish = Math.max(onFinish, drawnOverlap(lead, finish, wide));
              covers ||= fx.texts.some((other) => other !== lead && drawnOverlap(lead, other, wide) > 0);
            }
            expect(onFinish, `${taken} ${worn}`).toBe(0);
            if (!covers) continue;
            clashes++;
            if (hadRoom(self, inWayOf(others, finishIn, self.life, scale))) withRoom.push(`${who} ${percent} ${taken} ${worn} ${finishIn}`);
          }
        }
      }
    }
    expect(withRoom).toEqual([]);
    // Only the largest texts leave no room.
    if (scale === 1) expect(clashes).toBe(0);
  });

  it('keeps YOU LEAD! clear of the percents beside it as it bounces, and all the while it is shown', () => {
    const fx = new VersusFx(measure);
    fx.apply([claim({ who: 2 })], { 1: 10, 2: 12 }, 1);
    for (let i = 0; i < 70; i++) fx.advance();
    const taken = [cellAt(47, 37), cellAt(48, 37)];
    const worn = [[83, 28], [84, 28], [82, 29], [83, 29], [84, 29], [85, 29]].map(([x, y]) => cellAt(x, y));
    fx.apply([claim({ cells: taken, eroded: worn, percent: 6 })], { 1: 16, 2: 9 }, 1);
    expect(texts(fx)).toEqual(['−3%', '+6%', 'YOU LEAD!']);
    const [lost, gained, lead] = fx.texts;
    expect(lost).toMatchObject({ x: 1008, y: 350 });
    expect(gained).toMatchObject({ x: 576, y: 450 });
    for (; fx.texts.length > 0; fx.advance()) {
      for (const other of [lost, gained]) expect(drawnOverlap(lead, other, measure), `${other.text} at ${lead.age}`).toBe(0);
    }
  });

  it('keeps PAYBACK! clear of a text already on its way up', () => {
    const fx = new VersusFx(measure);
    const at = { line: [cellAt(48, 36)], hit: 0 };
    fx.apply([lose({ ...at, who: 1 })], none, 1);
    for (let i = 0; i < 20; i++) fx.advance();
    fx.apply([lose(at)], none, 1);
    const [blocked, payback] = fx.texts;
    expect(payback.text).toBe('PAYBACK!');
    for (; fx.texts.length === 2; fx.advance()) expect(drawnOverlap(payback, blocked, measure)).toBe(0);
  });

  it('knows the texts a match begins with: the names beside the markers for 150 ticks, START! for 40', () => {
    const marker = { x: 48, y: 30 };
    const shown = (tick: number): string[] => openingTexts(tick, () => marker, 1).map((text) => text.text);
    expect([GO_TICKS, NAME_TICKS]).toEqual([40, 150]);
    expect(shown(39)).toEqual(['YOU', 'CPU', 'START!']);
    expect(shown(40)).toEqual(['YOU', 'CPU']);
    expect(shown(149)).toEqual(['YOU', 'CPU']);
    expect(shown(150)).toEqual([]);
    // Up and to the side of the marker's middle, the CPU's to the other side; farther, and larger, on a small board.
    expect(nameText(1, marker, 1)).toMatchObject({ x: 582 + 74, y: 366 - 44, size: 30 });
    expect(nameText(2, marker, 1)).toMatchObject({ x: 582 - 74, y: 366 - 44, size: 30 });
    expect(nameText(1, marker, 1.5)).toMatchObject({ x: 582 + 111, y: 366 - 66, size: 45 });
    expect(goText(1.5)).toMatchObject({ text: 'START!', x: 576, y: 300, size: 126 });
  });

  it.each(sizes)('keeps a text that gives way clear of the names and START!, where they are as it comes up (%s, texts x%d)', (locale, scale) => {
    setLocale(locale);
    // Right at START!, and at the names of two markers there.
    const still = openingTexts(10, (id) => ({ x: id === 1 ? 40 : 56, y: 31 }), scale);
    expect(still).toHaveLength(3);
    for (const why of ['wisp', 'cut'] as const) {
      const event = lose({ who: 1, why, line: [cellAt(48, 29)], hit: 0 });
      const free = new VersusFx(wide);
      free.apply([event], none, scale);
      const fx = new VersusFx(wide);
      fx.apply([event], none, scale, Infinity, still);
      const [usual, text] = [free.texts[0], fx.texts[0]];
      expect(text.yields).toBe(true);
      const mostOn = (one: FxText): number => {
        const ages = Array.from({ length: one.life }, (_, age) => age);
        return Math.max(...still.flatMap((look) => ages.map((age) => drawnOverlap({ ...one, age }, stillText(look), wide, 1.04))));
      };
      expect(mostOn(usual)).toBeGreaterThan(0);
      expect(mostOn(text)).toBe(0);
    }
  });

  it('still places every text on the board when there is no room left', () => {
    const fx = new VersusFx(measure);
    fx.apply(Array.from({ length: 20 }, () => lose()), none, 1.5);
    expect(fx.texts).toHaveLength(39);
    for (const text of fx.texts) {
      const [halfWidth, halfHeight] = text.yields ? [text.drawnHalfWidth, text.drawnHalfHeight] : [text.halfWidth, text.halfHeight];
      expect(text.x - halfWidth).toBeGreaterThanOrEqual(0);
      expect(text.x + halfWidth).toBeLessThanOrEqual(1152);
      expect(text.y - halfHeight).toBeGreaterThanOrEqual(20 - 1e-9);
      expect(text.y + halfHeight).toBeLessThanOrEqual(850 + 1e-9);
    }
  });

  it('lets everything run out', () => {
    const fx = new VersusFx(measure);
    fx.apply([claim({ eroded: [cellAt(60, 30)] }), lose()], { 1: 5, 2: 0 }, 1);
    expect(fx.shakeOffset()).not.toEqual({ x: 0, y: 0 });
    for (let i = 0; i < 80; i++) fx.advance();
    expect([fx.texts, fx.flashes, fx.breaks]).toEqual([[], [], []]);
    expect(Math.abs(fx.shakeOffset().x) + Math.abs(fx.shakeOffset().y)).toBe(0);
  });
});

describe('stops in the course of a match', () => {
  const steps = { cut: lose(), swallow: lose({ why: 'swallow', hit: -1 }), blocked: lose({ who: 1 }), wisp: lose({ who: 1, why: 'wisp' }) };
  const stopTexts = (fx: VersusFx, event: LineLostEvent, scale = 1) => {
    const known = fx.texts.length;
    const { cues } = fx.apply([event], none, scale);
    return { shown: fx.texts.slice(known), cue: cues[0] };
  };
  const newFx = (): VersusFx => new VersusFx((text, size) => text.length * size * 0.7);

  it('STOPPED! the first time, then with how many in a row under it, larger and higher up to the fifth', () => {
    const fx = newFx();
    const seen = Array.from({ length: 6 }, (_, i) => stopTexts(fx, i % 2 ? steps.swallow : steps.cut));
    expect(seen.map(shownTexts)).toEqual([
      ['STOPPED!'],
      ...[2, 3, 4, 5, 6].map((count) => ['STOPPED!', `${count} IN A ROW!`]),
    ]);
    expect(seen.slice(1).map(({ shown }) => shown[1].size)).toEqual([68, 80, 92, 104, 104]);
    expect(seen.map(({ cue }) => ('lift' in cue ? cue.lift : 0))).toEqual([0, 2, 4, 6, 8, 8]);
  });

  it('has the count right under STOPPED!', () => {
    const fx = newFx();
    const middle = lose({ line: [cellAt(48, 36)], hit: 0 });
    stopTexts(fx, middle);
    for (let i = 0; i < 60; i++) fx.advance();
    const [main, count] = stopTexts(fx, middle, 1.5).shown;
    // At the height of their bounce.
    expect(count.y - main.y - (count.drawnHalfHeight + main.drawnHalfHeight) * hopScale(5)).toBeCloseTo(6);
    expect(count.x).toBe(main.x);
  });

  it('PAYBACK! in place of STOPPED!, once after the CPU stopped you, with the count from the beginning', () => {
    const fx = newFx();
    stopTexts(fx, steps.cut);
    stopTexts(fx, steps.cut);
    stopTexts(fx, steps.blocked);
    stopTexts(fx, steps.blocked);
    const payback = stopTexts(fx, steps.cut);
    expect(shownTexts(payback)).toEqual(['PAYBACK!']);
    expect(payback.cue).toEqual({ kind: 'versus', cue: 'versus-stop' });
    expect(payback.shown[0]).toMatchObject({ size: 92, fill: '#ffe066' });
    expect(shownTexts(stopTexts(fx, steps.cut))).toEqual(['STOPPED!', '2 IN A ROW!']);
  });

  it('go by who stopped the line only: the enemy or a line\'s owner changes nothing', () => {
    const fx = newFx();
    stopTexts(fx, steps.cut);
    for (const who of [1, 2] as const) for (const why of ['wisp', 'stuck'] as const) stopTexts(fx, lose({ who, why }));
    expect(shownTexts(stopTexts(fx, steps.cut))).toEqual(['STOPPED!', '2 IN A ROW!']);
    stopTexts(fx, steps.blocked);
    for (const why of ['wisp', 'stuck'] as const) expect(shownTexts(stopTexts(fx, lose({ why })))).toEqual([]);
    expect(shownTexts(stopTexts(fx, steps.cut))).toEqual(['PAYBACK!']);
  });

  it('in one tick with a loss of yours: each its own text', () => {
    const fx = newFx();
    fx.apply([steps.cut, steps.wisp], none, 1);
    expect(fx.texts.map((text) => text.text)).toEqual(['STOPPED!', 'HIT BY THE WISP']);
    fx.apply([steps.blocked, steps.cut], none, 1);
    expect(fx.texts.slice(2).map((text) => text.text)).toEqual(['BLOCKED', 'PAYBACK!']);
    fx.apply([steps.cut, steps.blocked, steps.cut], none, 1);
    expect(fx.texts.slice(4).map((text) => text.text)).toEqual(['STOPPED!', '2 IN A ROW!', 'BLOCKED', 'PAYBACK!']);
  });
});

describe('taking the lead', () => {
  /** What is shown but for the numbers, claim by claim: who claimed, and the percents held then. */
  const play = (...claims: Array<[who: PlayerId | 'both', you: number, cpu: number]>) => {
    const fx = new VersusFx(() => 0);
    return claims.map(([who, you, cpu]) => {
      const known = fx.texts.length;
      const events = who === 'both' ? [claim(), claim({ who: 2 })] : [claim({ who })];
      const { stop, cues } = fx.apply(events, { 1: you, 2: cpu }, 1);
      return { shown: texts({ texts: fx.texts.slice(known) }).filter((text) => !text.includes('%')), stop, cues, texts: fx.texts.slice(known) };
    });
  };
  const last = (...claims: Parameters<typeof play>) => play(...claims).at(-1)!;

  it('yours: YOU LEAD!, a stop and the sound of a stop, higher', () => {
    const { shown, stop, cues, texts: all } = last([2, 0, 10], [1, 11, 10]);
    expect(shown).toEqual(['YOU LEAD!']);
    expect(stop).toBe(STOP_TICKS);
    expect(cues).toEqual([{ kind: 'claim', share: 0.05 }, { kind: 'versus', cue: 'versus-stop', lift: 5 }]);
    expect(all.at(-1)).toMatchObject({ size: 104, hop: true });
    expect(eventFx(claim(), none, 1, { overtakes: true, streak: 0, payback: false }).shake).toBe(14);
  });

  it('by a claim around the CPU\'s line: the sound of a stop once, as high as the higher of the two', () => {
    const stopSounds = (stopsBefore: number, order: (events: MatchEvent[]) => MatchEvent[]) => {
      const fx = new VersusFx(() => 0);
      for (let i = 0; i < stopsBefore; i++) fx.apply([lose()], none, 1);
      fx.apply([claim({ who: 2 })], { 1: 0, 2: 10 }, 1);
      const { cues } = fx.apply(order([lose({ why: 'swallow', hit: -1 }), claim()]), { 1: 11, 2: 10 }, 1);
      expect(cues).toContainEqual({ kind: 'claim', share: 0.05 });
      expect(texts(fx)).toEqual(expect.arrayContaining(['STOPPED!', 'YOU LEAD!']));
      return cues.filter((cue) => cue.kind === 'versus' && cue.cue === 'versus-stop');
    };
    for (const order of [(events: MatchEvent[]) => events, (events: MatchEvent[]) => [...events].reverse()]) {
      expect(stopSounds(0, order)).toEqual([{ kind: 'versus', cue: 'versus-stop', lift: 5 }]);
      expect(stopSounds(4, order)).toEqual([{ kind: 'versus', cue: 'versus-stop', lift: 8 }]);
    }
  });

  it('the CPU\'s: OVERTAKEN!, and the match goes on', () => {
    const { shown, stop, cues, texts: all } = last([1, 10, 0], [2, 9, 11]);
    expect(shown).toEqual(['OVERTAKEN!']);
    expect(stop).toBe(0);
    expect(cues).toEqual([{ kind: 'versus', cue: 'versus-cpu-claim' }]);
    expect(all.at(-1)).toMatchObject({ size: 72, hop: false, fill: '#ff9db4' });
    expect(eventFx(claim({ who: 2 }), none, 1, { overtakes: true, streak: 0, payback: false }).shake).toBe(10);
  });

  it('only from one who held 10% right before', () => {
    expect(last([2, 0, 9], [1, 12, 9]).shown).toEqual([]);
    expect(last([1, 9, 0], [2, 9, 12]).shown).toEqual([]);
    expect(last([2, 0, 10], [1, 12, 5]).shown).toEqual(['YOU LEAD!']);
  });

  it('not by the first claim, by drawing level, or by getting further ahead', () => {
    expect(last([1, 20, 0]).shown).toEqual([]);
    expect(last([2, 0, 12], [1, 12, 12]).shown).toEqual([]);
    expect(last([1, 15, 0], [2, 14, 11], [1, 20, 10]).shown).toEqual([]);
  });

  it('while level, the one ahead before still leads', () => {
    // On past the other from there, or back in front.
    expect(last([2, 0, 12], [1, 12, 12], [1, 18, 11]).shown).toEqual(['YOU LEAD!']);
    expect(last([1, 12, 0], [2, 12, 12], [1, 18, 11]).shown).toEqual([]);
    expect(last([1, 12, 0], [2, 12, 12], [2, 11, 18]).shown).toEqual(['OVERTAKEN!']);
    expect(last([2, 0, 12], [1, 12, 12], [2, 11, 18]).shown).toEqual([]);
  });

  it('goes by the whole percents shown at the end of the tick when both claim in it', () => {
    expect(last([2, 5, 12], ['both', 20, 14]).shown).toEqual(['YOU LEAD!']);
    expect(last([1, 12, 5], ['both', 14, 20]).shown).toEqual(['OVERTAKEN!']);
    expect(last([2, 5, 12], ['both', 14, 15]).shown).toEqual([]);
    expect(last([1, 12, 5], ['both', 15, 14]).shown).toEqual([]);
  });
});

describe('the texts kept off FINISH!', () => {
  const finish = (scale: number): DrawnText => ({ ...finishText(scale), fit: 1, hop: false, age: 0 });
  // All over the board, close around FINISH! in its middle.
  const cells = [1, 24, 48, 72, 94].flatMap((x) => [1, 12, 24, 30, 34, 38, 42, 48, 60, 70].map((y) => cellAt(x, y)));

  /** What brings each of them up at a cell: the tick before, and the one with it. */
  interface Kind {
    text: () => string;
    before: [MatchEvent, you: number, cpu: number];
    then: (cell: number) => [MatchEvent, you: number, cpu: number];
  }
  const at = (cell: number) => ({ line: [cell], hit: 0 });
  const kinds: Kind[] = [
    { text: () => t('versus.blocked'), before: [claim(), 5, 0], then: (cell) => [lose({ who: 1, ...at(cell) }), 5, 0] },
    { text: () => t('versus.hitByWisp'), before: [claim(), 5, 0], then: (cell) => [lose({ who: 1, why: 'wisp', ...at(cell) }), 5, 0] },
    { text: () => t('versus.payback'), before: [lose({ who: 1 }), 0, 0], then: (cell) => [lose(at(cell)), 0, 0] },
    { text: () => t('versus.streak', 2), before: [lose(), 0, 0], then: (cell) => [lose(at(cell)), 0, 0] },
    { text: () => t('versus.overtake'), before: [claim({ who: 2 }), 40, 45], then: (cell) => [claim({ cells: [cell], percent: 12 }), 52, 45] },
    { text: () => t('versus.overtaken'), before: [claim(), 45, 40], then: (cell) => [claim({ who: 2, cells: [cell], percent: 12 }), 45, 52] },
  ];

  /** One of them just come up at a cell, with FINISH! to come up in `finishIn` ticks at the latest. */
  const shown = (kind: Kind, cell: number, scale: number, finishIn?: number): { fx: VersusFx; text: FxText } => {
    const fx = new VersusFx(wide);
    const [before, you, cpu] = kind.before;
    fx.apply([before], { 1: you, 2: cpu }, scale);
    for (let i = 0; i < 70; i++) fx.advance();
    const [event, youThen, cpuThen] = kind.then(cell);
    fx.apply([event], { 1: youThen, 2: cpuThen }, scale, finishIn);
    const text = fx.texts.find((one) => one.text === kind.text())!;
    expect(text.age).toBe(0);
    return { fx, text };
  };

  /** The most of FINISH! a text covers as it is drawn, from now until it is gone. */
  const mostOnFinish = (fx: VersusFx, text: FxText, scale: number, letter?: number): number => {
    let most = 0;
    for (; fx.texts.includes(text); fx.advance()) most = Math.max(most, drawnOverlap(text, finish(scale), wide, letter));
    return most;
  };

  it.each(sizes)('in the tick that decides the match: each has a place clear of it (%s, texts x%d)', (locale, scale) => {
    setLocale(locale);
    for (const kind of kinds) {
      for (const cell of cells) {
        const { fx, text } = shown(kind, cell, scale, 0);
        fx.finish(scale);
        expect(fx.texts, `${text.text} ${cell}`).toContain(text);
        expect(mostOnFinish(fx, text, scale), `${text.text} ${cell}`).toBe(0);
      }
    }
  });

  it.each(sizes)('with the time up before they are gone: clear of it from the beginning (%s, texts x%d)', (locale, scale) => {
    setLocale(locale);
    for (const kind of kinds) {
      for (const cell of cells) {
        // The match stands still for a while with most of them, which puts FINISH! off.
        for (const [left, stood] of [[1, 0], [20, 0], [20, 16], [49, 0], [69, 0]]) {
          const { fx, text } = shown(kind, cell, scale, left);
          const place = { x: text.x, y: text.y };
          for (let i = 0; i < left + stood; i++) fx.advance();
          if (!fx.texts.includes(text)) continue;
          fx.finish(scale);
          expect(fx.texts, `${text.text} ${cell} ${left}`).toContain(text);
          expect(text).toMatchObject(place);
          expect(mostOnFinish(fx, text, scale), `${text.text} ${cell} ${left}`).toBe(0);
        }
        // Gone by the time it is up: where it would be anyway.
        const { text } = shown(kind, cell, scale, 70);
        const { text: free } = shown(kind, cell, scale);
        expect({ x: text.x, y: text.y }).toEqual({ x: free.x, y: free.y });
      }
    }
  });

  it.each(sizes)('with the match decided before anyone could tell: gone if on it, left if not (%s, texts x%d)', (locale, scale) => {
    setLocale(locale);
    let gone = 0;
    let left = 0;
    for (const kind of kinds) {
      for (const cell of cells) {
        for (const age of [1, 10, 30]) {
          const { fx, text } = shown(kind, cell, scale, 600);
          for (let i = 0; i < age; i++) fx.advance();
          // The same one with FINISH! not minded, to see what it would cover.
          const twin = shown(kind, cell, scale, 600);
          for (let i = 0; i < age; i++) twin.fx.advance();
          fx.finish(scale);
          if (fx.texts.includes(text)) {
            left++;
            expect(mostOnFinish(fx, text, scale), `${text.text} ${cell} ${age}`).toBe(0);
          } else {
            gone++;
            // On it, by the little room more that is kept free above and below a letter.
            expect(mostOnFinish(twin.fx, twin.text, scale, 1.04), `${text.text} ${cell} ${age}`).toBeGreaterThan(0);
          }
        }
      }
    }
    expect(gone).toBeGreaterThan(0);
    expect(left).toBeGreaterThan(0);
  });

  it('the two it was seen with: BLOCKED as the CPU gets half the board around your line, and the lead taken 20 ticks from the end', () => {
    for (const [locale, scale] of sizes) {
      setLocale(locale);
      const swallowed = new VersusFx(wide);
      const line = [cellAt(48, 36), cellAt(48, 37), cellAt(48, 38)];
      swallowed.apply([lose({ who: 1, why: 'swallow', line, hit: -1 }), claim({ who: 2, cells: line, percent: 6 })], { 1: 30, 2: 50 }, scale, 0);
      swallowed.finish(scale);
      const blocked = swallowed.texts.find((text) => text.text === t('versus.blocked'))!;
      expect(mostOnFinish(swallowed, blocked, scale)).toBe(0);

      const { fx, text } = shown(kinds[4], cellAt(48, 38), scale, 20);
      for (let i = 0; i < 20; i++) fx.advance();
      fx.finish(scale);
      expect(fx.texts).toContain(text);
      expect(mostOnFinish(fx, text, scale)).toBe(0);
    }
  });

  // What a tick can show at the most, all of it in the middle of the board, by how the match is then decided.
  it.each(sizes)('with all a tick can show at once: none of them on it, and the others still shown (%s, texts x%d)', (locale, scale) => {
    setLocale(locale);
    const middle = [cellAt(48, 36), cellAt(48, 37), cellAt(48, 38)];
    const worn = [cellAt(50, 34)];
    const yours = [lose({ why: 'swallow', line: middle, hit: -1 }), claim({ cells: middle, eroded: worn, percent: 25, capped: true })];
    const theirs = [lose({ who: 1, why: 'swallow', line: middle, hit: -1 }), claim({ who: 2, cells: middle, eroded: worn, percent: 25, capped: true })];
    const wisp = [lose({ who: 1, why: 'wisp', line: middle, hit: 2 }), claim({ who: 2, cells: middle, eroded: worn, percent: 25 })];
    // The tick before, in which the other one led; the tick; what it shows to keep off FINISH!, and what else.
    const ticks: Array<{ before: MatchEvent[]; events: MatchEvent[]; off: string[]; others: string[] }> = [
      { before: [lose(), claim({ who: 2 })], events: yours, off: [t('versus.streak', 2), t('versus.overtake')], others: [t('versus.stopped'), '−10%', '+25%', 'MAX!'] },
      { before: [lose({ who: 1 }), claim({ who: 2 })], events: yours, off: [t('versus.payback'), t('versus.overtake')], others: ['−10%', '+25%', 'MAX!'] },
      { before: [claim()], events: theirs, off: [t('versus.blocked'), t('versus.overtaken')], others: ['−10%', '+25%'] },
      { before: [claim()], events: wisp, off: [t('versus.hitByWisp'), t('versus.overtaken')], others: ['−10%', '+25%'] },
    ];
    for (const { before, events, off, others } of ticks) {
      const yourTick = events[0].who === 2;
      const run = (finishIn?: number): { fx: VersusFx; added: FxText[] } => {
        const fx = new VersusFx(wide);
        fx.apply(before, yourTick ? { 1: 26, 2: 40 } : { 1: 40, 2: 26 }, scale);
        for (let i = 0; i < 70; i++) fx.advance();
        fx.apply(events, yourTick ? { 1: 51, 2: 30 } : { 1: 30, 2: 51 }, scale, finishIn);
        return { fx, added: [...fx.texts] };
      };
      const free = run().added;
      expect(free.filter((text) => text.yields).map((text) => text.text)).toEqual(off);
      expect(free.filter((text) => !text.yields).map((text) => text.text)).toEqual(others);
      // Half the board or the time up in this tick, or both; the time up 20 ticks on; half the board 20 ticks on.
      for (const [finishIn, wait] of [[0, 0], [20, 20], [600, 20]]) {
        const { fx, added } = run(finishIn);
        for (let i = 0; i < wait; i++) fx.advance();
        fx.finish(scale);
        expect(added.map((text) => text.text)).toEqual(free.map((text) => text.text));
        for (const text of added.filter((one) => !one.yields)) expect(fx.texts).toContain(text);
        const off = added.filter((one) => one.yields);
        // Told in time, each has a place of its own.
        if (finishIn <= 20) for (const text of off) expect(fx.texts, `${text.text} ${finishIn}`).toContain(text);
        for (; off.some((text) => fx.texts.includes(text)); fx.advance()) {
          for (const text of off.filter((one) => fx.texts.includes(one))) {
            expect(drawnOverlap(text, finish(scale), wide), `${text.text} ${finishIn} ${text.age}`).toBe(0);
          }
        }
      }
    }
  });

  it('the others stay where they would be, and on', () => {
    const middle = { cells: [cellAt(48, 33)], eroded: [cellAt(48, 36)], percent: 25, capped: true };
    // What is left of a tick with a stop, and of one that takes the lead.
    const places = (lead: boolean, finishIn?: number) => {
      const fx = new VersusFx(wide);
      fx.apply([claim({ who: 2 })], { 1: 26, 2: 40 }, 1);
      for (let i = 0; i < 70; i++) fx.advance();
      const events = lead ? [claim(middle)] : [claim({ ...middle, percent: 5 }), lose({ line: [cellAt(48, 33)], hit: 0 })];
      fx.apply(events, { 1: lead ? 51 : 31, 2: 37 }, 1, finishIn);
      fx.finish(1);
      return fx.texts.filter((text) => !text.yields).map(({ text, x, y }) => ({ text, x, y }));
    };
    expect(places(false, 0).map(({ text }) => text)).toEqual(['−3%', '+5%', 'MAX!', 'STOPPED!']);
    expect(places(true, 0).map(({ text }) => text)).toEqual(['−3%', '+25%', 'MAX!']);
    for (const lead of [false, true]) for (const finishIn of [0, 20]) expect(places(lead, finishIn)).toEqual(places(lead));
  });
});

describe('where the texts are put in whole matches', () => {
  const matches = ['scene seed 4', 'scene seed 19', 'hard seed 404', 'random walk vs hard'];

  /**
   * Where the texts that do not give way were put before any did (commit 41d8c37): inside the board, and above or
   * below each one that is still new, one after the other.
   */
  class Before {
    private readonly texts: Array<{ x: number; y: number; halfWidth: number; halfHeight: number; age: number }> = [];

    advance(): void {
      for (const text of this.texts) text.age++;
    }

    place({ text, size: asked, hop, x: wantedX, y: wantedY }: FxTextRequest, scale: number): { text: string; x: number; y: number } {
      const size = asked * scale;
      const halfWidth = (wide(text, size) / 2) * (hop ? 1.15 : 1);
      const halfHeight = size * 0.62;
      const x = Math.min(1152 - 12 - halfWidth, Math.max(12 + halfWidth, wantedX));
      let y = Math.min(864 - 14 - halfHeight, Math.max(70 + halfHeight, wantedY));
      for (const other of this.texts) {
        if (other.age >= 30) continue;
        if (Math.abs(other.x - x) >= halfWidth + other.halfWidth) continue;
        if (Math.abs(other.y - y) >= halfHeight + other.halfHeight) continue;
        const apart = halfHeight + other.halfHeight + 4;
        y = other.y - apart > halfHeight + 20 ? other.y - apart : other.y + apart;
      }
      this.texts.push({ x, y, halfWidth, halfHeight, age: 0 });
      return { text, x, y };
    }
  }

  it.each(sizes)('one that does not give way is where it was before any did (%s, texts x%d)', (locale, scale) => {
    setLocale(locale);
    const moved: string[] = [];
    let compared = 0;
    for (const name of matches) {
      const match = playRecorded(name);
      const before = new Before();
      let held: Record<PlayerId, number> = none;
      show(match, new VersusFx(wide), scale, (added, tick) => {
        before.advance();
        const now = tick === undefined ? undefined : match.ticks.get(tick);
        if (!now) return;
        const change = { 1: now.percents[1] - held[1], 2: now.percents[2] - held[2] };
        held = now.percents;
        // PAYBACK! is there in place of STOPPED!, which then counts as never shown.
        const payback = added.some((text) => text.text === t('versus.payback'));
        const asked = now.events
          .flatMap((event) => eventFx(event, change, scale).texts)
          .filter((text) => !text.yields && !(payback && text.text === t('versus.stopped')));
        const were = JSON.stringify(asked.map((text) => before.place(text, scale)));
        const are = added.filter((text) => !text.yields).map(({ text, x, y }) => ({ text, x, y }));
        compared += are.length;
        if (JSON.stringify(are) !== were) moved.push(`${name} ${tick}: ${JSON.stringify(are)}, before ${were}`);
      });
    }
    expect(moved).toEqual([]);
    expect(compared).toBeGreaterThan(50);
  });

  it.each(sizes)('one that gives way is on nothing shown as it comes up, all the while, unless there is no room (%s, texts x%d)', (locale, scale) => {
    setLocale(locale);
    const withRoom: string[] = [];
    let yielding = 0;
    let withoutRoom = 0;
    for (const name of matches) {
      const match = playRecorded(name);
      const fx = new VersusFx(wide);
      /** By text that gives way: what was in its way as it came up, as it was then, and whether it has been on any text of that. */
      const cameUp = new Map<FxText, { self: FxText; shown: FxText[]; inWay: InWay; names: PlacedLook[]; tick: number; met: boolean }>();
      show(match, fx, scale, (added, tick, finishIn, still) => {
        for (const text of added.filter((one) => one.yields)) {
          const shown = fx.texts.slice(0, fx.texts.indexOf(text));
          const inWay = inWayOf(shown.map((other) => ({ ...other })), finishIn!, text.life, scale, still);
          cameUp.set(text, { self: { ...text }, shown, inWay, names: still!, tick: tick!, met: false });
        }
        for (const [text, entry] of cameUp) {
          if (!fx.texts.includes(text)) continue;
          entry.met ||= entry.shown.some((other) => fx.texts.includes(other) && drawnOverlap(text, other, wide) > 0);
        }
      });
      yielding += cameUp.size;
      for (const { self, inWay, names, tick, met } of cameUp.values()) {
        // On a name or START! where that was then, at any time until gone.
        const onName = coveredAt(self, self.x, self.y, { others: [], still: names }) > 0;
        if (!met && !onName) continue;
        withoutRoom++;
        if (hadRoom(self, inWay)) withRoom.push(`${name} ${tick}: ${self.text}`);
      }
    }
    expect(withRoom).toEqual([]);
    expect(yielding).toBeGreaterThan(20);
    // Only the largest texts leave no room.
    if (scale === 1) expect(withoutRoom).toBe(0);
  });

  it.each(sizes)('one that gives way stays whole on the board until it is gone: bouncing in, going up, and shaken (%s, texts x%d)', (locale, scale) => {
    setLocale(locale);
    /** The farthest any of them gets toward an edge of the board, outline and all; above 0 would be beyond it. */
    let farthest = -Infinity;
    let seen = 0;
    for (const name of matches) {
      const fx = new VersusFx(wide);
      show(playRecorded(name), fx, scale, () => {
        for (const text of fx.texts.filter((one) => one.yields)) {
          seen++;
          const grown = text.fit * (text.hop ? hopScale(text.age) : 1);
          const halfWidth = ((wide(text.text, text.size) + text.size * OUTLINE_WIDTH) / 2) * grown;
          const halfHeight = ((text.size * 1.04 + text.size * OUTLINE_WIDTH) / 2) * grown;
          const y = text.y - textRise(text.age);
          farthest = Math.max(farthest, halfWidth - text.x, text.x + halfWidth - 1152, halfHeight - y, y + halfHeight - 864);
        }
      });
    }
    expect(seen).toBeGreaterThan(1000);
    // The strongest shake moves everything by 7.
    expect(farthest).toBeLessThanOrEqual(-7 + 1e-9);
  });

  it('YOU LEAD! low on a small board is whole on it at the height of its bounce too (hard seed 404, tick 577)', () => {
    setLocale('ja');
    const fx = new VersusFx(wide);
    let lead: FxText | undefined;
    let lowest = -Infinity;
    show(playRecorded('hard seed 404'), fx, 1.5, (added, tick) => {
      if (tick === 577) lead = added.find((text) => text.text === '逆転！');
      if (!lead || !fx.texts.includes(lead)) return;
      lowest = Math.max(lowest, lead.y - textRise(lead.age) + lead.drawnHalfHeight * hopScale(lead.age));
    });
    // With its middle at 753.28 it reached down to 880.85, on a board of 864.
    expect(lead!.y).toBeCloseTo(729.43, 2);
    expect(lowest).toBeCloseTo(864 - 7, 2);
  });

  it('YOU LEAD! with no room left goes where it covers the least, at the side of the board (scene seed 4, tick 680)', () => {
    setLocale('ja');
    const fx = new VersusFx(wide);
    let lead: FxText | undefined;
    let inWay: InWay | undefined;
    show(playRecorded('scene seed 4'), fx, 1.5, (added, tick, finishIn, still) => {
      if (tick !== 680) return;
      lead = { ...added.find((text) => text.text === '逆転！')! };
      inWay = inWayOf(fx.texts.slice(0, -1).map((other) => ({ ...other })), finishIn!, lead.life, 1.5, still);
    });
    expect(inWay!.others.map((other) => other.text)).toEqual(['−13%', '+25%', 'MAX!']);
    const covers = coveredAt(lead!, lead!.x, lead!.y, inWay!);
    expect(covers).toBeGreaterThan(0);
    // As far right as it may be. Beside the others, at 752.60, 610.33, it covered more.
    expect(lead!.x).toBeCloseTo(808.04, 2);
    expect(covers).toBeLessThan(coveredAt(lead!, 752.6, 610.33, inWay!));
    expect(covers).toBeLessThanOrEqual(leastCovered(lead!, inWay!) + 1e-6);
  });

  it('HIT BY THE WISP keeps clear of YOU beside the marker as a match begins (normal seed 1151 against a normal CPU, tick 66)', () => {
    const match = play(1151, 'normal', { level: 'normal' });
    const you = stillText(nameText(1, match.markers[66][1], 1));
    expect(you).toMatchObject({ text: 'YOU', y: 430 });
    let hit: FxText | undefined;
    show(match, new VersusFx(wide), 1, (added, tick) => {
      if (tick === 66) hit = added.find((text) => text.text === 'HIT BY THE WISP');
    });
    // Where it would like to be, 50 above the cell the line was touched at, it would be on the name.
    expect(drawnOverlap({ ...hit!, y: 418, age: 0 }, you, wide)).toBeGreaterThan(0);
    expect(hit!.y).toBeLessThan(418);
    let shared = 0;
    for (let age = 0; age < hit!.life; age++) shared = Math.max(shared, drawnOverlap({ ...hit!, age }, you, wide, 1.04));
    expect(shared).toBe(0);
  });

  it('the two it was seen with: BLOCKED leaves the −1% of its tick alone, and is clear of a +1% that came up 41 ticks before', () => {
    setLocale('ja');
    const match = playRecorded('random walk vs hard');
    const fx = new VersusFx(wide);
    let older: FxText | undefined;
    let lost: FxText | undefined;
    let blocked: FxText | undefined;
    let together = 0;
    let shared = 0;
    show(match, fx, 1, (added, tick) => {
      if (tick === 351) older = added.find((text) => text.text === '+1%');
      if (tick === 392) {
        expect(added.map((text) => text.text)).toEqual(['−1%', '+25%', '止められた']);
        [lost, , blocked] = added;
        expect(older!.age).toBe(41);
      }
      if (!blocked || !fx.texts.includes(blocked) || !fx.texts.includes(older!)) return;
      together++;
      shared = Math.max(shared, drawnOverlap(blocked, older!, wide));
    });
    expect(lost!.y).toBeCloseTo(504.38, 2);
    expect(together).toBe(70 - 41);
    expect(shared).toBe(0);
  });
});

describe('on a board shown small', () => {
  // About as wide as the game's font is, or wider.
  const measure = (text: string, size: number): number => text.length * size * 0.7;

  it.each(['en', 'ja'] as const)('every new text stays whole on it with its outline, shaken at the height of its bounce too (%s)', (locale) => {
    setLocale(locale);
    const shown = new Set<string>();
    for (const [x, y] of [[1, 1], [94, 1], [1, 70], [94, 70], [48, 36]]) {
      const at = [cellAt(x, y)];
      const cut = lose({ line: at, hit: 0 });
      const course: Array<[MatchEvent, you: number, cpu: number]> = [
        [claim({ who: 2, cells: at }), 0, 10],
        [claim({ cells: at }), 11, 10],
        [claim({ who: 2, cells: at }), 11, 12],
        [lose({ who: 1, why: 'wisp', line: at, hit: 0 }), 11, 12],
        [lose({ who: 1, line: at, hit: 0 }), 11, 12],
        ...Array.from({ length: 12 }, (): [MatchEvent, number, number] => [cut, 11, 12]),
      ];
      const fx = new VersusFx(measure);
      for (const [event, you, cpu] of course) {
        fx.apply([event], { 1: you, 2: cpu }, 1.5);
        for (const { text, size, fit, hop, yields, x: middle, y: height, drawnHalfHeight } of fx.texts) {
          expect(height - drawnHalfHeight, text).toBeGreaterThanOrEqual(0);
          expect(height + drawnHalfHeight, text).toBeLessThanOrEqual(864);
          if (hop && !yields) continue;
          shown.add(text);
          const half = ((measure(text, size) + size * OUTLINE_WIDTH) / 2) * fit * (hop ? hopScale(5) : 1);
          // The strongest shake moves everything by 7. The rest is for rounding.
          const room = (yields ? 7 : 0) - 1e-9;
          expect(middle - half, text).toBeGreaterThanOrEqual(room);
          expect(middle + half, text).toBeLessThanOrEqual(1152 - room);
        }
        for (let i = 0; i < 70; i++) fx.advance();
      }
    }
    const added = [t('versus.overtake'), t('versus.overtaken'), t('versus.blocked'), t('versus.hitByWisp'), t('versus.payback'), t('versus.streak', 12)];
    for (const text of added) expect([...shown]).toContain(text);
  });

  it('only what would not fit is drawn smaller', () => {
    const fx = new VersusFx((text, size) => (text.startsWith('+') ? 0 : text.length * size * 0.7));
    fx.apply([claim({ who: 2 })], { 1: 0, 2: 10 }, 1.5);
    fx.apply([claim()], { 1: 11, 2: 10 }, 1.5);
    fx.apply([lose()], { 1: 11, 2: 10 }, 1.5);
    const fits = Object.fromEntries(fx.texts.map((text) => [text.text, text.fit]));
    expect(fits['YOU LEAD!']).toBeCloseTo(1138 / ((9 * 156 * 0.7 + 156 * OUTLINE_WIDTH) * 1.35));
    expect(fits['STOPPED!']).toBe(1);
  });
});

describe('the texts told before a match', () => {
  const lookKey = ({ text, fill, halo, size }: TextLook): string => [text, fill, halo, size].join(' ');

  it('are all a match can show but your own +N% below the limit', () => {
    const scale = 1.5;
    const foreseen = new Set(foreseenTexts(scale).map(lookKey));
    const missed = new Set<string>();
    const shown = new Set<string>();
    // The seed of a match with a MAX!, of one with a stopped line, and of one with all the rest.
    for (const seed of [4, 19, 1]) {
      show(play(seed, 'normal', { level: 'hard' }), new VersusFx(() => 0), scale, (added) => {
        for (const text of added) {
          shown.add(text.text);
          if (!foreseen.has(lookKey(text))) missed.add(text.text);
        }
      });
    }
    const all = ['STOPPED!', 'MAX!', '+25%', '−1%', 'PAYBACK!', '2 IN A ROW!', '4 IN A ROW!', 'YOU LEAD!', 'OVERTAKEN!', 'BLOCKED', 'HIT BY THE WISP'];
    for (const text of all) expect([...shown]).toContain(text);
    for (const text of missed) expect(text).toMatch(/^\+\d+%$/);
    expect(missed).not.toContain('+25%');
  });

  it('holds what the largest claims give', () => {
    const foreseen = foreseenTexts(1).map(lookKey);
    const largest = [
      eventFx(claim({ percent: 25, capped: true, eroded: [cellAt(60, 30)] }), { 1: 25, 2: -13 }, 1),
      eventFx(claim({ who: 2, percent: 25, capped: true, eroded: [cellAt(60, 30)] }), { 1: -13, 2: 25 }, 1),
    ];
    for (const text of largest.flatMap((fx) => fx.texts)) expect(foreseen).toContain(lookKey(text));
  });
});

describe('a breaking line', () => {
  const broken = (cells: number, origin: number, age: number) => ({
    line: Array.from({ length: cells }, (_, i) => cellAt(10 + (i % 80), 10 + Math.floor(i / 80))),
    origin,
    age,
  });
  /** The first tick nothing of it shows. */
  const goneAt = (cells: number, origin: number): number => {
    let age = 0;
    while (isBreakShown(broken(cells, origin, age))) age++;
    return age;
  };

  it('comes loose from where it was touched, each piece fading out', () => {
    expect(breakPieceAge(broken(5, 2, 8), 2)).toBe(0);
    expect(breakPieceAge(broken(5, 2, 8), 4)).toBeCloseTo(-1.2);
    expect(breakPieceOpacity(-1.2)).toBe(1);
    expect(breakPieceOpacity(17)).toBe(0.5);
    expect(breakPieceOpacity(34)).toBe(0);
    expect(breakPieceOpacity(60)).toBe(0);
  });

  it('has a ring that is gone before the pieces are', () => {
    expect(breakRingOpacity({ age: 0 })).toBe(1);
    expect(breakRingOpacity({ age: 25 })).toBeGreaterThan(0);
    expect(breakRingOpacity({ age: 26 })).toBe(0);
  });

  it('shows until its last piece has faded: a short one not for as long as it is kept', () => {
    expect(goneAt(1, 0)).toBe(42);
    expect(goneAt(11, 0)).toBe(48);
    expect(goneAt(11, 5)).toBe(45);
    const fx = new VersusFx(() => 0);
    fx.apply([lose()], none, 1);
    for (let i = 0; i < 43; i++) fx.advance();
    expect(fx.breaks).toHaveLength(1);
    expect(fx.breaks.filter(isBreakShown)).toHaveLength(0);
  });
});

it('textOpacity fades a text out at the end of its life', () => {
  expect(textOpacity({ age: 0, life: 70 })).toBe(1);
  expect(textOpacity({ age: 69, life: 70 })).toBeGreaterThan(0);
  expect(textOpacity({ age: 70, life: 70 })).toBe(0);
});

it('hopScale starts small, overshoots and settles', () => {
  expect(hopScale(0)).toBeCloseTo(0.3);
  expect(hopScale(5)).toBeCloseTo(1.35);
  expect(hopScale(13)).toBeCloseTo(0.95);
  expect(hopScale(17)).toBe(1);
});
