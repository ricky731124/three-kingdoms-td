import Phaser from 'phaser'
import type { EnemyDef, StatusEffect, HeroCategory } from '../types'
import { PathManager } from '../systems/PathManager'
import { ENEMY_RIGS, type Rig } from './rigs'
import { getMods } from '../systems/modifiers'
import { prefs } from '../systems/prefs'

const EFFECT_VISUAL: Record<StatusEffect['kind'], { icon: string; tint: number }> = {
  stun:   { icon: '★', tint: 0xfff200 },
  slow:   { icon: '❄', tint: 0x6cc8ff },
  burn:   { icon: '🔥', tint: 0xff7733 },
  poison: { icon: '☠', tint: 0x66dd66 },
  shock:  { icon: '⚡', tint: 0xc8a8ff }
}

// Status row above the HP bar — shows every active effect at a glance, all the
// same size. slow/burn keep the original emoji; stun = thin yellow spinning ring;
// poison = purple skull; shock (加傷/破甲) = coloured cracked shield.
const STATUS_ORDER: StatusEffect['kind'][] = ['stun', 'slow', 'burn', 'poison', 'shock']
const ICON_OUTLINE = 0x16131a

/** Build one status icon. Returns the display node and, for stun, the graphics to spin. */
function buildStatusNode(scene: Phaser.Scene, kind: StatusEffect['kind']): { node: any; spin?: Phaser.GameObjects.Graphics } {
  if (kind === 'slow') return { node: scene.add.text(0, 0, '❄', { fontSize: '15px' }).setOrigin(0.5) }
  if (kind === 'burn') return { node: scene.add.text(0, 0, '🔥', { fontSize: '14px' }).setOrigin(0.5) }
  const g = scene.add.graphics()
  if (kind === 'stun') {
    // thin yellow ring with a gap (spins)
    g.lineStyle(1.6, 0xffd11a, 1)
    g.beginPath(); g.arc(0, 0, 5, Phaser.Math.DegToRad(35), Phaser.Math.DegToRad(305)); g.strokePath()
    g.fillStyle(0xffd11a, 1); g.fillCircle(5 * Math.cos(Phaser.Math.DegToRad(35)), 5 * Math.sin(Phaser.Math.DegToRad(35)), 1.5)
    return { node: g, spin: g }
  }
  if (kind === 'poison') {
    // purple skull
    const P = 0xb15cff
    g.fillStyle(P, 1); g.lineStyle(1, ICON_OUTLINE, 1)
    g.fillCircle(0, -1, 4.8); g.strokeCircle(0, -1, 4.8)
    g.fillRoundedRect(-3, 2.4, 6, 3.6, 1.2); g.strokeRoundedRect(-3, 2.4, 6, 3.6, 1.2)
    g.fillStyle(ICON_OUTLINE, 1)
    g.fillCircle(-1.9, -1.4, 1.3); g.fillCircle(1.9, -1.4, 1.3); g.fillTriangle(-0.8, 0.8, 0.8, 0.8, 0, 2.4)
    return { node: g }
  }
  // shock = cracked steel shield (加傷 / 破甲)
  const pts = [{ x: 0, y: -6 }, { x: 5.2, y: -3.5 }, { x: 5.2, y: 1.6 }, { x: 0, y: 6.6 }, { x: -5.2, y: 1.6 }, { x: -5.2, y: -3.5 }]
  g.fillStyle(0x8fc0ff, 1); g.fillPoints(pts, true)
  g.lineStyle(1, ICON_OUTLINE, 1); g.strokePoints(pts, true)
  g.lineStyle(1.5, 0x274063, 1)
  g.beginPath(); g.moveTo(0, -5); g.lineTo(-1.7, -1.4); g.lineTo(1.5, 1); g.lineTo(-0.7, 5.6); g.strokePath()
  return { node: g }
}

