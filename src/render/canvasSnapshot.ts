// A copy of a canvas's pixels, laid back over it later at an opacity — the
// frame before the Title demo board, for its fade-in (src/titleDemoFade.ts,
// src/main.ts's renderFrame()). The copy is pixel for pixel: it is drawn with
// no transform, so it covers the canvas exactly whatever scale the canvas
// draws at (backingSize.ts). A copy of a canvas whose size has changed since no
// longer fits (fits()): the size is kept while a copy is in use.

/** What the copy needs of a canvas (an HTMLCanvasElement has it). */
export interface SnapshotCanvas {
  width: number;
  height: number;
  getContext(contextId: '2d'): CanvasRenderingContext2D | null;
}

export class CanvasSnapshot<C extends SnapshotCanvas & CanvasImageSource = HTMLCanvasElement> {
  private copy: C | null = null;

  /** `create` makes the canvas the copy is kept on (document.createElement('canvas')). */
  constructor(private readonly create: () => C) {}

  /** Copies `source`'s pixels as they are now. False (and no copy) when the copy cannot be drawn. */
  capture(source: SnapshotCanvas & CanvasImageSource): boolean {
    const copy = this.copy ?? this.create();
    copy.width = source.width;
    copy.height = source.height;
    const ctx = copy.getContext('2d');
    if (!ctx || source.width <= 0 || source.height <= 0) {
      this.copy = copy;
      this.clear();
      return false;
    }
    ctx.clearRect(0, 0, copy.width, copy.height);
    ctx.drawImage(source, 0, 0);
    this.copy = copy;
    return true;
  }

  /** A copy is held, the same size in pixels as `target`. */
  fits(target: { width: number; height: number }): boolean {
    return this.copy !== null && this.copy.width > 0 && this.copy.width === target.width && this.copy.height === target.height;
  }

  /** How many pixels the copy holds (0 with none), for tests. */
  pixelCount(): number {
    return this.copy ? this.copy.width * this.copy.height : 0;
  }

  /**
   * Lays the copy over `ctx`'s canvas at `alpha`, pixel for pixel. Leaves
   * `ctx`'s state (transform, opacity, compositing) as it found it.
   */
  drawOver(ctx: CanvasRenderingContext2D, alpha: number): void {
    if (!this.copy || !(alpha > 0)) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = Math.min(alpha, 1);
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(this.copy, 0, 0);
    ctx.restore();
  }

  /** Lets the copy go (its pixels are freed). */
  clear(): void {
    if (!this.copy) return;
    this.copy.width = 0;
    this.copy.height = 0;
    this.copy = null;
  }
}
