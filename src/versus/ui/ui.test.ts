import { afterEach, describe, expect, it } from 'vitest';
import { setLocale, t } from '../../i18n';
import { coversMarker, hintRoom, hintSides, placeHint, widerFlank } from './hintPlace';
import { versusHudTexts } from './hud';
import { levelSelectLayout, neighborLevel } from './levelSelect';
import { narrowResultWidth, placeResult, resultReasonKey } from './resultPanel';

afterEach(() => setLocale('en'));

describe('versusHudTexts', () => {
  const line = (you: number, cpu: number, remainingTicks: number) => {
    const texts = versusHudTexts({ you, cpu, remainingTicks, playing: true });
    return texts.you + texts.cpu + texts.time;
  };

  it('reads YOU, CPU and TIME in one line, in both languages', () => {
    for (const locale of ['en', 'ja'] as const) {
      setLocale(locale);
      expect(line(30, 34, 42.4 * 60)).toBe('YOU 30%  CPU 34%  TIME 0:42.4');
    }
  });

  it('keeps its width below ten percent', () => {
    expect(line(3, 9, 3600)).toBe('YOU  3%  CPU  9%  TIME 1:00.0');
  });
});

describe('levelSelectLayout', () => {
  it('gives a large screen the full pictures', () => {
    expect(levelSelectLayout(1000, 750)).toEqual({ small: false, widthPx: 600, pictureMaxWidthPx: null });
  });

  it('fills a phone held upright, less its margins', () => {
    expect(levelSelectLayout(390, 780)).toEqual({ small: true, widthPx: 374, pictureMaxWidthPx: null });
  });

  it('makes the pictures smaller on a phone held sideways, within limits', () => {
    const at390 = levelSelectLayout(844, 390);
    expect(at390.widthPx).toBe(640);
    expect(at390.pictureMaxWidthPx).toBeGreaterThan(100);
    expect(at390.pictureMaxWidthPx).toBeLessThanOrEqual(120);
    expect(levelSelectLayout(667, 375).pictureMaxWidthPx!).toBeLessThan(at390.pictureMaxWidthPx! + 1);
    expect(levelSelectLayout(568, 200).pictureMaxWidthPx).toBe(48);
  });
});

describe('neighborLevel', () => {
  it('steps along the three, stopping at the ends', () => {
    expect(neighborLevel('normal', 1)).toBe('hard');
    expect(neighborLevel('normal', -1)).toBe('easy');
    expect(neighborLevel('hard', 1)).toBe('hard');
    expect(neighborLevel('easy', -1)).toBe('easy');
  });
});

describe('placeResult', () => {
  const edges = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });
  const PANEL = { width: 320, height: 282 };
  const SOUND_AWAY = edges(0, 0, 0, 0);
  const place = (field: ReturnType<typeof edges>, width: number, height: number, sound = SOUND_AWAY, panel = PANEL) =>
    placeResult(field, panel, { width, height }, sound);

  it('is the middle of the field where 27px of it or more show at one side', () => {
    expect(place(edges(232, 51.5, 700, 402.5), 932, 430)).toEqual({ left: 306, top: 86 });
    // Phones held upright and sideways: 35px, 27.5px and 30px at the left and the right.
    expect(place(edges(0, 183, 390, 475), 390, 844)).toEqual({ left: 35, top: 188 });
    expect(place(edges(0, 100, 375, 381), 375, 667)).toEqual({ left: 27.5, top: 99.5 });
    expect(place(edges(232, 52.5, 612, 337.5), 844, 390)).toEqual({ left: 262, top: 54 });
    expect(place(edges(0, 0, 374, 282), 374, 282 + 8)).toEqual({ left: 27, top: 4 });
    // Room above and below alone is enough.
    expect(place(edges(0, 100, 330, 438), 330, 600)).toEqual({ left: 5, top: 128 });
  });

  it('moves sideways, no further than shows 44px, where less than 27px show', () => {
    expect(place(edges(232, 123, 408, 255), 640, 360)).toEqual({ left: 276, top: 48 });
    expect(place(edges(0, 0, 373, 282), 373, 282 + 8)).toEqual({ left: 44, top: 4 });
  });

  it('goes the way that leaves the SOUND button free', () => {
    const field = edges(119.5, 34, 380.5, 230);
    expect(place(field, 500, 450)).toEqual({ left: 163.5, top: 4 });
    expect(place(field, 500, 450, edges(352.5, 0, 434.5, 28))).toEqual({ left: 16.5, top: 4 });
    expect(place(field, 500, 450, edges(65, 0, 147, 28))).toEqual({ left: 163.5, top: 4 });
  });

  it('goes the way that has the room, whatever it hides', () => {
    expect(place(edges(10, 34, 271, 230), 500, 450, edges(300, 0, 380, 28))).toEqual({ left: 54, top: 4 });
    expect(place(edges(229, 34, 490, 230), 500, 450)).toEqual({ left: 126, top: 4 });
  });

  it('moves up or down where the screen is too narrow for that', () => {
    expect(place(edges(0, 71, 320, 311), 320, 568, SOUND_AWAY, { width: 312, height: 282 })).toEqual({ left: 4, top: 115 });
    // With the field at the bottom of the screen, up.
    expect(place(edges(0, 328, 320, 568), 320, 568, SOUND_AWAY, { width: 312, height: 282 })).toEqual({ left: 4, top: 242 });
  });

  it('shows what it can where the screen has no room for 44px either way', () => {
    expect(place(edges(232, 130, 336, 208), 568, 320)).toEqual({ left: 244, top: 28 });
  });

  it('is not thrown off by fractions of a pixel', () => {
    // The same way as with whole numbers, and still in the middle at 27px.
    expect(place(edges(119.53, 34, 380.47, 230), 500, 450).left).toBeCloseTo(163.53, 5);
    expect(place(edges(0.1, 0, 374.1, 270), 420, 300).left).toBeCloseTo(27.1, 5);
  });
});

