import { describe, expect, it } from 'vitest';
import { TitleDemoLabelFade, titleDemoLabelTarget, type TitleDemoLabelSituation } from './titleDemoLabel';
import { TITLE_DEMO_LABEL_FADE_TICKS, TITLE_DEMO_LABEL_OPACITY } from './config';
import type { TitleDemoState } from './titleDemo';

const N = TITLE_DEMO_LABEL_FADE_TICKS;
const MAX = TITLE_DEMO_LABEL_OPACITY;
const fade = () => new TitleDemoLabelFade(MAX, N);

describe('TitleDemoLabelFade', () => {
  it('fades over 24 ticks (0.4 s) up to 0.7', () => {
    expect(N).toBe(24);
    expect(MAX).toBe(0.7);
  });

  it('starts hidden at 0', () => {
    const f = fade();
    expect(f.isShown()).toBe(false);
    expect(f.opacity()).toBe(0);
  });

  it('shows from 0 and rises in a straight line to 0.7 over 24 ticks, then stays at 0.7', () => {
    const f = fade();
    f.tick('show');
    expect(f.isShown()).toBe(true);
    expect(f.opacity()).toBe(0);
    for (let k = 1; k <= N; k++) {
      const before = f.opacity();
      f.tick('show');
      expect(f.opacity()).toBeGreaterThan(before);
      expect(f.opacity()).toBeCloseTo((MAX * k) / N, 12);
    }
    expect(f.opacity()).toBe(MAX);
    for (let k = 0; k < 100; k++) {
      f.tick('show');
      expect(f.opacity()).toBe(MAX);
      expect(f.isShown()).toBe(true);
    }
  });

  it('fades out from 0.7 at the same rate and hides at 0', () => {
    const f = fade();
    for (let k = 0; k <= N; k++) f.tick('show');
    expect(f.opacity()).toBe(MAX);
    for (let k = 1; k < N; k++) {
      f.tick('fade-out');
      expect(f.isShown()).toBe(true);
      expect(f.opacity()).toBeCloseTo(MAX - (MAX * k) / N, 12);
    }
    f.tick('fade-out');
    expect(f.isShown()).toBe(false);
    expect(f.opacity()).toBe(0);
    f.tick('fade-out');
    expect(f.isShown()).toBe(false);
  });

  it('fades out from where it stands partway up, at the same rate', () => {
    const f = fade();
    for (let k = 0; k <= 10; k++) f.tick('show');
    const from = f.opacity();
    expect(from).toBeCloseTo((MAX * 10) / N, 12);
    let ticks = 0;
    while (f.isShown()) {
      const before = f.opacity();
      f.tick('fade-out');
      ticks++;
      expect(before - f.opacity()).toBeCloseTo(f.isShown() ? MAX / N : before, 12);
      expect(ticks).toBeLessThanOrEqual(N);
    }
    expect(ticks).toBe(10);
    expect(f.opacity()).toBe(0);
  });

  it('hides at once, and shows again from 0', () => {
    const f = fade();
    for (let k = 0; k <= N; k++) f.tick('show');
    f.tick('hide');
    expect(f.isShown()).toBe(false);
    expect(f.opacity()).toBe(0);
    f.tick('show');
    expect(f.isShown()).toBe(true);
    expect(f.opacity()).toBe(0);
    f.tick('show');
    expect(f.opacity()).toBeCloseTo(MAX / N, 12);
  });

  it('a frame shows a tag due to show from 0, and hides one due to hide, without moving the fade', () => {
    const f = fade();
    f.frame('show');
    expect(f.isShown()).toBe(true);
    expect(f.opacity()).toBe(0);
    f.frame('show');
    expect(f.opacity()).toBe(0);
    for (let k = 1; k <= N; k++) f.tick('show');
    expect(f.opacity()).toBe(MAX);
    f.frame('show');
    f.frame('fade-out');
    expect(f.opacity()).toBe(MAX);
    f.frame('hide');
    expect(f.isShown()).toBe(false);
    expect(f.opacity()).toBe(0);
    f.frame('fade-out');
    expect(f.isShown()).toBe(false);
  });

  it('a fade-out does not show a hidden tag', () => {
    const f = fade();
    f.tick('fade-out');
    expect(f.isShown()).toBe(false);
    expect(f.opacity()).toBe(0);
    f.frame('fade-out');
    expect(f.isShown()).toBe(false);
    expect(f.opacity()).toBe(0);
  });

  it('a frame hides a tag due to fade out that still stands at 0, without waiting for a tick', () => {
    // Shown from 0 on a frame (the Title screen's init() draw), then the
    // demo turns out not to play before the first tick.
    const f = fade();
    f.frame('show');
    expect(f.isShown()).toBe(true);
    expect(f.opacity()).toBe(0);
    f.frame('fade-out');
    expect(f.isShown()).toBe(false);
    expect(f.opacity()).toBe(0);
    // The same when the tick that showed it was the last tick.
    f.tick('show');
    expect(f.isShown()).toBe(true);
    expect(f.opacity()).toBe(0);
    f.frame('fade-out');
    expect(f.isShown()).toBe(false);
    expect(f.opacity()).toBe(0);
    // It comes back from 0.
    f.frame('show');
    expect(f.isShown()).toBe(true);
    expect(f.opacity()).toBe(0);
  });

  it('a frame leaves a tag due to fade out alone while it stands above 0: the fade moves on ticks', () => {
    const f = fade();
    f.frame('show');
    f.tick('show');
    expect(f.opacity()).toBeCloseTo(MAX / N, 12);
    for (let k = 0; k < 10; k++) f.frame('fade-out');
    expect(f.isShown()).toBe(true);
    expect(f.opacity()).toBeCloseTo(MAX / N, 12);
    // The tick takes it to 0 and hides it.
    f.tick('fade-out');
    expect(f.isShown()).toBe(false);
    expect(f.opacity()).toBe(0);
  });

  it('shown again while fading out, rises from where it stands rather than from 0', () => {
    const f = fade();
    for (let k = 0; k <= N; k++) f.tick('show');
    for (let k = 0; k < 10; k++) f.tick('fade-out');
    const at = f.opacity();
    expect(at).toBeCloseTo(MAX - (MAX * 10) / N, 12);
    f.frame('show');
    expect(f.opacity()).toBeCloseTo(at, 12);
    f.tick('show');
    expect(f.opacity()).toBeCloseTo(at + MAX / N, 12);
    for (let k = 0; k < 9; k++) f.tick('show');
    expect(f.opacity()).toBe(MAX);
  });

  it('hidden partway up (on a tick or a frame), comes back from 0', () => {
    for (const hide of [(f: TitleDemoLabelFade) => f.tick('hide'), (f: TitleDemoLabelFade) => f.frame('hide')]) {
      const f = fade();
      for (let k = 0; k <= 10; k++) f.tick('show');
      expect(f.opacity()).toBeGreaterThan(0);
      hide(f);
      expect(f.isShown()).toBe(false);
      expect(f.opacity()).toBe(0);
      f.frame('show');
      expect(f.isShown()).toBe(true);
      expect(f.opacity()).toBe(0);
    }
  });

  it('several ticks in one frame each move the fade one step, whatever the frame before did', () => {
    const f = fade();
    f.frame('show');
    f.tick('show');
    f.tick('show');
    f.tick('show');
    expect(f.opacity()).toBeCloseTo((MAX * 3) / N, 12);
    f.frame('show');
    expect(f.opacity()).toBeCloseTo((MAX * 3) / N, 12);
    f.tick('fade-out');
    f.tick('fade-out');
    expect(f.isShown()).toBe(true);
    expect(f.opacity()).toBeCloseTo(MAX / N, 12);
    f.tick('fade-out');
    expect(f.isShown()).toBe(false);
    f.frame('fade-out');
    expect(f.isShown()).toBe(false);
  });

  it('never leaves 0..0.7 whatever the ticks', () => {
    const f = fade();
    const targets = ['show', 'fade-out', 'hide'] as const;
    let seed = 7;
    for (let i = 0; i < 2000; i++) {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      if (seed % 5 === 0) f.frame(targets[(seed >> 4) % 3]);
      else f.tick(targets[seed % 3]);
      expect(f.opacity()).toBeGreaterThanOrEqual(0);
      expect(f.opacity()).toBeLessThanOrEqual(MAX);
      if (!f.isShown()) expect(f.opacity()).toBe(0);
    }
  });

  it('with no fade ticks, shows at 0.7 at once and hides at once', () => {
    const f = new TitleDemoLabelFade(MAX, 0);
    f.tick('show');
    expect(f.opacity()).toBe(MAX);
    f.tick('fade-out');
    expect(f.isShown()).toBe(false);
    expect(f.opacity()).toBe(0);
    // On a frame too.
    f.frame('show');
    expect(f.opacity()).toBe(MAX);
    f.frame('fade-out');
    expect(f.isShown()).toBe(false);
    expect(f.opacity()).toBe(0);
  });
});

