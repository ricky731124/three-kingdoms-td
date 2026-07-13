import Phaser from 'phaser'
import { Enemy } from './Enemy'
import type { HeroCategory } from '../types'

// ── Cached textures for high-frequency siege effects ────────────────────────
// Rocks fire and shatter many times/second (especially during 龐統's rapid-fire
// ultimate); re-tessellating fresh Graphics per shot/hit was a measurable perf
// cost. Render each shape ONCE to a texture, then reuse it via Image (+tint for
// colour variety, +scale for size variety) — same pattern as the baked enemy
// rigs, just for projectiles/particles instead of characters.
const _lobRockTex = new Set<string>()
function ensureLobRockTexture(scene: Phaser.Scene, color: number): string {
  const key = `lobRock_${color.toString(16)}`
  if (_lobRockTex.has(key)) return key
  const g = scene.add.graphics()
  g.fillStyle(0x4a4038, 1); g.fillCircle(9, 9, 9)
  g.fillStyle(color, 1); g.fillCircle(6.6, 6.6, 4.8)
  g.lineStyle(1, 0x241f1a, 1); g.strokeCircle(9, 9, 9)
  const rt = scene.make.renderTexture({ x: 0, y: 0, width: 18, height: 18 }, false)
  rt.draw(g, 0, 0)
  rt.saveTexture(key)
  g.destroy()
  _lobRockTex.add(key)
  return key
}

let _shardTexReady = false
/** A generic angular stone-chip shape baked once at a reference size (6); callers
 *  scale the resulting Image up/down per instance instead of re-drawing. Exported
 *  so Tower.ts's meteor impact reuses the exact same cached texture. */
export function ensureShardTexture(scene: Phaser.Scene): string {
  if (!_shardTexReady) {
    const g = scene.add.graphics()
    g.fillStyle(0xffffff, 1)
    g.fillTriangle(2, 4.4, 14, 6.2, 8, 14)
    const rt = scene.make.renderTexture({ x: 0, y: 0, width: 20, height: 20 }, false)
    rt.draw(g, 0, 0)
    rt.saveTexture('rockShardTex')
    g.destroy()
    _shardTexReady = true
  }
  return 'rockShardTex'
}

// Cached crescent "slash" textures (thin-tipped curved swings, white→orange→red).
// A few variants + random scale/angle keep melee hits lively without per-hit cost.
let _slashReady = false
function ensureSlashTextures(scene: Phaser.Scene) {
  if (_slashReady || scene.textures.exists('slashfx0')) { _slashReady = true; return }
  // Wider arcs (larger span) → the swing wraps further out, like a big sweep.
  const variants = [
    { R: 60, span: 2.1, w: 19 },
    { R: 70, span: 1.8, w: 24 },
    { R: 54, span: 2.4, w: 15 }
  ]
  variants.forEach((v, idx) => {
    const size = (v.R + v.w) * 2 + 14
    const c = size / 2
    const g = scene.make.graphics({})
    const crescent = (width: number, col: number, alpha: number) => {
      const N = 30, outer: { x: number; y: number }[] = [], inner: { x: number; y: number }[] = []
      for (let i = 0; i <= N; i++) {
        const t = i / N
        const a = -v.span + t * 2 * v.span - Math.PI / 2
        const taper = Math.pow(Math.sin(Math.PI * t), 0.75)   // thin tips, fuller middle
        const ww = width * Math.max(0.1, taper)
        outer.push({ x: c + Math.cos(a) * (v.R + ww / 2), y: c + Math.sin(a) * (v.R + ww / 2) })
        inner.push({ x: c + Math.cos(a) * (v.R - ww / 2), y: c + Math.sin(a) * (v.R - ww / 2) })
      }
      g.fillStyle(col, alpha); g.fillPoints([...outer, ...inner.reverse()], true)
    }
    crescent(v.w + 9, 0xd21a08, 0.5)    // red outer glow
    crescent(v.w, 0xff7a1a, 0.92)       // orange body
    crescent(v.w * 0.5, 0xffe8b0, 1)    // hot white-yellow core
    g.generateTexture('slashfx' + idx, size, size); g.destroy()
  })
  _slashReady = true
}