describe('narrowResultWidth', () => {
  const edges = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });
  const SOUND_AWAY = edges(0, 0, 0, 0);
  const narrow = (field: ReturnType<typeof edges>, width: number, height: number, panel = { width: 320, height: 282 }) =>
    narrowResultWidth(field, panel, { width, height }, SOUND_AWAY);

  it('is what the screen has beside 44px of the field, where the panel at its own width hides more', () => {
    expect(narrow(edges(232, 130, 336, 208), 568, 320)).toBe(288);
    expect(narrow(edges(232, 140.5, 308, 197.5), 540, 320)).toBe(260);
    // The side with more of the screen.
    expect(narrow(edges(150, 130, 254, 208), 480, 320)).toBe(282);
    expect(narrow(edges(226, 130, 330, 208), 480, 320)).toBe(282);
  });

  it('shows 44px of the field beside a panel that wide', () => {
    const field = edges(232, 130, 336, 208);
    expect(placeResult(field, { width: 288, height: 269 }, { width: 568, height: 320 }, SOUND_AWAY)).toEqual({ left: 276, top: 34.5 });
    expect(narrow(field, 568, 320, { width: 288, height: 269 })).toBeNull();
  });

  it('leaves the panel its width where it shows enough of the field, in the middle or moved', () => {
    expect(narrow(edges(232, 52.5, 612, 337.5), 844, 390)).toBeNull();
    expect(narrow(edges(0, 100, 375, 381), 375, 667)).toBeNull();
    expect(narrow(edges(232, 123, 408, 255), 640, 360)).toBeNull();
    expect(narrow(edges(119.5, 34, 380.5, 230), 500, 450)).toBeNull();
    expect(narrow(edges(0, 71, 320, 311), 320, 568, { width: 312, height: 282 })).toBeNull();
  });
});

describe('hintRoom and placeHint', () => {
  const edges = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });
  // A phone held sideways, 568x320: the d-pad at the left, the HUD line over the field, PAUSE and SOUND in the corner.
  const SCREEN = { width: 568, height: 320 };
  const FIELD = edges(232, 130, 336, 208);
  const PAD = edges(0, 44, 232, 276);
  const HUD = edges(228, 106, 424, 128);
  const OTHERS = [PAD, HUD, edges(420, 2, 472, 54), edges(472, 2, 564, 32)];

  it('has the room below the field from the d-pad to the edge of the screen', () => {
    expect(hintRoom('below', FIELD, SCREEN, OTHERS)).toEqual(edges(232, 214, 564, 316));
  });

  it('has the room above from beyond the HUD line, between the d-pad and the buttons', () => {
    expect(hintRoom('above', FIELD, SCREEN, OTHERS)).toEqual(edges(232, 4, 420, 106));
  });

  it('has none below controls that sit under the field', () => {
    const room = hintRoom('below', edges(100, 40, 204, 118), { width: 304, height: 320 }, [edges(60, 130, 244, 320)]);
    expect(room.bottom).toBeLessThan(room.top);
    expect(placeHint('below', FIELD, room, { width: 100, height: 18 })).toBeNull();
  });

  it('takes the whole screen\'s width with nothing beside the room', () => {
    expect(hintRoom('below', FIELD, SCREEN, [HUD])).toEqual(edges(4, 214, 564, 316));
  });

  it('puts the line under the middle of the field, next to it', () => {
    const room = hintRoom('below', FIELD, SCREEN, OTHERS);
    expect(placeHint('below', FIELD, room, { width: 60, height: 18 })).toEqual({ left: 254, top: 214 });
    expect(placeHint('above', FIELD, hintRoom('above', FIELD, SCREEN, OTHERS), { width: 60, height: 18 })).toEqual({ left: 254, top: 88 });
  });

  it('keeps a line wider than the field in the room', () => {
    const room = hintRoom('below', FIELD, SCREEN, OTHERS);
    expect(placeHint('below', FIELD, room, { width: 320, height: 18 })).toEqual({ left: 232, top: 214 });
    expect(placeHint('below', FIELD, edges(4, 214, 300, 316), { width: 200, height: 18 })).toEqual({ left: 100, top: 214 });
  });

  it('has no place for a line wider or taller than the room', () => {
    const room = hintRoom('above', FIELD, SCREEN, OTHERS);
    expect(placeHint('above', FIELD, room, { width: 189, height: 18 })).toBeNull();
    expect(placeHint('above', FIELD, room, { width: 100, height: 103 })).toBeNull();
    expect(placeHint('above', FIELD, room, { width: 188, height: 102 })).toEqual({ left: 232, top: 4 });
  });
});

