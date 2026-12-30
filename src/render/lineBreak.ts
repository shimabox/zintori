// Draws a lost line falling to pieces (fx/lineBreak.ts), in single play and in
// a match against the CPU. The two boards have cells of different sizes and are
// drawn in different units, so the caller says where the pieces are and how
// large; how they fall is the same.
//
// A line can be some thousand cells long: one fillRect() for each piece still
// to be seen, no shadowBlur, and no object made for a piece.
import { breakPieceAge, breakPieceOpacity, breakRingOpacity, type BreakTime } from '../fx/lineBreak';

export interface LineBreakLook {
  /** Cells of the line; 0 draws the ring alone. */
  cells: number;
  ticksPerCell: number;
  /** The middle of the cell at an index of the line. */
  x: (index: number) => number;
  y: (index: number) => number;
  /** A whole number for the cell at an index: which way its piece drifts. */
  seed: (index: number) => number;
  /** A piece's side while it stands, and as it comes loose. */
  standingSize: number;
  looseSize: number;
  /** The length of a unit of a match's board (1/1152 of the field's width): how far pieces fall and the ring reaches. */
  unit: number;
  color: string;
  ringX: number;
  ringY: number;
  ringColor: string;
}

export function drawLineBreak(ctx: CanvasRenderingContext2D, broken: BreakTime, look: LineBreakLook): void {
  const { unit } = look;
  ctx.save();
  for (let n = 0; n < look.cells; n++) {
    const age = breakPieceAge(broken, n, look.ticksPerCell);
    const opacity = breakPieceOpacity(age);
    if (opacity <= 0) continue;
    ctx.globalAlpha = opacity;
    ctx.fillStyle = age < 3 ? '#ffffff' : look.color;
    const size = age < 0 ? look.standingSize : look.looseSize * (1 - age / 50);
    const fallen = Math.max(0, age);
    const drift = ((look.seed(n) * 7) % 5) - 2;
    const left = look.x(n) - size / 2 + drift * fallen * 0.5 * unit;
    const top = look.y(n) - size / 2 + fallen * fallen * 0.05 * unit;
    ctx.fillRect(left, top, size, size);
  }
  const ringOpacity = breakRingOpacity(broken.age);
  if (ringOpacity > 0) {
    ctx.globalAlpha = ringOpacity;
    ctx.strokeStyle = look.ringColor;
    ctx.lineWidth = 8 * unit;
    ctx.beginPath();
    ctx.arc(look.ringX, look.ringY, (10 + broken.age * 4) * unit, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}
