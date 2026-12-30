// localStorage-backed VS CPU record: wins, losses and draws per strength.
// Kept on this device only, under a key of its own, so it never touches the
// single-player high score or play log. Like the other storage modules, all
// localStorage access is wrapped in try/catch: without storage the counts
// simply start from 0 on every page load. A damaged count reads as 0.
import type { MatchResult } from '../versus/core/match';
import { LEVEL_IDS, type LevelId } from '../versus/core/levels';

const VERSUS_RECORD_STORAGE_KEY = 'zintori.versus.record';
const VERSUS_RECORD_VERSION = 1;

/** One strength's counts, from the player's side. */
export type VersusTally = Record<MatchResult, number>;
export type VersusRecord = Record<LevelId, VersusTally>;

export function emptyVersusTally(): VersusTally {
  return { win: 0, lose: 0, draw: 0 };
}

function asObject(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

function asCount(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

/** Reads the stored text, or null, into a full record: whatever is missing or damaged counts as 0. */
export function parseVersusRecord(raw: string | null): VersusRecord {
  let stored: Record<string, unknown> = {};
  try {
    const parsed = asObject(raw === null ? null : JSON.parse(raw));
    if (parsed.version === VERSUS_RECORD_VERSION) stored = asObject(parsed.levels);
  } catch {
    // Not JSON: nothing in it can be read.
  }
  const read = (level: LevelId): VersusTally => {
    const tally = asObject(stored[level]);
    return { win: asCount(tally.win), lose: asCount(tally.lose), draw: asCount(tally.draw) };
  };
  return Object.fromEntries(LEVEL_IDS.map((level) => [level, read(level)])) as VersusRecord;
}

/**
 * The record as kept in memory, written through to localStorage on every
 * finished match: added to what is stored by then, which another tab may have
 * changed since this page last read it.
 */
export class VersusRecordStore {
  private record: VersusRecord;
  /** Matches counted here that storage has not taken yet. */
  private unsaved: { level: LevelId; result: MatchResult }[] = [];

  constructor() {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(VERSUS_RECORD_STORAGE_KEY);
    } catch {
      // Storage unavailable: start from 0.
    }
    this.record = parseVersusRecord(raw);
  }

  get(level: LevelId): Readonly<VersusTally> {
    return this.record[level];
  }

  /** Counts one finished match. No-ops (silently) on storage if it is unavailable. */
  add(level: LevelId, result: MatchResult): void {
    this.unsaved.push({ level, result });
    try {
      this.record = parseVersusRecord(localStorage.getItem(VERSUS_RECORD_STORAGE_KEY));
    } catch {
      // Nothing to read: on from what this page has counted.
      this.record[level][result]++;
      return;
    }
    for (const match of this.unsaved) this.record[match.level][match.result]++;
    try {
      localStorage.setItem(
        VERSUS_RECORD_STORAGE_KEY,
        JSON.stringify({ version: VERSUS_RECORD_VERSION, levels: this.record })
      );
      this.unsaved = [];
    } catch {
      // Best-effort persistence only — see the module comment above.
    }
  }
}
