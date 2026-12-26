// The page head's words for search results and link previews. Crawlers do not
// run scripts, so index.html itself carries both languages, English first.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const TITLE = 'ZINTORI — Territory-claiming arcade game | 陣取りアクションゲーム';
const DESCRIPTION =
  'Draw lines to claim territory in a free browser arcade game for desktop and mobile. Each run has a 3-minute time limit. ' +
  '1プレイ3分。線を引いて陣地を切り取る陣取りアクションゲーム。ブラウザで無料、PC・スマホ対応。';

const html = readFileSync(fileURLToPath(new URL('../index.html', import.meta.url)), 'utf8');

/** The one match of `pattern`'s first group in index.html. */
function only(pattern: RegExp): string {
  const matches = [...html.matchAll(pattern)];
  expect(matches, String(pattern)).toHaveLength(1);
  return matches[0][1];
}

describe('index.html head', () => {
  const title = () => only(/<title>([^<]*)<\/title>/g);
  const description = () => only(/<meta name="description" content="([^"]*)"/g);

  it('says what the game is in English and Japanese', () => {
    expect(title()).toBe(TITLE);
    expect(description()).toBe(DESCRIPTION);
  });

  it('gives link previews the same title and description', () => {
    expect(only(/<meta property="og:title" content="([^"]*)"/g)).toBe(title());
    expect(only(/<meta property="og:description" content="([^"]*)"/g)).toBe(description());
  });

  it('does not mention QIX in either', () => {
    expect(title()).not.toMatch(/QIX/i);
    expect(description()).not.toMatch(/QIX/i);
  });
});