export class Enemy {
  public progress = 0
  public alive = true
  public reachedEnd = false
  public hp: number
  public maxHp: number
  public container: Phaser.GameObjects.Container
  private body?: Phaser.GameObjects.Image
  private rig?: Rig
  private facing: 1 | -1 = 1
  private lastX = 0
  private lastY = 0
  private bodyOverlay: Phaser.GameObjects.Arc  // For status tinting
  private hpBarBg: Phaser.GameObjects.Rectangle
  private hpBar: Phaser.GameObjects.Rectangle
  private hpText: Phaser.GameObjects.Text
  private statusRow!: Phaser.GameObjects.Container
  private statusIcons!: Record<string, any>
  private stunRing!: Phaser.GameObjects.Graphics
  private effects: StatusEffect[] = []
  // Healer timer
  private healTimer = 0
  /** Scaled armor (base × wave growth), used by damage formula */
  public armor: number
  // ── Boss abilities (華雄 頑強勇武 / 呂布 戰神無雙) ──
  /** White absorb-shield HP (華雄) — soaks damage before HP. */
  private shieldHp = 0
  private shieldMax = 0
  /** Red damage-reduction shield remaining (呂布) — halves 弓手/拋投傷害 while > 0. */
  private redShieldRemaining = 0
  /** Counts up to the 10s ability cadence. */
  private abilityTimer = 0
  /** 華雄 post-shield speed surge (5s window). */
  private boosting = false
  private boostElapsed = 0
  private shieldBubble?: Phaser.GameObjects.Arc
  private redBubble?: Phaser.GameObjects.Arc
  private shieldBar?: Phaser.GameObjects.Rectangle

