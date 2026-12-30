import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../core/rng';
import { KeyboardInput } from './keyboard';
import { DpadPointerState, resolveDpadDirection, type DpadDirection, type DpadTransition } from './touch';

describe('resolveDpadDirection', () => {
  it.each([
    [0, 0],
    [15, 0],
    [0, -16],
  ])('returns null inside the dead zone at (%i, %i)', (dx, dy) => {
    expect(resolveDpadDirection(dx, dy, 16)).toBeNull();
  });

  it('resolves a point one pixel beyond the dead-zone radius', () => {
    expect(resolveDpadDirection(0, -17, 16)).toBe('up');
  });

  it.each([
    [0, -40, 'up'],
    [0, 40, 'down'],
    [-40, 0, 'left'],
    [40, 0, 'right'],
    [30, 30, 'down'],
    [30, -30, 'up'],
    [31, 30, 'right'],
    [-31, 30, 'left'],
  ] as const)('resolves (%i, %i) as %s', (dx, dy, direction) => {
    expect(resolveDpadDirection(dx, dy, 16)).toBe(direction);
  });
});

describe('DpadPointerState', () => {
  it('turns to the finger pressed last, and back when it is lifted', () => {
    const state = new DpadPointerState();
    expect(state.down(1, 'right')).toEqual({ keyup: [], keydown: 'right' });
    expect(state.down(2, 'down')).toEqual({ keyup: [], keydown: 'down' });
    expect(state.up(2)).toEqual({ keyup: ['down'], keydown: null });
    expect(state.up(1)).toEqual({ keyup: ['right'], keydown: null });
  });

  it('returns keyup then keydown directions when sliding', () => {
    const state = new DpadPointerState();
    state.down(1, 'up');
    expect(state.move(1, 'right')).toEqual({ keyup: ['up'], keydown: 'right' });
    expect(state.move(1, 'right')).toBeNull();
  });

  it('keeps the direction of a finger that slides through the dead zone', () => {
    const state = new DpadPointerState();
    state.down(1, 'left');
    expect(state.move(1, null)).toBeNull();
    expect(state.move(1, 'left')).toBeNull();
    expect(state.move(1, null)).toBeNull();
    expect(state.move(1, 'down')).toEqual({ keyup: ['left'], keydown: 'down' });
    state.move(1, null);
    expect(state.up(1)).toEqual({ keyup: ['down'], keydown: null });
  });

  it('presses nothing for a finger put down in the dead zone until it slides out', () => {
    const state = new DpadPointerState();
    expect(state.down(1, null)).toBeNull();
    expect(state.up(1)).toBeNull();
    state.down(2, null);
    expect(state.move(2, 'right')).toEqual({ keyup: [], keydown: 'right' });
  });

  it('holds one key for two fingers on the same direction, until both are lifted', () => {
    for (const [first, last] of [[1, 2], [2, 1]]) {
      const state = new DpadPointerState();
      state.down(1, 'up');
      expect(state.down(2, 'up')).toBeNull();
      expect(state.up(first)).toBeNull();
      expect(state.up(last)).toEqual({ keyup: ['up'], keydown: null });
    }
  });

  it('presses afresh a direction held under a later one', () => {
    const state = new DpadPointerState();
    state.down(1, 'right');
    state.down(2, 'down');
    expect(state.down(3, 'right')).toEqual({ keyup: ['right'], keydown: 'right' });
    expect(state.up(3)).toBeNull();
    expect(state.up(2)).toEqual({ keyup: ['down'], keydown: null });
    expect(state.up(1)).toEqual({ keyup: ['right'], keydown: null });
  });

  it('ignores a pointer that never went down, or is already lifted', () => {
    const state = new DpadPointerState();
    expect(state.move(1, 'up')).toBeNull();
    expect(state.up(1)).toBeNull();
    state.down(1, 'up');
    state.up(1);
    expect(state.move(1, 'left')).toBeNull();
    expect(state.up(1)).toBeNull();
  });

  it('discard() lets go of every key and forgets every finger, one in the dead zone too', () => {
    const state = new DpadPointerState();
    expect(state.discard()).toBeNull();
    state.down(1, 'right');
    state.down(2, 'down');
    state.down(3, null);
    expect(state.discard()).toEqual({ keyup: ['right', 'down'], keydown: null });
    for (const id of [1, 2, 3]) {
      expect(state.move(id, 'left')).toBeNull();
      expect(state.up(id)).toBeNull();
    }
    expect(state.down(1, 'right')).toEqual({ keyup: [], keydown: 'right' });
  });
});