export interface ProjectileOpts {
  damage: number
  splashRadius?: number
  stunChance?: number
  stunDuration?: number
  stunRadius?: number
  burnDps?: number
  burnDuration?: number
  poisonDps?: number
  poisonDuration?: number
  slowFactor?: number
  slowDuration?: number
  /** When true, applied slow can stack into a freeze (郭嘉 basic attack) */
  frostStacking?: boolean
  chainCount?: number
  chainRange?: number
  chainFalloff?: number
  /** Hit applies shock; if shockDuration unset, chain attacks still get a default 1s shock */
  shockDuration?: number
  shockBonus?: number
  /** Probability [0..1] a hit applies shock. Omit = always. */
  shockChance?: number
  /** Attacking hero's category — used by 呂布紅盾（對弓手/拋投減半傷害）。 */
  attackerCategory?: HeroCategory
  /** If true, projectile flies in a straight line and damages every enemy it touches */
  piercing?: boolean
  /** Damage multiplier per consecutive pierced enemy. Length = max enemies pierced. */
  piercingFalloff?: number[]
  /** Maximum travel distance — used by piercing for lifetime; ignored for homing */
  maxRange?: number
  /** Splash deals full damage anywhere inside splashRadius instead of the usual
   *  distance-based falloff (拋投職業 siege category: "整個範圍同傷", no falloff). */
  flatSplash?: boolean
  speed?: number
  color?: number
  /** Visual flavor */
  visual?: 'bullet' | 'fireball' | 'bolt' | 'arrow' | 'slash' | 'frost' | 'lob'
  /** Notified for each enemy hit by this projectile (or its chain/splash) */
  onHit?: (e: Enemy, killed: boolean) => void
  /** Origin tower position (used by slash visual) */
  origin?: { x: number; y: number }
  /** Render the slash as 典韋's ult crescent (big wide arc) instead of the basic lens. */
  slashCrescent?: boolean
  /** Damage multiplier applied when the hit enemy is currently stunned/frozen (太史慈). */
  stunnedMult?: number
}

export class Projectile {
  public alive = true
  private gfx: Phaser.GameObjects.GameObject & { x: number; y: number; destroy: () => void; rotation?: number }
  private trail?: Phaser.GameObjects.GameObject & { setPosition: (x: number, y: number) => any; destroy: () => void }
  private speed: number
  // Piercing state
  private pierceDir?: { nx: number; ny: number }
  private pierceTravelled = 0
  private pierceMaxDist = 0
  private pierceHit: Set<Enemy> = new Set()
  // Lob (parabolic) state: gfx/trail get a purely visual arc-height offset while
  // ground{X,Y} carry the real travel/hit-test position (like the other homing visuals).
  private groundX = 0
  private groundY = 0
  private lobTotalDist = 1
  private lobPeak = 60

