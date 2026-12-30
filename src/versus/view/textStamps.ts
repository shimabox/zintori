// The versus board's text, each drawn once as an image and then reused: a
// frame only copies images, at whatever size and opacity it needs. The images
// are made again when a web font arrives (fxFontEpoch()) or the canvas's
// resolution changes.
//
// Drawing one is slow, for its blurred glow, and a claim shows up to three at
// once in a frame that has more to do than any other. So the texts known
// before a match are drawn ahead, a little a frame (prepare(), drawAhead()).
import { COLOR_BACKGROUND, FX_TEXT_FONT_FAMILY } from '../../config';
import { sentenceFontFamily } from '../../i18n';
import { fxFontEpoch } from '../../render/fxFonts';

/** Kept at most besides the prepared ones; past it they are dropped and made again as needed. */
const MAX_STAMPS = 60;
/** The outline is drawn this often, each time with the glow, which makes the glow strong enough. */
const OUTLINES = 2;
/** The width of the outline's line, half of it outside the letters, as a share of the font size. */
export const OUTLINE_WIDTH = 0.2;

export interface Stamp {
  image: HTMLCanvasElement;
  /** Size in board units. */
  width: number;
  height: number;
}

/** What a text looks like; `size` is its font size in board units. */
export interface TextLook {
  text: string;
  fill: string;
  halo: string;
  size: number;
}

export interface TextStampsOptions {
  /** Canvas pixels to a board unit. */
  pixelsPerUnit: () => number;
  createCanvas?: () => HTMLCanvasElement;
  fontEpoch?: () => number;
  now?: () => number;
}

function fontFor(px: number): string {
  const sentence = sentenceFontFamily();
  return `900 ${px}px ${sentence ? `"Orbitron", ${sentence}` : FX_TEXT_FONT_FAMILY}`;
}

export class TextStamps {
  private readonly drawings = new Map<string, Drawing>();
  private readonly pixelsPerUnit: () => number;
  private readonly createCanvas: () => HTMLCanvasElement;
  private readonly fontEpoch: () => number;
  private readonly now: () => number;
  private madeFor = '';
  private ruler: CanvasRenderingContext2D | null = null;
  /** Of the texts measured so far, by text and size. */
  private readonly widths = new Map<string, number>();
  private prepared: readonly TextLook[] = [];
  private readonly preparedKeys = new Set<string>();
  /** Still to be drawn ahead, the next one first. */
  private ahead: TextLook[] = [];
  /** A text had to be drawn at once since the last drawAhead(). */
  private drewAtOnce = false;
  private flusher: HTMLCanvasElement | null = null;

  constructor(options: TextStampsOptions) {
    this.pixelsPerUnit = options.pixelsPerUnit;
    this.createCanvas = options.createCanvas ?? (() => document.createElement('canvas'));
    this.fontEpoch = options.fontEpoch ?? fxFontEpoch;
    this.now = options.now ?? (() => performance.now());
  }

  /** The width of `text` at font size `size`, both in board units. */
  measure(text: string, size: number): number {
    this.refresh();
    const key = `${text}|${size}`;
    let width = this.widths.get(key);
    if (width === undefined) {
      this.ruler ??= contextOf(this.createCanvas());
      this.ruler.font = fontFor(size);
      width = this.ruler.measureText(text).width;
      this.widths.set(key, width);
    }
    return width;
  }

  /** `look`'s text in `fill` with a dark outline glowing in `halo`. A text not drawn yet is drawn now. */
  get(look: TextLook): Stamp {
    this.refresh();
    const drawing = this.drawingOf(look);
    while (!drawing.isDone()) {
      drawing.step();
      this.drewAtOnce = true;
    }
    return drawing.stamp;
  }

  /** Has these drawn ahead by drawAhead(), the first ones first, and never dropped. Cheap to call again with the same list. */
  prepare(looks: readonly TextLook[]): void {
    if (looks === this.prepared) return;
    this.prepared = looks;
    this.queuePrepared();
  }

