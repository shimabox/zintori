import { afterEach, describe, expect, it } from 'vitest';
import { setLocale, type Locale } from '../i18n';
import { xPostUrl } from '../ui/xPost';
import { LEVEL_IDS } from './core/levels';
import { BOARD_HEIGHT, BOARD_WIDTH, BORDER, EMPTY, cellAt } from './core/rules';
import { boardPicture, parseVersusLinkLevel, versusLink, winPostText } from './share';

afterEach(() => setLocale('en'));

const [YOU, CPU] = [1, 2];

/** A board with its border, and `at` deciding what each cell inside holds. */
function board(at: (x: number, y: number) => number): Uint8Array {
  const cells = new Uint8Array(BOARD_WIDTH * BOARD_HEIGHT);
  for (let y = 0; y < BOARD_HEIGHT; y++) {
    for (let x = 0; x < BOARD_WIDTH; x++) {
      const isBorder = x === 0 || y === 0 || x === BOARD_WIDTH - 1 || y === BOARD_HEIGHT - 1;
      cells[cellAt(x, y)] = isBorder ? BORDER : at(x, y);
    }
  }
  return cells;
}

const lines = (cells: Uint8Array): string[] => boardPicture(cells).split('\n');

describe('boardPicture', () => {
  it('is 8 emoji by 6 lines, each of its own 12x12 cells', () => {
    // One block of each player's, in no line and column of the other's.
    const cells = board((x, y) => {
      const [column, row] = [Math.floor(x / 12), Math.floor(y / 12)];
      if (column === 2 && row === 1) return YOU;
      return column === 7 && row === 5 ? CPU : EMPTY;
    });
    expect(lines(cells)).toEqual([
      '⬛⬛⬛⬛⬛⬛⬛⬛',
      '⬛⬛🟦⬛⬛⬛⬛⬛',
      '⬛⬛⬛⬛⬛⬛⬛⬛',
      '⬛⬛⬛⬛⬛⬛⬛⬛',
      '⬛⬛⬛⬛⬛⬛⬛⬛',
      '⬛⬛⬛⬛⬛⬛⬛🟥',
    ]);
  });

  it('is all of one color for an empty board and for one wholly claimed', () => {
    for (const [held, mark] of [[EMPTY, '⬛'], [YOU, '🟦'], [CPU, '🟥']] as const) {
      expect(lines(board(() => held))).toEqual(Array(6).fill(mark.repeat(8)));
    }
  });

  it('shows what covers most of a block, though it is less than half of it', () => {
    // Of the 144 cells of the block at column 3, line 2: 60, 48 and 36.
    const block = (first: number, second: number, third: number) =>
      board((x, y) => {
        if (Math.floor(x / 12) !== 3 || Math.floor(y / 12) !== 2) return EMPTY;
        return x % 12 < 5 ? first : x % 12 < 9 ? second : third;
      });
    const shown = (cells: Uint8Array) => [...lines(cells)[2]][3];
    expect(shown(block(CPU, YOU, EMPTY))).toBe('🟥');
    expect(shown(block(YOU, CPU, EMPTY))).toBe('🟦');
    expect(shown(block(EMPTY, YOU, CPU))).toBe('⬛');
  });

  it('leaves the border out: the corner block goes by the 121 cells inside it', () => {
    // 61 of them are the CPU's, 60 empty.
    let left = 61;
    const cells = board((x, y) => (x < 12 && y < 12 && left-- > 0 ? CPU : EMPTY));
    expect([...lines(cells)[0]][0]).toBe('🟥');
  });

  it('of two that cover as much, has empty before territory and yours before the CPU\'s', () => {
    const block = (first: number, second: number) => board((x) => (x % 12 < 6 ? first : second));
    const inner = (cells: Uint8Array) => [...lines(cells)[2]][3];
    expect(inner(block(YOU, EMPTY))).toBe('⬛');
    expect(inner(block(EMPTY, CPU))).toBe('⬛');
    expect(inner(block(CPU, YOU))).toBe('🟦');
    expect(inner(block(YOU, CPU))).toBe('🟦');
    // A third each.
    expect(inner(board((x) => [CPU, YOU, EMPTY][Math.floor((x % 12) / 4)]))).toBe('⬛');
  });
});

