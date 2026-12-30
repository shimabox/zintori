// Plays many versus matches without a person, over more seeds than the unit
// tests (src/versus/core/autoplay.test.ts) have time for, and records:
//
//   - whether every match ends within the time limit without an exception
//   - the longest a CPU player stayed on one cell while it could move
//   - how often a rival that only draws vertical lines wins
//   - the time of the CPU player's decide(), and the seed and tick of every
//     call longer than a frame. A call that is slow because of the match is
//     slow again at the same seed and tick in the next run; one that is slow
//     because of a pause of the machine or the engine is not.
//
//   npx vite-node docs/measurements/measure-versus-autoplay.ts <part> [matches per row] [first seed]
//
// <part> is `bots` (CPU against CPU), `idle` (against a rival that never
// moves) or `vertical` (against vertical lines). Each takes a minute at
// most. They are independent, as are runs with different first seeds, so
// two can run side by side; the longest decide() times then include pauses
// that have nothing to do with the CPU player.
//
// Writes versus-autoplay-<part>-<timestamp>.json next to this file. The
// matches depend only on the seeds; the timings depend on the machine.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Driver, botDriver, idleDriver, playMatch, verticalLinesDriver } from '../../src/versus/core/autoplayFixture';
import { LEVEL_IDS, LevelId } from '../../src/versus/core/levels';
import { MATCH_TICKS } from '../../src/versus/core/rules';

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** The longest a CPU player may stay on one cell while it can move. */
const STALL_LIMIT_TICKS = 300;
/** A decide() longer than this is recorded with its seed and tick. */
const FRAME_MS = 1000 / 60;

interface Row {
  label: string;
  level: LevelId;
  /** Player 1 is a CPU player too, so its stalls count as well. */
  rivalIsBot: boolean;
  rival: (seed: number) => Driver;
}

const PARTS: Record<string, { matches: number; rows: Row[] }> = {
  bots: {
    matches: 10,
    rows: LEVEL_IDS.flatMap((level) =>
      LEVEL_IDS.map((rival) => ({ label: `${level} against ${rival}`, level, rivalIsBot: true, rival: (seed: number) => botDriver(rival, seed ^ 77) }))
    ),
  },
  idle: {
    matches: 60,
    rows: LEVEL_IDS.map((level) => ({ label: `${level} against idle`, level, rivalIsBot: false, rival: () => idleDriver })),
  },
  vertical: {
    matches: 20,
    rows: (['normal', 'hard'] as const).flatMap((level) =>
      [8, 12, 16, 20, 24].map((spacing) => ({
        label: `${level} against vertical lines ${spacing} apart`,
        level,
        rivalIsBot: false,
        rival: () => verticalLinesDriver(spacing),
      }))
    ),
  },
};

function percentile(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length, Math.ceil(p * sorted.length)) - 1];
}
const round = (value: number): number => Math.round(value * 1000) / 1000;

function runRow(row: Row, matches: number, firstSeed: number) {
  const counts = { win: 0, lose: 0, draw: 0 };
  const errors: { seed: number; message: string }[] = [];
  const stalled: { seed: number; ticks: number[] }[] = [];
  const decideMs: number[] = [];
  /** `tick` is Match.tick as decide() saw it: the ticks played before the call. */
  const overFrame: { seed: number; tick: number; ms: number }[] = [];
  let longestStall = 0;
  let longestMatch = 0;
  let totalTicks = 0;
  for (let seed = firstSeed; seed < firstSeed + matches; seed++) {
    try {
      const played = playMatch({ seed, level: row.level, rival: row.rival(seed), now: () => performance.now() });
      counts[played.result]++;
      const stalls = row.rivalIsBot ? played.longestStalls : [played.longestStalls[1]];
      longestStall = Math.max(longestStall, ...stalls);
      if (Math.max(...stalls) >= STALL_LIMIT_TICKS) stalled.push({ seed, ticks: stalls });
      longestMatch = Math.max(longestMatch, played.ticks);
      totalTicks += played.ticks;
      played.decideMs.forEach((ms, tick) => {
        decideMs.push(ms);
        if (ms > FRAME_MS) overFrame.push({ seed, tick, ms: round(ms) });
      });
    } catch (error) {
      errors.push({ seed, message: String(error) });
    }
  }
  decideMs.sort((a, b) => a - b);
  return {
    label: row.label,
    matches,
    /** From player 1's side: the rival's wins. */
    rivalResults: counts,
    longestMatchTicks: longestMatch,
    averageMatchTicks: Math.round(totalTicks / matches),
    longestStallTicks: longestStall,
    stalled,
    errors,
    decideMs: {
      average: round(decideMs.reduce((sum, ms) => sum + ms, 0) / decideMs.length),
      p99: round(percentile(decideMs, 0.99)),
      max: round(decideMs[decideMs.length - 1]),
      calls: decideMs.length,
      overFrame,
    },
  };
}

function main(): void {
  const [partName, matchesArg, firstSeedArg] = process.argv.slice(2);
  const part = PARTS[partName];
  if (!part) throw new Error(`usage: measure-versus-autoplay.ts <${Object.keys(PARTS).join('|')}> [matches per row] [first seed]`);
  const matches = matchesArg ? Number(matchesArg) : part.matches;
  const firstSeed = firstSeedArg ? Number(firstSeedArg) : 1000;
  const startedAt = performance.now();
  const rows = part.rows.map((row) => {
    const summary = runRow(row, matches, firstSeed);
    const { win, lose, draw } = summary.rivalResults;
    console.log(
      `${row.label}: rival ${win}W ${lose}L ${draw}D, longest stall ${summary.longestStallTicks}, longest match ${summary.longestMatchTicks}, ` +
        `errors ${summary.errors.length}, decide avg ${summary.decideMs.average}ms p99 ${summary.decideMs.p99}ms max ${summary.decideMs.max}ms` +
        summary.decideMs.overFrame.map(({ seed, tick, ms }) => `\n  over a frame: seed ${seed} tick ${tick} ${ms}ms`).join('')
    );
    return summary;
  });
  const out = {
    measuredAt: new Date().toISOString(),
    part: partName,
    matchesPerRow: matches,
    firstSeed,
    elapsedSeconds: Math.round((performance.now() - startedAt) / 1000),
    machine: { cpu: os.cpus()[0]?.model ?? 'unknown', node: process.version },
    limits: { matchTicks: MATCH_TICKS, stallTicks: STALL_LIMIT_TICKS, frameMs: round(FRAME_MS) },
    ok: rows.every((row) => row.errors.length === 0 && row.stalled.length === 0 && row.longestMatchTicks <= MATCH_TICKS),
    rows,
  };
  const file = path.join(HERE, `versus-autoplay-${partName}-${out.measuredAt.replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`);
  console.log(`${out.ok ? 'ok' : 'NOT OK'}: ${rows.length * matches} matches in ${out.elapsedSeconds}s, wrote ${path.basename(file)}`);
}

main();
