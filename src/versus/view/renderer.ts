// Draws a versus match on the game's canvas: the board with both territories,
// the lines, the markers, the purple enemy and the effects (../fx.ts).
//
// It shares the canvas and its 2D context with the single-player Renderer, so
// it works inside one save()/restore() and only adds to the transform already
// set for the screen's pixel ratio. Drawn in board units (units.ts).
//
// Kept cheap per frame: the territories live on a canvas of their own that is
// painted only when and where they change (boardPainter.ts), a claim's flash is
// one small image drawn at a falling opacity, text comes from TextStamps,
// most of it drawn before it is needed, and no frame uses shadowBlur besides.
import { CANVAS_HEIGHT, CANVAS_WIDTH, COLOR_BACKGROUND, COLOR_BORDER } from '../../config';
import { getLocale, t } from '../../i18n';
import { WispPainter } from '../../render/wispPaint';
import type { Match } from '../core/match';
import { BOARD_HEIGHT, BOARD_WIDTH, PlayerId, STUN_TICKS, cellAt, cellX, cellY } from '../core/rules';
import {
  FxBreak,
  FxFlash,
  GO_TICKS,
  NAME_TICKS,
  type PlacedLook,
  VersusFx,
  breakPieceAge,
  breakPieceOpacity,
  breakRingOpacity,
  finishText,
  foreseenTexts,
  goText,
  hopScale,
  isBreakShown,
  nameText,
  textOpacity,
  textRise,
} from '../fx';
import { BoardPainter } from './boardPainter';
import type { Glide, WispTail } from './glide';
import type { TextLook, TextStamps } from './textStamps';
import {
  COLOR_CYAN,
  COLOR_STUNNED,
  COLOR_TEXT,
  PLAYER_COLORS,
  PLAYER_LIGHT_COLORS,
} from './theme';
import { BOARD_UNITS_WIDTH, CELL_UNITS, cellCenter } from './units';

export type VersusPhase = 'ready' | 'play' | 'end' | 'result';

export interface VersusFrame {
  match: Match;
  phase: VersusPhase;
  /** Ticks since the phase began. */
  age: number;
  /** Changes whenever a territory does, and with every new match. */
  boardVersion: number;
  glide: Glide;
  wispTail: WispTail;
  fx: VersusFx;
  /** The sentence on the goal is shown beside the field, too small to read it on: not drawn. */
  goalBeside: boolean;
  /** Text and marker sizes for a field shown small (see SMALL_FIELD_TEXT_SCALE). */
  small: boolean;
  /** No shake and no bouncing text. */
  reducedMotion: boolean;
}

/** On a field shown small (a phone) text is this much larger relative to the board. */
export const SMALL_FIELD_TEXT_SCALE = 1.5;
const SMALL_FIELD_MARKER_SCALE = 1.4;

/** Logical canvas px to a board unit. */
const UNIT_PX = CANVAS_WIDTH / BOARD_UNITS_WIDTH;

const MARKER_RADIUS = 15;
const MARKER_OUTLINE = 6;
const LINE_WIDTH = 9;

/** How far a marker reaches from the middle of its cell, outline and all (board units). */
export function markerReach(small: boolean): number {
  return MARKER_RADIUS * (small ? SMALL_FIELD_MARKER_SCALE : 1) + MARKER_OUTLINE / 2;
}
/** The line's glow: wider, fainter strokes under it, as [opacity, share of LINE_WIDTH]. */
const LINE_GLOW = [
  [0.18, 3],
  [0.4, 1.8],
  [1, 1.2],
] as const;
const LINE_CORE_SHARE = 0.55;
/** Time a frame spends on drawing texts before they are needed (TextStamps.drawAhead()), in a match and outside. */
const DRAW_AHEAD_PLAYING_MS = 2;
export const DRAW_AHEAD_WAITING_MS = 6;