describe('DpadPointerState into KeyboardInput', () => {
  const CODES = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
  const WAYS: Record<string, DpadDirection | null> = { '0,-1': 'up', '0,1': 'down', '-1,0': 'left', '1,0': 'right', '0,0': null };

  function pad() {
    const target = new EventTarget();
    const input = new KeyboardInput(target);
    const state = new DpadPointerState();
    const down = new Set<DpadDirection>();
    const send = (type: 'keydown' | 'keyup', direction: DpadDirection): void => {
      // Never a second key-down of a key that is down, nor a key-up of one that is not.
      expect(down.has(direction)).toBe(type === 'keyup');
      if (type === 'keydown') down.add(direction);
      else down.delete(direction);
      target.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code: CODES[direction] }));
    };
    const apply = (transition: DpadTransition | null): void => {
      for (const direction of transition?.keyup ?? []) send('keyup', direction);
      if (transition?.keydown) send('keydown', transition.keydown);
    };
    return {
      down,
      // As main.ts's discardInput().
      discard: () => {
        apply(state.discard());
        input.discardPressed();
      },
      press: (id: number, direction: DpadDirection | null) => apply(state.down(id, direction)),
      slide: (id: number, direction: DpadDirection | null) => apply(state.move(id, direction)),
      lift: (id: number) => apply(state.up(id)),
      read: () => {
        const { dx, dy, confirm } = input.getInput();
        return { way: WAYS[`${dx},${dy}`], confirm };
      },
    };
  }

  it('right, then down as well: down at once, and right again once down is lifted, without a confirm', () => {
    const { press, lift, read } = pad();
    press(1, 'right');
    expect(read()).toEqual({ way: 'right', confirm: true });
    press(2, 'down');
    expect(read()).toEqual({ way: 'down', confirm: true });
    lift(2);
    expect(read()).toEqual({ way: 'right', confirm: false });
    lift(1);
    expect(read()).toEqual({ way: null, confirm: false });
  });

  it('right, then down as well: down goes on when right is lifted first', () => {
    const { press, lift, read } = pad();
    press(1, 'right');
    press(2, 'down');
    read();
    lift(1);
    expect(read()).toEqual({ way: 'down', confirm: false });
    lift(2);
    expect(read()).toEqual({ way: null, confirm: false });
  });

  it('a third finger wins too, on a direction already held or not', () => {
    const { press, lift, read } = pad();
    press(1, 'right');
    press(2, 'down');
    press(3, 'left');
    expect(read().way).toBe('left');
    lift(3);
    expect(read()).toEqual({ way: 'down', confirm: false });
    press(3, 'right');
    expect(read().way).toBe('right');
    lift(3);
    expect(read()).toEqual({ way: 'right', confirm: false });
    lift(1);
    expect(read()).toEqual({ way: 'down', confirm: false });
  });

  it('a finger sliding onto the direction of another leaves it held, and presses nothing', () => {
    const { press, slide, lift, read } = pad();
    press(1, 'right');
    press(2, 'down');
    read();
    slide(2, 'right');
    expect(read()).toEqual({ way: 'right', confirm: false });
    lift(1);
    expect(read()).toEqual({ way: 'right', confirm: false });
    lift(2);
    expect(read()).toEqual({ way: null, confirm: false });
  });

  it.each(['right', 'down', 'left'] as const)('fingers held since before the input was discarded do nothing, nor when a later %s is lifted', (later) => {
    const { press, slide, lift, discard, read } = pad();
    press(1, 'right');
    press(2, 'down');
    discard();
    expect(read()).toEqual({ way: null, confirm: false });
    press(3, later);
    expect(read()).toEqual({ way: later, confirm: true });
    lift(3);
    expect(read()).toEqual({ way: null, confirm: false });
    slide(1, 'up');
    expect(read()).toEqual({ way: null, confirm: false });
    lift(1);
    press(1, 'right');
    expect(read()).toEqual({ way: 'right', confirm: true });
    lift(2);
    expect(read()).toEqual({ way: 'right', confirm: false });
  });

  it('any order of three fingers: lifting never confirms, and with all lifted nothing is held', () => {
    const { down, press, slide, lift, read } = pad();
    const random = mulberry32(1);
    const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)];
    const held = new Map<number, DpadDirection | null>();
    for (let i = 0; i < 5_000; i++) {
      const id = pick([1, 2, 3]);
      const direction = pick(['up', 'down', 'left', 'right', null] as const);
      if (!held.has(id)) {
        press(id, direction);
        held.set(id, direction);
        if (direction) expect(read().way).toBe(direction);
      } else if (random() < 0.5) {
        slide(id, direction);
        if (direction) held.set(id, direction);
      } else {
        read();
        lift(id);
        held.delete(id);
        expect(read().confirm).toBe(false);
      }
      const holding = new Set([...held.values()].filter((d) => d !== null));
      expect([...down].sort()).toEqual([...holding].sort());
      expect(read().way === null).toBe(down.size === 0);
    }
  });
});