  constructor(
    private scene: Phaser.Scene,
    public def: EnemyDef,
    private path: PathManager,
    private getAllEnemies: () => Enemy[] = () => [],
    scale: { hpMul: number; armorMul: number } = { hpMul: 1, armorMul: 1 }
  ) {
    this.hp = Math.round(def.hp * scale.hpMul)
    this.maxHp = this.hp
    this.armor = Math.round((def.armor ?? 0) * scale.armorMul)

    const start = path.positionAt(0)
    this.lastX = start.x
    this.lastY = start.y
    this.container = scene.add.container(start.x, start.y)
    // Visual: a rigged side-view character if one exists for this id, else the
    // legacy circular SVG sprite.
    const rigBuilder = ENEMY_RIGS[def.id]
    let visual: Phaser.GameObjects.GameObject
    if (rigBuilder) {
      this.rig = rigBuilder(scene, def.color)
      // Foot enemies share a uniform footman-class size; bosses/mini-bosses
      // (tagged) scale up with their hit radius so they clearly tower over mobs.
      // Each boss can tune its own coefficient (rigScale), default 0.77.
      this.rig.container.setScale(def.tag ? (def.radius / 14) * (def.rigScale ?? 0.77) : 0.85)
      visual = this.rig.container
    } else {
      const dispSize = def.radius * 2.4
      this.body = scene.add.image(0, 0, `enemy_${def.id}`).setDisplaySize(dispSize, dispSize)
      visual = this.body
    }
    // Overlay circle for status tinting (semi-transparent on top)
    this.bodyOverlay = scene.add.circle(0, 0, def.radius, def.color, 0)
    // HP bar sits ABOVE the head (rigged sprites are much taller than the old
    // circle, so the bar used to cover the face). A little transparency keeps it
    // from fully blocking a tower placed behind it.
    const barW = Math.max(36, def.radius * 2.5)
    // Place the bar above the head, scaled with the sprite so big bosses don't
    // get their face covered by it.
    const rigScale = def.tag ? (def.radius / 14) * (def.rigScale ?? 0.77) : 0.85
    const barY = this.rig ? -Math.round(48 * rigScale) - 4 : -def.radius - 10
    this.hpBarBg = scene.add.rectangle(0, barY, barW, 5, 0x000000, 0.5)
    this.hpBar = scene.add.rectangle(0, barY, barW, 5, 0x2ecc71, 0.92)
    this.hpText = scene.add.text(0, barY - 10, '', {
      fontSize: '10px', color: '#ffffff', fontStyle: 'bold',
      stroke: '#000000', strokeThickness: 3,
      fontFamily: 'monospace'
    }).setOrigin(0.5).setAlpha(0.9)

    // Unified status row (all effects, same size, white) above the HP number.
    this.statusRow = scene.add.container(0, barY - 23)
    this.statusIcons = {}
    for (const k of STATUS_ORDER) {
      const { node, spin } = buildStatusNode(scene, k)
      node.setVisible(false)
      if (spin) this.stunRing = spin
      this.statusIcons[k] = node
      this.statusRow.add(node)
    }

    this.container.add([visual, this.bodyOverlay, this.hpBarBg, this.hpBar, this.hpText, this.statusRow])
    this.container.setDepth(10)

    // Boss name label (the character's name, e.g. 華雄), above the status row.
    if (def.tag) {
      const tagColor = def.tag === 'Boss' ? '#ffd700' : '#ff8855'
      const tag = scene.add.text(0, barY - 35, def.name, {
        fontSize: '12px',
        color: tagColor,
        fontStyle: 'bold',
        stroke: '#000', strokeThickness: 3
      }).setOrigin(0.5)
      this.container.add(tag)

      // Boss shield visuals (hidden until an ability grants one).
      // A protective bubble wrapping the body: white = absorb shield (華雄),
      // red = damage-reduction shield (呂布). Plus a thin white shield-bar riding
      // just above the HP bar so the remaining absorb amount is readable.
      const bubbleY = Math.round(barY * 0.5)          // ≈ torso, between bar (top) and feet (0)
      const bubbleR = Math.max(24, def.radius * 1.55)
      this.shieldBubble = scene.add.circle(0, bubbleY, bubbleR, 0xffffff, 0.10)
        .setStrokeStyle(3, 0xffffff, 0.9).setVisible(false)
      this.redBubble = scene.add.circle(0, bubbleY, bubbleR, 0xff4444, 0.10)
        .setStrokeStyle(3, 0xff5a5a, 0.95).setVisible(false)
      // 白色護盾條：緊貼在主血條「下方」，置左對齊；滿盾＝主血條的 1/10 長度
      // （因護盾＝10% 最大生命），依剩餘量縮短。origin 置左 → 由左往右畫。
      this.shieldBar = scene.add.rectangle(-barW / 2, barY + 6, 1, 4, 0xffffff, 0.95).setOrigin(0, 0.5).setVisible(false)
      this.container.add([this.shieldBubble, this.redBubble, this.shieldBar])
    }

    this.refreshHpBar()
  }

  /** Discrete hit damage. Returns actual damage dealt (after shock bonus + armor +
   *  shields). `sourceCategory` = the attacking hero's role, used by 呂布 紅盾. */
  applyDamage(amount: number, sourceCategory?: HeroCategory): number {
    if (!this.alive) return 0
    const shock = this.effects.find(e => e.kind === 'shock')
    const bonus = shock ? (shock.data?.bonus ?? 0.2) : 0
    const raw = amount * (1 + bonus)
    let actual = Math.max(1, raw - this.armor) // flat armor reduction, floor 1
    // 呂布 戰神無雙 紅盾：對「弓手/拋投實際造成的血量」-50%（扣防後再減半）。
    if (this.redShieldRemaining > 0 && (sourceCategory === 'archer' || sourceCategory === 'siege')) actual *= 0.5
    // 華雄 白盾先吸收，溢出才進血量。
    if (this.shieldHp > 0) {
      const absorbed = Math.min(this.shieldHp, actual)
      this.shieldHp -= absorbed
      actual -= absorbed
      this.refreshShieldVisual()
    }
    this.hp -= actual
    if (this.hp <= 0) { this.hp = 0; this.alive = false }
    this.refreshHpBar()
    this.flashDamage()
    return actual
  }

