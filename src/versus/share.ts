// What POST TO X says about a match won — the strength, both shares and the
// final board as a picture of emoji — and the link that goes with it, which
// opens the level select at the strength played. No DOM.
import { t } from '../i18n';
import { LEVEL_IDS, type LevelId } from './core/levels';
import { BOARD_HEIGHT, BOARD_WIDTH, BORDER, EMPTY, cellAt } from './core/rules';
import { LEVEL_NAME_KEYS } from './ui/levelSelect';

/** The picture's size in emoji: each stands for 12x12 cells of the board. */
const PICTURE_COLUMNS = 8;
const PICTURE_ROWS = 6;
const BLOCK_WIDTH = BOARD_WIDTH / PICTURE_COLUMNS;
const BLOCK_HEIGHT = BOARD_HEIGHT / PICTURE_ROWS;

/** By what a cell holds: EMPTY, or the PlayerId of its owner. */
const MARKS = ['⬛', '🟦', '🟥'] as const;

/**
 * The board as PICTURE_ROWS lines of emoji, each of what covers most of its
 * block, the border left out. Of two that cover as much, empty comes before
 * territory, and the person's territory before the CPU's.
 */
export function boardPicture(cells: ArrayLike<number>): string {
  const lines: string[] = [];
  for (let top = 0; top < BOARD_HEIGHT; top += BLOCK_HEIGHT) {
    let line = '';
    for (let left = 0; left < BOARD_WIDTH; left += BLOCK_WIDTH) line += MARKS[mostOf(cells, left, top)];
    lines.push(line);
  }
  return lines.join('\n');
}

function mostOf(cells: ArrayLike<number>, left: number, top: number): number {
  const counts = MARKS.map(() => 0);
  for (let y = top; y < top + BLOCK_HEIGHT; y++) {
    for (let x = left; x < left + BLOCK_WIDTH; x++) {
      const cell = cells[cellAt(x, y)];
      if (cell !== BORDER) counts[cell]++;
    }
  }
  let most = EMPTY;
  for (let held = 1; held < counts.length; held++) if (counts[held] > counts[most]) most = held;
  return most;
}

export interface VersusWin {
  /** The board at the end (Match.cells). */
  cells: ArrayLike<number>;
  level: LevelId;
  /** Both shares, in percent as the result shows them. */
  you: number;
  cpu: number;
}

/** The post's text, in the page's language. */
export function winPostText({ cells, level, you, cpu }: VersusWin): string {
  return t('versus.postText', t(LEVEL_NAME_KEYS[level]), you, cpu, boardPicture(cells));
}

/** The link to VS CPU at `level` on the site at `siteUrl`. */
export function versusLink(siteUrl: string, level: LevelId): string {
  return `${siteUrl}?vs=${level}`;
}

/** The strength a link's `?vs=` names, from its raw value; null without one, or for a value it does not know. */
export function parseVersusLinkLevel(raw: string | null): LevelId | null {
  return LEVEL_IDS.find((level) => level === raw) ?? null;
}
