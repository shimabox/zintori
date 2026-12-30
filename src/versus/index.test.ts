// The images a match needs, by the ways into the level select and a match and
// out of them: drawn while the level select is open, kept through every match
// that follows, and let go of on the Title screen without it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createVersusMode, type VersusMode, type VersusModeOptions } from '.';
import { foreseenLooks } from './view/renderer';

// Reads the page's real layout; not what is tested here.
vi.mock('./ui/hintPlace', () => ({
  GOAL_BESIDE_BELOW_PX: 0,
  HintBeside: class {
    coversMarker = () => false;
    restore = () => {};
    // The sentence on the goal, the one text not drawn ahead, is not on the board.
    showsGoal = () => true;
  },
}));

type Listener = (event: object) => void;
const FIELD = { left: 0, top: 0, width: 1152, height: 864, right: 1152, bottom: 864 };

/** Outlines drawn so far: two to a text. Each takes 1 ms. */
let outlines = 0;
let elements: FakeElement[] = [];
let windowListeners: Record<string, Listener[]> = {};
/** The versus sounds played, as playVersusCue() was called. */
let cues: unknown[][] = [];

/** As much of an element, a canvas included, as the versus mode uses. */
class FakeElement {
  id = '';
  style: Record<string, unknown> = { setProperty: () => {} };
  dataset: Record<string, string> = {};
  children: FakeElement[] = [];
  inert = false;
  width = 0;
  height = 0;
  private readonly listeners: Record<string, Listener[]> = {};
  private readonly ctx = new Proxy({} as Record<string, unknown>, {
    get: (_, name) => {
      if (name === 'measureText') return (text: string) => ({ width: text.length * 10 });
      if (name === 'strokeText') return () => outlines++;
      if (name === 'getTransform') return () => ({ a: 1, d: 1 });
      return () => {};
    },
    set: () => true,
  });

  getContext(): unknown {
    return this.ctx;
  }
  append(...added: FakeElement[]): void {
    this.children.push(...added);
  }
  appendChild(added: FakeElement): void {
    this.children.push(added);
  }
  addEventListener(type: string, listener: Listener): void {
    (this.listeners[type] ??= []).push(listener);
  }
  fire(type: string, event: object = {}): void {
    for (const listener of this.listeners[type] ?? []) listener({ target: this, preventDefault: () => {}, ...event });
  }
  getBoundingClientRect(): object {
    return FIELD;
  }
  querySelectorAll(): FakeElement[] {
    return [];
  }
  contains(): boolean {
    return false;
  }
  remove(): void {}
  setAttribute(): void {}
  focus(): void {}
  blur(): void {}
}

const byId = (id: string): FakeElement => elements.find((el) => el.id === id)!;
const click = (id: string): void => byId(id).fire('click');
const press = (code: string): void => {
  const event = { code, repeat: false, target: null, preventDefault: () => {} };
  for (const listener of windowListeners.keydown) listener(event);
};

