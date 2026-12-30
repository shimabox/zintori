// The colors of a versus board. Blue is player 1 (YOU), red player 2 (CPU).
import { COLOR_FX_BIG_CLAIM, COLOR_FX_NEON_CYAN, COLOR_FX_TEXT_FILL, COLOR_FX_WISP_RING } from '../../config';
import type { PlayerId } from '../core/rules';

/** Territory, the line's glow and the marker. */
export const PLAYER_COLORS: Readonly<Record<PlayerId, string>> = { 1: '#4a7fff', 2: '#ff1555' };
/** The line's core, its pieces when it breaks, and text about the player. */
export const PLAYER_LIGHT_COLORS: Readonly<Record<PlayerId, string>> = { 1: '#a9c4ff', 2: '#ff9db4' };
/** The marker of a player who cannot move. */
export const COLOR_STUNNED = '#5a6080';
/** The ring where the purple enemy broke a line. */
export const COLOR_WISP_RING = COLOR_FX_WISP_RING;

export const COLOR_TEXT = COLOR_FX_TEXT_FILL;
export const COLOR_CYAN = COLOR_FX_NEON_CYAN;
export const COLOR_STOPPED = '#ffe066';
export const COLOR_STOPPED_HALO = '#ffb300';
export const COLOR_MAX = COLOR_FX_BIG_CLAIM;
export const COLOR_MAX_HALO = '#ff8a3d';