  constructor(
    private scene: Phaser.Scene,
    private from: { x: number; y: number },
    private target: Enemy,
    private opts: ProjectileOpts,
    private allEnemies: Enemy[]
  ) {
    this.speed = opts.speed ?? 520
    const color = opts.color ?? 0xffe680
    const visual = opts.visual ?? 'bullet'

    if (visual === 'slash') {
      // Slash is instant - no traveling projectile. Damage applied on construction.
      this.gfx = scene.add.rectangle(-9999, -9999, 1, 1, 0, 0) as any
      this.performInstantSlash()
      return
    } else if (visual === 'fireball') {
      // an icon-like FLAME (pointed, layered), not a ball-with-a-ring. Drawn pointing
      // +x so the homing code rotates it to face travel.
      const g = scene.add.graphics()
      g.setPosition(from.x, from.y)
      const flame = (col: number, sx: number, sy: number) => {
        g.fillStyle(col, 1)
        g.fillPoints([{ x: 11 * sx, y: 0 }, { x: 3 * sx, y: -5 * sy }, { x: -4 * sx, y: -4 * sy }, { x: -7 * sx, y: 0 }, { x: -4 * sx, y: 4 * sy }, { x: 3 * sx, y: 5 * sy }], true)
      }
      flame(color, 1, 1)              // outer (tower colour)
      flame(0xff9a20, 0.72, 0.72)     // mid
      flame(0xffe25a, 0.42, 0.46)     // core
      this.gfx = g as any
    } else if (visual === 'frost') {
      const ball = scene.add.circle(from.x, from.y, 3, color, 1).setStrokeStyle(1, 0xffffff, 0.95)
      const halo = scene.add.circle(from.x, from.y, 6.5, 0x8fdfff, 0.5)
      this.gfx = ball as any
      this.trail = halo as any
    } else if (visual === 'bolt') {
      // A thin THREAD of lightning (not a fat block). Drawn pointing +x so the
      // homing code rotates it toward travel. Faint coloured glow + thin white core.
      const g = scene.add.graphics()
      g.setPosition(from.x, from.y)
      const jag = (w: number, c: number, a: number) => {
        g.lineStyle(w, c, a); g.beginPath()
        g.moveTo(-11, 0); g.lineTo(-5, -2.6); g.lineTo(1, 1.6); g.lineTo(7, -1.6); g.lineTo(13, 0)
        g.strokePath()
      }
      jag(3, color, 0.3)          // soft glow
      jag(1.4, 0xffffff, 1)       // thin white core
      this.gfx = g as any
    } else if (visual === 'arrow') {
      // Whole arrow drawn in ONE Graphics (absolute local coords, points +x) so
      // head/shaft/fletching always stay joined. Wind streaks trail off the tail.
      const g = scene.add.graphics()
      g.setPosition(from.x, from.y)
      g.lineStyle(1.3, 0xffffff, 0.45)                       // wind/speed streaks at the tail
      g.beginPath(); g.moveTo(-12, 0); g.lineTo(-30, 0); g.moveTo(-11, -2.2); g.lineTo(-24, -2.2); g.moveTo(-11, 2.2); g.lineTo(-26, 2.2); g.strokePath()
      g.fillStyle(color, 1)                                  // fletching (feathers)
      g.fillTriangle(-11, 0, -16, -4.5, -6, -1.4); g.fillTriangle(-11, 0, -16, 4.5, -6, 1.4)
      g.fillStyle(0x6b4a2f, 1); g.fillRect(-10, -1.1, 20, 2.2)   // shaft
      g.lineStyle(0.7, 0x2a1708, 1); g.strokeRect(-10, -1.1, 20, 2.2)
      g.fillStyle(0xd6dae2, 1); g.fillTriangle(10, -3.6, 10, 3.6, 20, 0)  // steel head, base joined at shaft end
      g.lineStyle(0.7, 0x1a1410, 1); g.strokeTriangle(10, -3.6, 10, 3.6, 20, 0)
      this.gfx = g as any
    } else if (visual === 'lob') {
      // Thrown stone on a parabolic arc: a tumbling rock + a ground shadow that
      // stays directly under it (shadow shrinks near the arc's apex for depth).
      // Sized up 1.5x from the original. Drawn from a cached texture (not fresh
      // Graphics) since siege heroes can fire several of these per second.
      const rock = scene.add.image(from.x, from.y, ensureLobRockTexture(scene, color))
      const shadow = scene.add.ellipse(from.x, from.y, 19.5, 8.25, 0x000000, 0.32)
      this.gfx = rock as any
      this.trail = shadow as any
      this.groundX = from.x; this.groundY = from.y
      const tp0 = target.position()
      this.lobTotalDist = Math.hypot(tp0.x - from.x, tp0.y - from.y) || 1
      this.lobPeak = Phaser.Math.Clamp(this.lobTotalDist * 0.32, 40, 130)
    } else {
      const dot = scene.add.circle(from.x, from.y, 5, color, 1).setStrokeStyle(1, 0xffffff, 0.8)
      const halo = scene.add.circle(from.x, from.y, 9, color, 0.25)
      this.gfx = dot as any
      this.trail = halo as any
    }
    ;(this.gfx as any).setDepth?.(20)
    ;(this.trail as any)?.setDepth?.(19)

    // Piercing setup: fix direction based on initial target position
    if (opts.piercing) {
      const tp = target.position()
      const dx = tp.x - from.x, dy = tp.y - from.y
      const d = Math.hypot(dx, dy) || 1
      this.pierceDir = { nx: dx / d, ny: dy / d }
      // Travel up to maxRange beyond starting point
      this.pierceMaxDist = (opts.maxRange ?? 300) * 1.2
      // Set rotation visually
      if ('rotation' in (this.gfx as any)) {
        ;(this.gfx as any).rotation = Math.atan2(this.pierceDir.ny, this.pierceDir.nx)
      }
      this.speed = opts.speed ?? 700  // Piercing projectile is faster by default
    }
  }