describe('titleDemoLabelTarget', () => {
  const at = (over: Partial<TitleDemoLabelSituation>): TitleDemoLabelSituation => ({
    onTitle: true,
    allowed: true,
    state: 'waiting',
    candidatesSettled: false,
    candidateCount: 0,
    demoShown: false,
    ...over,
  });

  it('shows on the Title screen while the board has not answered, though no candidate is known yet', () => {
    expect(titleDemoLabelTarget(at({}))).toBe('show');
  });

  it('shows in every state but off once the board has candidates', () => {
    for (const state of ['waiting', 'preparing', 'playing', 'ended'] as TitleDemoState[]) {
      expect(titleDemoLabelTarget(at({ state, candidatesSettled: true, candidateCount: 2 }))).toBe('show');
    }
  });

  it('fades out once the board has answered with no candidate (it failed, or no row has a replay)', () => {
    expect(titleDemoLabelTarget(at({ candidatesSettled: true, candidateCount: 0 }))).toBe('fade-out');
  });

  it('fades out once the demo is off', () => {
    expect(titleDemoLabelTarget(at({ state: 'off', candidatesSettled: true, candidateCount: 1 }))).toBe('fade-out');
  });

  it('always shows while the demo board is up', () => {
    expect(titleDemoLabelTarget(at({ state: 'playing', demoShown: true, candidatesSettled: true, candidateCount: 0 }))).toBe('show');
  });

  it('shows while the demo board is still up though the demo is no longer allowed, and hides once the board is down', () => {
    // Reduced motion turned on mid-demo: the board stays until the demo's next tick.
    expect(titleDemoLabelTarget(at({ allowed: false, state: 'playing', demoShown: true, candidatesSettled: true, candidateCount: 1 }))).toBe('show');
    // That tick took the board down: the tag hides on the same frame.
    expect(titleDemoLabelTarget(at({ allowed: false, state: 'playing', demoShown: false, candidatesSettled: true, candidateCount: 1 }))).toBe('hide');
    expect(titleDemoLabelTarget(at({ allowed: false, state: 'off', demoShown: false, candidatesSettled: true, candidateCount: 1 }))).toBe('hide');
  });

  it('hides at once off the Title screen or without permission', () => {
    expect(titleDemoLabelTarget(at({ onTitle: false, demoShown: true, candidatesSettled: true, candidateCount: 1 }))).toBe('hide');
    expect(titleDemoLabelTarget(at({ allowed: false }))).toBe('hide');
    expect(titleDemoLabelTarget(at({ allowed: false, state: 'off' }))).toBe('hide');
  });
});
