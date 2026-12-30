// The Title demo's fade-in (src/main.ts's renderFrame()): when a frame shows
// the demo board and the frame before it did not, the frame before it is laid
// over the demo board, and its opacity falls tick by tick to 0. DOM-free, like
// src/titleDemo.ts, so the rule is unit tested (src/titleDemoFade.test.ts);
// the copy of the frame and its drawing are src/render/canvasSnapshot.ts's.
//
// Counted in game ticks, not frames or wall-clock time. Only the drawing
// fades: the demo plays on from its first tick as it would without it.

/**
 * The opacity of the frame laid over the demo board `ticks` ticks into a
 * fade of `fadeTicks`: 1 at its start, falling in a straight line to 0 at
 * `fadeTicks`, and 0 after. Never below 0 or above 1.
 */
export function titleDemoFadeAlpha(ticks: number, fadeTicks: number): number {
  if (!Number.isFinite(ticks) || !(fadeTicks > 0) || ticks >= fadeTicks) return 0;
  return Math.min(1, Math.max(0, 1 - ticks / fadeTicks));
}

/** Where the Title demo's fade-in stands. Main.ts calls tick() once per game tick and frame() once per frame. */
export class TitleDemoFadeIn {
  // Ticks since the fade started, or null with no fade.
  private ticks: number | null = null;
  // Whether the last frame drawn showed the demo board (null before any).
  private lastShown: boolean | null = null;

  constructor(private readonly fadeTicks: number) {}

  /** One game tick: the fade moves on, and ends once it has run its ticks. */
  tick(): void {
    if (this.ticks === null) return;
    this.ticks++;
    if (this.ticks >= this.fadeTicks) this.ticks = null;
  }

  /**
   * A frame is about to be drawn, showing the demo board or not. True when
   * the fade starts on it (the frame before it did not show the demo board):
   * the canvas, still holding that frame, is to be copied now. A frame
   * without the demo board drops any fade at once.
   */
  frame(shown: boolean): boolean {
    const starts = shown && this.lastShown === false && this.fadeTicks > 0;
    this.lastShown = shown;
    if (!shown) this.ticks = null;
    else if (starts) this.ticks = 0;
    return starts;
  }

  /**
   * Whether the next frame, showing the demo board or not, needs the canvas
   * left as it is: the fade starts on it, with the frame before it still to be
   * copied, or is on, with a copy that only fits a canvas of the same size.
   */
  needsCanvas(shown: boolean): boolean {
    return shown && this.fadeTicks > 0 && (this.ticks !== null || this.lastShown === false);
  }

  /** Drops the fade (the copy could not be made or no longer fits the canvas). */
  cancel(): void {
    this.ticks = null;
  }

  /** The opacity of the frame laid over the demo board on this frame (0 with no fade). */
  alpha(): number {
    return this.ticks === null ? 0 : titleDemoFadeAlpha(this.ticks, this.fadeTicks);
  }
}
