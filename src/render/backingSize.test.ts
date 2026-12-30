import { describe, expect, it } from 'vitest';
import { BOARD_BACKING_SETTLE_FRAMES as SETTLE } from '../config';
import { BackingSizeTracker, backingSizeFor, type BackingFrame, type CanvasBox } from './backingSize';

const box = (width: number, height = Math.round((width * 3) / 4)): CanvasBox => ({ width, height });

describe('backingSizeFor()', () => {
  it('is the logical size times the devicePixelRatio on a board shown no wider than 640 CSS px', () => {
    for (const shown of [box(0, 0), box(383, 286), box(640, 480)]) {
      for (const dpr of [1, 2, 3]) {
        expect(backingSizeFor(shown, dpr)).toEqual({
          width: 640 * dpr,
          height: 480 * dpr,
          scaleX: dpr,
          scaleY: dpr,
          enlarged: false,
        });
      }
    }
  });

  it('cuts a fractional size to whole pixels there, and draws at the exact devicePixelRatio', () => {
    const size = backingSizeFor(box(400), 2.6015625);
    // 480 * 2.6015625 = 1248.75
    expect(size).toEqual({ width: 1665, height: 1248, scaleX: 2.6015625, scaleY: 2.6015625, enlarged: false });
  });

  it('is one pixel for each of the screen on a wider board, with a scale for each axis', () => {
    expect(backingSizeFor(box(641, 481), 1)).toMatchObject({ width: 641, height: 481, enlarged: true });
    const size = backingSizeFor(box(880, 659), 2);
    expect(size).toEqual({ width: 1760, height: 1318, scaleX: 1760 / 640, scaleY: 1318 / 480, enlarged: true });
    expect(backingSizeFor(box(701, 525), 1.5)).toMatchObject({ width: 1052, height: 788 });
  });

  it('stops at the limit, in the same shape', () => {
    expect(backingSizeFor(box(1000, 750), 2, 2000)).toMatchObject({ width: 2000, height: 1500 });
    const size = backingSizeFor(box(1001, 750), 2, 2000);
    expect(size).toEqual({ width: 2000, height: 1499, scaleX: 2000 / 640, scaleY: 1499 / 480, enlarged: true });
  });
});

describe('BackingSizeTracker', () => {
  const MAX = 2000;
  const run = (tracker: BackingSizeTracker, shown: CanvasBox, dpr = 1, frames = 1, how: { now?: boolean; hold?: boolean } = {}): BackingFrame => {
    let last!: BackingFrame;
    for (let i = 0; i < frames; i++) last = tracker.frame({ box: shown, dpr, now: false, hold: false, ...how });
    return last;
  };

  it('takes its size on the first frame, held or not', () => {
    expect(run(new BackingSizeTracker(MAX), box(800), 1, 1, { hold: true }).size.width).toBe(800);
  });

  it('changes once the same size has been wanted for a while, counting anew with each other size', () => {
    const tracker = new BackingSizeTracker(MAX);
    run(tracker, box(800));
    // A window being resized: another size on every frame.
    for (let width = 801; width < 840; width++) expect(run(tracker, box(width)).size.width).toBe(800);
    expect(run(tracker, box(900), 1, SETTLE - 1).size.width).toBe(800);
    expect(run(tracker, box(900)).size.width).toBe(900);
  });

  it('does not change for a size wanted only for a moment', () => {
    const tracker = new BackingSizeTracker(MAX);
    run(tracker, box(800));
    run(tracker, box(900), 1, SETTLE - 1);
    expect(run(tracker, box(800), 1, 3 * SETTLE).size.width).toBe(800);
    expect(run(tracker, box(900), 1, SETTLE - 1).size.width).toBe(800);
  });

  it('changes at once when told to, also while held', () => {
    const tracker = new BackingSizeTracker(MAX);
    run(tracker, box(800));
    expect(run(tracker, box(900), 1, 1, { now: true }).size.width).toBe(900);
    expect(run(tracker, box(1000), 1, 1, { now: true, hold: true }).size.width).toBe(1000);
  });

  it('waits while held, and changes on the first frame after if the size has settled', () => {
    const tracker = new BackingSizeTracker(MAX);
    run(tracker, box(800));
    expect(run(tracker, box(900), 1, 3 * SETTLE, { hold: true }).size.width).toBe(800);
    expect(run(tracker, box(900)).size.width).toBe(900);
  });

  it('notices another devicePixelRatio with the board shown at the same size', () => {
    const tracker = new BackingSizeTracker(MAX);
    run(tracker, box(800));
    expect(run(tracker, box(800), 2, SETTLE).size.width).toBe(1600);
  });

  it('keeps a glow as it is on the screen: 1 on a small board, the scale to the devicePixelRatio on a large one', () => {
    for (const dpr of [1, 2, 2.6015625, 3]) {
      expect(run(new BackingSizeTracker(MAX), box(390), dpr).glowScale).toBe(1);
    }
    expect(run(new BackingSizeTracker(MAX), box(960), 1).glowScale).toBe(1.5);
    expect(run(new BackingSizeTracker(MAX), box(960), 2).glowScale).toBe(1.5);
  });

  it('works the glow out from the canvas as it still is while a change waits', () => {
    const tracker = new BackingSizeTracker(MAX);
    run(tracker, box(640), 1);
    const waiting = run(tracker, box(960), 2);
    expect(waiting.size.width).toBe(640);
    expect(waiting.glowScale).toBe(0.5);
    expect(run(tracker, box(960), 2, SETTLE).glowScale).toBe(1.5);
  });

  it('has a new glow at once when only the devicePixelRatio changes at the limit', () => {
    const tracker = new BackingSizeTracker(MAX);
    const before = run(tracker, box(1600), 2);
    const after = run(tracker, box(1600), 3);
    expect(after.size).toEqual(before.size);
    expect(before.glowScale).toBe(MAX / 640 / 2);
    expect(after.glowScale).toBe(MAX / 640 / 3);
  });

  it('is stretched only at the limit, and not before the canvas is there', () => {
    const tracker = new BackingSizeTracker(MAX);
    expect(run(tracker, box(800), 1).stretched).toBe(false);
    expect(run(tracker, box(2100), 1).stretched).toBe(false);
    expect(run(tracker, box(2100), 1, SETTLE).stretched).toBe(true);
    // Shown at exactly the limit.
    expect(run(tracker, box(2000), 1).stretched).toBe(false);
    expect(run(tracker, box(390), 1, SETTLE).stretched).toBe(false);
  });
});
