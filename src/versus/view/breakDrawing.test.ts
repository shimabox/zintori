// What a breaking line puts on the canvas, to the number: where each piece is,
// how large, in which color and how opaque, and the ring. Taken from what
// VersusRenderer draws, whatever part of the code draws it.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mulberry32 } from '../../core/rng';
import type { LineLostEvent } from '../core/events';
import { Match } from '../core/match';
import { cellAt } from '../core/rules';
import { VersusFx } from '../fx';
import { Glide, WispTail } from './glide';
import { VersusRenderer } from './renderer';
import type { TextStamps } from './textStamps';

type Values = Record<string | symbol, unknown>;

const rounded = (values: number[]): string => values.map((value) => Number(value.toFixed(4))).join(' ');

/** A context that takes any call, and writes down each fillRect() and arc() with the color and opacity it is drawn in. */
function recordingContext(): { ctx: CanvasRenderingContext2D; drawn: string[] } {
  const drawn: string[] = [];
  const saved: Values[] = [];
  let arc = '';
  let state: Values = { globalAlpha: 1 };
  const look = (style: string): string => `${String(state[style])} ${rounded([state.globalAlpha as number])}`;
  const calls: Record<string | symbol, (...values: number[]) => void> = {
    save: () => void saved.push({ ...state }),
    restore: () => {
      state = saved.pop() ?? state;
    },
    fillRect: (...box) => void drawn.push(`piece ${rounded(box)} ${look('fillStyle')}`),
    beginPath: () => {
      arc = '';
    },
    arc: (x, y, radius) => {
      arc = rounded([x, y, radius]);
    },
    stroke: () => void drawn.push(`ring ${arc} ${look('strokeStyle')} width ${rounded([state.lineWidth as number])}`),
  };
  const getTransform = (): object => ({ a: 1, d: 1 });
  const ctx = new Proxy(state, {
    get: (_, name) => (name === 'getTransform' ? getTransform : calls[name] ?? (() => {})),
    set: (_, name, value) => {
      state[name] = value;
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, drawn };
}

beforeEach(() => {
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => recordingContext().ctx }) });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/** What a frame draws, with what `fx` holds. */
function drawnWith(fx: VersusFx): string[] {
  const { ctx, drawn } = recordingContext();
  const canvas = { width: 640, height: 480, getContext: () => ctx } as unknown as HTMLCanvasElement;
  const stamps = { get: () => ({ image: null, width: 1, height: 1 }), drawAhead: () => {} } as unknown as TextStamps;
  const match = new Match(mulberry32(1));
  const [glide, wispTail] = [new Glide(match), new WispTail(match.wisp)];
  const still = { goalBeside: false, small: false, reducedMotion: true };
  new VersusRenderer(canvas, stamps).render({ match, phase: 'play', age: 0, boardVersion: 1, glide, wispTail, fx, ...still });
  return drawn;
}

/** What a line lost `age` ticks ago adds to a frame. The rest of the frame has to stay as it is without it. */
function breakDrawnAt(age: number, over: Partial<LineLostEvent> = {}): string[] {
  const line = [cellAt(50, 40), cellAt(51, 40), cellAt(52, 40), cellAt(52, 41), cellAt(52, 42)];
  const fx = new VersusFx(() => 0);
  fx.apply([{ type: 'lose', who: 2, why: 'cut', line, hit: 1, x: 52, y: 42, from: { x: 49, y: 40 }, ...over }], { 1: 0, 2: 0 }, 1);
  for (let i = 0; i < age; i++) fx.advance();
  const frame = drawnWith(fx);
  const without = drawnWith(new VersusFx(() => 0));
  const added = frame.length - without.length;
  const at = frame.findIndex((one, i) => one !== without[i]);
  if (at < 0) return [];
  expect([...frame.slice(0, at), ...frame.slice(at + added)]).toEqual(without);
  return frame.slice(at, at + added);
}

it('stands at first, with a ring where it was touched', () => {
  expect(breakDrawnAt(0)).toEqual([
    'piece 601 481 10 10 #ffffff 1',
    'piece 613 481 10 10 #ffffff 1',
    'piece 625 481 10 10 #ffffff 1',
    'piece 625 493 10 10 #ffffff 1',
    'piece 625 505 10 10 #ffffff 1',
    'ring 618 486 10 #a9c4ff 1 width 8',
  ]);
});

it('comes loose from there, each piece white for a moment', () => {
  expect(breakDrawnAt(9)).toEqual([
    'piece 600.144 480.552 10.912 10.912 #ffffff 0.9882',
    'piece 612.61 480.66 10.78 10.78 #ffffff 0.9706',
    'piece 624.944 480.552 10.912 10.912 #ffffff 0.9882',
    'piece 625 493 10 10 #ffffff 1',
    'piece 625 505 10 10 #ffffff 1',
    'ring 618 486 46 #a9c4ff 0.6538 width 8',
  ]);
});

it('falls and scatters, smaller and fainter, the ring gone', () => {
  expect(breakDrawnAt(30)).toEqual([
    'piece 581.454 505.752 6.292 6.292 #ff9db4 0.3706',
    'piece 614.92 507.12 6.16 6.16 #ff9db4 0.3529',
    'piece 648.254 505.752 6.292 6.292 #ff9db4 0.3706',
    'piece 616.388 516.42 6.424 6.424 #ff9db4 0.3882',
    'piece 636.822 527.124 6.556 6.556 #ff9db4 0.4059',
  ]);
});

it('ends with the pieces farthest from where it was touched', () => {
  expect(breakDrawnAt(43)).toEqual([
    'piece 611.318 553.34 3.564 3.564 #ff9db4 0.0059',
    'piece 644.752 563.264 3.696 3.696 #ff9db4 0.0235',
  ]);
  expect(breakDrawnAt(44)).toEqual([]);
});

it('has the colors of the player who lost the line and of what broke it', () => {
  expect(breakDrawnAt(12, { who: 1, why: 'wisp', hit: -1 })).toEqual([
    'piece 599.076 480.804 10.648 10.648 #ffffff 0.9529',
    'piece 612.742 480.984 10.516 10.516 #ffffff 0.9353',
    'piece 627.608 481.2 10.384 10.384 #ffffff 0.9176',
    'piece 623.174 493.452 10.252 10.252 #a9c4ff 0.9',
    'piece 626.94 505.74 10.12 10.12 #a9c4ff 0.8824',
    'ring 630 510 58 #d9b3ff 0.5385 width 8',
  ]);
});