  update(dtMs: number) {
    if (!this.alive) return

    // Piercing: straight-line travel, damage all enemies touched
    if (this.opts.piercing && this.pierceDir) {
      const step = (this.speed * dtMs) / 1000
      this.gfx.x += this.pierceDir.nx * step
      this.gfx.y += this.pierceDir.ny * step
      this.pierceTravelled += step
      this.trail?.setPosition(this.gfx.x, this.gfx.y)

      // Hit-check all enemies within hit radius
      const hitRadius = 16
      const falloff = this.opts.piercingFalloff
      const maxHits = falloff ? falloff.length : Infinity
      for (const e of this.allEnemies) {
        if (!e.alive) continue
        if (this.pierceHit.has(e)) continue
        if (this.pierceHit.size >= maxHits) break
        const ep = e.position()
        const d = Math.hypot(ep.x - this.gfx.x, ep.y - this.gfx.y)
        if (d <= hitRadius + e.def.radius) {
          const hitIndex = this.pierceHit.size
          const mul = falloff ? (falloff[hitIndex] ?? 0) : 1
          this.pierceHit.add(e)
          if (mul <= 0) continue
          const dealt = e.applyDamage(this.dmgFor(e) * mul, this.opts.attackerCategory)
          this.applyHitEffects(e)
          this.opts.onHit?.(e, !e.alive && dealt > 0)
          this.spark(this.gfx.x, this.gfx.y, this.opts.color ?? 0xffe680)
        }
      }

      // Out of range or max hits → destroy
      if (this.pierceTravelled >= this.pierceMaxDist || this.pierceHit.size >= maxHits) {
        this.destroy()
      }
      return
    }

    // Homing: chase target
    if (!this.target.alive) {
      this.destroy()
      return
    }
    const tp = this.target.position()

    // Lob: ground{X,Y} track real position/hit-test; the rock's drawn position
    // gets an added sine arc height so it visibly arcs while the shadow stays put.
    if (this.opts.visual === 'lob') {
      const dx = tp.x - this.groundX
      const dy = tp.y - this.groundY
      const dist = Math.hypot(dx, dy)
      const step = (this.speed * dtMs) / 1000
      if (dist <= step + 2) {
        this.hit()
        return
      }
      const nx = dx / dist, ny = dy / dist
      this.groundX += nx * step
      this.groundY += ny * step
      const travelled = Math.max(0, this.lobTotalDist - dist)
      const progress = Phaser.Math.Clamp(travelled / this.lobTotalDist, 0, 1)
      const arcY = Math.sin(progress * Math.PI) * this.lobPeak
      this.gfx.x = this.groundX
      this.gfx.y = this.groundY - arcY
      if ('rotation' in (this.gfx as any)) {
        ;(this.gfx as any).rotation = ((this.gfx as any).rotation ?? 0) + dtMs * 0.018   // tumble
      }
      this.trail?.setPosition(this.groundX, this.groundY)
      ;(this.trail as any)?.setScale?.(1 - (arcY / this.lobPeak) * 0.35)
      return
    }

    const dx = tp.x - this.gfx.x
    const dy = tp.y - this.gfx.y
    const dist = Math.hypot(dx, dy)
    const step = (this.speed * dtMs) / 1000
    if (dist <= step + 2) {
      this.hit()
      return
    }
    const nx = dx / dist, ny = dy / dist
    this.gfx.x += nx * step
    this.gfx.y += ny * step
    if ('rotation' in (this.gfx as any)) {
      ;(this.gfx as any).rotation = Math.atan2(ny, nx)
    }
    this.trail?.setPosition(this.gfx.x, this.gfx.y)
  }

