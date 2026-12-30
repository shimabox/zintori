import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../core/rng';
import { Match } from '../core/match';
import type { Move } from '../core/rules';
import { Glide, WispTail } from './glide';

describe('Glide', () => {
  it('follows the marker smoothly, on its line around a corner', () => {
    const match = new Match(mulberry32(1));
    // Out of the enemy's way: this is about the marker only.
    match.wisp.x = 80;
    match.wisp.y = 8;
    const glide = new Glide(match);
    let last = { ...glide.position(1) };
    for (let tick = 0; tick < 60; tick++) {
      const move: Move = tick < 30 ? 0 : 1;
      glide.update(match);
      match.step(move, -1);
      const now = glide.position(1);
      const moved = Math.abs(now.x - last.x) + Math.abs(now.y - last.y);
      expect(moved).toBeLessThan(0.7);
      const player = match.player(1);
      expect(Math.abs(now.x - player.x) + Math.abs(now.y - player.y)).toBeLessThanOrEqual(2);
      // Always on a row or a column of cells, never cutting a corner.
      expect(Math.min(Math.abs(now.x - Math.round(now.x)), Math.abs(now.y - Math.round(now.y)))).toBeLessThan(1e-9);
      last = { ...now };
    }
    expect(last.x).toBeGreaterThan(10);
    expect(last.y).toBeGreaterThan(37);
  });

  it('jumps when the marker is put back to where its line started', () => {
    const match = new Match(mulberry32(1));
    const glide = new Glide(match);
    match.player(1).x = 30;
    glide.update(match);
    expect(glide.position(1)).toEqual({ x: 30, y: 36 });
  });
});

describe('WispTail', () => {
  it('keeps the latest positions, head first', () => {
    const tail = new WispTail({ x: 48, y: 36, angle: 0 });
    expect(tail.path).toHaveLength(3);
    for (let i = 1; i <= 40; i++) tail.update({ x: 48 + i * 0.6, y: 36, angle: 0 });
    expect(tail.path).toHaveLength(16);
    // 72 of 96 cells across is 120 of single play's 160.
    expect(tail.path[0].x).toBeCloseTo(120 - 0.5);
    expect(tail.path[1].x).toBeCloseTo(119 - 0.5);
  });
});
