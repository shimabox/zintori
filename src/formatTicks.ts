import { TICK_RATE } from './config';

/**
 * Formats a tick count as `M:SS.D` (minutes:seconds.deciseconds) — no
 * wall-clock time involved, per core/session.ts's tick timer: 60 ticks =
 * 1s at config.ts's TICK_RATE.
 */
export function formatTicks(ticks: number): string {
  const totalDeciseconds = Math.floor((Math.max(0, ticks) / TICK_RATE) * 10);
  const minutes = Math.floor(totalDeciseconds / 600);
  const seconds = Math.floor((totalDeciseconds % 600) / 10);
  const deciseconds = totalDeciseconds % 10;
  return `${minutes}:${String(seconds).padStart(2, '0')}.${deciseconds}`;
}