  private hit() {
    const tp = this.target.position()
    // Splash variant
    if (this.opts.splashRadius && this.opts.splashRadius > 0) {
      for (const e of this.allEnemies) {
        if (!e.alive) continue
        const ep = e.position()
        const d = Math.hypot(ep.x - tp.x, ep.y - tp.y)
        if (d <= this.opts.splashRadius) {
          const falloff = this.opts.flatSplash ? 1 : 1 - (d / this.opts.splashRadius) * 0.4
          const dealt = e.applyDamage(this.dmgFor(e) * falloff, this.opts.attackerCategory)
          this.applyHitEffects(e)
          this.opts.onHit?.(e, !e.alive && dealt > 0)
        }
      }
      this.flashImpact(tp.x, tp.y, this.opts.splashRadius, this.opts.color ?? 0xffe680)
      if (this.opts.visual === 'lob') this.spawnRockShards(tp.x, tp.y, this.opts.color ?? 0x8f8378)
    } else {
      const dealt = this.target.applyDamage(this.dmgFor(this.target), this.opts.attackerCategory)
      this.applyHitEffects(this.target)
      this.opts.onHit?.(this.target, !this.target.alive && dealt > 0)
      // Chain lightning
      if (this.opts.chainCount && this.opts.chainCount > 0) {
        this.chainTo(this.target, this.opts.damage, this.opts.chainCount, [this.target])
      }
    }
    this.destroy()
  }

  private chainTo(from: Enemy, lastDamage: number, remaining: number, alreadyHit: Enemy[]) {
    if (remaining <= 0) return
    const chainRange = this.opts.chainRange ?? 100
    const falloff = this.opts.chainFalloff ?? 0.7
    const fp = from.position()
    let best: Enemy | null = null
    let bestD = Infinity
    for (const e of this.allEnemies) {
      if (!e.alive || alreadyHit.includes(e)) continue
      const ep = e.position()
      const d = Math.hypot(ep.x - fp.x, ep.y - fp.y)
      if (d <= chainRange && d < bestD) {
        bestD = d
        best = e
      }
    }
    if (!best) return
    const nextDamage = lastDamage * falloff
    // Visual: lightning line
    this.drawLightning(fp, best.position(), this.opts.color ?? 0xc8a8ff)
    const dealt = best.applyDamage(nextDamage, this.opts.attackerCategory)
    this.applyHitEffects(best)
    this.opts.onHit?.(best, !best.alive && dealt > 0)
    alreadyHit.push(best)
    // Recurse after small delay
    this.scene.time.delayedCall(70, () => {
      if (best && best.alive) this.chainTo(best, nextDamage, remaining - 1, alreadyHit)
    })
  }

  private drawLightning(a: { x: number; y: number }, b: { x: number; y: number }, color: number) {
    const segs = 6
    const dx = (b.x - a.x) / segs, dy = (b.y - a.y) / segs
    const points: number[] = [a.x, a.y]
    for (let i = 1; i < segs; i++) {
      const px = a.x + dx * i + (Math.random() - 0.5) * 16
      const py = a.y + dy * i + (Math.random() - 0.5) * 16
      points.push(px, py)
    }
    points.push(b.x, b.y)
    const g = this.scene.add.graphics().setDepth(22)
    g.lineStyle(2.5, color, 1)
    g.beginPath()
    g.moveTo(points[0], points[1])
    for (let i = 2; i < points.length; i += 2) g.lineTo(points[i], points[i + 1])
    g.strokePath()
    g.lineStyle(5, color, 0.3)
    g.strokePath()
    this.scene.tweens.add({
      targets: g, alpha: 0, duration: 200, onComplete: () => g.destroy()
    })
  }

