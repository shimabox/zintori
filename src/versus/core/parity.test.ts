// Replays the recorded prototype matches (__fixtures__/prototype-matches.json)
// against the match core and the CPU player. Every value must be the same:
// the state every 300 ticks, each event in order, and the result. A mismatch
// means a rule, a number or an order in match.ts or bot.ts changed. They were
// recorded with the prototype's slowest line speed set to 0.7 of the walking
// speed, as in rules.ts; `prototypeSha256` is that of the prototype so set.
import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../core/rng';
import fixture from './__fixtures__/prototype-matches.json';
import { Bot } from './bot';
import type { MatchEvent } from './events';
import { LEVELS, LEVEL_IDS, LEVEL_WISP_SPEED, LevelId, botSeed } from './levels';
import { Match } from './match';
import { BOARD_CELLS, MATCH_TICKS, Move, PLAYER_IDS } from './rules';

interface RecordedMatch {
  name: string;
  seed: number;
  level: LevelId;
  /** Player 1: another CPU player, or recorded inputs as [move, ticks]. */
  rival: { level?: LevelId; script?: string; inputs?: number[][] };
  checkpoints: string[];
  events: string[];
  result: { over: string; ticks: number; areas: number[]; percents: number[] };
}

// The hashing below matches the script that wrote the fixture.
const HASH_START = 0x811c9dc5;
function fold(hash: number, value: number): number {
  let h = hash;
  for (let shift = 0; shift < 32; shift += 8) h = Math.imul(h ^ ((value >>> shift) & 255), 0x01000193);
  return h >>> 0;
}
function foldAll(hash: number, values: Iterable<number>): number {
  let h = hash;
  for (const value of values) h = fold(h, value);
  return h;
}
const hex = (hash: number): string => hash.toString(16).padStart(8, '0');
/** Fractions are rounded: the last digits of sin and cos differ between engines. */
const micro = (value: number): number => Math.round(value * 1e6);

function digest(match: Match, moves: number): string {
  let h = foldAll(HASH_START, match.cells);
  for (const id of PLAYER_IDS) {
    const p = match.player(id);
    for (let i = 0; i < BOARD_CELLS; i++) h = fold(h, match.hasLine(id, i) ? 1 : 0);
    h = foldAll(h, [p.x, p.y, micro(p.progress), p.stun, p.area, p.guarded ? 1 : 0, p.line.length, ...p.line]);
    if (p.line.length > 0) h = foldAll(h, [p.from.x, p.from.y]);
  }
  h = foldAll(h, [micro(match.wisp.x), micro(match.wisp.y), micro(match.wisp.angle)]);
  return hex(fold(h, moves));
}

function describeEvent(tick: number, e: MatchEvent): string {
  if (e.type === 'claim') {
    const hash = hex(foldAll(foldAll(HASH_START, e.cells), e.eroded));
    return `${tick} claim p${e.who} got=${e.cells.length} lost=${e.eroded.length}${e.capped ? ' full' : ''} at=${e.x},${e.y} #${hash}`;
  }
  return `${tick} lose p${e.who} ${e.why} line=${e.line.length} hit=${e.hit} at=${e.x},${e.y} from=${e.from.x},${e.from.y} #${hex(foldAll(HASH_START, e.line))}`;
}

function* recordedMoves(inputs: number[][]): Generator<Move> {
  for (const [move, ticks] of inputs) for (let i = 0; i < ticks; i++) yield move as Move;
}

function replay(recorded: RecordedMatch) {
  const { seed, level, rival } = recorded;
  const match = new Match(mulberry32(seed), { wispSpeed: LEVEL_WISP_SPEED[level] });
  const cpu = new Bot(2, LEVELS[level], mulberry32(botSeed(seed)));
  const rivalBot = rival.level && new Bot(1, LEVELS[rival.level], mulberry32(seed ^ fixture.rivalSeedXor));
  const inputs = recordedMoves(rival.inputs ?? []);
  const checkpoints: string[] = [];
  const events: string[] = [];
  let moves = HASH_START;
  for (let played = 0; played < MATCH_TICKS && !match.result; played++) {
    const move1 = rivalBot ? rivalBot.decide(match) : ((inputs.next().value ?? -1) as Move);
    const move2 = cpu.decide(match);
    moves = foldAll(moves, [move1, move2]);
    match.step(move1, move2);
    for (const e of match.drainEvents()) events.push(describeEvent(match.tick, e));
    if (match.tick % fixture.checkpointTicks === 0 || match.result) checkpoints.push(`${match.tick} ${digest(match, moves)}`);
  }
  if (!match.result) throw new Error(`${recorded.name}: no result after ${MATCH_TICKS} ticks`);
  return {
    checkpoints,
    events,
    result: {
      over: match.result,
      ticks: match.tick,
      areas: PLAYER_IDS.map((id) => match.player(id).area),
      percents: PLAYER_IDS.map((id) => match.percent(id)),
    },
  };
}

describe('versus core against the recorded prototype matches', () => {
  it('uses the same levels and seeds', () => {
    expect(LEVELS).toEqual(fixture.levels);
    expect(LEVEL_WISP_SPEED).toEqual(fixture.wispSpeed);
    expect(botSeed(0)).toBe(fixture.botSeedXor);
    expect(new Set(fixture.matches.map((m) => m.level))).toEqual(new Set(LEVEL_IDS));
  });

  it.each((fixture.matches as RecordedMatch[]).map((m) => [m.name, m] as const))('%s', (_name, recorded) => {
    const { checkpoints, events, result } = replay(recorded);
    expect(events).toEqual(recorded.events);
    expect(checkpoints).toEqual(recorded.checkpoints);
    expect(result).toEqual(recorded.result);
  });
});
