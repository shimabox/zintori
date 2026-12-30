// Paints a Wisp: the ribbon of light, the lightning inside it and the head's
// dot and ring (src/render/wispShape.ts builds every shape). Drawn on any 2D
// context whose unit is the logical canvas px, on the single-player grid's
// cells (RENDER_SCALE px each). It keeps a little state per Wisp between
// frames, so each board has a painter of its own.
import type { Point } from '../core/field';
import type { WispSurgeLevel } from '../core/wispSurge';
import {
  COLOR_WISP_BOLT,
  COLOR_WISP_TIP,
  RENDER_SCALE,
  WISP_BOLT_ALPHA,
  WISP_BOLT_AMPLITUDE_CELLS,
  WISP_BOLT_STEP_CELLS,
  WISP_BOLT_WIDTH_CELLS,
  WISP_CORE_ALPHA,
  WISP_CORE_HALO_ALPHA_1,
  WISP_CORE_HALO_ALPHA_2,
  WISP_CORE_HALO_ALPHA_3,
  WISP_CORE_HALO_SCALE_1,
  WISP_CORE_HALO_SCALE_2,
  WISP_CORE_HALO_SCALE_3,
  WISP_CORE_WIDTH_CELLS,
  WISP_RING_WIDTH_CELLS,
  WISP_TIP_HALO_ALPHA_1,
  WISP_TIP_HALO_ALPHA_2,
  WISP_TIP_HALO_ALPHA_3,
  WISP_TIP_HALO_SCALE_1,
  WISP_TIP_HALO_SCALE_2,
  WISP_TIP_HALO_SCALE_3,
} from '../config';
import {
  resampleCurve,
  wispBodyStyle,
  wispBolt,
  wispColors,
  wispPathLength,
  wispRibbonCurve,
  wispSeed,
  wispTailLength,
  wispTip,
  wispTrailColor,
  wispTrailCurve,
  type WispColors,
  type WispPoint,
} from './wispShape';

/**
 * One Wisp to draw: its trail (Wisp.getTrailRef()), speed multiplier
 * (Wisp.getSpeedMultiplier()), the stage's surge level
 * (Game.getWispSurgeLevel(); 0 when omitted), and the exact positions its
 * head passed through (Wisp.getPathRef(), with Wisp.getPathOnTrailCount()
 * of them on the current trail). Without a path, the ribbon joins the
 * trail's cell centers instead.
 */
export interface WispDraw {
  trail: ReadonlyArray<Readonly<Point>>;
  speedMultiplier: number;
  surgeLevel?: WispSurgeLevel;
  path?: ReadonlyArray<Readonly<WispPoint>>;
  pathOnTrailCount?: number;
}

// What is kept per Wisp between frames (keyed by its trail array, which lives
// as long as the Wisp): the tail's length (eased toward the trail's), and the
// arrays the shape is built in, reused every frame.
interface WispDrawState {
  tail: number | null;
  frame: number;
  curve: number[];
  points: number[];
  bolt: number[];
}

export class WispPainter {
  private readonly wispTrailColors = new Map<number, string>();
  private readonly wispColorSets = new Map<string, readonly WispColors[]>();
  private readonly wispStates = new WeakMap<object, WispDrawState>();

  // The trail color for a speed multiplier (wispTrailColor()), built once per
  // multiplier rather than every frame.
  private wispTrailColorFor(speedMultiplier: number): string {
    let color = this.wispTrailColors.get(speedMultiplier);
    if (color === undefined) {
      color = wispTrailColor(speedMultiplier);
      this.wispTrailColors.set(speedMultiplier, color);
    }
    return color;
  }

  // Which color each part of a Wisp takes (wispColors()) for its core color
  // and surge level, built once per pair rather than every frame.
  private wispColorsFor(core: string, level: WispSurgeLevel): WispColors {
    let byLevel = this.wispColorSets.get(core);
    if (byLevel === undefined) {
      byLevel = [wispColors(core, 0), wispColors(core, 1), wispColors(core, 2)];
      this.wispColorSets.set(core, byLevel);
    }
    return byLevel[level];
  }

