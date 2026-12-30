import { describe, expect, it } from 'vitest';
import { titleDemoFadeAlpha, TitleDemoFadeIn } from './titleDemoFade';
import { TITLE_DEMO_FADE_IN_TICKS } from './config';

const N = TITLE_DEMO_FADE_IN_TICKS;

describe('titleDemoFadeAlpha', () => {
  it('is 24 ticks (0.4 s)', () => {
    expect(N).toBe(24);
  });

  it('falls in a straight line from 1 at tick 0 to 0 at TITLE_DEMO_FADE_IN_TICKS', () => {
    for (let k = 0; k <= N; k++) expect(titleDemoFadeAlpha(k, N)).toBeCloseTo(1 - k / N, 12);
    expect(titleDemoFadeAlpha(0, N)).toBe(1);
    expect(titleDemoFadeAlpha(N, N)).toBe(0);
    for (let k = 1; k <= N; k++) expect(titleDemoFadeAlpha(k, N)).toBeLessThan(titleDemoFadeAlpha(k - 1, N));
  });

  it('stays 0 after the fade, and never leaves 0..1', () => {
    for (const k of [N, N + 1, N * 10, Infinity, NaN, -Infinity]) expect(titleDemoFadeAlpha(k, N)).toBe(0);
    expect(titleDemoFadeAlpha(-1, N)).toBe(1);
    expect(titleDemoFadeAlpha(-100, N)).toBe(1);
    for (const total of [0, -5, NaN]) expect(titleDemoFadeAlpha(0, total)).toBe(0);
    for (let k = -3; k < N + 3; k += 0.5) {
      const a = titleDemoFadeAlpha(k, N);
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(1);
    }
  });
});

describe('TitleDemoFadeIn', () => {
  it('starts on the first frame showing the demo board after one that did not, and runs its ticks', () => {
    const fade = new TitleDemoFadeIn(N);
    expect(fade.frame(false)).toBe(false);
    expect(fade.alpha()).toBe(0);
    expect(fade.frame(true)).toBe(true);
    expect(fade.alpha()).toBe(1);
    for (let k = 1; k < N; k++) {
      fade.tick();
      expect(fade.frame(true)).toBe(false);
      expect(fade.alpha()).toBeCloseTo(1 - k / N, 12);
    }
    fade.tick();
    expect(fade.frame(true)).toBe(false);
    expect(fade.alpha()).toBe(0);
    fade.tick();
    expect(fade.alpha()).toBe(0);
  });

  it('counts ticks, not frames', () => {
    const fade = new TitleDemoFadeIn(N);
    fade.frame(false);
    fade.frame(true);
    for (let i = 0; i < 10; i++) fade.frame(true);
    expect(fade.alpha()).toBe(1);
    fade.tick();
    fade.tick();
    fade.tick();
    expect(fade.alpha()).toBeCloseTo(1 - 3 / N, 12);
  });

  it('does not start on the first frame of all, nor while the demo board stays on screen', () => {
    const fade = new TitleDemoFadeIn(N);
    expect(fade.frame(true)).toBe(false);
    expect(fade.alpha()).toBe(0);
    for (let i = 0; i < 100; i++) {
      fade.tick();
      expect(fade.frame(true)).toBe(false);
      expect(fade.alpha()).toBe(0);
    }
  });

  it('drops the fade on the first frame without the demo board, and starts again when it comes back', () => {
    const fade = new TitleDemoFadeIn(N);
    fade.frame(false);
    fade.frame(true);
    for (let i = 0; i < 5; i++) fade.tick();
    expect(fade.alpha()).toBeGreaterThan(0);
    expect(fade.frame(false)).toBe(false);
    expect(fade.alpha()).toBe(0);
    fade.tick();
    expect(fade.alpha()).toBe(0);
    expect(fade.frame(true)).toBe(true);
    expect(fade.alpha()).toBe(1);
  });

  it('needs the canvas as it is on the frame it starts on and until it ends', () => {
    const fade = new TitleDemoFadeIn(3);
    // Before any frame there is none to copy.
    expect(fade.needsCanvas(true)).toBe(false);
    fade.frame(false);
    expect(fade.needsCanvas(false)).toBe(false);
    expect(fade.needsCanvas(true)).toBe(true);
    fade.frame(true);
    for (let i = 0; i < 3; i++) {
      expect(fade.needsCanvas(true)).toBe(true);
      // The board went away: the fade is dropped on this frame.
      expect(fade.needsCanvas(false)).toBe(false);
      fade.tick();
    }
    expect(fade.needsCanvas(true)).toBe(false);
    // With no fade at all, there is nothing to wait for.
    const none = new TitleDemoFadeIn(0);
    none.frame(false);
    expect(none.needsCanvas(true)).toBe(false);
  });

  it('cancel() drops it', () => {
    const fade = new TitleDemoFadeIn(N);
    fade.frame(false);
    fade.frame(true);
    fade.cancel();
    expect(fade.alpha()).toBe(0);
    fade.tick();
    fade.frame(true);
    expect(fade.alpha()).toBe(0);
  });
});