  private applyHitEffects(e: Enemy) {
    const o = this.opts
    if (o.stunChance && o.stunDuration && Math.random() < o.stunChance) {
      // AoE stun if stunRadius set, else single target
      if (o.stunRadius && o.stunRadius > 0) {
        const ep = e.position()
        for (const other of this.allEnemies) {
          if (!other.alive) continue
          const op = other.position()
          if (Math.hypot(op.x - ep.x, op.y - ep.y) <= o.stunRadius) {
            other.applyEffect({ kind: 'stun', remaining: o.stunDuration })
          }
        }
        // Visual ring at stun epicenter
        const ring = this.scene.add.circle(ep.x, ep.y, o.stunRadius, 0xfff200, 0)
          .setStrokeStyle(2, 0xfff200, 0.9).setDepth(20).setScale(0.4)
        this.scene.tweens.add({
          targets: ring, scale: 1, alpha: 0, duration: 380, onComplete: () => ring.destroy()
        })
      } else {
        e.applyEffect({ kind: 'stun', remaining: o.stunDuration })
      }
    }
    if (o.burnDps && o.burnDuration) {
      e.applyEffect({ kind: 'burn', remaining: o.burnDuration, data: { dps: o.burnDps } })
    }
    if (o.poisonDps && o.poisonDuration) {
      e.applyEffect({ kind: 'poison', remaining: o.poisonDuration, data: { dps: o.poisonDps } })
    }
    if (o.slowFactor !== undefined && o.slowDuration) {
      e.applyEffect({ kind: 'slow', remaining: o.slowDuration, data: { factor: o.slowFactor, ...(o.frostStacking ? { freezeStack: 1 } : {}) } })
    }
    // Shock application: explicit shockDuration takes priority; chain attacks default to 1s if not set.
    // shockChance (if set) gates it per hit — 夏侯淵普攻每命中一敵 20% 觸發「破甲」。
    if (o.shockDuration) {
      if (o.shockChance == null || Math.random() < o.shockChance) {
        e.applyEffect({ kind: 'shock', remaining: o.shockDuration, data: { bonus: o.shockBonus ?? 0.2 } })
      }
    } else if (o.chainCount) {
      e.applyEffect({ kind: 'shock', remaining: 1000, data: { bonus: 0.2 } })
    }
  }

  /** Base hit damage, ×stunnedMult when the enemy is currently controlled
   *  (stunned / frozen / slowed). Used by 太史慈. */
  private dmgFor(e: Enemy): number {
    const m = this.opts.stunnedMult
    return (m && (e.hasEffect('stun') || e.hasEffect('slow'))) ? this.opts.damage * m : this.opts.damage
  }

  private spark(x: number, y: number, color: number) {
    const s = this.scene.add.circle(x, y, 3, color, 1).setDepth(22)
    this.scene.tweens.add({
      targets: s, alpha: 0, scale: 2, duration: 220, onComplete: () => s.destroy()
    })
  }

  private flashImpact(x: number, y: number, r: number, color: number) {
    const ring = this.scene.add.circle(x, y, r, color, 0.35).setDepth(18)
    this.scene.tweens.add({
      targets: ring, alpha: 0, scale: 1.4, duration: 280, onComplete: () => ring.destroy()
    })
  }

  /** Rock shatter: a handful of angular stone chips fly outward + drift down and fade. */
  private spawnRockShards(x: number, y: number, color: number) {
    const key = ensureShardTexture(this.scene)
    for (let i = 0; i < 8; i++) {
      const ang = Math.random() * Math.PI * 2
      const dist = 14 + Math.random() * 22
      const size = 3 + Math.random() * 3
      const shard = this.scene.add.image(x, y, key).setDepth(23)
        .setTint(i % 2 === 0 ? color : 0x4a4038)
        .setScale(size / 6)
        .setRotation(Math.random() * Math.PI * 2)
      this.scene.tweens.add({
        targets: shard,
        x: x + Math.cos(ang) * dist,
        y: y + Math.sin(ang) * dist + 6,   // slight downward drift for a gravity feel
        rotation: shard.rotation + (Math.random() - 0.5) * 4,
        alpha: 0,
        duration: 320 + Math.random() * 160,
        ease: 'Cubic.easeOut',
        onComplete: () => shard.destroy()
      })
    }
  }

  /** Instant melee slash — apply damage immediately, spawn visual arc, mark this projectile dead */
  private performInstantSlash() {
    const target = this.target
    const tp = target.position()
    const origin = this.opts.origin ?? this.from
    // Spawn slash arc visual at target position (crescent for 典韋's ult)
    this.spawnSlashArc(origin, tp, this.opts.color ?? 0xffeecc, this.opts.slashCrescent)

    // Apply damage with full effect chain (splash + onHit, etc.)
    if (this.opts.splashRadius && this.opts.splashRadius > 0) {
      for (const e of this.allEnemies) {
        if (!e.alive) continue
        const ep = e.position()
        const d = Math.hypot(ep.x - tp.x, ep.y - tp.y)
        if (d <= this.opts.splashRadius) {
          const falloff = 1 - (d / this.opts.splashRadius) * 0.4
          const dealt = e.applyDamage(this.opts.damage * falloff, this.opts.attackerCategory)
          this.applyHitEffects(e)
          this.opts.onHit?.(e, !e.alive && dealt > 0)
        }
      }
    } else {
      const dealt = target.applyDamage(this.opts.damage, this.opts.attackerCategory)
      this.applyHitEffects(target)
      this.opts.onHit?.(target, !target.alive && dealt > 0)
    }
    // Schedule destroy on next tick (alive=false → cleaned up)
    this.scene.time.delayedCall(0, () => this.destroy())
  }