  /**
   * Continuous damage-over-time. dps is per-SECOND; armor is applied once per
   * second (not per frame), so the effective rate is max(1, dps - armor) and is
   * frame-rate independent. Fixes the old bug where per-frame flooring made DoT
   * deal ~60 dps while ignoring armor.
   */
  private applyDotDamage(dps: number, dtMs: number) {
    if (!this.alive) return
    const shock = this.effects.find(e => e.kind === 'shock')
    const bonus = shock ? (shock.data?.bonus ?? 0.2) : 0
    const effDps = Math.max(1, dps * (1 + bonus) - this.armor)
    this.hp -= effDps * (dtMs / 1000)
    if (this.hp <= 0) { this.hp = 0; this.alive = false }
    this.refreshHpBar()
  }

  applyEffect(effect: StatusEffect) {
    // Global「負面狀態時長」mult (rogue reward). Extends duration only; DoT dps
    // lives in data and is left untouched, so total burn damage rises as intended.
    const durMult = getMods().statusDurationMult
    if (durMult !== 1) effect = { ...effect, remaining: effect.remaining * durMult }
    // Frost stacking: a basic frost attack (freezeStack flag) on an already-slowed,
    // not-yet-frozen enemy freezes it (1s stun). 郭嘉's signature「疊兩層緩速即冰凍」.
    // The ultimate applies slow WITHOUT the flag, so it won't spam-freeze.
    if (effect.kind === 'slow' && effect.data?.freezeStack && this.hasEffect('slow') && !this.hasEffect('stun')) {
      this.applyEffect({ kind: 'stun', remaining: 1000 })
      this.spawnFreezeBurst()
    }
    const existing = this.effects.find(e => e.kind === effect.kind)
    if (existing) {
      existing.remaining = Math.max(existing.remaining, effect.remaining)
      if (effect.data) existing.data = { ...existing.data, ...effect.data }
    } else {
      this.effects.push({ ...effect, data: effect.data ? { ...effect.data } : undefined })
    }
    this.spawnEffectBurst(effect.kind)
  }

  private spawnFreezeBurst() {
    // Icy snowflake-style ring to telegraph the freeze
    const ring = this.scene.add.circle(this.container.x, this.container.y, this.def.radius + 10, 0x9fe8ff, 0)
      .setStrokeStyle(3, 0xbfefff, 1).setDepth(13).setScale(0.3)
    this.scene.tweens.add({ targets: ring, scale: 1.5, alpha: 0, duration: 380, onComplete: () => ring.destroy() })
  }

  hasEffect(kind: StatusEffect['kind']): boolean {
    return this.effects.some(e => e.kind === kind)
  }

  // ── Boss abilities ─────────────────────────────────────────────────────
  /** Every 10s: 華雄 refreshes a 10%-maxHP white shield (no stacking, just reset)
   *  and surges its speed for 5s; 呂布 raises an 8s red damage-reduction shield. */
  private updateBossAbility(dtMs: number) {
    if (this.def.id === 'xiahuxiong') {
      this.abilityTimer += dtMs
      if (this.abilityTimer >= 10000) {
        this.abilityTimer -= 10000
        this.grantShield(0.10)            // 白盾 = 10% 最大生命（重建，不疊加）
        this.boosting = true; this.boostElapsed = 0
        this.spawnAbilityText('頑強勇武', '#ffffff')
      }
      if (this.boosting) {
        this.boostElapsed += dtMs
        if (this.boostElapsed >= 5000) this.boosting = false
      }
    } else if (this.def.id === 'lubu') {
      this.abilityTimer += dtMs
      if (this.abilityTimer >= 10000) {
        this.abilityTimer -= 10000
        this.redShieldRemaining = 5000     // 紅盾 5 秒
        this.spawnAbilityText('戰神無雙', '#ff8a8a')
      }
      if (this.redShieldRemaining > 0) this.redShieldRemaining -= dtMs
    }
    this.refreshShieldVisual()
  }

