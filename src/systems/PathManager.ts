import type { Point } from '../types'

export class PathManager {
  private cumLen: number[] = []
  private total = 0

  constructor(private points: Point[]) {
    this.cumLen.push(0)
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i], b = points[i + 1]
      const d = Math.hypot(b.x - a.x, b.y - a.y)
      this.total += d
      this.cumLen.push(this.total)
    }
  }

  get length(): number { return this.total }

  /** progress 0..1 → world position */
  positionAt(progress: number): Point {
    const target = Math.max(0, Math.min(1, progress)) * this.total
    for (let i = 1; i < this.cumLen.length; i++) {
      if (target <= this.cumLen[i]) {
        const segStart = this.cumLen[i - 1]
        const segLen = this.cumLen[i] - segStart
        const t = segLen === 0 ? 0 : (target - segStart) / segLen
        const a = this.points[i - 1], b = this.points[i]
        return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
      }
    }
    const last = this.points[this.points.length - 1]
    return { x: last.x, y: last.y }
  }
}
