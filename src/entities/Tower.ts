import Phaser from 'phaser'
import type { HeroDef } from '../types'
import { GAME_W, GAME_MAP_H } from '../config'
import { Enemy } from './Enemy'
import { Projectile, ensureShardTexture } from './Projectile'
import { HERO_RIGS, type Rig } from './rigs'
import { getMods } from '../systems/modifiers'
import { audio, type Sfx } from '../systems/audio'

export class Tower {
  public level = 0 // 0..2
  public energy = 0
  /** Ultimate energy only regenerates once the battle has started (first wave). */
  public energyActive = false
  public selected = false
  public damageMul = 1 // terrain attack bonus (e.g. 1.2 on mountain/bush)
  private cooldown = 0
  /** After a CAST-type ultimate, suppress basic attacks for this long so the ult
   *  animation plays out fully (attack-based ults 典韋/夏侯淵 are exempt). ms. */
  private ultLock = 0
  /** Heroes whose ultimate IS basic-attacking (must keep firing during the ult). */
  private static ATTACK_ULTS = new Set(['dianwei', 'xiahouyuan', 'pangtong'])
  /** Berserk: temporary override of attackInterval; ms remaining */
  private berserkRemaining = 0
  private berserkInterval = 0
  /** While > 0, pickTarget() picks a random in-range enemy instead of the usual "furthest along" (龐統 連環落石). */
  private randomTargetRemaining = 0
  /** For preferUnmarkedTarget: track which enemies this tower has hit */
  private attackedTargets: WeakSet<Enemy> = new WeakSet()
  private container: Phaser.GameObjects.Container
  private base: Phaser.GameObjects.Image
  private rig?: Rig
  private facing: 1 | -1 = 1
  private baseScale = 1
  private selectionRing: Phaser.GameObjects.Arc
  private levelBadgeBg: Phaser.GameObjects.Arc
  private levelText: Phaser.GameObjects.Text
  private rangeRing: Phaser.GameObjects.Arc
  private energyBarBg: Phaser.GameObjects.Rectangle
  private energyBar: Phaser.GameObjects.Rectangle
  private nameLabel: Phaser.GameObjects.Text

  constructor(
    private scene: Phaser.Scene,
    public def: HeroDef,
    public x: number,
    public y: number,
    public tileKey: string,
    private projectiles: Projectile[],
    private getEnemies: () => Enemy[]
  ) {
    this.container = scene.add.container(x, y).setDepth(15)
    this.rangeRing = scene.add.circle(0, 0, this.stats.range, def.color, 0.08)
      .setStrokeStyle(1, def.color, 0.5)
      .setVisible(false)
    this.selectionRing = scene.add.circle(0, 0, 24, 0xfff200, 0)
      .setStrokeStyle(3, 0xfff200, 0)
    this.base = scene.add.image(0, 0, `portrait_${def.id}`).setDisplaySize(40, 40)
    this.baseScale = this.base.scale
    // Rigged side-view hero: keep the portrait as an invisible click target and
    // render the animated character instead.
    const rigBuilder = HERO_RIGS[def.id]
    if (rigBuilder) {
      this.rig = rigBuilder(scene, def.color)
      this.rig.container.setScale(0.8)
      this.base.setAlpha(0)
    }
    // Level tag: plain white, slightly transparent, no background; sits to the
    // right above the energy bar so the bar never covers it.
    this.levelBadgeBg = scene.add.circle(0, 0, 0.01, 0x000000, 0)   // (kept for layout; invisible)
    this.levelText = scene.add.text(19, 13, '', {
      fontSize: '10px',
      color: '#ffffff',
      fontStyle: 'bold',
      stroke: '#000000', strokeThickness: 2
    }).setOrigin(0.5).setAlpha(0.82)
    this.energyBarBg = scene.add.rectangle(0, 24, 36, 4, 0x000000, 0.7)
    this.energyBar = scene.add.rectangle(-18, 24, 0, 4, 0x9b59b6, 1).setOrigin(0, 0.5)
    // Small, light hero name label under the tower for easy identification
    this.nameLabel = scene.add.text(0, 34, def.name, {
      fontSize: '10px',
      color: '#d9c9a8',
      stroke: '#1a1410',
      strokeThickness: 2
    }).setOrigin(0.5).setAlpha(0.75)
    this.container.add([
      this.rangeRing, this.selectionRing, this.base,
      ...(this.rig ? [this.rig.container] : []),
      this.levelBadgeBg, this.levelText,
      this.energyBarBg, this.energyBar, this.nameLabel
    ])
    this.refreshLevelText()

    this.base.setInteractive({ useHandCursor: true })
  }

  setDamageMul(m: number) { this.damageMul = m }

  /** Effective damage for this level including terrain bonus + global mode/rogue mult. */
  get effectiveDamage(): number { return this.def.levels[this.level].damage * this.damageMul * getMods().heroDamageMult }

  get stats() { return this.def.levels[this.level] }
  get isMaxLevel() { return this.level >= this.def.levels.length - 1 }
  get upgradeCost(): number {
    return this.isMaxLevel ? 0 : this.def.levels[this.level].upgradeCost
  }
  get sellValue(): number {
    let invested = this.def.cost
    for (let i = 0; i < this.level; i++) invested += this.def.levels[i].upgradeCost
    return Math.floor(invested * 0.6)
  }

  showRange(show: boolean) { this.rangeRing.setVisible(show) }
  setSelected(sel: boolean) {
    this.selected = sel
    this.showRange(sel)
    this.selectionRing.setStrokeStyle(3, 0xfff200, sel ? 1 : 0)
  }

  baseObject(): Phaser.GameObjects.Image { return this.base }

  upgrade(): boolean {
    if (this.isMaxLevel) return false
    this.level++
    this.rangeRing.setRadius(this.stats.range)
    this.refreshLevelText()
    return true
  }

  private refreshLevelText() {
    this.levelText.setText(`Lv${this.level + 1}`)
  }

  update(dtMs: number) {
    // Passive energy regen: +3/s — only after the battle has begun
    if (this.energyActive && this.energy < this.def.ultimateEnergyMax) {
      this.addEnergy((3 * dtMs) / 1000 * getMods().energyRegenMult)
    }

    // Berserk countdown
    if (this.berserkRemaining > 0) {
      this.berserkRemaining -= dtMs
    }
    if (this.randomTargetRemaining > 0) {
      this.randomTargetRemaining -= dtMs
    }
    // Ultimate-cast lock: let the ult animation finish before any basic attack
    if (this.ultLock > 0) this.ultLock -= dtMs

    // Continuously face the current target (rigged heroes), even between shots
    if (this.rig) {
      const aim = this.pickTarget()
      if (aim) {
        const dir: 1 | -1 = aim.position().x >= this.x ? 1 : -1
        if (dir !== this.facing) { this.facing = dir; this.rig.setFacing(dir) }
      }
    }

    this.cooldown -= dtMs
    if (this.ultLock > 0) return   // hold basic attacks while the ult animation plays
    if (this.cooldown > 0) return
    const target = this.pickTarget()
    if (!target) return
    this.fire(target)
    this.attackedTargets.add(target)
    const baseInterval = this.berserkRemaining > 0 ? this.berserkInterval : this.stats.attackInterval
    this.cooldown = baseInterval / getMods().heroAtkSpeedMult
  }

