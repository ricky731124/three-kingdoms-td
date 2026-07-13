import type { Wave, EnemyId } from '../types'

interface PendingSpawn {
  enemy: EnemyId
  at: number // absolute ms in WaveManager time
  waveIdx: number
}

export interface SpawnInfo {
  enemy: EnemyId
  waveIdx: number // 0-based index of the wave this enemy belongs to
}

export class WaveManager {
  private waveIdx = -1
  private pending: PendingSpawn[] = []
  private elapsed = 0

  constructor(private waves: Wave[]) {}

  get currentWaveNumber(): number { return Math.max(0, this.waveIdx + 1) }
  get totalWaves(): number { return this.waves.length }
  get hasMoreWaves(): boolean { return this.waveIdx < this.waves.length - 1 }
  /** Still has enemies waiting to be spawned (any wave) */
  get isSpawning(): boolean { return this.pending.length > 0 }

  /** Returns true if a new wave was queued */
  startNextWave(): boolean {
    if (!this.hasMoreWaves) return false
    this.waveIdx++
    const wave = this.waves[this.waveIdx]
    let t = this.elapsed + wave.preDelay
    for (const entry of wave.entries) {
      for (let i = 0; i < entry.count; i++) {
        this.pending.push({ enemy: entry.enemy, at: t, waveIdx: this.waveIdx })
        t += entry.spacing
      }
    }
    this.pending.sort((a, b) => a.at - b.at)
    return true
  }

  tick(dtMs: number): SpawnInfo[] {
    this.elapsed += dtMs
    const out: SpawnInfo[] = []
    while (this.pending.length > 0 && this.pending[0].at <= this.elapsed) {
      const p = this.pending.shift()!
      out.push({ enemy: p.enemy, waveIdx: p.waveIdx })
    }
    return out
  }
}