  private grantShield(frac: number) {
    this.shieldMax = Math.round(this.maxHp * frac)
    this.shieldHp = this.shieldMax
    this.refreshShieldVisual()
  }

  private refreshShieldVisual() {
    if (this.shieldBar) {
      const on = this.shieldHp > 0 && this.shieldMax > 0
      this.shieldBar.setVisible(on)
      if (on) {
        const barW = Math.max(36, this.def.radius * 2.5)
        // 滿盾長度 = 主血條 1/10；剩餘比例再縮放（origin 置左，x 固定）。
        this.shieldBar.width = barW * 0.1 * (this.shieldHp / this.shieldMax)
      }
    }
    this.shieldBubble?.setVisible(this.shieldHp > 0)
    this.redBubble?.setVisible(this.redShieldRemaining > 0)
  }

  private spawnAbilityText(text: string, color: string) {
    const t = this.scene.add.text(this.container.x, this.container.y - this.def.radius - 30, text, {
      fontSize: '15px', color, fontStyle: 'bold', stroke: '#000', strokeThickness: 4
    }).setOrigin(0.5).setDepth(30)
    this.scene.tweens.add({ targets: t, y: t.y - 22, alpha: 0, duration: 1100, ease: 'Cubic.easeOut', onComplete: () => t.destroy() })
  }

  position(): { x: number; y: number } {
    return { x: this.container.x, y: this.container.y }
  }

  update(dtMs: number) {
    if (!this.alive) return

    // Boss special abilities (華雄 shield+surge / 呂布 red shield), on a 10s cadence.
    if (this.def.tag) this.updateBossAbility(dtMs)

    // DoT — armor applied per-second, frame-rate independent
    for (const e of this.effects) {
      if ((e.kind === 'burn' || e.kind === 'poison') && e.data) {
        this.applyDotDamage(e.data.dps ?? 0, dtMs)
        if (!this.alive) return
      }
    }

    // Healer behavior — heal nearby alive enemies (excluding self)
    if (this.def.healPerTick && this.def.healInterval) {
      this.healTimer += dtMs
      if (this.healTimer >= this.def.healInterval) {
        this.healTimer -= this.def.healInterval
        this.healNearby()
      }
    }

    // Tick down effects
    for (let i = this.effects.length - 1; i >= 0; i--) {
      this.effects[i].remaining -= dtMs
      if (this.effects[i].remaining <= 0) this.effects.splice(i, 1)
    }

    const stunned = this.hasEffect('stun')
    let speedMul = 1
    const slow = this.effects.find(e => e.kind === 'slow')
    if (slow) speedMul *= (slow.data?.factor ?? 0.5)
    // 華雄 頑強勇武 移速激增：第1~3秒 ×2、第4秒 ×1.5、第5秒起恢復（平滑收尾）。
    if (this.boosting) {
      const t = this.boostElapsed
      speedMul *= t < 3000 ? 2 : t < 4000 ? 1.5 : 1
    }

    if (!stunned) {
      const delta = (this.def.speed * speedMul * getMods().enemySpeedMult * dtMs) / 1000
      this.progress += delta / this.path.length
      if (this.progress >= 1) {
        this.progress = 1
        this.reachedEnd = true
        this.alive = false
      }
    }

    const p = this.path.positionAt(this.progress)
    this.container.setPosition(p.x, p.y)

    // Orient by travel vector. Rigs with front/back templates (setDirection)
    // switch view on vertical moves; others just flip left/right.
    if (this.rig) {
      const dx = p.x - this.lastX
      const dy = p.y - this.lastY
      if (this.rig.setDirection) {
        this.rig.setDirection(dx, dy)
      } else if (Math.abs(dx) > 0.05) {
        const dir: 1 | -1 = dx > 0 ? 1 : -1
        if (dir !== this.facing) { this.facing = dir; this.rig.setFacing(dir) }
      }
    }
    this.lastX = p.x
    this.lastY = p.y

    // Unified status row: show every active effect as a same-size white icon,
    // packed and centred above the HP bar. Stun's ring spins.
    const active = STATUS_ORDER.filter(k => this.hasEffect(k))
    const gap = 13
    const startX = -(active.length - 1) * gap / 2
    for (const k of STATUS_ORDER) {
      const ic = this.statusIcons[k]
      const idx = active.indexOf(k)
      if (idx >= 0) { ic.setVisible(true); ic.x = startX + idx * gap } else ic.setVisible(false)
    }
    if (stunned) this.stunRing.angle = (this.stunRing.angle + dtMs * 0.4) % 360

    // Status indication is now icon-only (above head). No body tint to avoid visual clutter.
    this.bodyOverlay.setFillStyle(0xffffff, 0)
    ;(this.rig?.container ?? this.body)?.setAlpha(stunned ? 0.55 : 1)
  }

