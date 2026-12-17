import type { NormalizedLandmark } from '@mediapipe/tasks-vision';

export function inFrame(p: NormalizedLandmark): boolean {
  return p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
}

function validFace(points: NormalizedLandmark[]): boolean {
  const left = points[33];
  const right = points[263];
  return inFrame(left) && inFrame(right) && inFrame(points[1]) &&
    Math.hypot(left.x - right.x, left.y - right.y) >= 0.012;
}

export class PlayerLock {
  private last: { x: number; y: number; time: number } | null = null;

  reset(): void {
    this.last = null;
  }

  select(candidates: NormalizedLandmark[][], nowMs: number): NormalizedLandmark[] | null {
    const last = this.last && nowMs - this.last.time < 350 ? this.last : null;
    let best = null;
    let bestDistance = Infinity;
    for (const points of candidates) {
      if (!validFace(points)) continue;
      const a = points[33];
      const b = points[263];
      const x = (a.x + b.x) / 2;
      const y = (a.y + b.y) / 2;
      // Acquire near the middle. Once locked, follow the same player out to
      // the sides instead of jumping to a spectator during a missed frame.
      const distance = last ? Math.hypot(x - last.x, (y - last.y) * 0.5) : Math.abs(x - 0.5);
      if (distance > (last ? 0.20 : 0.32) || distance >= bestDistance) continue;
      bestDistance = distance;
      best = { points, x, y };
    }
    if (!best) return null;
    this.last = { x: best.x, y: best.y, time: nowMs };
    return best.points;
  }
}
