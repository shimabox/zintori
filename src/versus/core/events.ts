// What happened during a versus tick, for the effects and the sounds. The
// match only records these; it never reads them back.
import type { PlayerId } from './rules';

/**
 * Why a line disappeared:
 * - `cut`: the opponent touched it.
 * - `wisp`: the purple enemy touched it.
 * - `swallow`: the opponent's claim enclosed it.
 * - `stuck`: its owner closed themselves in with it.
 */
export type LineLossReason = 'cut' | 'wisp' | 'swallow' | 'stuck';

export interface ClaimEvent {
  type: 'claim';
  who: PlayerId;
  /** Cells taken. */
  cells: number[];
  /** Opponent cells that crumbled back to empty, nearest to the claim first. */
  eroded: number[];
  /** The claim hit the limit of a single claim. */
  capped: boolean;
  /** Share of the claimable cells taken, 0 to 100. */
  percent: number;
  /** The claiming player's cell. */
  x: number;
  y: number;
}

export interface LineLostEvent {
  type: 'lose';
  /** The owner of the line. */
  who: PlayerId;
  why: LineLossReason;
  /** The cells of the lost line, from its start. */
  line: number[];
  /** Index in `line` of the touched cell; -1 when no single cell was touched. */
  hit: number;
  /** The owner's cell when the line was lost. */
  x: number;
  y: number;
  /** Where the line started, and where the owner goes back to. */
  from: { x: number; y: number };
}

export type MatchEvent = ClaimEvent | LineLostEvent;