export class VersusRenderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly board = new BoardPainter();
  private boardVersion = -1;
  private readonly flashImages = new WeakMap<FxFlash, FlashImage>();
  private readonly wispPainter = new WispPainter();
  private frameCount = 0;
  private boardPaints = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly stamps: TextStamps
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Failed to get 2D context from canvas');
    this.ctx = ctx;
  }

  /** How many times the territories were painted, for tests. */
  getBoardPaints(): number {
    return this.boardPaints;
  }

  /** Lets go of the texts' and the board's images, some tens of MB on a phone. render() makes them anew. */
  releaseImages(): void {
    this.stamps.release();
    this.board.release();
  }

  render(frame: VersusFrame): void {
    this.frameCount++;
    const { width: boardWidth, height: boardHeight } = this.canvas;
    const boardChanged = frame.boardVersion !== this.boardVersion || !this.board.isSized(boardWidth, boardHeight);
    if (boardChanged) {
      this.boardVersion = frame.boardVersion;
      this.boardPaints++;
      this.board.paint(frame.match.cells, boardWidth, boardHeight);
    }
    const ctx = this.ctx;
    const { fx, match } = frame;
    ctx.save();
    const shake = frame.reducedMotion ? { x: 0, y: 0 } : fx.shakeOffset();
    if (shake.x !== 0 || shake.y !== 0) {
      ctx.fillStyle = COLOR_BACKGROUND;
      ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      ctx.translate(shake.x * UNIT_PX, shake.y * UNIT_PX);
    }
    ctx.drawImage(this.board.image, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    ctx.save();
    ctx.scale(UNIT_PX, UNIT_PX);
    for (const flash of fx.flashes) this.drawFlash(flash);
    ctx.restore();
    const path = frame.wispTail.path;
    this.wispPainter.paint(ctx, { trail: path, path, speedMultiplier: 1 }, 0, this.frameCount, frame.reducedMotion);
    ctx.scale(UNIT_PX, UNIT_PX);
    for (const broken of fx.breaks) if (isBreakShown(broken)) this.drawBreak(broken);
    const showNames = frame.phase === 'ready' || (frame.phase === 'play' && match.tick < NAME_TICKS);
    this.drawPlayer(frame, 2, showNames);
    this.drawPlayer(frame, 1, showNames);
    this.drawPhaseText(frame);
    for (const text of fx.texts) {
      const scale = text.fit * (text.hop && !frame.reducedMotion ? hopScale(text.age) : 1);
      const stamp = this.stamps.get(text);
      ctx.globalAlpha = textOpacity(text);
      const width = stamp.width * scale;
      const height = stamp.height * scale;
      ctx.drawImage(stamp.image, text.x - width / 2, text.y - height / 2 - textRise(text.age), width, height);
    }
    ctx.restore();
    // Not on top of painting a claim, the most a frame has to do.
    if (!boardChanged) this.stamps.drawAhead(frame.phase === 'play' ? DRAW_AHEAD_PLAYING_MS : DRAW_AHEAD_WAITING_MS);
  }

  private drawFlash(flash: FxFlash): void {
    const ctx = this.ctx;
    const faded = 1 - flash.age / flash.life;
    if (!flash.falling) {
      let image = this.flashImages.get(flash);
      if (image === undefined) {
        image = makeFlashImage(flash);
        this.flashImages.set(flash, image);
      }
      ctx.globalAlpha = 0.75 * faded;
      ctx.imageSmoothingEnabled = false;
      const { canvas, x, y } = image;
      ctx.drawImage(canvas, x * CELL_UNITS, y * CELL_UNITS, canvas.width * CELL_UNITS, canvas.height * CELL_UNITS);
      return;
    }
    ctx.globalAlpha = 0.9 * faded;
    ctx.fillStyle = flash.color;
    const size = CELL_UNITS * faded;
    const inset = (CELL_UNITS - size) / 2;
    const drop = flash.age * flash.age * 0.02;
    for (const cell of flash.cells) {
      const fall = drop * (1 + ((cell * 7) % 5) / 4);
      ctx.fillRect(cellX(cell) * CELL_UNITS + inset, cellY(cell) * CELL_UNITS + fall, size, size);
    }
  }

  /** The line falls to pieces from the cell it was touched at, with a ring there. */
  private drawBreak(broken: FxBreak): void {
    const ctx = this.ctx;
    broken.line.forEach((cell, n) => {
      const age = breakPieceAge(broken, n);
      const opacity = breakPieceOpacity(age);
      if (opacity <= 0) return;
      ctx.globalAlpha = opacity;
      ctx.fillStyle = age < 3 ? '#ffffff' : broken.color;
      const size = age < 0 ? 10 : 11 * (1 - age / 50);
      const fallen = Math.max(0, age);
      const drift = ((cell * 7) % 5) - 2;
      const { x, y } = cellCenter(cell);
      ctx.fillRect(x - size / 2 + drift * fallen * 0.5, y - size / 2 + fallen * fallen * 0.05, size, size);
    });
    const ringOpacity = breakRingOpacity(broken);
    if (ringOpacity > 0) {
      const { x, y } = cellCenter(broken.line[broken.origin]);
      ctx.globalAlpha = ringOpacity;
      ctx.strokeStyle = broken.ringColor;
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(x, y, 10 + broken.age * 4, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  private drawPlayer(frame: VersusFrame, id: PlayerId, showName: boolean): void {
    const ctx = this.ctx;
    const player = frame.match.player(id);
    const shown = frame.glide.position(id);
    const x = (shown.x + 0.5) * CELL_UNITS;
    const y = (shown.y + 0.5) * CELL_UNITS;
    const radius = MARKER_RADIUS * (frame.small ? SMALL_FIELD_MARKER_SCALE : 1);
    if (player.line.length > 0) {
      ctx.beginPath();
      ctx.moveTo((player.from.x + 0.5) * CELL_UNITS, (player.from.y + 0.5) * CELL_UNITS);
      // Up to the marker, which is still on its way to the last cell.
      for (let n = 0; n < player.line.length - 1; n++) {
        const cell = cellCenter(player.line[n]);
        ctx.lineTo(cell.x, cell.y);
      }
      ctx.lineTo(x, y);
      this.strokeLine(id, player.guarded, frame.reducedMotion ? 0 : frame.age);
    }
    if (player.stun > 0) {
      ctx.strokeStyle = PLAYER_LIGHT_COLORS[id];
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(x, y, 30, -Math.PI / 2, -Math.PI / 2 + (player.stun / STUN_TICKS) * Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = player.stun > 0 ? COLOR_STUNNED : PLAYER_COLORS[id];
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = MARKER_OUTLINE;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y - radius);
    ctx.lineTo(x + radius, y);
    ctx.lineTo(x, y + radius);
    ctx.lineTo(x - radius, y);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    if (showName) {
      const name = nameText(id, shown, frame.small ? SMALL_FIELD_TEXT_SCALE : 1);
      this.drawText(name, name.x, name.y);
    }
  }

  /** Strokes the current path as a player's line. The opponent passes through a dashed one. */
  private strokeLine(id: PlayerId, dashed: boolean, dashOffset: number): void {
    const ctx = this.ctx;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = PLAYER_COLORS[id];
    for (const [alpha, share] of LINE_GLOW) {
      ctx.globalAlpha = alpha;
      ctx.lineWidth = LINE_WIDTH * share;
      ctx.stroke();
    }
    if (dashed) {
      ctx.lineCap = 'butt';
      ctx.setLineDash([12, 12]);
      ctx.lineDashOffset = -dashOffset;
    }
    ctx.strokeStyle = dashed ? '#ffffff' : PLAYER_LIGHT_COLORS[id];
    ctx.lineWidth = LINE_WIDTH * LINE_CORE_SHARE;
    ctx.stroke();
    if (dashed) ctx.setLineDash([]);
  }

  private drawPhaseText(frame: VersusFrame): void {
    const scale = frame.small ? SMALL_FIELD_TEXT_SCALE : 1;
    const middle = BOARD_UNITS_WIDTH / 2;
    const looks = phaseLooks(scale);
    if (frame.phase === 'ready') {
      this.drawStartMark(frame);
      const y = frame.small ? 140 : 205;
      this.drawText(looks.name, middle, y);
      const goalSize = getLocale() === 'ja' ? 40 : 30;
      if (!frame.goalBeside) {
        const goal = { text: t('versus.goal'), fill: COLOR_TEXT, halo: COLOR_CYAN, size: goalSize * scale };
        this.drawText(goal, middle, y + (frame.small ? 112 : 84));
      }
    } else if (frame.phase === 'play' && frame.match.tick < GO_TICKS) {
      this.drawText(looks.go, looks.go.x, looks.go.y);
    } else if (frame.phase === 'end') {
      this.drawText(looks.finish, looks.finish.x, looks.finish.y);
    }
  }

  /** A ring around the person's marker and an arrow into the board. */
  private drawStartMark(frame: VersusFrame): void {
    const ctx = this.ctx;
    const player = frame.match.player(1);
    const x = (player.x + 0.5) * CELL_UNITS;
    const y = (player.y + 0.5) * CELL_UNITS;
    ctx.strokeStyle = COLOR_CYAN;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(x, y, 42 + (frame.reducedMotion ? 0 : Math.sin(frame.age / 12) * 6), 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x + 62, y);
    ctx.lineTo(x + 140, y);
    ctx.moveTo(x + 120, y - 18);
    ctx.lineTo(x + 140, y);
    ctx.lineTo(x + 120, y + 18);
    ctx.stroke();
  }

  private drawText(look: TextLook, x: number, y: number): void {
    const stamp = this.stamps.get(look);
    this.ctx.drawImage(stamp.image, x - stamp.width / 2, y - stamp.height / 2, stamp.width, stamp.height);
  }
}

function phaseLooks(scale: number): { name: TextLook; go: PlacedLook; finish: PlacedLook } {
  const name = { text: t('versus.button'), fill: COLOR_TEXT, halo: COLOR_BORDER, size: 74 * scale };
  return { name, go: goText(scale), finish: finishText(scale) };
}

/**
 * Every text on the board that can be told before a match, for
 * TextStamps.prepare(): the ones it begins with, then the largest, which would
 * hold up a frame the most, and the numbers.
 */
export function foreseenLooks(scale: number): TextLook[] {
  const { name, go, finish } = phaseLooks(scale);
  // A name looks the same wherever its marker is.
  const names = ([1, 2] as const).map((id) => nameText(id, { x: 0, y: 0 }, scale));
  return [name, ...names, go, finish, ...foreseenTexts(scale)];
}

interface FlashImage {
  canvas: HTMLCanvasElement;
  /** The cell its top left pixel stands for. */
  x: number;
  y: number;
}

/** A group of cells as an image of one pixel per cell, filled in runs: a claim can be some thousand cells. */
function makeFlashImage(flash: FxFlash): FlashImage {
  let left = BOARD_WIDTH;
  let top = BOARD_HEIGHT;
  let right = 0;
  let bottom = 0;
  for (const cell of flash.cells) {
    left = Math.min(left, cellX(cell));
    right = Math.max(right, cellX(cell));
    top = Math.min(top, cellY(cell));
    bottom = Math.max(bottom, cellY(cell));
  }
  const canvas = document.createElement('canvas');
  canvas.width = right - left + 1;
  canvas.height = bottom - top + 1;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Failed to get 2D context for a versus flash');
  ctx.fillStyle = flash.color;
  const lit = new Uint8Array(BOARD_WIDTH * BOARD_HEIGHT);
  for (const cell of flash.cells) lit[cell] = 1;
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      if (!lit[cellAt(x, y)]) continue;
      const from = x;
      while (x < right && lit[cellAt(x + 1, y)]) x++;
      ctx.fillRect(from - left, y - top, x + 1 - from, 1);
    }
  }
  return { canvas, x: left, y: top };
}
