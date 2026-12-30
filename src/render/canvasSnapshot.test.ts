import { describe, expect, it } from 'vitest';
import { CanvasSnapshot, type SnapshotCanvas } from './canvasSnapshot';

type Call = { op: string; args: unknown[]; alpha: number; composite: string; transform: number[] };

/**
 * A 2D context that records its calls with the state they were made in,
 * and keeps save()/restore() and setTransform()/scale() as a real one does.
 */
class FakeContext {
  globalAlpha = 1;
  globalCompositeOperation = 'source-over';
  transform = [1, 0, 0, 1, 0, 0];
  readonly calls: Call[] = [];
  private readonly stack: Array<{ alpha: number; composite: string; transform: number[] }> = [];

  private record(op: string, args: unknown[]): void {
    this.calls.push({ op, args, alpha: this.globalAlpha, composite: this.globalCompositeOperation, transform: [...this.transform] });
  }
  save(): void {
    this.stack.push({ alpha: this.globalAlpha, composite: this.globalCompositeOperation, transform: [...this.transform] });
  }
  restore(): void {
    const s = this.stack.pop();
    if (!s) return;
    this.globalAlpha = s.alpha;
    this.globalCompositeOperation = s.composite;
    this.transform = s.transform;
  }
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void {
    this.transform = [a, b, c, d, e, f];
  }
  scale(x: number, y: number): void {
    this.transform = [this.transform[0] * x, this.transform[1], this.transform[2], this.transform[3] * y, this.transform[4], this.transform[5]];
  }
  clearRect(...args: unknown[]): void {
    this.record('clearRect', args);
  }
  drawImage(...args: unknown[]): void {
    this.record('drawImage', args);
  }
  fillRect(...args: unknown[]): void {
    this.record('fillRect', args);
  }
  get depth(): number {
    return this.stack.length;
  }
}

class FakeCanvas implements SnapshotCanvas {
  readonly ctx = new FakeContext();
  constructor(
    public width: number,
    public height: number,
    private readonly hasContext = true
  ) {}
  getContext(): CanvasRenderingContext2D | null {
    return this.hasContext ? (this.ctx as unknown as CanvasRenderingContext2D) : null;
  }
}

const asImage = (c: FakeCanvas) => c as unknown as FakeCanvas & CanvasImageSource;

function setup() {
  const made: FakeCanvas[] = [];
  const snapshot = new CanvasSnapshot(() => {
    const c = new FakeCanvas(0, 0);
    made.push(c);
    return asImage(c);
  });
  const board = new FakeCanvas(1280, 960);
  board.ctx.scale(2, 2);
  return { made, snapshot, board };
}

describe('CanvasSnapshot', () => {
  it('copies the canvas pixel for pixel, at its pixel size', () => {
    const { made, snapshot, board } = setup();
    expect(snapshot.capture(asImage(board))).toBe(true);
    expect(made).toHaveLength(1);
    const copy = made[0];
    expect([copy.width, copy.height]).toEqual([1280, 960]);
    const draws = copy.ctx.calls.filter((c) => c.op === 'drawImage');
    expect(draws).toHaveLength(1);
    expect(draws[0].args).toEqual([board, 0, 0]);
    expect(draws[0].transform).toEqual([1, 0, 0, 1, 0, 0]);
    expect(snapshot.fits(board)).toBe(true);
    expect(snapshot.pixelCount()).toBe(1280 * 960);
    expect(snapshot.fits({ width: 960, height: 1280 })).toBe(false);
  });

  it('lays the copy over the canvas at the opacity given, with no transform, and leaves the context as it was', () => {
    const { made, snapshot, board } = setup();
    snapshot.capture(asImage(board));
    board.ctx.globalAlpha = 1;
    snapshot.drawOver(board.ctx as unknown as CanvasRenderingContext2D, 0.375);
    const draws = board.ctx.calls.filter((c) => c.op === 'drawImage');
    expect(draws).toHaveLength(1);
    expect(draws[0].args).toEqual([made[0], 0, 0]);
    expect(draws[0].alpha).toBe(0.375);
    expect(draws[0].composite).toBe('source-over');
    expect(draws[0].transform).toEqual([1, 0, 0, 1, 0, 0]);
    // Nothing of it leaks into what is drawn next.
    expect(board.ctx.depth).toBe(0);
    expect(board.ctx.globalAlpha).toBe(1);
    expect(board.ctx.globalCompositeOperation).toBe('source-over');
    expect(board.ctx.transform).toEqual([2, 0, 0, 2, 0, 0]);
    board.ctx.fillRect(0, 0, 10, 10);
    const next = board.ctx.calls[board.ctx.calls.length - 1];
    expect(next).toMatchObject({ op: 'fillRect', alpha: 1, transform: [2, 0, 0, 2, 0, 0] });
  });

  it('draws nothing at opacity 0, or with no copy', () => {
    const { snapshot, board } = setup();
    snapshot.drawOver(board.ctx as unknown as CanvasRenderingContext2D, 0.5);
    snapshot.capture(asImage(board));
    snapshot.drawOver(board.ctx as unknown as CanvasRenderingContext2D, 0);
    snapshot.drawOver(board.ctx as unknown as CanvasRenderingContext2D, NaN);
    expect(board.ctx.calls).toEqual([]);
  });

  it('lets the copy go on clear(): its pixels freed, nothing drawn after', () => {
    const { made, snapshot, board } = setup();
    snapshot.capture(asImage(board));
    snapshot.clear();
    expect([made[0].width, made[0].height]).toEqual([0, 0]);
    expect(snapshot.pixelCount()).toBe(0);
    expect(snapshot.fits(board)).toBe(false);
    snapshot.drawOver(board.ctx as unknown as CanvasRenderingContext2D, 1);
    expect(board.ctx.calls).toEqual([]);
  });

  it('holds no copy when the canvas to keep it on has no 2D context', () => {
    const snapshot = new CanvasSnapshot(() => asImage(new FakeCanvas(0, 0, false)));
    const board = new FakeCanvas(100, 100);
    expect(snapshot.capture(asImage(board))).toBe(false);
    expect(snapshot.fits(board)).toBe(false);
  });
});
