// Test support: plays whole versus matches without a person. Used by the
// autoplay tests and by docs/measurements/measure-versus-autoplay.ts; the
// game itself never imports it.
import { mulberry32 } from '../../core/rng';
import { Bot } from './bot';
import { LEVELS, LEVEL_WISP_SPEED, LevelId, botSeed } from './levels';
import { Match, MatchResult } from './match';
import { BOARD_HEIGHT, BOARD_WIDTH, MATCH_TICKS, Move, PLAYER_IDS } from './rules';

/** Plays player 1: answers with a move for the coming tick. */
export type Driver = (match: Match) => Move;

export const idleDriver: Driver = () => -1;

/** Another CPU player in player 1's place. */
export function botDriver(level: LevelId, seed: number): Driver {
  const bot = new Bot(1, LEVELS[level], mulberry32(seed));
  return (match) => bot.decide(match);
}

/**
 * Draws nothing but straight lines from the top border to the bottom one and
 * back, `spacing` columns apart, turning around at the sides.
 */
export function verticalLinesDriver(spacing: number): Driver {
  let vertical: Move = 3; // up the left side at the start
  let column = spacing;
  let heading = 1;
  /** The border row the current crossing began on. */
  let crossingFrom: number | null = null;
  return (match) => {
    const me = match.player(1);
    const onBorderRow = me.y === 0 || me.y === BOARD_HEIGHT - 1;
    // On across the board, over territory too, until the other side.
    if (me.line.length > 0 || !onBorderRow) return vertical;
    if (me.x === column) {
      if (crossingFrom === null || crossingFrom === me.y) {
        crossingFrom = me.y;
        vertical = me.y === 0 ? 1 : 3;
        return vertical;
      }
      crossingFrom = null;
      const next = column + heading * spacing;
      if (next <= 0 || next >= BOARD_WIDTH - 1) heading = -heading;
      column += heading * spacing;
    }
    return me.x < column ? 0 : 2;
  };
}

export interface AutoplayOptions {
  seed: number;
  /** The CPU player's level; it plays player 2. */
  level: LevelId;
  rival: Driver;
  /** Clock for timing the CPU player's decide(), in ms. */
  now?: () => number;
}

export interface AutoplaySummary {
  result: MatchResult;
  ticks: number;
  percents: number[];
  /** Per player, the most ticks in a row spent on one cell while able to move. */
  longestStalls: number[];
  /** Time of every decide() of player 2; empty without a clock. */
  decideMs: number[];
}

/** Plays one match to its end. Throws when there is no result after MATCH_TICKS. */
export function playMatch({ seed, level, rival, now }: AutoplayOptions): AutoplaySummary {
  const match = new Match(mulberry32(seed), { wispSpeed: LEVEL_WISP_SPEED[level] });
  const cpu = new Bot(2, LEVELS[level], mulberry32(botSeed(seed)));
  const decideMs: number[] = [];
  const stalls = PLAYER_IDS.map(() => 0);
  const longestStalls = PLAYER_IDS.map(() => 0);
  for (let played = 0; played < MATCH_TICKS && !match.result; played++) {
    const move1 = rival(match);
    const startedAt = now?.() ?? 0;
    const move2 = cpu.decide(match);
    if (now) decideMs.push(now() - startedAt);
    const before = PLAYER_IDS.map((id) => ({ ...match.player(id) }));
    match.step(move1, move2);
    match.drainEvents();
    PLAYER_IDS.forEach((id, i) => {
      const { x, y } = match.player(id);
      if (x !== before[i].x || y !== before[i].y) stalls[i] = 0;
      else if (before[i].stun === 0) stalls[i]++;
      longestStalls[i] = Math.max(longestStalls[i], stalls[i]);
    });
  }
  if (!match.result) throw new Error(`seed ${seed}, ${level}: no result after ${MATCH_TICKS} ticks`);
  return {
    result: match.result,
    ticks: match.tick,
    percents: PLAYER_IDS.map((id) => match.percent(id)),
    longestStalls,
    decideMs,
  };
}