  // Draws one Wisp as a ribbon of light along the exact positions its head
  // passed through (src/render/wispShape.ts builds every shape; this only
  // paints them): a wide faint glow, the core with a soft blur, a white
  // lightning zigzag inside, then the head's ring and white dot on top. The
  // cells that hit are not drawn: their centers always lie inside the glow
  // (wispShape.test.ts). `index` (its place in the list) keeps each Wisp's
  // flicker and rings apart from the others', and `frame` drives them. Returns
  // the ribbon's curve (cells), an array refilled by the next call.
  paint(ctx: CanvasRenderingContext2D, wisp: WispDraw, index: number, frame: number, reducedMotion: boolean): readonly number[] {
    const S = RENDER_SCALE;
    const level = wisp.surgeLevel ?? 0;
    const state = this.wispStateFor(wisp.trail);
    const curve = this.wispCurve(wisp, state, frame);
    const seed = wispSeed(index);
    const colors = this.wispColorsFor(this.wispTrailColorFor(wisp.speedMultiplier), level);
    const style = wispBodyStyle(level);

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // Opaque color strings through ctx.globalAlpha, never a new rgba()
    // string per frame (docs/plan.md §13.3 P3).
    // The glow, the core's blur and the core all stroke the same path, traced once.
    this.traceCells(ctx, curve);
    ctx.globalAlpha = style.glowAlpha;
    ctx.strokeStyle = colors.glow;
    ctx.lineWidth = style.glowWidth * S;
    ctx.stroke();

    // The core's blur without shadowBlur: three wider, fainter strokes under
    // the core, their spread following the level's blur (style.coreBlur).
    ctx.strokeStyle = colors.coreBlur;
    this.strokeCoreHalo(ctx, style.coreBlur, WISP_CORE_HALO_SCALE_3, WISP_CORE_HALO_ALPHA_3);
    this.strokeCoreHalo(ctx, style.coreBlur, WISP_CORE_HALO_SCALE_2, WISP_CORE_HALO_ALPHA_2);
    this.strokeCoreHalo(ctx, style.coreBlur, WISP_CORE_HALO_SCALE_1, WISP_CORE_HALO_ALPHA_1);

    ctx.globalAlpha = WISP_CORE_ALPHA;
    ctx.strokeStyle = colors.core;
    ctx.lineWidth = WISP_CORE_WIDTH_CELLS * S;
    ctx.stroke();

    const points = resampleCurve(curve, WISP_BOLT_STEP_CELLS, state.points);
    const bolt = wispBolt(points, WISP_BOLT_AMPLITUDE_CELLS, frame, seed, reducedMotion, state.bolt);
    ctx.lineJoin = 'miter';
    ctx.globalAlpha = WISP_BOLT_ALPHA;
    ctx.strokeStyle = COLOR_WISP_BOLT;
    ctx.lineWidth = WISP_BOLT_WIDTH_CELLS * S;
    this.strokeCells(ctx, bolt);

    const hx = (curve[0] + 0.5) * S;
    const hy = (curve[1] + 0.5) * S;
    const tip = wispTip(frame, seed, level !== 0, reducedMotion);
    if (tip.ring) {
      ctx.globalAlpha = tip.ring.alpha;
      ctx.strokeStyle = colors.ring;
      ctx.lineWidth = WISP_RING_WIDTH_CELLS * S;
      ctx.beginPath();
      ctx.arc(hx, hy, tip.ring.radius * S, 0, Math.PI * 2);
      ctx.stroke();
    }
    // The dot's blur without shadowBlur: three larger, fainter circles under
    // the dot, their spread following this frame's blur (tip.dotBlur).
    ctx.fillStyle = colors.tipBlur;
    this.fillTipHalo(ctx, hx, hy, tip.dotRadius, tip.dotBlur, WISP_TIP_HALO_SCALE_3, WISP_TIP_HALO_ALPHA_3);
    this.fillTipHalo(ctx, hx, hy, tip.dotRadius, tip.dotBlur, WISP_TIP_HALO_SCALE_2, WISP_TIP_HALO_ALPHA_2);
    this.fillTipHalo(ctx, hx, hy, tip.dotRadius, tip.dotBlur, WISP_TIP_HALO_SCALE_1, WISP_TIP_HALO_ALPHA_1);
    ctx.globalAlpha = 1;
    ctx.fillStyle = COLOR_WISP_TIP;
    ctx.beginPath();
    ctx.arc(hx, hy, tip.dotRadius * S, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return curve;
  }

  // Strokes the current path (the ribbon's curve) as one layer of the core's
  // blur: the core's width plus `blur` (cells) times `scale`, at `alpha`.
  private strokeCoreHalo(ctx: CanvasRenderingContext2D, blur: number, scale: number, alpha: number): void {
    ctx.globalAlpha = alpha;
    ctx.lineWidth = (WISP_CORE_WIDTH_CELLS + blur * scale) * RENDER_SCALE;
    ctx.stroke();
  }

  // Fills one layer of the head dot's blur at (x, y) (px): a circle of the
  // dot's `radius` plus `blur` (both cells) times `scale`, at `alpha`.
  private fillTipHalo(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, blur: number, scale: number, alpha: number): void {
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(x, y, (radius + blur * scale) * RENDER_SCALE, 0, Math.PI * 2);
    ctx.fill();
  }

  // What is kept between frames for the Wisp whose trail array is `trail`.
  private wispStateFor(trail: object): WispDrawState {
    let state = this.wispStates.get(trail);
    if (state === undefined) {
      state = { tail: null, frame: -1, curve: [], points: [], bolt: [] };
      this.wispStates.set(trail, state);
    }
    return state;
  }

  // The ribbon's curve (cells) for this frame: along the recorded path with
  // the tail eased (once a frame) toward the trail's length, or through the
  // trail's cell centers when no path is given.
  private wispCurve(wisp: WispDraw, state: WispDrawState, frame: number): number[] {
    const path = wisp.path;
    if (!path || path.length === 0) return wispTrailCurve(wisp.trail, state.curve);
    if (state.frame !== frame) {
      const target = wispPathLength(path, wisp.pathOnTrailCount ?? path.length);
      state.tail = wispTailLength(state.tail, target, wispPathLength(path));
      state.frame = frame;
    }
    return wispRibbonCurve(path, state.tail ?? 0, state.curve);
  }

  // Strokes a flat curve in cells, each point at its cell-center position on
  // the canvas ((x + 0.5) * RENDER_SCALE, as drawField() places a cell).
  private strokeCells(ctx: CanvasRenderingContext2D, pts: readonly number[]): void {
    this.traceCells(ctx, pts);
    ctx.stroke();
  }

  // Starts a new path along a flat curve in cells (as strokeCells() places
  // each point), for one or more strokes.
  private traceCells(ctx: CanvasRenderingContext2D, pts: readonly number[]): void {
    const S = RENDER_SCALE;
    ctx.beginPath();
    ctx.moveTo((pts[0] + 0.5) * S, (pts[1] + 0.5) * S);
    for (let i = 2; i < pts.length; i += 2) ctx.lineTo((pts[i] + 0.5) * S, (pts[i + 1] + 0.5) * S);
  }
}
