// A canvas shadow ignores the transform: its blur is in canvas pixels. The
// glows with a fixed blur would get thinner on the screen on a canvas with more
// pixels (backingSize.ts), so each goes through glowBlur(). The factor is 1
// where the canvas is the logical size times the devicePixelRatio.
let scale = 1;

/** From the next glow drawn on. */
export function setGlowScale(value: number): void {
  scale = Number.isFinite(value) && value > 0 ? value : 1;
}

/** The shadowBlur for a glow of `px`. */
export function glowBlur(px: number): number {
  return px * scale;
}