  /**
   * Goes on drawing ahead for about `ms`, and at least one step (half a text).
   * Once a frame; it leaves out the frame a text had to be drawn at once in.
   */
  drawAhead(ms: number): void {
    this.refresh();
    if (this.drewAtOnce) {
      this.drewAtOnce = false;
      return;
    }
    const until = this.now() + ms;
    while (this.ahead.length > 0) {
      const look = this.ahead[0];
      const drawing = this.drawingOf(look);
      if (drawing.isDone()) {
        this.ahead.shift();
        continue;
      }
      this.measure(look.text, look.size);
      drawing.step();
      this.flush(drawing.stamp.image);
      if (this.now() >= until) return;
    }
  }

  /** Lets go of every image and of what is still to be drawn ahead. prepare() begins anew. */
  release(): void {
    if (this.prepared.length === 0 && this.drawings.size === 0) return;
    // An empty canvas gives its memory back now, not when it is collected.
    for (const { stamp } of this.drawings.values()) stamp.image.width = 0;
    this.drawings.clear();
    this.prepared = [];
    this.queuePrepared();
    this.drewAtOnce = false;
  }

  /** Drops every image when they no longer fit the font or the canvas. */
  private refresh(): void {
    const madeFor = `${this.fontEpoch()}|${this.pixelsPerUnit()}`;
    if (madeFor === this.madeFor) return;
    this.madeFor = madeFor;
    this.drawings.clear();
    this.widths.clear();
    this.queuePrepared();
  }

  private queuePrepared(): void {
    this.preparedKeys.clear();
    for (const look of this.prepared) this.preparedKeys.add(keyOf(look));
    this.ahead = [...this.prepared];
  }

  private drawingOf(look: TextLook): Drawing {
    const key = keyOf(look);
    let drawing = this.drawings.get(key);
    if (drawing === undefined) {
      this.makeRoom();
      drawing = new Drawing(this.createCanvas(), look, this.pixelsPerUnit());
      this.drawings.set(key, drawing);
    }
    return drawing;
  }

  private makeRoom(): void {
    const others = [...this.drawings.keys()].filter((key) => !this.preparedKeys.has(key));
    if (others.length >= MAX_STAMPS) for (const key of others) this.drawings.delete(key);
  }

  /**
   * Has the browser carry out what was drawn on `image` now. It puts that off
   * until the image is shown, which would be in the very frame to keep free.
   */
  private flush(image: HTMLCanvasElement): void {
    this.flusher ??= this.createCanvas();
    // Setting the size forgets the copy of the image before.
    this.flusher.width = 1;
    this.flusher.height = 1;
    contextOf(this.flusher).drawImage(image, 0, 0, 1, 1);
  }
}

/** A text's image, drawn in steps of about the same time. */
class Drawing {
  readonly stamp: Stamp;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly middle: { x: number; y: number };
  private outlinesLeft = OUTLINES;

  constructor(
    image: HTMLCanvasElement,
    private readonly look: TextLook,
    scale: number
  ) {
    const ctx = contextOf(image);
    this.ctx = ctx;
    const px = look.size * scale;
    ctx.font = fontFor(px);
    image.width = Math.ceil(ctx.measureText(look.text).width + px);
    image.height = Math.ceil(px * 2);
    // Setting the size cleared the context.
    ctx.font = fontFor(px);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.shadowColor = look.halo;
    ctx.shadowBlur = px * 0.35;
    ctx.lineWidth = px * OUTLINE_WIDTH;
    ctx.strokeStyle = COLOR_BACKGROUND;
    this.middle = { x: image.width / 2, y: px };
    this.stamp = { image, width: image.width / scale, height: image.height / scale };
  }

  isDone(): boolean {
    return this.outlinesLeft === 0;
  }

  step(): void {
    const { ctx, look, middle } = this;
    ctx.strokeText(look.text, middle.x, middle.y);
    this.outlinesLeft--;
    if (this.outlinesLeft > 0) return;
    ctx.shadowBlur = 0;
    ctx.fillStyle = look.fill;
    ctx.fillText(look.text, middle.x, middle.y);
  }
}

function keyOf({ text, fill, halo, size }: TextLook): string {
  return `${text}|${fill}|${halo}|${size}`;
}

function contextOf(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Failed to get 2D context for versus text');
  return ctx;
}