  private pickTarget(): Enemy | null {
    const enemies = this.getEnemies()
    // 龐統 連環落石: weighted target per shot instead of the usual "furthest along" —
    // 45% the enemy closest to the castle, 35% prefer a boss/mini-boss if one's in
    // range (else falls back to the full in-range pool), 20% pure random.
    if (this.randomTargetRemaining > 0) {
      const inRange = enemies.filter(e => e.alive && Math.hypot(e.position().x - this.x, e.position().y - this.y) <= this.stats.range)
      if (!inRange.length) return null
      const roll = Math.random()
      if (roll < 0.45) {
        return inRange.reduce((best, e) => (!best || e.progress > best.progress) ? e : best)
      }
      if (roll < 0.80) {
        const bosses = inRange.filter(e => e.def.tag)
        const pool = bosses.length ? bosses : inRange
        return pool[Math.floor(Math.random() * pool.length)]
      }
      return inRange[Math.floor(Math.random() * inRange.length)]
    }
    const preferUnmarked = !!this.stats.preferUnmarkedTarget
    let bestUnmarked: Enemy | null = null
    let bestUnmarkedProg = -1
    let bestAny: Enemy | null = null
    let bestAnyProg = -1
    for (const e of enemies) {
      if (!e.alive) continue
      const ep = e.position()
      const d = Math.hypot(ep.x - this.x, ep.y - this.y)
      if (d > this.stats.range) continue
      if (e.progress > bestAnyProg) {
        bestAnyProg = e.progress
        bestAny = e
      }
      if (preferUnmarked && !this.attackedTargets.has(e) && e.progress > bestUnmarkedProg) {
        bestUnmarkedProg = e.progress
        bestUnmarked = e
      }
    }
    if (preferUnmarked && bestUnmarked) return bestUnmarked
    return bestAny
  }

  private fire(target: Enemy) {
    const s = this.stats
    // Face the target and play the melee swing (rigged heroes only)
    if (this.rig) {
      const tp = target.position()
      const dir: 1 | -1 = tp.x >= this.x ? 1 : -1
      if (dir !== this.facing) { this.facing = dir; this.rig.setFacing(dir) }
      this.rig.attack?.()
    }
    const visual: 'bullet' | 'fireball' | 'bolt' | 'arrow' | 'slash' | 'frost' | 'lob' = this.def.attackVisual ?? 'bullet'
    let projColor = this.def.color
    if (this.def.id === 'zhouyu') projColor = 0xff7733
    else if (this.def.id === 'zhugeliang') projColor = 0xc8a8ff
    else if (this.def.id === 'dianwei') projColor = 0xff5544
    else if (this.def.id === 'zhangfei') projColor = 0xffeecc  // bright blade
    else if (this.def.id === 'huangzhong') projColor = 0xd4a017
    else if (this.def.id === 'xiahouyuan') projColor = 0xe8d8ff
    else if (this.def.id === 'guojia') projColor = 0x7fe8ff   // frost
    else if (this.def.id === 'liuye') projColor = 0x9a8b74    // stone
    else if (this.def.id === 'pangtong') projColor = 0x8f8378 // stone
    else if (this.def.id === 'taishici') projColor = 0xdfefff // icy white

    const proj = new Projectile(
      this.scene,
      { x: this.x, y: this.y },
      target,
      {
        damage: this.effectiveDamage,
        splashRadius: s.splashRadius,
        stunChance: s.stunChance,
        stunDuration: s.stunDuration,
        stunRadius: s.stunRadius,
        burnDps: s.burnDps,
        burnDuration: s.burnDuration,
        poisonDps: s.poisonDps,
        poisonDuration: s.poisonDuration,
        slowFactor: s.slowFactor,
        slowDuration: s.slowDuration,
        frostStacking: this.def.id === 'guojia' || this.def.id === 'taishici',
        chainCount: s.chainCount,
        chainRange: s.chainRange,
        chainFalloff: s.chainFalloff,
        shockDuration: s.shockDuration,
        shockBonus: s.shockBonus,
        shockChance: s.shockChance,
        attackerCategory: this.def.category,
        piercing: s.piercing,
        piercingFalloff: s.piercingFalloff,
        maxRange: s.range,
        flatSplash: this.def.category === 'siege',
        // 典韋 神鬼亂舞 的劍氣改在角色揮砍處（rig airSlash）呈現，命中敵人的刀痕
        // 一律維持普攻原樣，所以這裡不再要求 crescent。
        // 太史慈普攻打「控場中（暈/凍/緩速，含他人施加）」的敵人 → 1.6 倍傷害。
        stunnedMult: this.def.id === 'taishici' ? 1.6 : undefined,
        color: projColor,
        visual,
        origin: { x: this.x, y: this.y },
        onHit: (enemy, killed) => {
          this.attackedTargets.add(enemy)
          // Impact SFX — per-type throttle collapses a splash's many hits to one.
          audio.play(visual as Sfx)
          // No energy gain while berserk (ultimate-fueled attacks shouldn't refill ult)
          if (this.berserkRemaining <= 0) {
            this.addEnergy((2 + (killed ? 10 : 0)) * getMods().energyRegenMult)
          }
          // 太史慈 普攻擊殺任意敵人 → 範圍(80)緩速 30%／3s（清漏＋控場）
          if (killed && this.def.id === 'taishici') this.frostAoe(enemy.position(), 80, false)
        }
      },
      this.getEnemies()
    )
    this.projectiles.push(proj)
  }

  private addEnergy(amount: number) {
    this.energy = Math.min(this.def.ultimateEnergyMax, this.energy + amount)
    const pct = this.energy / this.def.ultimateEnergyMax
    this.energyBar.width = 36 * pct
    this.energyBar.fillColor = pct >= 1 ? 0xf1c40f : 0x9b59b6
  }

  canCastUltimate(): boolean { return this.energy >= this.def.ultimateEnergyMax }

  /** Non-full-map ults (典韋/夏侯淵) need an enemy in range to be worth casting. */
  ultNeedsTarget(): boolean { return Tower.ATTACK_ULTS.has(this.def.id) }
  hasTargetInRange(): boolean { return this.pickTarget() !== null }

  /** Debug: instantly fill ultimate energy. */
  fillEnergy() { this.addEnergy(this.def.ultimateEnergyMax) }

  castUltimate(): boolean {
    if (!this.canCastUltimate()) return false
    this.energy = 0
    this.energyBar.width = 0
    this.energyBar.fillColor = 0x9b59b6
    // Cast-type ults: hold basic attacks 2s so the cast animation completes.
    // Attack-based ults (典韋 berserk / 夏侯淵 rapid shots) must keep firing.
    if (!Tower.ATTACK_ULTS.has(this.def.id)) this.ultLock = 2000
    this.performUltimate()
    return true
  }