describe('winPostText', () => {
  const cells = board((x) => (x < 60 ? YOU : x < 72 ? EMPTY : CPU));
  const picture = Array(6).fill('🟦🟦🟦🟦🟦⬛🟥🟥').join('\n');

  it('has the strength, both shares, the board and the hashtag in each language', () => {
    const names = { en: ['EASY', 'NORMAL', 'HARD'], ja: ['よわい', 'ふつう', 'つよい'] };
    LEVEL_IDS.forEach((level, i) => {
      setLocale('en');
      expect(winPostText({ cells, level, you: 53, cpu: 27 })).toBe(`I beat the CPU (${names.en[i]}) in ZINTORI!\n🟦 53% - 27% 🟥\n\n${picture}\n#ZINTORI`);
      setLocale('ja');
      expect(winPostText({ cells, level, you: 53, cpu: 27 })).toBe(
        `ZINTORI の VS CPU（${names.ja[i]}）で勝ちました！\n🟦 53% - 27% 🟥\n\n${picture}\n#ZINTORI`
      );
    });
  });

  it('marks each share with the color its owner has on the board', () => {
    const markOf = (player: number): string => [...boardPicture(board(() => player))][0];
    for (const locale of ['en', 'ja'] as Locale[]) {
      setLocale(locale);
      const shares = winPostText({ cells, level: 'hard', you: 53, cpu: 27 }).split('\n')[1];
      expect(shares, locale).toBe(`${markOf(YOU)} 53% - 27% ${markOf(CPU)}`);
    }
  });

  it('stays within the 280 X allows, counted its way, with the link on a line of its own', () => {
    // An emoji, and a character outside these ranges, counts as two; any link as 23.
    const narrow: ReadonlyArray<[number, number]> = [[0, 4351], [8192, 8205], [8208, 8223], [8242, 8247]];
    const weight = (text: string): number =>
      [...text].reduce((sum, char) => sum + (narrow.some(([from, to]) => char.codePointAt(0)! >= from && char.codePointAt(0)! <= to) ? 1 : 2), 0);
    for (const locale of ['en', 'ja'] as Locale[]) {
      setLocale(locale);
      for (const level of LEVEL_IDS) {
        const text = winPostText({ cells: board(() => YOU), level, you: 100, cpu: 100 });
        expect(weight(`${text}\n`) + 23, `${locale} ${level}`).toBeLessThanOrEqual(280);
      }
    }
  });
});

describe('the link', () => {
  it('names the strength, and is read back', () => {
    for (const level of LEVEL_IDS) {
      const link = versusLink('https://example.com/', level);
      expect(link).toBe(`https://example.com/?vs=${level}`);
      expect(parseVersusLinkLevel(new URL(link).searchParams.get('vs'))).toBe(level);
    }
  });

  it('names none without a value, or with one that is not a strength', () => {
    for (const raw of [null, '', 'HARD', ' hard', 'hard ', 'expert', '1', 'toString', 'length']) {
      expect(parseVersusLinkLevel(raw), String(raw)).toBeNull();
    }
  });
});

describe('xPostUrl', () => {
  it('opens X with the text as it is, lines and emoji included, and the link as its last line, not given apart', () => {
    const text = '100% & more?\n🟦⬛🟥 つよい\n#ZINTORI';
    const link = 'https://example.com/s?id=a&vs=hard';
    const url = new URL(xPostUrl(text, link));
    expect(url.origin + url.pathname).toBe('https://twitter.com/intent/tweet');
    expect([...url.searchParams.keys()]).toEqual(['text']);
    expect(url.searchParams.get('text')).toBe(`${text}\n${link}`);
    expect(url.hash).toBe('');
  });
});