describe('coversMarker', () => {
  // The marker's rows by where the line is over the field: the top from row 51 on.
  const BOTTOM_ROWS = Array.from({ length: 51 }, (_, row) => row);
  const TOP_ROWS = Array.from({ length: 21 }, (_, row) => row + 51);
  // A field shown 176x132: a marker reaches 3.67px from the middle of its cell.
  const FIELD = { top: 123, bottom: 255 };
  const REACH = 3.67;
  /** A line `height` tall, 6% of the field from its bottom or its top. */
  const line = (position: 'top' | 'bottom', height: number, field = FIELD) => {
    const inset = (field.bottom - field.top) * 0.06;
    return position === 'bottom' ? { top: field.bottom - inset - height, bottom: field.bottom - inset } : { top: field.top + inset, bottom: field.top + inset + height };
  };

  it('is true of a line at the bottom that comes up to the marker on row 50', () => {
    // Row 50 on a field 132px tall: the marker from 211.9px to 219.3px.
    expect(coversMarker(line('bottom', 17.8), FIELD, BOTTOM_ROWS, REACH)).toBe(false);
    expect(coversMarker(line('bottom', 27.7), FIELD, BOTTOM_ROWS, REACH)).toBe(false);
    expect(coversMarker(line('bottom', 27.9), FIELD, BOTTOM_ROWS, REACH)).toBe(true);
    // Two lines of text, and three.
    expect(coversMarker(line('bottom', 31.6), FIELD, BOTTOM_ROWS, REACH)).toBe(true);
    expect(coversMarker(line('bottom', 45.4), FIELD, BOTTOM_ROWS, REACH)).toBe(true);
  });

  it('is true of a line at the top that comes down to the marker on row 51', () => {
    // Row 51: the marker from 213.7px on.
    expect(coversMarker(line('top', 45.4), FIELD, TOP_ROWS, REACH)).toBe(false);
    expect(coversMarker(line('top', 82.7), FIELD, TOP_ROWS, REACH)).toBe(false);
    expect(coversMarker(line('top', 82.9), FIELD, TOP_ROWS, REACH)).toBe(true);
  });

  it('counts the size of the marker', () => {
    expect(coversMarker(line('bottom', 27.9), FIELD, BOTTOM_ROWS, 3)).toBe(false);
    expect(coversMarker(line('bottom', 27.9), FIELD, BOTTOM_ROWS, 8)).toBe(true);
  });

  it('is false of two lines of text on a field 152px tall, and of three on a phone held upright', () => {
    const sideways = { top: 111.5, bottom: 263.5 };
    expect(coversMarker(line('bottom', 31.6, sideways), sideways, BOTTOM_ROWS, 4.23)).toBe(false);
    expect(coversMarker(line('bottom', 45.4, sideways), sideways, BOTTOM_ROWS, 4.23)).toBe(true);
    const upright = { top: 183, bottom: 475.5 };
    expect(coversMarker(line('bottom', 58.7, upright), upright, BOTTOM_ROWS, 8.13)).toBe(false);
    expect(coversMarker(line('top', 58.7, upright), upright, TOP_ROWS, 8.13)).toBe(false);
  });
});

describe('hintSides', () => {
  it('tries first the side the line is at over the field', () => {
    expect(hintSides('bottom', 'right')).toEqual(['below', 'above']);
    expect(hintSides('top', 'right')[0]).toBe('above');
  });

  it('tries next to the field before below it for a line at the top, and never for one at the bottom', () => {
    expect(hintSides('top', 'right')).toEqual(['above', 'right', 'below']);
    expect(hintSides('top', 'left')).toEqual(['above', 'left', 'below']);
    expect(hintSides('bottom', 'left')).toEqual(['below', 'above']);
  });
});