  private spawnSlashArc(from: { x: number; y: number }, to: { x: number; y: number }, _color: number, crescent = false) {
    const s = this.scene
    const dx = to.x - from.x, dy = to.y - from.y
    const dist = Math.hypot(dx, dy)
    const angle = Math.atan2(dy, dx)
    if (crescent) {
      // 典韋「神鬼亂舞」ult 劍氣: large, wide-arc cached crescent (white→orange→red).
      ensureSlashTextures(s)
      const img = s.add.image(to.x, to.y, 'slashfx' + Math.floor(Math.random() * 3)).setDepth(23).setAlpha(0.96)
      // Follow the SAME designed swing angle as the basic slash lens (below), only
      // a tiny ±0.11rad jitter so successive sweeps aren't carbon copies. Length
      // variety comes from the random scale, NOT from a random angle. flipY mirrors
      // the crescent's curvature so it bulges the same way as the drawn slash arc
      // (without it the arc curved the exact opposite way).
      img.rotation = (angle - Math.PI / 2 + 0.7) + (Math.random() - 0.5) * 0.22
      img.setFlipY(true)
      const sc = 0.95 + Math.random() * 0.45   // ≥1.5× the basic hit; sweeps wide
      img.setScale(sc)
      s.tweens.add({
        targets: img, alpha: 0, scaleX: sc * 1.4, scaleY: sc * 1.4,
        duration: 320, ease: 'Cubic.easeOut', onComplete: () => img.destroy()
      })
    } else {
      // Basic melee slash (張飛 & 典韋 普攻): red blade-cut lens.
      const slashLen = Math.max(82, Math.min(132, dist * 1.1))
      const rot = angle - Math.PI / 2 + 0.7
      const lens = (L: number, w: number, col: number, alpha: number, depth: number) => {
        const g = s.add.graphics().setDepth(depth)
        g.fillStyle(col, alpha)
        g.fillPoints([
          { x: -L / 2, y: 0 }, { x: -L * 0.16, y: -w }, { x: L * 0.16, y: -w },
          { x: L / 2, y: 0 }, { x: L * 0.16, y: w }, { x: -L * 0.16, y: w }
        ], true)
        g.setPosition(to.x, to.y); g.rotation = rot
        return g
      }
      const glow = lens(slashLen + 14, 8, 0x8b1a08, 0.30, 21)
      const blade = lens(slashLen + 4, 4, 0xff3b2e, 0.9, 22)
      const core = lens(slashLen, 1.6, 0xffe2da, 1, 23)
      s.tweens.add({
        targets: [glow, blade, core], alpha: 0, scaleX: 1.5, duration: 340,
        ease: 'Cubic.easeOut', onComplete: () => { glow.destroy(); blade.destroy(); core.destroy() }
      })
    }
    // (Removed the thin attacker→target red line — it slashed across the hero's
    //  body and read as an ugly stray line. The blade-cut lens + sparks below are
    //  the actual on-enemy hit effect and stay.)
    // Red impact sparks
    for (let i = 0; i < 7; i++) {
      const ang = Math.random() * Math.PI * 2
      const dd = 16 + Math.random() * 18
      const spark = s.add.rectangle(to.x, to.y, 2.5, 8, 0xff5a44, 1).setDepth(24)
      spark.rotation = ang
      s.tweens.add({
        targets: spark,
        x: to.x + Math.cos(ang) * dd,
        y: to.y + Math.sin(ang) * dd,
        alpha: 0,
        duration: 300 + Math.random() * 140,
        onComplete: () => spark.destroy()
      })
    }
  }

  destroy() {
    this.alive = false
    this.gfx.destroy()
    this.trail?.destroy()
  }
}
