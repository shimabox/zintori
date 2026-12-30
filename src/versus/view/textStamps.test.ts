import { afterEach, describe, expect, it } from 'vitest';
import { setLocale } from '../../i18n';
import { TextLook, TextStamps } from './textStamps';

/** Counts how often text is really drawn. A text takes two outlines, then its fill; each outline takes 1 ms. */
function setup() {
  const drawn: string[] = [];
  const fonts: string[] = [];
  const state = { epoch: 0, pixelsPerUnit: 1, outlines: 0 };
  const createCanvas = (): HTMLCanvasElement => {
    const ctx = {
      font: '',
      measureText: (text: string) => ({ width: text.length * 10 }),
      strokeText: () => {
        state.outlines++;
      },
      fillText(text: string) {
        drawn.push(text);
        fonts.push(this.font);
      },
      drawImage: () => {},
    };
    return { width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement;
  };
  const stamps = new TextStamps({
    createCanvas,
    fontEpoch: () => state.epoch,
    pixelsPerUnit: () => state.pixelsPerUnit,
    now: () => state.outlines,
  });
  return { stamps, state, drawn, fonts };
}

const look = (text: string, over: Partial<TextLook> = {}): TextLook => ({ text, fill: '#fff', halo: '#0ff', size: 40, ...over });

afterEach(() => setLocale('en'));

describe('TextStamps', () => {
  it('draws a text once however often it is shown', () => {
    const { stamps, drawn } = setup();
    const first = stamps.get(look('+12%'));
    for (let frame = 0; frame < 100; frame++) expect(stamps.get(look('+12%'))).toBe(first);
    expect(drawn).toEqual(['+12%']);
  });

  it('draws another image for another text, color or size', () => {
    const { stamps, drawn } = setup();
    stamps.get(look('+12%'));
    stamps.get(look('+13%'));
    stamps.get(look('+12%', { fill: '#f00' }));
    stamps.get(look('+12%', { halo: '#f0f' }));
    stamps.get(look('+12%', { size: 60 }));
    expect(drawn).toHaveLength(5);
  });

  it('draws again once a font has arrived', () => {
    const { stamps, state, drawn } = setup();
    stamps.get(look('MAX!'));
    state.epoch++;
    stamps.get(look('MAX!'));
    stamps.get(look('MAX!'));
    expect(drawn).toHaveLength(2);
  });

  it('makes the image at the canvas\'s resolution and keeps its size in board units', () => {
    const { stamps, state, fonts } = setup();
    state.pixelsPerUnit = 2;
    const stamp = stamps.get(look('AB'));
    expect(fonts).toEqual(['900 80px "Orbitron", monospace']);
    expect(stamp.image.height).toBe(160);
    expect(stamp.height).toBe(80);
  });

  it('adds the Japanese face on a Japanese page', () => {
    setLocale('ja');
    const { stamps, fonts } = setup();
    stamps.get(look('止めた！'));
    expect(fonts[0]).toMatch(/^900 40px "Orbitron", .*Hiragino/);
  });

  it('stays bounded', () => {
    const { stamps, drawn } = setup();
    for (let i = 0; i < 200; i++) stamps.get(look(`+${i}%`));
    drawn.length = 0;
    stamps.get(look('+0%'));
    expect(drawn).toEqual(['+0%']);
  });
});

describe('drawing ahead', () => {
  const PREPARED = [look('+1%'), look('+2%'), look('+3%')];

  it('draws the prepared texts in their order, one step a frame when there is no time, and nothing twice', () => {
    const { stamps, state, drawn } = setup();
    for (let frame = 1; frame <= 6; frame++) {
      stamps.prepare(PREPARED);
      stamps.drawAhead(0);
      expect(state.outlines).toBe(frame);
    }
    expect(drawn).toEqual(['+1%', '+2%', '+3%']);
    stamps.drawAhead(0);
    for (const text of PREPARED) stamps.get(text);
    expect(state.outlines).toBe(6);
  });

  it('goes on for as long as it is given', () => {
    const { stamps, state } = setup();
    stamps.prepare(PREPARED);
    stamps.drawAhead(4);
    expect(state.outlines).toBe(4);
  });

  it('finishes a text at once when it is needed half done, and rests in that frame', () => {
    const { stamps, state, drawn } = setup();
    stamps.prepare(PREPARED);
    stamps.drawAhead(0);
    stamps.get(PREPARED[0]);
    expect(drawn).toEqual(['+1%']);
    expect(state.outlines).toBe(2);
    stamps.drawAhead(0);
    expect(state.outlines).toBe(2);
    stamps.drawAhead(0);
    expect(state.outlines).toBe(3);
  });

  it('keeps the prepared texts when others are dropped', () => {
    const { stamps, drawn } = setup();
    stamps.prepare(PREPARED);
    stamps.drawAhead(100);
    for (let i = 0; i < 200; i++) stamps.get(look(`+${i}%`, { size: 60 }));
    drawn.length = 0;
    for (const text of PREPARED) stamps.get(text);
    expect(drawn).toEqual([]);
  });

  it('lets go of every image and stops when released, and begins anew with the same list', () => {
    const { stamps, state, drawn } = setup();
    stamps.prepare(PREPARED);
    const other = stamps.get(look('+9%')).image;
    stamps.drawAhead(0);
    stamps.drawAhead(0);
    const { image } = stamps.get(PREPARED[0]);
    expect([other.width, image.width].every((width) => width > 0)).toBe(true);
    stamps.release();
    expect([other.width, image.width]).toEqual([0, 0]);
    const { outlines } = state;
    stamps.drawAhead(100);
    expect(state.outlines).toBe(outlines);
    drawn.length = 0;
    stamps.prepare(PREPARED);
    stamps.drawAhead(100);
    expect(drawn).toEqual(['+1%', '+2%', '+3%']);
  });

  it('draws them again for another font or canvas', () => {
    const { stamps, state, drawn } = setup();
    stamps.prepare(PREPARED);
    stamps.drawAhead(100);
    state.pixelsPerUnit = 2;
    stamps.drawAhead(100);
    state.epoch++;
    stamps.drawAhead(100);
    expect(drawn).toHaveLength(9);
  });
});
