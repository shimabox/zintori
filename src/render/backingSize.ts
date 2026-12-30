// How many pixels the board's canvas holds for the size it is shown at, and
// when that changes. The canvas always draws in logical (CANVAS_WIDTH x
// CANVAS_HEIGHT) coordinates; only the pixels behind them differ:
// - shown no wider than CANVAS_WIDTH CSS px (a phone): the logical size times
//   the devicePixelRatio, which is enough there;
// - shown wider: one canvas pixel for each pixel of the screen, so text and
//   lines are sharp;
// - wider than the limit: the limit, which the browser then stretches.
// DOM-free, so the rules are unit tested (backingSize.test.ts).
import { BOARD_BACKING_SETTLE_FRAMES, BOARD_MAX_BACKING_WIDTH, CANVAS_HEIGHT, CANVAS_WIDTH } from '../config';

/** The canvas's content box, without its border (clientWidth / clientHeight), in CSS px. */
export interface CanvasBox {
  width: number;
  height: number;
}

export interface BackingSize {
  /** canvas.width and canvas.height. */
  width: number;
  height: number;
  /**
   * Canvas pixels to a logical px, across and down. The box is not exactly
   * 4:3, so the two differ a little where a canvas pixel is a screen pixel.
   */
  scaleX: number;
  scaleY: number;
  /** More pixels than the logical size times the devicePixelRatio. */
  enlarged: boolean;
}

/** The size for a board shown no wider than CANVAS_WIDTH CSS px. */
export function standardBackingSize(dpr: number): BackingSize {
  return {
    // Cut to whole pixels as a canvas does with a fractional size.
    width: Math.trunc(CANVAS_WIDTH * dpr),
    height: Math.trunc(CANVAS_HEIGHT * dpr),
    scaleX: dpr,
    scaleY: dpr,
    enlarged: false,
  };
}

export function backingSizeFor(box: CanvasBox, dpr: number, maxWidth = BOARD_MAX_BACKING_WIDTH): BackingSize {
  if (!(box.width > CANVAS_WIDTH) || !(box.height > 0)) return standardBackingSize(dpr);
  let width = Math.round(box.width * dpr);
  let height = Math.round(box.height * dpr);
  if (width > maxWidth) {
    width = maxWidth;
    height = Math.round((box.height * maxWidth) / box.width);
  }
  return { width, height, scaleX: width / CANVAS_WIDTH, scaleY: height / CANVAS_HEIGHT, enlarged: true };
}

export function isSameBackingSize(a: BackingSize, b: BackingSize): boolean {
  return (
    a.width === b.width &&
    a.height === b.height &&
    a.scaleX === b.scaleX &&
    a.scaleY === b.scaleY &&
    a.enlarged === b.enlarged
  );
}

export interface BackingFrameInput {
  box: CanvasBox;
  dpr: number;
  /** Change on this frame if at all, without waiting: another board comes on screen. */
  now: boolean;
  /** Do not change on this frame: what is on the canvas is still needed. `now` goes first. */
  hold: boolean;
}

export interface BackingFrame {
  size: BackingSize;
  /**
   * What a shadowBlur given in canvas pixels is multiplied by, so a glow is
   * as wide on the screen whatever the canvas holds (glowScale.ts).
   */
  glowScale: number;
  /** The canvas is at the limit and stretched on the screen. */
  stretched: boolean;
}

/**
 * The size from frame to frame. Setting a canvas's size clears it and makes
 * whatever was drawn for the old size anew, so while a window is being resized
 * the size stays, and changes once the same one has been wanted for
 * BOARD_BACKING_SETTLE_FRAMES frames. The glow and the stretching are worked
 * out on every frame from the size as it is: they can change while it does not.
 */
export class BackingSizeTracker {
  private size: BackingSize | null = null;
  private wanted: BackingSize | null = null;
  private wantedFrames = 0;

  constructor(private readonly maxWidth = BOARD_MAX_BACKING_WIDTH) {}

  /** A frame is about to be drawn. */
  frame({ box, dpr, now, hold }: BackingFrameInput): BackingFrame {
    const wanted = backingSizeFor(box, dpr, this.maxWidth);
    if (this.wanted === null || !isSameBackingSize(wanted, this.wanted)) {
      this.wanted = wanted;
      this.wantedFrames = 0;
    }
    this.wantedFrames++;
    if (this.size === null || now || (!hold && this.wantedFrames >= BOARD_BACKING_SETTLE_FRAMES)) this.size = wanted;
    const { size } = this;
    return {
      size,
      glowScale: size.scaleX / dpr,
      stretched: size.enlarged && size.width === this.maxWidth && Math.round(box.width * dpr) > this.maxWidth,
    };
  }
}