beforeEach(() => {
  outlines = 0;
  elements = [];
  windowListeners = {};
  cues = [];
  vi.spyOn(performance, 'now').mockImplementation(() => outlines);
  vi.stubGlobal('HTMLElement', FakeElement);
  vi.stubGlobal('HTMLButtonElement', FakeElement);
  vi.stubGlobal('document', {
    body: new FakeElement(),
    activeElement: null,
    createElement: () => {
      const el = new FakeElement();
      elements.push(el);
      return el;
    },
  });
  vi.stubGlobal('window', {
    innerWidth: 1280,
    innerHeight: 960,
    addEventListener: (type: string, listener: Listener) => (windowListeners[type] ??= []).push(listener),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function setup(linkedLevel: VersusModeOptions['linkedLevel'] = null) {
  const canvas = Object.assign(new FakeElement(), { width: FIELD.width, height: FIELD.height });
  const versus: VersusMode = createVersusMode({
    canvas,
    anchor: new FakeElement(),
    hudLine: new FakeElement(),
    hintBar: { getElement: () => new FakeElement(), render: () => {}, hide: () => {} },
    soundButton: () => new FakeElement(),
    sfx: { resume: () => {}, playVersusCue: (...args: unknown[]) => cues.push(args), playClaim: () => {}, handleEvents: () => {}, playTimeWarning: () => {} },
    touch: false,
    nextSeed: () => 6,
    linkedLevel,
    isReducedMotion: () => false,
    onSelectOpen: () => {},
    onEnter: () => {},
    onExit: () => {},
    onMusicStart: () => {},
  } as unknown as VersusModeOptions);
  const titleFrames = (count: number): void => {
    for (let i = 0; i < count; i++) versus.syncAvailability(true);
  };
  const matchFrames = (count: number): void => {
    for (let i = 0; i < count; i++) versus.render(false);
  };
  titleFrames(1);
  return { versus, titleFrames, matchFrames };
}

describe('a link that names a strength', () => {
  const isOpen = () => byId('versus-select').style.display === 'flex';
  const matchLevel = () => window.__versus__!.getState()?.level;

  it('opens the level select with it picked, once, and starts nothing', () => {
    const { titleFrames } = setup('hard');
    expect(isOpen()).toBe(true);
    expect(window.__versus__!.getState()).toBeNull();
    press('Escape');
    titleFrames(MANY);
    expect(isOpen()).toBe(false);
    // What it picked stays picked.
    click('versus-button');
    click('versus-start');
    expect(matchLevel()).toBe('hard');
    click('versus-title');
    titleFrames(MANY);
    expect(isOpen()).toBe(false);
  });

  it('does not open it again after the match started from there', () => {
    const { titleFrames, matchFrames } = setup('easy');
    click('versus-start');
    expect(matchLevel()).toBe('easy');
    matchFrames(3);
    click('versus-title');
    titleFrames(MANY);
    expect(isOpen()).toBe(false);
  });

  it('leaves it closed, at NORMAL, without one', () => {
    setup();
    expect(isOpen()).toBe(false);
    click('versus-button');
    click('versus-start');
    expect(matchLevel()).toBe('normal');
  });
});

it('plays the sound of a stop higher for taking the lead and for the second in a row', () => {
  const { versus } = setup();
  // A stop, the lead, a second stop, and the lead won back.
  window.__versus__!.start({ level: 'hard', seed: 37, ticks: 880, autopilot: true });
  while (versus.isPlaying()) versus.tick(() => ({ dx: 0, dy: 0, confirm: false }));
  const lifts = cues.filter(([cue]) => cue === 'versus-stop').map(([, lift]) => lift);
  expect(lifts).toEqual([undefined, 5, 2, 5]);
});

/** Pixels of the images held; one of a single pixel does not count. */
const held = (): number => elements.map(({ width, height }) => width * height).reduce((sum, size) => sum + (size > 1 ? size : 0), 0);
const BOARD_IMAGES = 4 * FIELD.width * FIELD.height;
/** Outlines to draw every text ahead, once. */
const allOutlines = (): number => 2 * new Set(foreseenLooks(1).map((look) => JSON.stringify(look))).size;
/** Frames enough for that. */
const MANY = 60;

describe('the images of a match', () => {
  const closings: Record<string, (versus: VersusMode) => void> = {
    Escape: () => press('Escape'),
    CLOSE: () => click('versus-close'),
    'a press beside the panel': () => byId('versus-select').fire('pointerdown'),
    'another panel': (versus) => versus.closeSelect(),
    'the Title screen going away': (versus) => versus.syncAvailability(false),
  };
  for (const [by, close] of Object.entries(closings)) {
    it(`are let go of, and no more are drawn, when ${by} closes the level select`, () => {
      const { versus, titleFrames } = setup();
      expect(held()).toBe(0);
      click('versus-button');
      titleFrames(2);
      expect(held()).toBeGreaterThan(0);
      expect(outlines).toBeLessThan(allOutlines());
      close(versus);
      titleFrames(1);
      expect(held()).toBe(0);
      const drawn = outlines;
      titleFrames(MANY);
      expect(outlines).toBe(drawn);
    });
  }

  it('are drawn again each time the level select opens', () => {
    const { titleFrames } = setup();
    for (let round = 0; round < 5; round++) {
      // Closed before a frame, after one, and with all of them drawn.
      for (const frames of [0, 1, MANY]) {
        click('versus-button');
        outlines = 0;
        titleFrames(frames);
        press('Escape');
        titleFrames(1);
        expect(held()).toBe(0);
      }
      expect(outlines).toBe(allOutlines());
    }
  });

  it('go on into the match by START, half done as they are, and into the next by RETRY', () => {
    const { titleFrames, matchFrames } = setup();
    click('versus-button');
    titleFrames(2);
    const [texts, drawn] = [held(), outlines];
    click('versus-start');
    expect(held()).toBe(texts);
    expect(outlines).toBe(drawn);
    matchFrames(MANY);
    // Every one of them once.
    expect(outlines).toBe(allOutlines());
    const all = held();
    expect(all).toBeGreaterThan(BOARD_IMAGES);
    click('versus-retry');
    matchFrames(MANY);
    expect(held()).toBe(all);
    expect(outlines).toBe(allOutlines());
  });

  it('stay through CHANGE LEVEL for the next match, or go if none follows', () => {
    const { titleFrames, matchFrames } = setup();
    click('versus-button');
    click('versus-start');
    matchFrames(MANY);
    const all = held();
    click('versus-change-level');
    titleFrames(MANY);
    expect(held()).toBe(all);
    click('versus-start');
    matchFrames(MANY);
    expect(held()).toBe(all);
    expect(outlines).toBe(allOutlines());
    click('versus-change-level');
    press('Escape');
    titleFrames(1);
    expect(held()).toBe(0);
  });

  const leavings: Record<string, (versus: VersusMode) => void> = {
    'TITLE on the result': () => click('versus-title'),
    'TITLE while paused': (versus) => versus.exit(),
  };
  for (const [by, leave] of Object.entries(leavings)) {
    it(`are let go of, the board's too, by ${by}, and made again for the next match`, () => {
      const { versus, titleFrames, matchFrames } = setup();
      click('versus-button');
      click('versus-start');
      matchFrames(MANY);
      const all = held();
      leave(versus);
      titleFrames(1);
      expect(held()).toBe(0);
      click('versus-button');
      click('versus-start');
      matchFrames(MANY);
      expect(held()).toBe(all);
    });
  }
});
