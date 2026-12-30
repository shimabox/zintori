// The units a versus board is laid out and drawn in: 12 to a cell, so the
// whole board is 1152 x 864 whatever size the canvas has. The effects place
// their text and the renderer draws in these.
import { BOARD_HEIGHT, BOARD_WIDTH, cellX, cellY } from '../core/rules';

export const CELL_UNITS = 12;
export const BOARD_UNITS_WIDTH = BOARD_WIDTH * CELL_UNITS;
export const BOARD_UNITS_HEIGHT = BOARD_HEIGHT * CELL_UNITS;

/** The middle of a cell. */
export function cellCenter(cell: number): { x: number; y: number } {
  return { x: (cellX(cell) + 0.5) * CELL_UNITS, y: (cellY(cell) + 0.5) * CELL_UNITS };
}

/** The middle of a group of cells. */
export function centerOf(cells: readonly number[]): { x: number; y: number } {
  let x = 0;
  let y = 0;
  for (const cell of cells) {
    x += cellX(cell);
    y += cellY(cell);
  }
  return { x: (x / cells.length + 0.5) * CELL_UNITS, y: (y / cells.length + 0.5) * CELL_UNITS };
}
