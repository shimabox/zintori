import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  checkFiles,
  checkIndexHtml,
  checkScript,
  checkZipSize,
  FONT_LICENSE,
  LIMITS,
  linksToMainSite,
  selectFiles,
  zipName,
  type PackFile,
} from './checks';

const file = (path: string, bytes = 1): PackFile => ({ path, bytes });
const REQUIRED = [file('index.html'), file(FONT_LICENSE)];

describe('selectFiles', () => {
  it('leaves out what only the main site uses, and sorts the rest by name', () => {
    const files = ['index.html', 'og-image.png', 'fonts/b.ttf', '_headers', 'assets/a.js', 'Z.txt'].map((p) => file(p));
    expect(selectFiles(files).map((f) => f.path)).toEqual(['Z.txt', 'assets/a.js', 'fonts/b.ttf', 'index.html']);
  });

  it('leaves out those two at the top only', () => {
    expect(selectFiles([file('assets/og-image.png')])).toHaveLength(1);
  });
});

describe('checkFiles', () => {
  it('passes a build with index.html at the top and the font license', () => {
    expect(checkFiles(REQUIRED)).toEqual([]);
  });

  it('wants index.html at the top, not in a directory', () => {
    expect(checkFiles([file('game/index.html'), file(FONT_LICENSE)])).toEqual(['index.html is not at the top']);
  });

  it('wants the font license', () => {
    expect(checkFiles([file('index.html')])).toEqual([`${FONT_LICENSE} is missing`]);
  });

  it('takes as many files as the limit, and no more', () => {
    const fill = (count: number) => [...REQUIRED, ...Array.from({ length: count - 2 }, (_, i) => file(`f${i}`))];
    expect(checkFiles(fill(LIMITS.files))).toEqual([]);
    expect(checkFiles(fill(LIMITS.files + 1))).toHaveLength(1);
  });

  it('takes a file as big as the limit, and no bigger', () => {
    expect(checkFiles([...REQUIRED, file('big', LIMITS.fileBytes)])).toEqual([]);
    expect(checkFiles([...REQUIRED, file('big', LIMITS.fileBytes + 1)])).toHaveLength(1);
  });

  it('limits the total size', () => {
    const parts = (last: number) => [
      ...REQUIRED,
      ...['a', 'b', 'c'].map((p) => file(p, LIMITS.fileBytes)),
      file('d', last),
    ];
    const room = LIMITS.totalBytes - 3 * LIMITS.fileBytes - 2;
    expect(checkFiles(parts(room))).toEqual([]);
    expect(checkFiles(parts(room + 1))).toHaveLength(1);
  });

  it('limits the length of a path', () => {
    expect(checkFiles([...REQUIRED, file('a'.repeat(LIMITS.pathLength))])).toEqual([]);
    expect(checkFiles([...REQUIRED, file('a'.repeat(LIMITS.pathLength + 1))])).toHaveLength(1);
  });

  it('wants plain ASCII names', () => {
    expect(checkFiles([...REQUIRED, file('陣取り.txt')])).toHaveLength(1);
    expect(checkFiles([...REQUIRED, file('a\nb')])).toHaveLength(1);
  });
});

describe('checkIndexHtml', () => {
  it('passes relative references, data URLs and full URLs', () => {
    const html = `<link href="./favicon.svg?v=1"><script src="./assets/a.js"></script><link rel="icon" href="data:,">
      <meta property="og:url" content="https://example.com/"><style>src: url('fonts/a.ttf')</style>`;
    expect(checkIndexHtml(html)).toEqual([]);
  });

  it('finds every reference from the root, however it is quoted', () => {
    for (const html of [
      '<script src="/assets/a.js">',
      "<link href='/favicon.svg'>",
      '<link href=/favicon.svg>',
      '<script src="//example.com/a.js">',
      "src: url('/fonts/a.ttf')",
      'src: url(/fonts/a.ttf)',
      'src: url( "/fonts/a.ttf" )',
    ]) {
      expect(checkIndexHtml(html), html).toHaveLength(1);
    }
  });
});

describe('checkScript', () => {
  it('finds the ranking requests', () => {
    expect(checkScript('assets/a.js', 'fetch("/api/ranking")')).toHaveLength(1);
    expect(checkScript('assets/a.js', 'fetch(`/api/ranking/${id}/replay`),fetch("/api/scores")')).toHaveLength(2);
    expect(checkScript('assets/a.js', 'draw()')).toEqual([]);
  });
});

describe('checkZipSize', () => {
  it('takes a zip as big as the limit, and no bigger', () => {
    expect(checkZipSize(LIMITS.zipBytes)).toEqual([]);
    expect(checkZipSize(LIMITS.zipBytes + 1)).toHaveLength(1);
  });
});

describe('the zip name', () => {
  it('says when the build has no link to the main site', () => {
    expect(zipName('1.2.3', true)).toBe('zintori-portal-1.2.3.zip');
    expect(zipName('1.2.3', false)).toBe('zintori-portal-1.2.3-nolink.zip');
  });

  it('knows the link the game opens', () => {
    const link = readFileSync(fileURLToPath(new URL('../../src/ui/portalHomeLink.ts', import.meta.url)), 'utf8');
    expect(linksToMainSite(['draw()', link])).toBe(true);
    expect(linksToMainSite(['draw()', 'open("https://x.com/shimabox")'])).toBe(false);
    expect(linksToMainSite([])).toBe(false);
  });
});