  private performUltimate() {
    const enemies = this.getEnemies()
    switch (this.def.id) {
      case 'zhangfei': return this.ultZhangFei(enemies)
      case 'huangzhong': return this.ultHuangZhong(enemies)
      case 'taishici': return this.ultTaiShiCi(enemies)
      case 'xiahouyuan': return this.ultXiaHouYuan()
      case 'zhugeliang': return this.ultZhuGeLiang(enemies)
      case 'zhouyu': return this.ultZhouYu(enemies)
      case 'dianwei': return this.ultDianWei()
      case 'guojia': return this.ultGuoJia(enemies)
      case 'liuye': return this.ultLiuYe(enemies)
      case 'pangtong': return this.ultPangTong()
    }
  }

  // ── Ultimate: 郭嘉 算無遺策 ───────────────────────────────────────
  // Map-wide heavy slow (50%) for 10s, under a BLIZZARD of fine hexagonal snow
  // drifting at 45° from the top-right to the bottom-left.
  private ultGuoJia(enemies: Enemy[]) {
    const s = this.scene
    this.rig?.ultimate?.()               // "!" of insight + snap the book shut & stow
    this.spawnFloatingText(this.def.ultimateName, 0x7fe8ff)
    s.cameras.main.flash(200, 90, 130, 150)   // dimmed (was harsh)
    s.cameras.main.shake(280, 0.004) // gentle, full-map ult

    // Frosty overlay that lingers for the duration
    const sky = s.add.rectangle(GAME_W / 2, GAME_MAP_H / 2, GAME_W, GAME_MAP_H, 0x8fdfff, 0.22).setDepth(16)
    s.tweens.add({ targets: sky, alpha: 0.08, duration: 600, yoyo: false })
    s.time.delayedCall(10000, () => s.tweens.add({ targets: sky, alpha: 0, duration: 600, onComplete: () => sky.destroy() }))
    this.pulseBase(1.4, 600)

    // One hexagonal snowflake (thicker, with fine spokes) that drifts down-left (45°) then fades.
    const hexSnow = (x: number, y: number, size: number) => {
      const g = s.add.graphics().setDepth(17)
      g.setPosition(x, y)
      const pts: { x: number; y: number }[] = []
      for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + k * Math.PI / 3; pts.push({ x: Math.cos(a) * size, y: Math.sin(a) * size }) }
      g.fillStyle(0xdff2ff, 0.22); g.fillPoints(pts, true)              // faint fill so it reads bigger
      g.lineStyle(1.6, 0xffffff, 0.95); g.strokePoints(pts, true)       // thicker hex outline
      g.lineStyle(1, 0xbfe4ff, 0.9)                                     // fine inner spokes (六角紋路)
      for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + k * Math.PI / 3; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * size, Math.sin(a) * size); g.strokePath() }
      g.alpha = 0
      const d = 180 + Math.random() * 110                              // shorter travel
      s.tweens.add({ targets: g, x: x - d, y: y + d, alpha: { from: 0.95, to: 0 }, angle: 45, duration: d / 0.6, ease: 'Sine.easeIn', onComplete: () => g.destroy() }) // flight time cut another ~1/3
    }
    // Blizzard over the MAP ONLY (0..GAME_W × 0..GAME_MAP_H, never the sidebar); every
    // point can be a start so the whole map fills. Fewer/shorter waves → ends sooner.
    for (let wave = 0; wave < 18; wave++) {
      s.time.delayedCall(wave * 180, () => {
        for (let i = 0; i < 9; i++) {
          hexSnow(Math.random() * GAME_W, Math.random() * GAME_MAP_H, 4 + Math.random() * 4)
        }
      })
    }

    // One-time burst damage to every enemy on cast — modest (全圖緩才是主體，傷害只是補刀)。
    const burstDmg = this.stats.damage * 3
    for (const e of this.getEnemies()) {
      if (e.alive) { e.applyDamage(burstDmg, this.def.category); this.spawnHitSpark(e.position().x, e.position().y, 0x7fe8ff) }
    }

    // Apply 50% slow for 10s to every enemy on the map (and keep applying to new spawns briefly)
    const applyAll = () => {
      for (const e of this.getEnemies()) {
        if (e.alive) e.applyEffect({ kind: 'slow', remaining: 10000, data: { factor: 0.5 } })
      }
    }
    applyAll()
    // re-apply a few times so enemies that spawn during the storm also get chilled
    for (let i = 1; i <= 5; i++) s.time.delayedCall(i * 800, applyAll)
    void enemies
  }

  // ── Ultimate: 典韋 神鬼亂舞 ───────────────────────────────────────
  private ultDianWei() {
    const s = this.scene
    this.spawnFloatingText(this.def.ultimateName, 0xff3322)
    s.cameras.main.flash(150, 150, 50, 20)   // dimmed

    // Berserk: 8 attacks/s (= 125ms interval) for 6 seconds
    this.enterBerserk(125, 6000)
    // Red-fire body glow for the duration
    this.rig?.setBerserk?.(true)
    s.time.delayedCall(6000, () => this.rig?.setBerserk?.(false))

    // Visual aura that pulses for the duration
    const aura = s.add.circle(this.x, this.y, 60, 0xff3322, 0.55).setDepth(14).setScale(0.3)
    s.tweens.add({ targets: aura, scale: 1.2, alpha: 0, duration: 6000, onComplete: () => aura.destroy() })

    // Periodic rage pulses while berserk
    for (let i = 0; i < 6; i++) {
      s.time.delayedCall(i * 1000, () => {
        if (this.berserkRemaining <= 0) return
        const pulse = s.add.circle(this.x, this.y, 40, 0xff5544, 0).setStrokeStyle(3, 0xff5544, 1).setDepth(18).setScale(0.3)
        s.tweens.add({ targets: pulse, scale: 1.6, alpha: 0, duration: 700, onComplete: () => pulse.destroy() })
      })
    }
    this.pulseBase(1.6, 600)
  }

  // ── Ultimate: 張飛 當陽橋怒吼 ─────────────────────────────────────
  private ultZhangFei(enemies: Enemy[]) {
    const s = this.scene
    const r = this.stats.range * 1.6
    this.rig?.ultimate?.()               // 當陽橋怒吼: forward roar lurch
    s.cameras.main.flash(150, 120, 26, 26)   // dimmed
    s.cameras.main.shake(280, 0.004) // gentle, full-map ult

    // Tower briefly enlarges
    this.pulseBase(1.4, 350)

    // Big floating text
    this.spawnFloatingText(this.def.ultimateName, 0xff5544)

    // Multiple shockwave rings, staggered (scale-based)
    for (let i = 0; i < 4; i++) {
      s.time.delayedCall(i * 90, () => {
        const ring = s.add.circle(this.x, this.y, r, 0xc0392b, 0)
          .setStrokeStyle(6 - i, 0xff7755, 0.9).setDepth(18).setScale(0.2)
        s.tweens.add({
          targets: ring,
          scale: 1.0,
          alpha: { from: 0.9, to: 0 },
          duration: 700,
          ease: 'Quad.easeOut',
          onComplete: () => ring.destroy()
        })
      })
    }

    // Inner red burst
    const burst = s.add.circle(this.x, this.y, 70, 0xff4422, 0.95).setDepth(19).setScale(0.1)
    s.tweens.add({
      targets: burst, scale: 1, alpha: 0, duration: 380, ease: 'Cubic.easeOut',
      onComplete: () => burst.destroy()
    })

    // Radiating crack lines
    for (let i = 0; i < 12; i++) {
      const ang = (Math.PI * 2 * i) / 12 + Math.random() * 0.2
      const len = r * (0.7 + Math.random() * 0.3)
      const lx = this.x + Math.cos(ang) * len
      const ly = this.y + Math.sin(ang) * len
      const line = s.add.line(0, 0, this.x, this.y, lx, ly, 0xff8866, 1)
        .setOrigin(0, 0).setLineWidth(3).setDepth(17)
      s.tweens.add({ targets: line, alpha: 0, duration: 500, onComplete: () => line.destroy() })
    }

    // Apply 3-second stun to ALL enemies on map + damage scaled by distance
    for (const e of enemies) {
      if (!e.alive) continue
      const ep = e.position()
      const d = Math.hypot(ep.x - this.x, ep.y - this.y)
      e.applyEffect({ kind: 'stun', remaining: 3000 })
      // Damage falls off outside the main radius
      const dmgMul = d <= r ? 2 : 1.2
      e.applyDamage(this.stats.damage * dmgMul, this.def.category)
      this.spawnHitSpark(ep.x, ep.y, 0xff5544)
    }
  }

  // ── Ultimate: 黃忠 萬箭齊發 ────────────────────────────────────────
  private ultHuangZhong(enemies: Enemy[]) {
    const s = this.scene
    this.rig?.ultimate?.()               // 萬箭齊發: aim to the sky + golden glow
    this.spawnFloatingText(this.def.ultimateName, 0xffd700)
    s.cameras.main.flash(170, 150, 120, 50)  // dimmed golden (was eye-searing)
    s.cameras.main.shake(280, 0.004) // gentle, full-map ult
    this.pulseBase(1.3, 300)

    // Sky darkening overlay
    const sky = s.add.rectangle(GAME_W / 2, GAME_MAP_H / 2, GAME_W, GAME_MAP_H, 0x000033, 0.18).setDepth(16)
    s.tweens.add({ targets: sky, alpha: 0, duration: 1400, onComplete: () => sky.destroy() })

    // Volley launched UP into the sky (a fan of arrows arcing skyward)
    for (let i = 0; i < 14; i++) {
      const ang = -Math.PI / 2 + (i - 6.5) * 0.08
      const reach = 220 + Math.random() * 90
      const a = s.add.rectangle(this.x, this.y - 18, 3, 16, 0xffe680, 1).setDepth(23)
      a.rotation = ang + Math.PI / 2
      s.tweens.add({ targets: a, x: this.x + Math.cos(ang) * reach, y: this.y - 18 + Math.sin(ang) * reach, alpha: 0, duration: 460, ease: 'Quad.easeOut', onComplete: () => a.destroy() })
    }

    // Map-wide arrow RAIN from the sky (always visible, independent of enemies)
    for (let i = 0; i < 22; i++) {
      s.time.delayedCall(260 + i * 32 + Math.random() * 220, () => {
        const rx = 40 + Math.random() * (GAME_W - 80)
        const ry = 70 + Math.random() * (GAME_MAP_H - 110)
        const a = s.add.rectangle(rx, -40, 3, 18, 0xffe680, 0.95).setDepth(22)
        a.rotation = 0.12
        const tr = s.add.rectangle(rx, -40, 2, 30, 0xffd700, 0.3).setDepth(21)
        s.tweens.add({
          targets: [a, tr], y: ry, duration: 250, ease: 'Cubic.easeIn',
          onComplete: () => {
            a.destroy(); tr.destroy()
            const ring = s.add.circle(rx, ry, 9, 0xffe680, 0).setStrokeStyle(1.5, 0xffd700, 0.8).setDepth(20).setScale(0.3)
            s.tweens.add({ targets: ring, scale: 1, alpha: 0, duration: 240, onComplete: () => ring.destroy() })
          }
        })
      })
    }

    // One damage arrow per living enemy. Direct hit = full ult damage; splash = flat 30%.
    const splashR = this.stats.splashRadius ?? 50
    const directDmg = this.stats.damage * 2.5
    const targets = enemies.filter(e => e.alive)
    targets.forEach((enemy, i) => {
      s.time.delayedCall(i * 40 + Math.random() * 50, () => {
        if (!enemy.alive) return
        const tp = enemy.position()
        const startX = tp.x + (Math.random() - 0.5) * 50
        const startY = -40
        const arrow = s.add.rectangle(startX, startY, 3, 20, 0xffe680, 1).setDepth(22)
        arrow.rotation = Math.atan2(tp.y - startY, tp.x - startX) - Math.PI / 2
        const trail = s.add.rectangle(startX, startY, 2, 32, 0xffd700, 0.35).setDepth(21)
        trail.rotation = arrow.rotation
        s.tweens.add({
          targets: [arrow, trail],
          x: tp.x, y: tp.y,
          duration: 220,
          ease: 'Cubic.easeIn',
          onComplete: () => {
            arrow.destroy(); trail.destroy()
            this.spawnHitSpark(tp.x, tp.y, 0xffd700)
            const ring = s.add.circle(tp.x, tp.y, splashR, 0xffe680, 0)
              .setStrokeStyle(2, 0xffd700, 1).setDepth(20).setScale(0.2)
            s.tweens.add({ targets: ring, scale: 1, alpha: 0, duration: 320, onComplete: () => ring.destroy() })
            // Direct hit on the targeted enemy + flat 30% splash to others in radius
            if (enemy.alive) enemy.applyDamage(directDmg, this.def.category)
            for (const other of this.getEnemies()) {
              if (!other.alive || other === enemy) continue
              const op = other.position()
              if (Math.hypot(op.x - tp.x, op.y - tp.y) <= splashR) {
                other.applyDamage(directDmg * 0.3, this.def.category)
              }
            }
          }
        })
      })
    })
  }

  // ── Ultimate: 太史慈 精準射擊 ─────────────────────────────────────────
  // Rains 5 big frost arrows on prioritised targets: 最靠近主堡的 boss/mini-boss →
  // 其餘 boss → 隨機小兵補滿。命中致死 → 該落點範圍冰凍 3s；命中未死 → 範圍緩速 30%/3s。
  private ultTaiShiCi(enemies: Enemy[]) {
    const s = this.scene
    this.rig?.ultimate?.()
    this.spawnFloatingText(this.def.ultimateName, 0xdff0ff)
    s.cameras.main.flash(180, 120, 170, 210)   // icy flash
    s.cameras.main.shake(240, 0.004)

    const sky = s.add.rectangle(GAME_W / 2, GAME_MAP_H / 2, GAME_W, GAME_MAP_H, 0x9fd8ff, 0.16).setDepth(16)
    s.tweens.add({ targets: sky, alpha: 0, duration: 1200, onComplete: () => sky.destroy() })
    this.pulseBase(1.3, 300)

    // Target priority: bosses/mini-bosses nearest the castle (highest progress)
    // first, then remaining bosses, then random mobs to fill up to 5.
    const SHOTS = 5
    const living = enemies.filter(e => e.alive)
    const bosses = living.filter(e => e.def.tag).sort((a, b) => b.progress - a.progress)
    const targets: Enemy[] = bosses.slice(0, SHOTS)
    if (targets.length < SHOTS) {
      const rest = living.filter(e => !targets.includes(e))
      for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1));[rest[i], rest[j]] = [rest[j], rest[i]] }
      for (const e of rest) { if (targets.length >= SHOTS) break; targets.push(e) }
    }

    const arrowDmg = this.stats.damage * 10   // 高單體，專狙 boss
    const aoeR = 110                          // 擴大的冰霜範圍
    targets.forEach((enemy, i) => {
      s.time.delayedCall(i * 120 + Math.random() * 50, () => {
        if (!enemy.alive) return
        const tp = enemy.position()
        this.dropFrostArrow(tp.x, tp.y, () => {
          if (!enemy.alive) return
          enemy.applyDamage(arrowDmg, this.def.category)
          // 命中致死 → 範圍冰凍3s；未死 → 範圍緩速30%/3s
          this.frostAoe(tp, aoeR, !enemy.alive)
        })
      })
    })
  }

  /** 太史慈 冰霜範圍：freeze → 範圍冰凍(暈)3s；否則 → 範圍緩速 30%／3s。dmg>0 時，
   *  範圍內敵人再吃一份等量傷害（普攻擊殺用）。共用於普攻擊殺與大招。 */
  private frostAoe(pos: { x: number; y: number }, radius: number, freeze: boolean, dmg = 0) {
    const s = this.scene
    for (const o of this.getEnemies()) {
      if (!o.alive) continue
      const op = o.position()
      if (Math.hypot(op.x - pos.x, op.y - pos.y) > radius) continue
      if (dmg > 0) o.applyDamage(dmg, this.def.category)
      if (freeze) o.applyEffect({ kind: 'stun', remaining: 3000 })
      else o.applyEffect({ kind: 'slow', remaining: 3000, data: { factor: 0.7 } })
    }
    const burst = s.add.circle(pos.x, pos.y, radius, freeze ? 0x9fe8ff : 0xbfe4ff, freeze ? 0.32 : 0.2).setDepth(19).setScale(0.3)
    s.tweens.add({ targets: burst, scale: 1, alpha: 0, duration: 440, onComplete: () => burst.destroy() })
    const ring = s.add.circle(pos.x, pos.y, radius, 0xffffff, 0).setStrokeStyle(2, freeze ? 0xeaf6ff : 0xbfe4ff, 0.9).setDepth(20).setScale(0.3)
    s.tweens.add({ targets: ring, scale: 1, alpha: 0, duration: 420, onComplete: () => ring.destroy() })
  }

  /** A big icy arrow plunges from the sky onto (tx,ty); fires onImpact on landing.
   *  Starts higher and travels slower than the 黃忠 rain so the descent reads clearly. */
  private dropFrostArrow(tx: number, ty: number, onImpact: () => void) {
    const s = this.scene
    const startX = tx + (Math.random() - 0.5) * 36, startY = -130
    const ang = Math.atan2(ty - startY, tx - startX)
    const g = s.add.graphics().setDepth(24)
    g.setPosition(startX, startY); g.rotation = ang - Math.PI / 2
    g.fillStyle(0xbfe4ff, 1); g.fillTriangle(-2.6, -18, -9, -22, -2.6, -7); g.fillTriangle(2.6, -18, 9, -22, 2.6, -7)  // fletching
    g.fillStyle(0x7ac0ec, 1); g.fillRect(-2.2, -12, 4.4, 18)                                                          // shaft
    g.lineStyle(0.8, 0x2a5a7a, 1); g.strokeRect(-2.2, -12, 4.4, 18)
    g.fillStyle(0xeaf6ff, 1); g.fillTriangle(-5, 6, 5, 6, 0, 20)                                                      // crystal head
    g.fillStyle(0xffffff, 0.9); g.fillTriangle(-2.2, 8, 2.2, 8, 0, 15)
    const trail = s.add.rectangle(startX, startY, 3.4, 44, 0x8fd0ff, 0.35).setDepth(23); trail.rotation = g.rotation
    s.tweens.add({
      targets: [g, trail], x: tx, y: ty, duration: 620, ease: 'Cubic.easeIn',   // slower fall
      onComplete: () => {
        g.destroy(); trail.destroy()
        this.spawnHitSpark(tx, ty, 0xeaf6ff)
        onImpact()
      }
    })
  }

  // ── Ultimate: 夏侯淵 百步穿楊 ───────────────────────────────────────
  // 4 high-speed piercing shots, NO damage falloff, each ×1.2.
  private ultXiaHouYuan() {
    const s = this.scene
    this.rig?.ultimate?.()                     // 百步穿楊: sink into a braced crouch
    this.spawnFloatingText(this.def.ultimateName, 0xffe066)
    s.cameras.main.flash(150, 150, 125, 70)   // dimmed golden

    // Lingering gold glow under the archer + expanding gold rings
    const glow = s.add.circle(this.x, this.y, 46, 0xffd23a, 0.45).setDepth(13).setScale(0.5)
    s.tweens.add({ targets: glow, scale: 1.1, alpha: 0, duration: 1300, onComplete: () => glow.destroy() })
    for (let i = 0; i < 3; i++) {
      s.time.delayedCall(i * 110, () => {
        const ring = s.add.circle(this.x, this.y, 30, 0xffe680, 0).setStrokeStyle(3, 0xffd23a, 0.95).setDepth(18).setScale(0.3)
        s.tweens.add({ targets: ring, scale: 2.4, alpha: 0, duration: 650, ease: 'Quad.easeOut', onComplete: () => ring.destroy() })
      })
    }
    const aura = s.add.circle(this.x, this.y, 60, 0x9b59b6, 0.5).setDepth(14).setScale(0.4)
    s.tweens.add({ targets: aura, scale: 1, alpha: 0, duration: 900, onComplete: () => aura.destroy() })
    this.pulseBase(1.4, 900)

    const shots = 4   // 百步穿楊
    for (let i = 0; i < shots; i++) {
      s.time.delayedCall(i * 130, () => {
        const t = this.pickTarget()
        if (!t || !t.alive) return
        // Face the target and play the rapid draw-loose for each shot.
        const dir: 1 | -1 = t.position().x >= this.x ? 1 : -1
        if (dir !== this.facing) { this.facing = dir; this.rig?.setFacing(dir) }
        this.rig?.attack?.()
        const flash = s.add.circle(this.x, this.y, 14, 0xffffff, 0.9).setDepth(20)
        s.tweens.add({ targets: flash, alpha: 0, scale: 1.8, duration: 140, onComplete: () => flash.destroy() })
        this.projectiles.push(new Projectile(
          s,
          { x: this.x, y: this.y },
          t,
          {
            damage: this.stats.damage * 1.2,
            color: 0xffe680,
            visual: 'arrow',
            speed: 1100,
            attackerCategory: this.def.category,
            piercing: true,
            // No piercingFalloff → full damage to every enemy along the line
            maxRange: 800,
            onHit: (enemy) => { this.attackedTargets.add(enemy) }
          },
          this.getEnemies()
        ))
      })
    }
  }

  // ── Ultimate: 諸葛亮 五雷轟頂 ───────────────────────────────────────
  // Calls down a 5-second lightning storm centred on the highest-HP enemy.
  // Each strike is a small AoE (great vs boss/heavy, also clears nearby mobs).
  private ultZhuGeLiang(enemies: Enemy[]) {
    const s = this.scene
    this.rig?.ultimate?.()               // 五雷轟頂: raise both arms + levitate
    this.spawnFloatingText(this.def.ultimateName, 0xc8a8ff)
    s.cameras.main.flash(200, 120, 110, 150)   // dimmed
    s.cameras.main.shake(280, 0.004) // gentle, full-map ult

    // Dark storm overlay for the duration
    const sky = s.add.rectangle(GAME_W / 2, GAME_MAP_H / 2, GAME_W, GAME_MAP_H, 0x2a2060, 0.28).setDepth(16)
    s.tweens.add({ targets: sky, alpha: 0, duration: 5200, onComplete: () => sky.destroy() })

    const aoeRadius = Math.max(70, (this.stats.chainRange ?? 100) * 0.8)
    const strikeDmg = this.stats.damage * 2.2   // per strike to the focal enemy
    const totalStrikes = 17                      // ~ over 5 seconds
    const interval = 5000 / totalStrikes

    // Pick the current highest-HP enemy as the storm focus; re-acquire if it dies.
    let focus: Enemy | null = this.highestHpEnemy(enemies)

    for (let i = 0; i < totalStrikes; i++) {
      s.time.delayedCall(i * interval, () => {
        if (!focus || !focus.alive) focus = this.highestHpEnemy(this.getEnemies())
        if (!focus) return
        const fp = focus.position()
        // jitter the impact a little around the focus for a "storm" feel
        const ix = fp.x + (Math.random() - 0.5) * aoeRadius * 0.6
        const iy = fp.y + (Math.random() - 0.5) * aoeRadius * 0.6
        this.drawSkyBolt(ix, iy, 0xc8a8ff)
        // Impact ring
        const ring = s.add.circle(ix, iy, aoeRadius, 0xc8a8ff, 0)
          .setStrokeStyle(3, 0xddc4ff, 1).setDepth(22).setScale(0.3)
        s.tweens.add({ targets: ring, scale: 1, alpha: 0, duration: 320, onComplete: () => ring.destroy() })
        this.spawnHitSpark(ix, iy, 0xddc4ff)
        // AoE damage + brief shock so follow-up strikes hit harder (破甲)
        for (const e of this.getEnemies()) {
          if (!e.alive) continue
          const ep = e.position()
          if (Math.hypot(ep.x - ix, ep.y - iy) <= aoeRadius) {
            e.applyEffect({ kind: 'shock', remaining: 900, data: { bonus: 0.3 } })
            e.applyDamage(strikeDmg, this.def.category)
          }
        }
      })
    }
  }

  private highestHpEnemy(list: Enemy[]): Enemy | null {
    let best: Enemy | null = null
    for (const e of list) {
      if (!e.alive) continue
      if (!best || e.hp > best.hp) best = e
    }
    return best
  }

  /** Draw a jagged lightning bolt from the top of the screen down to (x,y). */
  private drawSkyBolt(x: number, y: number, color: number) {
    const s = this.scene
    const segs = 8
    const startX = x + (Math.random() - 0.5) * 50
    const startY = -20
    const pts: number[] = [startX, startY]
    for (let k = 1; k < segs; k++) {
      const t = k / segs
      pts.push(startX + (x - startX) * t + (Math.random() - 0.5) * 28)
      pts.push(startY + (y - startY) * t)
    }
    pts.push(x, y)
    const g = s.add.graphics().setDepth(23)
    g.lineStyle(9, color, 0.35)
    g.beginPath(); g.moveTo(pts[0], pts[1])
    for (let k = 2; k < pts.length; k += 2) g.lineTo(pts[k], pts[k + 1])
    g.strokePath()
    g.lineStyle(3, 0xffffff, 1)
    g.beginPath(); g.moveTo(pts[0], pts[1])
    for (let k = 2; k < pts.length; k += 2) g.lineTo(pts[k], pts[k + 1])
    g.strokePath()
    s.tweens.add({ targets: g, alpha: 0, duration: 300, onComplete: () => g.destroy() })
  }

  // ── Ultimate: 周瑜 火燒赤壁 ───────────────────────────────────────────
  // 號令進攻: point the sword forward, then rain FLAMING ARROWS (each tipped with
  // a prominent fireball) from the sky — 黃忠-style volley, fire-flavoured.
  private ultZhouYu(enemies: Enemy[]) {
    const s = this.scene
    this.rig?.ultimate?.()               // sword thrust forward (command)
    this.spawnFloatingText(this.def.ultimateName, 0xff5522)
    s.cameras.main.flash(180, 150, 70, 26)   // dimmed
    s.cameras.main.shake(280, 0.004) // gentle, full-map ult

    // Hot orange overlay
    const sky = s.add.rectangle(GAME_W / 2, GAME_MAP_H / 2, GAME_W, GAME_MAP_H, 0xff4400, 0.18).setDepth(16)
    s.tweens.add({ targets: sky, alpha: 0, duration: 1600, onComplete: () => sky.destroy() })
    this.pulseBase(1.4, 500)

    const splashR = this.stats.splashRadius ?? 55
    const directDmg = this.stats.damage * 2.2
    const burnDps = (this.stats.burnDps ?? 20) * 1.5

    // A single flaming ARROW plunging from the sky onto (tx,ty). Drawn as a clear
    // long-shaft arrow (shaft + red fletching + steel head) with only a SMALL flame
    // riding the arrowhead — so it obviously reads as 箭矢, not a fireball.
    const fireArrow = (tx: number, ty: number, onImpact: () => void) => {
      const startX = tx + (Math.random() - 0.5) * 40
      const startY = -70
      const ang = Math.atan2(ty - startY, tx - startX)
      const g = s.add.graphics().setDepth(23)
      g.setPosition(startX, startY); g.rotation = ang - Math.PI / 2   // local arrow points +y → align to travel
      // proportions along the arrow ≈ tail 30% / shaft 20% / fireball 50%
      g.fillStyle(0xc0392b, 1)                                        // red fletching (tail) — prominent
      g.fillTriangle(-1.7, -14, -7.5, -17, -1.7, -5); g.fillTriangle(1.7, -14, 7.5, -17, 1.7, -5)
      g.fillStyle(0x7a4a22, 1); g.fillRect(-1.7, -8, 3.4, 10)         // SHORT shaft (only a little)
      g.lineStyle(0.7, 0x3a2410, 1); g.strokeRect(-1.7, -8, 3.4, 10)
      g.fillStyle(0xff5a12, 0.96); g.fillCircle(0, 8, 9)              // BIG fireball engulfing the head
      g.fillStyle(0xff9a20, 1); g.fillCircle(0, 7, 5.6)
      g.fillStyle(0xffe25a, 1); g.fillCircle(0, 6, 2.8)
      s.tweens.add({
        targets: g, x: tx, y: ty, duration: 300, ease: 'Cubic.easeIn',
        onComplete: () => {
          g.destroy()
          const fire = s.add.circle(tx, ty, splashR, 0xff5522, 0.5).setDepth(20).setScale(0.3)
          s.tweens.add({ targets: fire, scale: 1.15, alpha: 0, duration: 480, onComplete: () => fire.destroy() })
          this.spawnHitSpark(tx, ty, 0xffcc44)
          onImpact()
        }
      })
    }

    const burnAround = (cx: number, cy: number, focus?: Enemy) => {
      for (const e of this.getEnemies()) {
        if (!e.alive) continue
        const ep = e.position()
        if (Math.hypot(ep.x - cx, ep.y - cy) <= splashR) {
          e.applyDamage(e === focus ? directDmg : directDmg * 0.4, this.def.category)
          e.applyEffect({ kind: 'burn', remaining: 5000, data: { dps: burnDps } })
        }
      }
    }

    // One flaming arrow per living enemy (direct hit) …
    const living = enemies.filter(e => e.alive)
    living.forEach((enemy, i) => {
      s.time.delayedCall(i * 45 + Math.random() * 60, () => {
        const tp = enemy.position()
        fireArrow(tp.x, tp.y, () => burnAround(tp.x, tp.y, enemy))
      })
    })
    // … plus a big scatter volley so the sky-rain always reads, even with few enemies.
    for (let i = 0; i < 20; i++) {
      s.time.delayedCall(120 + i * 55 + Math.random() * 120, () => {
        const rx = 60 + Math.random() * (GAME_W - 120)
        const ry = 70 + Math.random() * (GAME_MAP_H - 120)
        fireArrow(rx, ry, () => burnAround(rx, ry))
      })
    }
  }

  // ── Ultimate: 劉曄 炬石煉獄 ───────────────────────────────────────────
  // Phase 1 (0-2s): the catapult flings rapidly UP INTO THE SKY — pure animation
  // like 黃忠's volley, not real attacks on any enemy. Phase 2: 8 flaming meteors
  // slam the map's densest enemy cluster, each doing FLAT (non-falloff) damage
  // across its whole (bigger, 1.5x) radius — not the usual splash formula.
  private ultLiuYe(enemies: Enemy[]) {
    const s = this.scene
    this.rig?.ultimate?.()
    this.spawnFloatingText(this.def.ultimateName, 0xff6a2a)
    s.cameras.main.flash(180, 140, 70, 20)
    this.pulseBase(1.3, 300)

    // Phase 1: frantic sky-launches, purely for spectacle — no targeting, no damage.
    const flingCount = 12
    for (let i = 0; i < flingCount; i++) {
      s.time.delayedCall(i * 165, () => {
        this.rig?.attack?.()
        const ang = -Math.PI / 2 + (Math.random() - 0.5) * 0.8
        const reach = 160 + Math.random() * 130
        const g = s.add.graphics().setDepth(23)
        g.fillStyle(0x4a4038, 1); g.fillCircle(0, 0, 7)
        g.fillStyle(0x9a8b74, 1); g.fillCircle(-2, -2, 3.5)
        g.setPosition(this.x, this.y - 18)
        s.tweens.add({
          targets: g,
          x: this.x + Math.cos(ang) * reach,
          y: this.y - 18 + Math.sin(ang) * reach,
          alpha: 0,
          duration: 420,
          ease: 'Quad.easeOut',
          onComplete: () => g.destroy()
        })
      })
    }

    // Phase 2: 8 meteors at the densest enemy cluster. Every meteor lands ON AN
    // ACTUAL LIVING ENEMY (never random empty/off-path ground) — landing on open
    // ground wasted damage and made the ult wildly inconsistent. The pool is
    // recomputed fresh at each meteor's drop time (not snapshotted once) so it
    // always reflects who's actually still alive and nearby right then.
    s.time.delayedCall(2100, () => {
      const center = this.densestPoint(this.getEnemies())
      if (!center) return
      const meteorDmg = this.stats.damage * 2
      const meteorR = (this.stats.splashRadius ?? 60) * 1.5
      for (let i = 0; i < 8; i++) {
        s.time.delayedCall(i * 210, () => {
          let pt = center
          if (i > 0) {
            const pool = this.getEnemies().filter(e => e.alive && Math.hypot(e.position().x - center.x, e.position().y - center.y) <= 220)
            if (pool.length) pt = pool[Math.floor(Math.random() * pool.length)].position()
          }
          this.dropMeteor(pt.x, pt.y, meteorR, meteorDmg)
        })
      }
    })
    void enemies
  }

  // ── Ultimate: 龐統 連環落石 ───────────────────────────────────────────
  // Attack-speed ultimate (4 attacks/s for 7s) that picks a WEIGHTED in-range
  // target per shot instead of the usual "furthest along" (see pickTarget()) —
  // reuses the normal fire()/pickTarget() pipeline (real damage, same flat-splash
  // lob attack), just faster. pangtong is in ATTACK_ULTS so no ultLock suppresses
  // the normal update() loop while this runs, and ultNeedsTarget() (also
  // ATTACK_ULTS-gated) already blocks casting with nothing in range.
  private ultPangTong() {
    const s = this.scene
    this.rig?.ultimate?.()
    this.spawnFloatingText(this.def.ultimateName, 0x9aa23e)
    s.cameras.main.flash(160, 120, 130, 60)
    this.pulseBase(1.3, 300)

    const DURATION = 7000
    this.enterBerserk(250, DURATION)   // 1000/250 = 4 attacks/s for 7s
    this.randomTargetRemaining = DURATION

    const aura = s.add.circle(this.x, this.y, 55, 0x8f9b46, 0.5).setDepth(14).setScale(0.3)
    s.tweens.add({ targets: aura, scale: 1.2, alpha: 0, duration: DURATION, onComplete: () => aura.destroy() })
    for (let i = 0; i < 7; i++) {
      s.time.delayedCall(i * 1000, () => {
        if (this.berserkRemaining <= 0) return
        const pulse = s.add.circle(this.x, this.y, 38, 0x9aa23e, 0).setStrokeStyle(3, 0xb8c46a, 1).setDepth(18).setScale(0.3)
        s.tweens.add({ targets: pulse, scale: 1.6, alpha: 0, duration: 700, onComplete: () => pulse.destroy() })
      })
    }
  }

  /** Position of the enemy with the most neighbours within 220px — the storm's target cluster.
   *  (This only decides WHICH enemy anchors the strike; it doesn't control how far the
   *  meteors land from it — that's the enemy-position pool in ultLiuYe, a separate fix.) */
  private densestPoint(enemies: Enemy[]): { x: number; y: number } | null {
    const living = enemies.filter(e => e.alive)
    if (!living.length) return null
    let best = living[0], bestCount = -1
    for (const e of living) {
      const ep = e.position()
      let count = 0
      for (const o of living) {
        const op = o.position()
        if (Math.hypot(op.x - ep.x, op.y - ep.y) <= 220) count++
      }
      if (count > bestCount) { bestCount = count; best = e }
    }
    return best.position()
  }

  /** A flaming meteor falls onto (x,y) and deals FLAT damage to every enemy within radius.
   *  Rock/flame sized up 1.5x from the original so it reads as a real boulder. */
  private dropMeteor(x: number, y: number, radius: number, damage: number) {
    const s = this.scene
    const startX = x + (Math.random() - 0.5) * 60
    const startY = -60
    const g = s.add.graphics().setDepth(24)
    g.setPosition(startX, startY)
    g.fillStyle(0xff5a12, 0.9); g.fillCircle(0, 7.5, 18)     // flame trail
    g.fillStyle(0xff9a20, 1); g.fillCircle(0, 4.5, 12)
    g.fillStyle(0x3a2a1a, 1); g.fillCircle(0, -1.5, 10.5)     // rock core
    g.fillStyle(0xffe25a, 1); g.fillCircle(0, -1.5, 4.5)
    const trail = s.add.rectangle(startX, startY, 9, 60, 0xff7a20, 0.4).setDepth(23)
    s.tweens.add({
      targets: [g, trail], x, y, duration: 420, ease: 'Cubic.easeIn',
      onComplete: () => {
        g.destroy(); trail.destroy()
        s.cameras.main.shake(200, 0.007)
        const scorch = s.add.circle(x, y, radius * 0.6, 0x1a0e08, 0.5).setDepth(12)
        s.tweens.add({ targets: scorch, alpha: 0, duration: 2200, delay: 400, onComplete: () => scorch.destroy() })
        const burst = s.add.circle(x, y, radius, 0xff5a12, 0.55).setDepth(20).setScale(0.2)
        s.tweens.add({ targets: burst, scale: 1, alpha: 0, duration: 420, ease: 'Cubic.easeOut', onComplete: () => burst.destroy() })
        this.spawnHitSpark(x, y, 0xffb04a)
        this.spawnRockShards(x, y, 0x6b5c4a)
        for (const e of this.getEnemies()) {
          if (!e.alive) continue
          const ep = e.position()
          if (Math.hypot(ep.x - x, ep.y - y) <= radius) e.applyDamage(damage, this.def.category)
        }
      }
    })
  }

  /** Rock shatter: a handful of angular stone chips fly outward + drift down and fade.
   *  Uses the same cached texture as the basic-attack shatter (Projectile.ts) — infrequent
   *  here (meteors only), but no reason to bake a second copy of the same shape. */
  private spawnRockShards(x: number, y: number, color: number) {
    const s = this.scene
    const key = ensureShardTexture(s)
    for (let i = 0; i < 10; i++) {
      const ang = Math.random() * Math.PI * 2
      const dist = 20 + Math.random() * 32
      const size = 4 + Math.random() * 4
      const shard = s.add.image(x, y, key).setDepth(25)
        .setTint(i % 2 === 0 ? color : 0x2a2018)
        .setScale(size / 6)
        .setRotation(Math.random() * Math.PI * 2)
      s.tweens.add({
        targets: shard,
        x: x + Math.cos(ang) * dist,
        y: y + Math.sin(ang) * dist + 8,
        rotation: shard.rotation + (Math.random() - 0.5) * 4,
        alpha: 0,
        duration: 360 + Math.random() * 180,
        ease: 'Cubic.easeOut',
        onComplete: () => shard.destroy()
      })
    }
  }

  // ── Helpers ───────────────────────────────────────────────────────
  /** Temporarily override attack interval (e.g. 典韋 berserk) */
  enterBerserk(intervalMs: number, durationMs: number) {
    this.berserkInterval = intervalMs
    this.berserkRemaining = durationMs
  }

  /** Pulse the tower base briefly without breaking its display size */
  private pulseBase(amplitude = 1.4, duration = 350) {
    // Pulse the rig if present (the base image is invisible for rigged heroes)
    const target = this.rig?.container ?? this.base
    const baseScale = this.rig ? 0.8 : this.baseScale
    // Reset to baseline first to guarantee return; preserve facing on scaleX
    const sx = Math.sign(target.scaleX) || 1
    target.setScale(baseScale)
    target.scaleX = baseScale * sx
    this.scene.tweens.add({
      targets: target,
      scaleY: { from: baseScale * amplitude, to: baseScale },
      scaleX: { from: baseScale * amplitude * sx, to: baseScale * sx },
      duration,
      ease: 'Cubic.easeOut'
    })
  }

  private spawnFloatingText(text: string, color: number) {
    const t = this.scene.add.text(this.x, this.y - 44, text, {
      fontSize: '24px',
      color: '#' + color.toString(16).padStart(6, '0'),
      fontStyle: 'bold',
      stroke: '#000000',
      strokeThickness: 5
    }).setOrigin(0.5).setDepth(40)
    // Rise a little, hold, then fade — stays readable longer.
    this.scene.tweens.add({ targets: t, y: this.y - 66, duration: 400, ease: 'Cubic.easeOut' })
    this.scene.tweens.add({
      targets: t, alpha: 0, delay: 1700, duration: 600,
      onComplete: () => t.destroy()
    })
  }

  private spawnHitSpark(x: number, y: number, color: number) {
    for (let i = 0; i < 5; i++) {
      const ang = Math.random() * Math.PI * 2
      const dist = 18 + Math.random() * 14
      const spark = this.scene.add.circle(x, y, 2 + Math.random() * 2, color, 1).setDepth(25)
      this.scene.tweens.add({
        targets: spark,
        x: x + Math.cos(ang) * dist,
        y: y + Math.sin(ang) * dist,
        alpha: 0,
        duration: 280 + Math.random() * 120,
        ease: 'Cubic.easeOut',
        onComplete: () => spark.destroy()
      })
    }
  }

  position(): { x: number; y: number } { return { x: this.x, y: this.y } }

  destroy() { this.rig?.destroy(); this.container.destroy() }
}