  private healNearby() {
    const all = this.getAllEnemies()
    const r = this.def.healRadius ?? 90
    const amount = this.def.healPerTick ?? 5
    const pos = this.position()
    let healed = false
    for (const e of all) {
      if (e === this || !e.alive) continue
      if (e.hp >= e.maxHp) continue
      const ep = e.position()
      if (Math.hypot(ep.x - pos.x, ep.y - pos.y) <= r) {
        e.hp = Math.min(e.maxHp, e.hp + amount)
        e.refreshHpBar()
        // Small green plus visual on healed
        const plus = this.scene.add.text(ep.x, ep.y - 10, `+${amount}`, {
          fontSize: '11px', color: '#5dde7a', fontStyle: 'bold'
        }).setOrigin(0.5).setDepth(20)
        this.scene.tweens.add({
          targets: plus, y: ep.y - 30, alpha: 0, duration: 700, onComplete: () => plus.destroy()
        })
        healed = true
      }
    }
    if (healed) {
      // Healing ring on self
      const ring = this.scene.add.circle(pos.x, pos.y, r, 0x27ae60, 0)
        .setStrokeStyle(2, 0x66dd66, 0.7).setDepth(11).setScale(0.4)
      this.scene.tweens.add({
        targets: ring, scale: 1, alpha: 0, duration: 600, onComplete: () => ring.destroy()
      })
    }
  }

  private flashDamage() {
    const flash = this.scene.add.circle(this.container.x, this.container.y, this.def.radius + 2, 0xffffff, 0.7)
      .setDepth(11)
    this.scene.tweens.add({
      targets: flash, alpha: 0, scale: 1.4, duration: 130, onComplete: () => flash.destroy()
    })
  }

  private spawnEffectBurst(kind: StatusEffect['kind']) {
    const v = EFFECT_VISUAL[kind]
    const ring = this.scene.add.circle(this.container.x, this.container.y, this.def.radius + 6, v.tint, 0)
      .setStrokeStyle(2, v.tint, 1).setDepth(12).setScale(0.4)
    this.scene.tweens.add({
      targets: ring, scale: 1.4, alpha: 0, duration: 280, onComplete: () => ring.destroy()
    })
  }

  private refreshHpBar() {
    const pct = Math.max(0, this.hp / this.maxHp)
    const barW = Math.max(36, this.def.radius * 2.5)
    this.hpBar.width = barW * pct
    this.hpBar.x = -barW / 2 + (barW * pct) / 2
    const c = pct > 0.5 ? 0x2ecc71 : pct > 0.25 ? 0xf1c40f : 0xe74c3c
    this.hpBar.fillColor = c
    this.hpText.setText(`${Math.ceil(this.hp)}/${this.maxHp}`)
    this.hpText.setVisible(prefs.hpNumbers())
  }

  /** Re-apply the「血條數值」preference (called when the player toggles it mid-run). */
  applyHpPref() { this.hpText.setVisible(prefs.hpNumbers()) }

  destroy() {
    this.rig?.destroy()
    this.container.destroy()
  }
}