describe('the line next to the field', () => {
  const edges = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });
  // 540x360 held sideways with the controls under the field: the HUD line at
  // the top of the screen right over the field, the d-pad under its left with
  // the margin of its touches reaching 6px into the field's rows.
  const SCREEN = { width: 540, height: 360 };
  const FIELD = edges(199.5, 34, 340.5, 140);
  const HUD = edges(81.5, 1, 368, 27);
  const GAUGE = edges(195.5, 25, 344.5, 37);
  const PAD = edges(-8, 134, 224, 366);
  const SOUND = edges(368.5, -4, 458.5, 32);
  const PAUSE = edges(484, 304, 536, 356);
  const OTHERS = [PAD, PAUSE, SOUND, HUD, GAUGE];

  it('has no room above such a field', () => {
    const room = hintRoom('above', FIELD, SCREEN, OTHERS);
    expect(room.bottom).toBeLessThan(room.top);
  });

  it('has the room at the right from the field to the edge of the screen, in the field\'s rows', () => {
    expect(hintRoom('right', FIELD, SCREEN, OTHERS)).toEqual(edges(346.5, 34, 536, 140));
  });

  it('has none at the left, where the d-pad\'s margin reaches into the field\'s rows', () => {
    const room = hintRoom('left', FIELD, SCREEN, OTHERS);
    expect(room.right).toBeLessThan(room.left);
    expect(widerFlank(FIELD, SCREEN, OTHERS)).toBe('right');
  });

  it('has the room at the left with nothing in the field\'s rows there', () => {
    expect(hintRoom('left', FIELD, SCREEN, [HUD, GAUGE, SOUND])).toEqual(edges(4, 34, 193.5, 140));
  });

  it('ends the room at what reaches into the field\'s rows', () => {
    expect(hintRoom('right', FIELD, SCREEN, [edges(480, 100, 540, 200)])).toEqual(edges(346.5, 34, 480, 140));
    expect(hintRoom('left', FIELD, SCREEN, [edges(0, 0, 60, 40)])).toEqual(edges(60, 34, 193.5, 140));
    // Right over the field's rows, or right under them: not in them.
    expect(hintRoom('right', FIELD, SCREEN, [edges(400, 0, 500, 34), edges(400, 140, 500, 200)])).toEqual(edges(346.5, 34, 536, 140));
  });

  it('takes the side with more room, the right where both have as much', () => {
    expect(widerFlank(FIELD, SCREEN, [])).toBe('right');
    expect(widerFlank(FIELD, SCREEN, [edges(480, 100, 540, 200)])).toBe('left');
    expect(widerFlank(edges(300, 34, 441, 140), SCREEN, [])).toBe('left');
  });

  it('puts the line next to the field, its top at the field\'s', () => {
    const right = hintRoom('right', FIELD, SCREEN, OTHERS);
    expect(placeHint('right', FIELD, right, { width: 150, height: 31.6 })).toEqual({ left: 347, top: 34 });
    const left = hintRoom('left', FIELD, SCREEN, []);
    expect(placeHint('left', FIELD, left, { width: 150, height: 31.6 })).toEqual({ left: 44, top: 34 });
  });

  it('has no place for a line wider than the room', () => {
    const room = hintRoom('right', FIELD, SCREEN, OTHERS);
    expect(placeHint('right', FIELD, room, { width: 189.5, height: 31.6 })).not.toBeNull();
    expect(placeHint('right', FIELD, room, { width: 189.6, height: 31.6 })).toBeNull();
  });

  it('has no place for a line as tall as the field: its middle would not be in the field\'s upper half', () => {
    // The smallest such field, 61x46 on a screen of 480x300.
    const field = edges(209.5, 34, 270.5, 80);
    const room = hintRoom('right', field, { width: 480, height: 300 }, []);
    expect(placeHint('right', field, room, { width: 150, height: 31.6 })).toEqual({ left: 277, top: 34 });
    expect(placeHint('right', field, room, { width: 150, height: 45.4 })).toEqual({ left: 277, top: 34 });
    expect(placeHint('right', field, room, { width: 150, height: 46 })).toBeNull();
    expect(placeHint('right', field, room, { width: 150, height: 59.2 })).toBeNull();
  });
});

describe('resultReasonKey', () => {
  it('tells half of the board from the wider share when time ran out', () => {
    expect(resultReasonKey('win', false)).toBe('versus.why.win');
    expect(resultReasonKey('lose', false)).toBe('versus.why.lose');
    expect(resultReasonKey('win', true)).toBe('versus.why.time');
    expect(resultReasonKey('lose', true)).toBe('versus.why.time');
    expect(resultReasonKey('draw', true)).toBe('versus.why.same');
    expect(resultReasonKey('draw', false)).toBe('versus.why.same');
  });

  it('has words for each', () => {
    for (const key of ['versus.why.win', 'versus.why.lose', 'versus.why.time', 'versus.why.same'] as const) {
      expect(t(key).length).toBeGreaterThan(0);
    }
  });
});
