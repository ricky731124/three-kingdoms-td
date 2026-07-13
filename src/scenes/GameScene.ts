import Phaser from 'phaser'
import {
  TILE, COLS, ROWS, GAME_W, GAME_H, GAME_MAP_H, HERO_PANEL_H,
  generateMap, type GameMap, HEROES, ENEMIES, WAVES,
  WAVE_HP_GROWTH, WAVE_ARMOR_GROWTH, LEVEL_HP_GROWTH, AUTO_WAVE_MS
} from '../config'
import type { HeroDef, EnemyDef } from '../types'
import { resolveRun, setMods, withExtraBoss, rogueOption, exitToMenu, ROGUE_PENALTIES, ROGUE_REWARDS, type GameModifiers, type RogueOption, type GameMode } from '../systems/modifiers'
import { audio } from '../systems/audio'
import { music } from '../systems/music'
import { prefs } from '../systems/prefs'
import { makeIcon, goldButton, drawGoldFrame, darkButton, drawDarkPill, metalText } from '../ui/kit'
import { showLoading, hideLoading } from '../systems/loading'
import { ENEMY_CODEX } from '../data/codex'
import { PathManager } from '../systems/PathManager'
import { WaveManager } from '../systems/WaveManager'
import { Economy } from '../systems/Economy'
import { Enemy } from '../entities/Enemy'
import { Tower } from '../entities/Tower'
import { Projectile } from '../entities/Projectile'
import zhangfeiUrl from '../assets/portraits/zhangfei.svg?url'
import huangzhongUrl from '../assets/portraits/huangzhong.svg?url'
import xiahouyuanUrl from '../assets/portraits/xiahouyuan.svg?url'
import zhugeliangUrl from '../assets/portraits/zhugeliang.svg?url'
import zhouyuUrl from '../assets/portraits/zhouyu.svg?url'
import dianweiUrl from '../assets/portraits/dianwei.svg?url'
import guojiaUrl from '../assets/portraits/guojia.svg?url'
import liuyeUrl from '../assets/portraits/liuye.svg?url'
import pangtongUrl from '../assets/portraits/pangtong.svg?url'
import taishiciUrl from '../assets/portraits/taishici.svg?url'
import footmanUrl from '../assets/enemies/footman.svg?url'
import cavalryUrl from '../assets/enemies/cavalry.svg?url'
import heavyUrl from '../assets/enemies/heavy.svg?url'
import healerUrl from '../assets/enemies/healer.svg?url'
import xiahuxiongUrl from '../assets/enemies/xiahuxiong.svg?url'
import lubuUrl from '../assets/enemies/lubu.svg?url'

const PORTRAIT_URLS: Record<string, string> = {
  zhangfei: zhangfeiUrl,
  huangzhong: huangzhongUrl,
  xiahouyuan: xiahouyuanUrl,
  zhugeliang: zhugeliangUrl,
  zhouyu: zhouyuUrl,
  dianwei: dianweiUrl,
  guojia: guojiaUrl,
  liuye: liuyeUrl,
  pangtong: pangtongUrl,
  taishici: taishiciUrl
}

const ENEMY_URLS: Record<string, string> = {
  footman: footmanUrl,
  cavalry: cavalryUrl,
  heavy: heavyUrl,
  healer: healerUrl,
  xiahuxiong: xiahuxiongUrl,
  lubu: lubuUrl
}

export const portraitKey = (id: string) => `portrait_${id}`

const SIDEBAR_W = 220

export class GameScene extends Phaser.Scene {
  private path!: PathManager
  private gameMap!: GameMap
  private level = 1
  private mods!: GameModifiers
  /** Effective auto-wave interval (AUTO_WAVE_MS × mode's waveIntervalMult). */
  private autoWaveMs = AUTO_WAVE_MS
  private waves!: WaveManager
  private economy!: Economy
  private enemies: Enemy[] = []
  private towers: Tower[] = []
  private projectiles: Projectile[] = []
  private selectedHero: HeroDef | null = null
  private selectedTower: Tower | null = null
  private placementGhost?: Phaser.GameObjects.Container

  private goldText!: Phaser.GameObjects.Text
  private lifeText!: Phaser.GameObjects.Text
  private waveText!: Phaser.GameObjects.Text
  private statusText!: Phaser.GameObjects.Text
  private startWaveBtn!: Phaser.GameObjects.Container
  private heroCards: Array<{ container: Phaser.GameObjects.Container; def: HeroDef; bg: Phaser.GameObjects.Rectangle; localY: number; setEnabled: (on: boolean, reason?: string) => void }> = []
  private upgradePanel?: Phaser.GameObjects.Container
  private upgradePanelRect?: { x: number; y: number; w: number; h: number }
  /** Floating "▲ upgrade" chips above affordable, not-maxed towers (quick-upgrade UI). */
  private upgradeArrows = new Map<Tower, Phaser.GameObjects.Container>()
  private lastGold = -1
  /** True once the first wave has been started; gates hero ultimate-energy regen. */
  private hasStarted = false
  /** Boss/mini-boss ids already announced with a "XX來襲" banner. */
  private seenBossTypes = new Set<string>()
  private gameOver = false
  private won = false
  private gameSpeed = 1   // 0.5 | 1 | 2
  private speedBtns: Phaser.GameObjects.Container[] = []
  private autoWaveTimer = Infinity  // Set when a wave starts; counts down to auto-trigger next
  private paused = false
  private pauseBtn?: Phaser.GameObjects.Container
  private pauseOverlay?: Phaser.GameObjects.Rectangle
  private pauseText?: Phaser.GameObjects.Text
  private heroListContainer?: Phaser.GameObjects.Container
  private heroListScrollY = 0
  /** Gradient scroll-affordance overlays at the top/bottom of the roster list. */
  private heroFadeTop?: Phaser.GameObjects.Graphics
  private heroFadeBottom?: Phaser.GameObjects.Graphics
  private heroTip?: Phaser.GameObjects.Container
  private heroListViewTop = 0
  private heroListViewH = 0
  private heroListContentH = 0
  private heroCardH = 72
  private cityFlag?: Phaser.GameObjects.Graphics
  private cityFlagPos?: { x: number; y: number }
  private restartConfirmOpen = false
  private restartConfirmGroup?: Phaser.GameObjects.Container
  /** Raw DOM keydown handler for the game-over screen (needs manual removal). */
  private gameOverKey?: (e: KeyboardEvent) => void
  /** Active ultimate cut-in banners (top-right of the map), stacked downward. */
  private activeCutins: Phaser.GameObjects.Container[] = []
  /** Return-to-menu confirmation dialog, if open. */
  private menuConfirm?: Phaser.GameObjects.Container
  /** First-time boss-arrival popup open (pauses the game until confirmed). */
  private bossIntro?: Phaser.GameObjects.Container
  /** Placed hero currently under the pointer (range preview on hover). */
  private hoverTower?: Tower
  /** Current run's mode + rogue draw (for the sidebar mode label + buff tooltip). */
  private runMode: GameMode = 'hard'
  private runRogue?: { penalty: string; reward: string }
  /** Floating map HUD (top-left) value texts. */
  private mapLifeText?: Phaser.GameObjects.Text
  private mapGoldText?: Phaser.GameObjects.Text
  private mapWaveText?: Phaser.GameObjects.Text
  /** Top-right controls. */
  private topPauseIcon?: Phaser.GameObjects.Graphics
  private topPauseContainer?: Phaser.GameObjects.Container
  private topSpeedLabel?: Phaser.GameObjects.Text
  private settingsPanel?: Phaser.GameObjects.Container
  private settingsOutside?: (p: Phaser.Input.Pointer) => void
  private buffTip?: Phaser.GameObjects.Container
  private heroSlots: Array<{
    container: Phaser.GameObjects.Container
    bg: Phaser.GameObjects.Rectangle
    glow: Phaser.GameObjects.Rectangle
    frameG?: Phaser.GameObjects.Graphics
    portrait?: Phaser.GameObjects.Image
    energyBar?: Phaser.GameObjects.Rectangle
    energyBarBg?: Phaser.GameObjects.Rectangle
    levelText?: Phaser.GameObjects.Text
    nameText?: Phaser.GameObjects.Text
    tower?: Tower
    pulse?: Phaser.Tweens.Tween
    ready?: boolean
  }> = []

  constructor() { super('GameScene') }

  /** cut-in image keys already attempted this session (so we don't re-request 404s
   *  on every level restart — those network round-trips were padding the loading time). */
  private static cutinTried = new Set<string>()

  preload() {
    // Level transitions call scene.restart() → preload() runs again. Skip anything
    // already decoded so re-entering a level doesn't re-rasterise every SVG (that
    // redundant work — plus re-requesting missing cut-in PNGs — is what made the
    // between-level "loading" feel longer than it should). There is NO artificial
    // delay timer anywhere; the overlay only ever covers real fade + scene rebuild.
    for (const h of HEROES) {
      if (!this.textures.exists(portraitKey(h.id)))
        this.load.svg(portraitKey(h.id), PORTRAIT_URLS[h.id], { width: 128, height: 128 })
    }
    for (const id in ENEMY_URLS) {
      if (!this.textures.exists(`enemy_${id}`))
        this.load.svg(`enemy_${id}`, ENEMY_URLS[id], { width: 96, height: 96 })
    }
    // Ultimate cut-in art (banana-drawn, ult name baked in). Optional per hero —
    // a missing file just 404s and the cut-in is skipped. Only attempt each once
    // per session (a present file is then cached; an absent one isn't re-requested).
    for (const h of HEROES) {
      const key = `cutin_${h.id}`
      if (this.textures.exists(key) || GameScene.cutinTried.has(key)) continue
      GameScene.cutinTried.add(key)
      this.load.image(key, `${import.meta.env.BASE_URL}cutin_${h.id}.png`)
    }
  }

  /** Reset every mutable per-run field so scene.restart() starts clean. */
  private resetRunState() {
    this.enemies = []
    this.towers = []
    this.projectiles = []
    this.selectedHero = null
    this.selectedTower = null
    this.placementGhost = undefined
    this.heroCards = []
    this.heroSlots = []
    this.speedBtns = []
    this.upgradePanel = undefined
    this.upgradePanelRect = undefined
    this.upgradeArrows = new Map()
    this.lastGold = -1
    this.hasStarted = false
    this.seenBossTypes = new Set()
    this.gameOver = false
    this.won = false
    this.gameSpeed = 1
    this.autoWaveTimer = Infinity
    this.paused = false
    this.pauseBtn = undefined
    this.pauseOverlay = undefined
    this.pauseText = undefined
    this.heroListContainer = undefined
    this.heroListScrollY = 0
    this.heroFadeTop = undefined; this.heroFadeBottom = undefined
    this.heroTip = undefined
    this.cityFlag = undefined
    this.cityFlagPos = undefined
    this.restartConfirmOpen = false
    this.restartConfirmGroup = undefined
    this.activeCutins = []
    this.menuConfirm = undefined
    this.bossIntro = undefined
    this.hoverTower = undefined
    this.mapLifeText = undefined; this.mapGoldText = undefined; this.mapWaveText = undefined
    this.topPauseIcon = undefined; this.topSpeedLabel = undefined; this.settingsPanel = undefined
    this.topPauseContainer = undefined; this.buffTip = undefined; this.settingsOutside = undefined
    if (this.gameOverKey) { document.removeEventListener('keydown', this.gameOverKey); this.gameOverKey = undefined }
    this.tweens.timeScale = 1
    this.time.timeScale = 1
  }

  create() {
    this.cameras.main.setBackgroundColor('#2a1f15')

    // Level transitions now use scene.restart() (no page reload), which REUSES
    // this scene instance — so every mutable per-run field must be reset here.
    this.resetRunState()

    // Level persists across reloads via sessionStorage (win → next level)
    this.level = parseInt(sessionStorage.getItem('td_level') ?? '1', 10) || 1

    // Resolve mode/roguelike modifiers for this level (rogue re-rolls each level).
    const run = resolveRun(this.level)
    this.mods = run.mods
    this.runMode = run.mode
    this.runRogue = run.rogue
    setMods(run.mods)
    this.autoWaveMs = AUTO_WAVE_MS * this.mods.waveIntervalMult

    // Random map per level
    this.gameMap = generateMap()
    this.path = new PathManager(this.gameMap.path)
    this.waves = new WaveManager(this.mods.extraBoss ? withExtraBoss(WAVES) : WAVES)
    this.economy = new Economy(this.mods.startGold, this.mods.startLife)
    this.economy.onChange(() => this.refreshHud())

    this.drawMap()
    this.drawPath()
    this.addMapAmbience()
    this.buildSidebar()
    this.buildHeroSlots()
    this.buildMapHud()
    this.buildTopControls()
    this.refreshHud()

    this.input.on('pointermove', (p: Phaser.Input.Pointer) => this.onPointerMove(p))
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => this.onPointerDown(p))

    this.input.keyboard?.on('keydown-ESC', () => {
      if (this.bossIntro) { this.closeBossIntro(); return }
      if (this.settingsPanel) { this.toggleSettings(); return }
      if (this.menuConfirm) { this.closeMenuConfirm(); return }
      if (this.restartConfirmOpen) { this.closeRestartConfirm(); return }
      this.clearSelection()
    })
    this.input.keyboard?.on('keydown-ZERO', () => this.cycleSpeed())   // 0 = 調速 1→2→3→1
    // 1–5 fire the ultimate of the 1st–5th deployed hero
    this.input.keyboard?.on('keydown-ONE', () => this.castHeroUltimate(0))
    this.input.keyboard?.on('keydown-TWO', () => this.castHeroUltimate(1))
    this.input.keyboard?.on('keydown-THREE', () => this.castHeroUltimate(2))
    this.input.keyboard?.on('keydown-FOUR', () => this.castHeroUltimate(3))
    this.input.keyboard?.on('keydown-FIVE', () => this.castHeroUltimate(4))
    this.input.keyboard?.on('keydown-S', () => this.startNextWave())          // S = 開始 / 下一波
    // Single-button confirms (e.g. boss intro) accept SPACE. Otherwise 空白 = 暫停/繼續.
    this.input.keyboard?.on('keydown-SPACE', () => { if (this.bossIntro) this.closeBossIntro(); else this.togglePause() })
    this.input.keyboard?.on('keydown-P', () => this.togglePause())
    this.input.keyboard?.on('keydown-R', () => this.onPressR())

    // ── DEBUG cheats (remove before deploy) — matches numpad or main-row symbols ──
    this.input.keyboard?.on('keydown', (ev: KeyboardEvent) => {
      switch (ev.key) {
        case '+': this.debugAddGold(); break        // +100 gold per press
        case '/': this.debugSpawnBosses(); break    // mini-bosses then bosses, 5s apart
        case '*': this.debugFillEnergy(); break      // fill every deployed hero's ultimate
        case '-': this.debugSpawnMobs(); break       // one of each mob (late→early), 5s apart
      }
    })
    this.input.keyboard?.on('keydown-ENTER', () => {
      if (this.bossIntro) { this.closeBossIntro(); return }   // 確認迎戰：空白 / Enter 皆可
      if (this.restartConfirmOpen) { this.doFullRestart() }
    })

    // Smooth entry (pairs with the fade-out on level transition).
    this.cameras.main.fadeIn(280, 0, 0, 0)
    hideLoading()   // scene is ready — remove the transition loading overlay
    music.playBattle()   // 進戰鬥畫面切到戰鬥音樂（可於設定關閉；預設開）

    // Ensure the game-over DOM listener never outlives the scene.
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      if (this.gameOverKey) { document.removeEventListener('keydown', this.gameOverKey); this.gameOverKey = undefined }
    })

    // Roguelike: on a freshly-rolled level, play the slot-machine ceremony that
    // reveals this run's penalty + reward (already applied underneath).
    if (run.rogue?.fresh) {
      const pen = rogueOption(run.rogue.penalty)
      const rew = rogueOption(run.rogue.reward)
      if (pen && rew) this.showRogueSlots(pen, rew)
    }
  }

  // ── Floating map HUD (top-left): icon + value on a borderless dark pill ──
  private buildMapHud() {
    // +30% over the original compact HUD (life / gold / wave), per art direction.
    const S = 1.3
    const H = Math.round(32 * S)      // pill height
    const cyRow = 10 + H / 2          // keep the top edge at ~10px
    let left = 14
    const pill = (w: number, icon: Phaser.GameObjects.Graphics, initial: string): Phaser.GameObjects.Text => {
      const cx = left + w / 2
      const c = this.add.container(cx, cyRow).setDepth(95)
      const g = this.add.graphics(); drawDarkPill(g, w, H, Math.round(16 * S), false, 0.4)
      icon.setPosition(-w / 2 + 18 * S, 0)
      const tx = metalText(this, -w / 2 + 34 * S, 0, initial, Math.round(17 * S)).setOrigin(0, 0.5)
      c.add([g, icon, tx])
      left = cx + w / 2 + 7
      return tx
    }
    this.mapLifeText = pill(Math.round(70 * S), makeIcon(this, 'heart', Math.round(20 * S)), '10')
    this.mapGoldText = pill(Math.round(96 * S), makeIcon(this, 'coin', Math.round(22 * S)), '200')
    this.mapWaveText = pill(Math.round(120 * S), makeIcon(this, 'swords', Math.round(22 * S)), '1 - 0/30')
  }

  // ── Top-right controls: speed / pause / settings — borderless dark pills ──
  private buildTopControls() {
    // +30% over the original controls, laid out from the right edge with fixed gaps.
    const rightX = GAME_W
    const y = 30
    // ≈ +30% over the original, then trimmed 8% + a further 4% overall per feedback.
    const btn = 46
    const speedW = 55
    const r = 14
    const gap = 7
    // settings gear (rightmost)
    const gearCx = rightX - 8 - btn / 2
    const gear = darkButton(this, gearCx, y, btn, btn, r, () => this.toggleSettings())
    gear.container.setDepth(96); gear.container.add(makeIcon(this, 'gear', 25))
    // pause
    const pauseCx = gearCx - btn / 2 - gap - btn / 2
    const pauseBtn = darkButton(this, pauseCx, y, btn, btn, r, () => this.togglePause())
    pauseBtn.container.setDepth(96)
    this.topPauseContainer = pauseBtn.container
    this.topPauseIcon = makeIcon(this, this.paused ? 'play' : 'pause', 21)
    pauseBtn.container.add(this.topPauseIcon)
    // speed (cycles 1→2→3), metallic label, no icon
    const speedCx = pauseCx - btn / 2 - gap - speedW / 2
    const speedBtn = darkButton(this, speedCx, y, speedW, btn, r, () => this.cycleSpeed())
    speedBtn.container.setDepth(96)
    this.topSpeedLabel = metalText(this, 0, 0, `${this.gameSpeed}x`, 19)
    speedBtn.container.add(this.topSpeedLabel)
  }

  private refreshTopSpeed() { this.topSpeedLabel?.setText(`${this.gameSpeed}x`) }
  private refreshTopPause() {
    if (!this.topPauseContainer) return
    this.topPauseIcon?.destroy()
    this.topPauseIcon = makeIcon(this, this.paused ? 'play' : 'pause', 21)
    this.topPauseContainer.add(this.topPauseIcon)
  }

  /** Settings dropdown (music / sfx / return-to-menu), gold-framed & translucent. */
  private toggleSettings() {
    if (this.settingsPanel) {
      this.settingsPanel.destroy(); this.settingsPanel = undefined
      if (this.settingsOutside) { this.input.off('pointerdown', this.settingsOutside); this.settingsOutside = undefined }
      return
    }
    const w = 190, rowH = 40, rows = 5, pad = 10
    const h = rows * rowH + pad * 2
    // Right-align under the top-right gear; drop just below its 46px pill.
    const px = GAME_W - 8 - w / 2, py = 30 + 23 + 8 + h / 2
    const root = this.add.container(px, py).setDepth(140)
    this.settingsPanel = root
    // Click anywhere outside the panel closes it (registered next tick so the
    // opening click doesn't immediately dismiss it).
    this.settingsOutside = (pt: Phaser.Input.Pointer) => {
      if (pt.worldX < px - w / 2 || pt.worldX > px + w / 2 || pt.worldY < py - h / 2 || pt.worldY > py + h / 2) this.toggleSettings()
    }
    this.time.delayedCall(0, () => { if (this.settingsOutside) this.input.on('pointerdown', this.settingsOutside) })
    const frame = this.add.graphics(); drawGoldFrame(frame, w, h, 12, false, 0.96); root.add(frame)

    const row = (i: number, label: () => string, onClick: () => void, icon?: 'home' | 'back') => {
      const ry = -h / 2 + pad + rowH / 2 + i * rowH
      const rBg = this.add.rectangle(0, ry, w - 16, rowH - 6, 0x2a1c10, 0).setInteractive({ useHandCursor: true })
      const off = icon ? 10 : 0
      const tx = this.add.text(off, ry, label(), { fontSize: '15px', color: '#f3e6c4', fontStyle: 'bold' }).setOrigin(0.5)
      rBg.on('pointerover', () => rBg.setFillStyle(0xc9a24a, 0.25))
      rBg.on('pointerout', () => rBg.setFillStyle(0x2a1c10, 0))
      rBg.on('pointerdown', () => { audio.click(); onClick(); tx.setText(label()) })
      root.add([rBg, tx])
      if (icon) { const hi = makeIcon(this, icon, 18); hi.setPosition(off - tx.width / 2 - 14, ry); root.add(hi) }
    }
    // 戰鬥音樂開關（只控制戰鬥音樂；主畫面音樂由主畫面的音樂符號各自獨立控制）。
    row(0, () => music.isBattleEnabled() ? '🎵 音樂：開' : '🎵 音樂：關', () => music.toggleBattle())
    row(1, () => audio.isEnabled() ? '🔊 音效：開' : '🔇 音效：關', () => audio.toggle())
    // 血條數值開關：關掉後敵人血條只留色條、不顯示數字。即時套用到場上所有敵人。
    row(2, () => prefs.hpNumbers() ? '❤ 血條：開' : '❤ 血條：關', () => { prefs.toggleHpNumbers(); for (const e of this.enemies) e.applyHpPref() })
    // 重新遊戲（以當前模式第一關重開）在上、回主選單在下；兩者都會先跳確認框。
    row(3, () => '重新遊戲', () => { this.toggleSettings(); this.openRestartRunConfirm() }, 'back')
    row(4, () => '回主選單', () => { this.toggleSettings(); this.openMenuConfirm() }, 'home')
  }

  /** Rogue mode: show the drawn penalty + reward as icon chips under the title,
   *  hover → a tooltip explaining each. */
  private buildRogueChips(penX: number, rewX: number, y: number) {
    const chip = (cx: number, opt: RogueOption | undefined, accent: number) => {
      if (!opt) return
      const c = this.add.container(cx, y)
      const g = this.add.graphics()
      // No gold frame — just a dark chip with its own colour-coded border
      // (red = penalty, gold = reward).
      g.fillStyle(0x1c1409, 0.92); g.fillRoundedRect(-17, -15, 34, 30, 8)
      g.lineStyle(2.5, accent, 1); g.strokeRoundedRect(-17, -15, 34, 30, 8)
      const ic = this.add.text(0, 0, opt.icon, { fontSize: '16px' }).setOrigin(0.5)
      const hit = this.add.rectangle(0, 0, 34, 30, 0xffffff, 0).setInteractive({ useHandCursor: true })
      c.add([g, ic, hit])
      hit.on('pointerover', () => { this.tweens.add({ targets: c, scale: 1.18, duration: 90 }); this.showBuffTip(cx, y + 26, opt, accent) })
      hit.on('pointerout', () => { this.tweens.add({ targets: c, scale: 1, duration: 90 }); this.hideBuffTip() })
    }
    chip(penX, rogueOption(this.runRogue!.penalty), 0xe0685a)   // 懲罰 (red)
    chip(rewX, rogueOption(this.runRogue!.reward), 0xf1c40f)    // 獎勵 (gold)
  }

  private showBuffTip(x: number, y: number, opt: RogueOption, accent: number) {
    this.hideBuffTip()
    const tw = 190
    const c = this.add.container(Phaser.Math.Clamp(x, GAME_W + tw / 2 + 4, GAME_W + SIDEBAR_W - tw / 2 - 4), y).setDepth(160)
    const name = this.add.text(0, 8, opt.name, { fontSize: '14px', color: Phaser.Display.Color.IntegerToColor(accent).rgba, fontStyle: 'bold' }).setOrigin(0.5, 0)
    const desc = this.add.text(0, 28, opt.desc, { fontSize: '12px', color: '#d9c9a8', align: 'center', wordWrap: { width: tw - 20 } }).setOrigin(0.5, 0)
    const h = 36 + desc.height + 8
    const bg = this.add.graphics(); drawGoldFrame(bg, tw, h, 8, false, 0.97, true)   // gold frame (single border)
    bg.y = h / 2 - 2
    c.add([bg, name, desc])
    this.buffTip = c
  }
  private hideBuffTip() { this.buffTip?.destroy(); this.buffTip = undefined }

  /** Ambient life over the field: floating motes + slow drifting cloud shadows.
   *  Both are cache-based (one baked texture each) with only position/particle
   *  tweens — deliberately cheap so the map's "wind & light" feel costs ~nothing. */
  private addMapAmbience() {
    if (!this.textures.exists('mote')) {
      const g = this.make.graphics({})
      g.fillStyle(0xffffff, 0.5); g.fillCircle(4, 4, 3.4)
      g.fillStyle(0xffffff, 1); g.fillCircle(4, 4, 1.6)
      g.generateTexture('mote', 8, 8); g.destroy()
    }
    this.add.particles(0, 0, 'mote', {
      x: { min: 0, max: GAME_W }, y: { min: 40, max: GAME_MAP_H },
      lifespan: { min: 3000, max: 5000 },
      speedX: { min: -8, max: 8 }, speedY: { min: -16, max: -4 },
      scale: { start: 0.5, end: 0.1 },
      alpha: { start: 0.35, end: 0 },
      tint: [0xfff6d0, 0xdff5c8, 0xffffff],
      frequency: 240, quantity: 1, blendMode: 'ADD'
    }).setDepth(8)

    // Slow drifting cloud shadows: a soft dark blob baked once, then 3 copies with
    // RANDOMISED darkness / size / speed (all drawn from small fixed pools → still
    // cache-friendly, zero per-frame math). A geometry mask confines them to the
    // MAP rect so they never darken the hero panel or the sidebar.
    if (!this.textures.exists('cloudShadow')) {
      const g = this.make.graphics({})
      for (let i = 15; i >= 1; i--) { g.fillStyle(0x000000, 0.05); g.fillCircle(90, 90, i * 6) }
      g.generateTexture('cloudShadow', 180, 180); g.destroy()
    }
    const cloudMaskG = this.make.graphics({})
    cloudMaskG.fillRect(0, 0, GAME_W, GAME_MAP_H)
    const cloudMask = cloudMaskG.createGeometryMask()
    const pickOf = <T,>(a: T[]): T => a[Math.floor(Math.random() * a.length)]
    // Two clouds only, pinned to distinct top / bottom bands so they never overlap
    // (overlap = doubled MULTIPLY = too dark). Size / speed / darkness still varied.
    // Darkness (alpha), size AND speed (duration) are each randomised per cloud.
    const ALPHAS = [0.26, 0.36, 0.46], SIZES = [2.1, 2.6, 3.0], DURS = [42000, 50000, 60000], BANDS = [0.24, 0.72]
    for (let i = 0; i < 2; i++) {
      const sc = pickOf(SIZES), dur = pickOf(DURS)
      const img = this.add.image(-200, GAME_MAP_H * BANDS[i], 'cloudShadow')
        .setDepth(4).setScale(sc, sc * 0.66).setAlpha(pickOf(ALPHAS))
        .setBlendMode(Phaser.BlendModes.MULTIPLY)
      img.setMask(cloudMask)
      this.tweens.add({ targets: img, x: GAME_W + 240, duration: dur, delay: i * 12000, repeat: -1, ease: 'Linear' })
    }
  }

  /** Confirm dialog before abandoning the current run for the main menu. */
  /** Gold-framed button with metallic label; added to `root`. Menu-style, reused
   *  across in-game popups so they all match the title screen. */
  private goldLabelButton(root: Phaser.GameObjects.Container, cx: number, cy: number, w: number, h: number, label: string, onClick: () => void, size = 18) {
    const b = goldButton(this, cx, cy, w, h, 11, onClick)
    b.container.add(metalText(this, 0, 0, label, size))
    root.add(b.container)
    return b
  }

  /** Shared "quit current run" confirm: TWO gold buttons — 回到遊戲 (cancel, left)
   *  and the action (right). ESC also cancels. Used by 回主選單 and 重新遊戲. */
  private openQuitConfirm(titleText: string, subText: string, actionLabel: string, action: () => void) {
    if (this.menuConfirm) return
    const root = this.add.container(0, 0).setDepth(210)
    this.menuConfirm = root
    const pw = 460, ph = 210, cx = (GAME_W + SIDEBAR_W) / 2, cy = GAME_H / 2
    const backdrop = this.add.rectangle(cx, cy, GAME_W + SIDEBAR_W, GAME_H, 0x05030a, 0.7).setInteractive()
    const panel = this.add.graphics().setPosition(cx, cy); drawGoldFrame(panel, pw, ph, 16, false, 0.97)
    const eat = this.add.rectangle(cx, cy, pw, ph, 0xffffff, 0).setInteractive()   // clicks on the panel body do nothing
    const title = metalText(this, cx, cy - 54, titleText, 22)
    const sub = this.add.text(cx, cy - 22, subText, { fontSize: '13px', color: '#c4b596', align: 'center', wordWrap: { width: pw - 60 } }).setOrigin(0.5)
    root.add([backdrop, panel, eat, title, sub])
    // 回到遊戲 on the LEFT (cancel / ESC), the action on the RIGHT.
    this.goldLabelButton(root, cx - 102, cy + 48, 170, 50, '回到遊戲', () => this.closeMenuConfirm(), 17)
    this.goldLabelButton(root, cx + 102, cy + 48, 170, 50, actionLabel, action, 17)
  }

  /** 回主選單：離開這局、回到主選單。 */
  private openMenuConfirm() {
    this.openQuitConfirm('結束當前進度，回主選單？', '目前這局的進度將不會保留。', '回主選單', () => {
      this.closeMenuConfirm()
      exitToMenu()
      this.cameras.main.fadeOut(240, 0, 0, 0)
      this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => { showLoading(); this.scene.start('MenuScene') })
    })
  }

  /** 重新遊戲：以「當前模式」的第一關重新開始（隨機模式會重抽懲/獎）。 */
  private openRestartRunConfirm() {
    this.openQuitConfirm('結束當前進度，重新遊戲？', '將結束當前進度，以當前模式從第一關重新開始。', '重新遊戲', () => {
      this.closeMenuConfirm()
      sessionStorage.setItem('td_level', '1')   // 回到第一關（模式旗標保留）
      sessionStorage.removeItem('td_rogue')      // 隨機模式重抽一次
      this.doFullRestart()
    })
  }

  private closeMenuConfirm() {
    this.menuConfirm?.destroy(); this.menuConfirm = undefined
  }

  /** First-time boss/mini-boss arrival: pause + a confirm popup (name + ability
   *  + advice) so the player can react. Resumes on 確認 / ESC. */
  private showBossIntro(def: EnemyDef) {
    this.paused = true
    this.tweens.timeScale = 0; this.time.timeScale = 0
    const cx = GAME_W / 2, cy = GAME_MAP_H / 2
    const root = this.add.container(0, 0).setDepth(215)
    this.bossIntro = root
    const backdrop = this.add.rectangle((GAME_W + SIDEBAR_W) / 2, GAME_H / 2, GAME_W + SIDEBAR_W, GAME_H, 0x05030a, 0.72).setInteractive()
    const pw = 560, ph = 300
    const panel = this.add.graphics().setPosition(cx, cy); drawGoldFrame(panel, pw, ph, 18, false, 0.97)
    const isBoss = def.tag === 'Boss'
    const tag = this.add.text(cx, cy - ph / 2 + 26, isBoss ? '魔　王' : '精　英', {
      fontSize: '15px', color: isBoss ? '#ff6a5a' : '#ff9a5a', fontStyle: 'bold'
    }).setOrigin(0.5)
    const title = metalText(this, cx, cy - ph / 2 + 66, `${def.name}　來襲`, 40)
    const entry = ENEMY_CODEX.find(e => e.id === def.id)
    const ability = entry ? entry.desc : '特殊能力開發中。'
    const adviceText = entry?.advice ?? '視其能力調整英雄陣容再應戰。'
    // Stack ability then advice from a fixed top, each wrapping (useAdvancedWrap for
    // CJK), so neither overflows the panel or collides with the 確認迎戰 button.
    const abilityTx = this.add.text(cx, cy - 44, `特殊能力：${ability}`, {
      fontSize: '15px', color: '#e8d9b8', align: 'center', lineSpacing: 4,
      wordWrap: { width: pw - 80, useAdvancedWrap: true }
    }).setOrigin(0.5, 0)
    const advice = this.add.text(cx, abilityTx.y + abilityTx.height + 16, `建議：${adviceText}`, {
      fontSize: '14px', color: '#c4b596', align: 'center', lineSpacing: 4,
      wordWrap: { width: pw - 80, useAdvancedWrap: true }
    }).setOrigin(0.5, 0)
    root.add([backdrop, panel, tag, title, abilityTx, advice])
    this.goldLabelButton(root, cx, cy + ph / 2 - 42, 200, 50, '確認迎戰', () => this.closeBossIntro(), 18)
  }

  private closeBossIntro() {
    this.bossIntro?.destroy(); this.bossIntro = undefined
    this.paused = false
    this.tweens.timeScale = this.gameSpeed; this.time.timeScale = this.gameSpeed
  }

  // ── Roguelike slot-machine ceremony ──────────────────────────────────────
  /**
   * Two horizontal reels spin together on one pull: the penalty reel settles at
   * 3s, the reward reel at 5s; a short beat later the overlay fades and play
   * begins. The result is pre-decided (already applied) — this is pure reveal.
   */
  private showRogueSlots(penalty: RogueOption, reward: RogueOption) {
    const CW = GAME_W + SIDEBAR_W, CH = GAME_H
    const root = this.add.container(0, 0).setDepth(300)
    const backdrop = this.add.rectangle(CW / 2, CH / 2, CW, CH, 0x05030a, 0.86)
      .setInteractive()   // eat clicks under the ceremony
    root.add(backdrop)
    root.add(metalText(this, CW / 2, 84, '隨 機 模 式', 46))
    root.add(this.add.text(CW / 2, 132, '命運已定，且看天意 — 一懲一獎', {
      fontSize: '16px', color: '#c4b596'
    }).setOrigin(0.5))

    const penReveal = this.makeReel(root, CW / 2, 250, penalty, ROGUE_PENALTIES, 0xc0392b, '懲　罰', 2000)
    const rewReveal = this.makeReel(root, CW / 2, 430, reward, ROGUE_REWARDS, 0xf1c40f, '獎　勵', 3000)

    // Enter button appears after both reels have revealed.
    this.time.delayedCall(3000 + 900, () => {
      penReveal(); rewReveal()
      const b = goldButton(this, CW / 2, 566, 260, 58, 12, () => {
        this.tweens.add({ targets: root, alpha: 0, duration: 220, onComplete: () => root.destroy() })
      })
      b.container.add(metalText(this, 0, 0, '進 入 戰 場', 24))
      root.add(b.container)
      b.container.setScale(0.6).setAlpha(0)
      this.tweens.add({ targets: b.container, scale: 1, alpha: 1, duration: 260, ease: 'Back.easeOut' })
    })
  }

  /**
   * One horizontal reel. Renders a masked window of option cells, scrolls with a
   * decelerating tween that lands the drawn option in the centre after `spinMs`,
   * then flashes it. Returns a reveal() that pops the final label big.
   */
  private makeReel(
    root: Phaser.GameObjects.Container,
    cx: number, cy: number,
    result: RogueOption, pool: RogueOption[], accent: number, tag: string, spinMs: number
  ): () => void {
    const cellW = 240, cellH = 96, winW = cellW, loops = 8
    // Gold frame (menu style) + colour-coded inner accent ring + tag label.
    const frame = this.add.graphics().setPosition(cx, cy)
    drawGoldFrame(frame, winW + 16, cellH + 16, 12, false, 0.96)
    frame.lineStyle(2.5, accent, 0.95); frame.strokeRoundedRect(-(winW + 6) / 2, -(cellH + 6) / 2, winW + 6, cellH + 6, 9)
    root.add(frame)
    root.add(this.add.text(cx - winW / 2 - 4, cy - cellH / 2 - 32, tag, { fontSize: '20px', color: Phaser.Display.Color.IntegerToColor(accent).rgba, fontStyle: 'bold', stroke: '#2a1608', strokeThickness: 4 }).setOrigin(0, 0.5))

    const strip = this.add.container(0, cy)
    root.add(strip)
    const targetIdx = Math.max(0, pool.findIndex(o => o.key === result.key))
    const total = loops * pool.length + targetIdx
    const cellNode = (opt: RogueOption, x: number) => {
      const g = this.add.container(x, 0)
      g.add(this.add.text(0, -22, opt.icon, { fontSize: '30px' }).setOrigin(0.5))
      g.add(this.add.text(0, 14, opt.name, { fontSize: '19px', color: '#f3e6c4', fontStyle: 'bold' }).setOrigin(0.5))
      return g
    }
    for (let i = 0; i <= total + 2; i++) {
      const opt = pool[i % pool.length]
      strip.add(cellNode(opt, i * cellW + cellW / 2))
    }
    // Mask the strip to the window
    const maskG = this.make.graphics({})
    maskG.fillRect(cx - winW / 2, cy - cellH / 2, winW, cellH)
    strip.setMask(maskG.createGeometryMask())

    // Land so the target cell centre sits at cx.
    strip.x = cx - cellW / 2
    const finalX = cx - (total * cellW + cellW / 2)
    this.tweens.add({ targets: strip, x: finalX, duration: spinMs, ease: 'Cubic.easeOut' })

    // Flash the frame when it stops.
    this.time.delayedCall(spinMs, () => {
      this.tweens.add({ targets: frame, alpha: 0.3, duration: 90, yoyo: true, repeat: 2 })
    })

    // reveal(): show the result name + description big beside the reel.
    return () => {
      const desc = this.add.text(cx, cy + cellH / 2 + 26, `${result.name}　—　${result.desc}`, {
        fontSize: '16px', color: Phaser.Display.Color.IntegerToColor(accent).rgba, fontStyle: 'bold',
        stroke: '#000', strokeThickness: 3
      }).setOrigin(0.5)
      root.add(desc)
    }
  }

  // ── Map ────────────────────────────────────────────────────────────────
  private drawMap() {
    // Grass base — two-tone checkerboard for a softer, modern field look
    const grass = this.add.graphics().setDepth(0)
    for (let cy = 0; cy < ROWS; cy++) {
      for (let cx = 0; cx < COLS; cx++) {
        const shade = (cx + cy) % 2 === 0 ? 0x62a84f : 0x579a46   // brighter, more vivid field
        grass.fillStyle(shade, 1)
        grass.fillRect(cx * TILE, cy * TILE, TILE, TILE)
      }
    }
    // Subtle grid overlay
    const g = this.add.graphics().setDepth(0)
    g.lineStyle(1, 0x000000, 0.06)
    for (let x = 0; x <= COLS; x++) { g.moveTo(x * TILE, 0); g.lineTo(x * TILE, GAME_MAP_H) }
    for (let y = 0; y <= ROWS; y++) { g.moveTo(0, y * TILE); g.lineTo(GAME_W, y * TILE) }
    g.strokePath()

    // Decorative trees/rocks scattered on a few non-path tiles (purely cosmetic)
    this.drawDecorations()

    // Hero panel separator + background
    const sep = this.add.graphics().setDepth(1)
    sep.fillStyle(0x1a1410, 1)
    sep.fillRect(0, GAME_MAP_H, GAME_W, HERO_PANEL_H)
    sep.lineStyle(3, 0x8b6f47, 1)
    sep.beginPath(); sep.moveTo(0, GAME_MAP_H); sep.lineTo(GAME_W, GAME_MAP_H); sep.strokePath()
  }

  private drawDecorations() {
    // Draw each terrain feature at its assigned tile (gameplay & visuals unified).
    for (const [key, type] of this.gameMap.terrain) {
      const [cx, cy] = key.split(',').map(Number)
      const x = cx * TILE + TILE / 2, y = cy * TILE + TILE / 2
      switch (type) {
        case 'mountain': this.drawMountain(x, y); break
        case 'bush': this.drawBush(x, y); break
        case 'swamp': this.drawSwamp(x, y); break
        case 'tree': this.drawTree(x, y); break
        case 'fort': this.drawFort(x, y); break
      }
    }
  }

  // 山 now uses the boulder icon (the former "rock" look), per the art direction.
  private drawMountain(x: number, y: number) {
    // A real cluster of boulders with facets, shadow & highlight.
    const g = this.add.graphics().setDepth(2)
    g.fillStyle(0x000000, 0.2); g.fillEllipse(x, y + 12, 34, 9)
    // big boulder
    g.fillStyle(0x747a82, 1)
    g.beginPath()
    g.moveTo(x - 16, y + 10); g.lineTo(x - 12, y - 8); g.lineTo(x + 2, y - 14)
    g.lineTo(x + 15, y - 6); g.lineTo(x + 17, y + 10)
    g.closePath(); g.fillPath()
    // facet highlight
    g.fillStyle(0x969ca6, 1)
    g.beginPath(); g.moveTo(x - 12, y - 8); g.lineTo(x + 2, y - 14); g.lineTo(x - 2, y - 2); g.closePath(); g.fillPath()
    // dark facet
    g.fillStyle(0x565c66, 1)
    g.beginPath(); g.moveTo(x + 2, y - 14); g.lineTo(x + 15, y - 6); g.lineTo(x + 6, y + 2); g.closePath(); g.fillPath()
    g.lineStyle(1, 0x3e434c, 0.8); g.beginPath(); g.moveTo(x + 2, y - 14); g.lineTo(x + 4, y + 6); g.strokePath()
    // small boulder beside
    g.fillStyle(0x7f858d, 1); g.fillEllipse(x + 16, y + 6, 14, 10)
    g.fillStyle(0x9aa0a9, 1); g.fillEllipse(x + 13, y + 3, 6, 4)
  }

  // 小城池 (fort): archer +20% here (takes over the old mountain buff role).
  private drawFort(x: number, y: number) {
    const g = this.add.graphics().setDepth(2)
    const wall = 0xb0a488, wallDk = 0x7d735d
    g.fillStyle(0x000000, 0.18); g.fillEllipse(x, y + 15, 40, 9)
    // keep body
    g.fillStyle(wall, 1); g.fillRect(x - 15, y - 6, 26, 20)
    g.fillStyle(wallDk, 1); g.fillRect(x - 15, y - 6, 5, 20)                 // shade
    g.fillStyle(wall, 1); for (let i = 0; i < 4; i++) g.fillRect(x - 15 + i * 7, y - 12, 4.5, 6) // battlements
    g.fillStyle(0x4a3a28, 1); g.fillRoundedRect(x - 4, y + 3, 8, 11, 2)       // gate
    // side tower (taller)
    g.fillStyle(0xc2b795, 1); g.fillRect(x + 9, y - 12, 9, 26)
    g.fillStyle(wall, 1); for (let i = 0; i < 2; i++) g.fillRect(x + 9 + i * 5, y - 17, 4, 5)
    // Flagpole raised above the side tower so the (animated) pennant reads clearly.
    g.lineStyle(2, 0x4a3a28, 1); g.beginPath(); g.moveTo(x + 13.5, y - 17); g.lineTo(x + 13.5, y - 32); g.strokePath()
    g.lineStyle(1, 0x3a2f20, 0.9); g.strokeRect(x - 15, y - 6, 26, 20); g.strokeRect(x + 9, y - 12, 9, 26)
    // Small triangular pennant that flutters in the wind (its own object).
    this.addFortPennant(x + 13.5, y - 32)
  }

  /** A small red triangular pennant on a fort pole that flutters via cheap tweens
   *  (drawn once, then scaleX/rotation yoyo — no per-frame redraw, unlike the big
   *  城池 flag). Keeps the fort's little pennant lively without per-fort update cost. */
  private addFortPennant(px: number, topY: number) {
    const g = this.add.graphics().setDepth(6).setPosition(px, topY)
    g.fillStyle(0xd4302a, 1); g.fillTriangle(0, 0, 0, 7.5, 13, 3.5)   // points right from the pole
    g.lineStyle(1, 0xf6c945, 0.9); g.beginPath(); g.moveTo(0, 0); g.lineTo(13, 3.5); g.strokePath()
    // Flutter: horizontal stretch + a gentle cloth tilt/bob, anchored at the pole (0,0).
    this.tweens.add({ targets: g, scaleX: 0.7, duration: 600 + Math.random() * 200, yoyo: true, repeat: -1, ease: 'Sine.easeInOut', delay: Math.random() * 400 })
    this.tweens.add({ targets: g, rotation: 0.14, duration: 820 + Math.random() * 200, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' })
  }

  /** Gentle wind-sway: rotate slightly back and forth around the object's base. */
  private addSway(obj: Phaser.GameObjects.Graphics, amp = 0.05, dur = 1500) {
    obj.rotation = -amp
    this.tweens.add({
      targets: obj, rotation: amp,
      duration: dur + Math.floor(Math.random() * 600),
      ease: 'Sine.easeInOut', yoyo: true, repeat: -1,
      delay: Math.floor(Math.random() * 800)
    })
  }

  private drawBush(x: number, y: number) {
    // Realistic grass tuft: many tapered curved blades fanning out.
    const g = this.add.graphics().setDepth(2).setPosition(x, y + 12) // pivot at ground
    g.fillStyle(0x000000, 0.12); g.fillEllipse(0, 2, 30, 7)
    const blades = [
      { dx: -13, h: 20, bend: -5, c: 0x3f7a35 },
      { dx: -8,  h: 27, bend: -3, c: 0x4f9440 },
      { dx: -3,  h: 32, bend: 2,  c: 0x57994a },
      { dx: 2,   h: 29, bend: 4,  c: 0x4f9440 },
      { dx: 7,   h: 33, bend: 3,  c: 0x62a652 },
      { dx: 12,  h: 24, bend: 6,  c: 0x3f7a35 },
      { dx: 16,  h: 18, bend: 7,  c: 0x4f9440 }
    ]
    for (const b of blades) {
      g.fillStyle(b.c, 1)
      g.beginPath()
      g.moveTo(b.dx - 2.4, 0)
      g.lineTo(b.dx + 2.4, 0)
      g.lineTo(b.dx + b.bend, -b.h)        // tapered curved tip
      g.closePath(); g.fillPath()
    }
    this.addSway(g, 0.11, 1150)   // grass sways a bit more (wind)
  }

  private drawSwamp(x: number, y: number) {
    // Water pool with a gentle shimmer (subtle pulse).
    const g = this.add.graphics().setDepth(1).setPosition(x, y)
    g.fillStyle(0x2e4636, 1); g.fillEllipse(0, 0, 50, 34)
    g.fillStyle(0x375a44, 1); g.fillEllipse(0, 0, 38, 24)
    g.fillStyle(0x49785a, 1); g.fillEllipse(-6, -3, 16, 10)
    g.fillStyle(0x9fd0a8, 0.85); g.fillCircle(8, 4, 2.5); g.fillCircle(-10, 6, 1.8); g.fillCircle(2, -6, 1.5)
    g.lineStyle(2, 0x3f6b3a, 1)
    g.beginPath(); g.moveTo(-15, 5); g.lineTo(-17, -8); g.strokePath()
    g.beginPath(); g.moveTo(15, 4); g.lineTo(18, -9); g.strokePath()
    // slow shimmering ripple
    this.tweens.add({
      targets: g, scaleX: 1.04, scaleY: 0.97,
      duration: 1800 + Math.floor(Math.random() * 600),
      ease: 'Sine.easeInOut', yoyo: true, repeat: -1
    })
  }

  private drawTree(x: number, y: number) {
    const g = this.add.graphics().setDepth(2).setPosition(x, y) // pivot near trunk
    g.fillStyle(0x000000, 0.15); g.fillEllipse(0, 14, 26, 8)
    g.fillStyle(0x6b4a2a, 1); g.fillRect(-3, 2, 6, 12)
    g.fillStyle(0x2f5e2a, 1); g.fillCircle(-8, 0, 11); g.fillCircle(8, 0, 11); g.fillCircle(0, -8, 13)
    g.fillStyle(0x3a7233, 1); g.fillCircle(-4, -4, 8); g.fillCircle(5, -2, 7)
    this.addSway(g, 0.06, 1550)   // tree canopy sways a bit more
  }

  private drawPath() {
    const PATH = this.gameMap.path
    const g = this.add.graphics().setDepth(3)
    // dark dirt edge
    g.lineStyle(TILE - 2, 0x5a4326, 1)
    g.beginPath(); g.moveTo(PATH[0].x, PATH[0].y)
    for (let i = 1; i < PATH.length; i++) g.lineTo(PATH[i].x, PATH[i].y)
    g.strokePath()
    // dirt road body
    g.lineStyle(TILE - 10, 0x9c7a4d, 1)
    g.beginPath(); g.moveTo(PATH[0].x, PATH[0].y)
    for (let i = 1; i < PATH.length; i++) g.lineTo(PATH[i].x, PATH[i].y)
    g.strokePath()
    // light center
    g.lineStyle(TILE - 26, 0xb89469, 1)
    g.beginPath(); g.moveTo(PATH[0].x, PATH[0].y)
    for (let i = 1; i < PATH.length; i++) g.lineTo(PATH[i].x, PATH[i].y)
    g.strokePath()

    this.drawStartArrow()
    this.drawCastle()
  }

  /** Start marker: a green direction arrow pointing along the path's first segment. */
  private drawStartArrow() {
    const PATH = this.gameMap.path
    const p0 = PATH[0], p1 = PATH[1]
    const ang = Math.atan2(p1.y - p0.y, p1.x - p0.x)
    const sx = Phaser.Math.Clamp(p0.x, 18, GAME_W - 18)
    const sy = p0.y
    const g = this.add.graphics().setDepth(5)
    g.fillStyle(0x1f7a34, 1)
    g.lineStyle(2, 0xffffff, 0.9)
    // arrow polygon pointing +x, then rotate via manual rotation of points
    const pts = [ {x: 6, y: 0}, {x: -10, y: -12}, {x: -4, y: 0}, {x: -10, y: 12} ]
    const rot = pts.map(p => ({
      x: sx + p.x * Math.cos(ang) - p.y * Math.sin(ang),
      y: sy + p.x * Math.sin(ang) + p.y * Math.cos(ang)
    }))
    g.beginPath(); g.moveTo(rot[0].x, rot[0].y)
    for (let i = 1; i < rot.length; i++) g.lineTo(rot[i].x, rot[i].y)
    g.closePath(); g.fillPath(); g.strokePath()
  }

  /** End marker: an ancient white-walled Chinese city (城池) with a gate tower. */
  private drawCastle() {
    const PATH = this.gameMap.path
    const end = PATH[PATH.length - 1]
    const ex = Phaser.Math.Clamp(end.x, 36, GAME_W - 6)
    const ey = Phaser.Math.Clamp(end.y, 54, GAME_MAP_H - 26)
    const g = this.add.graphics().setDepth(5)

    const wall = 0xf2efe6, wallSh = 0xd8d3c4, wallLine = 0xc2bdac
    const wood = 0x8a5a32
    const bronze = 0xb87333, bronzeDk = 0x8a4f24, bronzeLite = 0xd99a52

    // ground shadow
    g.fillStyle(0x000000, 0.2); g.fillEllipse(ex, ey + 20, 76, 13)

    // ── main white city wall ──
    g.fillStyle(wall, 1); g.fillRect(ex - 34, ey - 14, 68, 30)
    g.fillStyle(wallSh, 1); g.fillRect(ex - 34, ey + 8, 68, 8)        // base shading
    // brick courses
    g.lineStyle(1, wallLine, 0.7)
    for (let r = 0; r < 3; r++) { g.beginPath(); g.moveTo(ex - 34, ey - 6 + r * 7); g.lineTo(ex + 34, ey - 6 + r * 7); g.strokePath() }
    // crenellations (城垛) on top
    g.fillStyle(wall, 1)
    for (let i = 0; i < 6; i++) g.fillRect(ex - 34 + i * 12, ey - 22, 8, 9)
    g.fillStyle(wallSh, 1)
    for (let i = 0; i < 6; i++) g.fillRect(ex - 34 + i * 12, ey - 14, 8, 2)

    // ── arched bronze gate door ──
    g.fillStyle(bronze, 1); g.fillRect(ex - 9, ey - 4, 18, 20)
    g.fillStyle(bronze, 1); g.fillCircle(ex, ey - 4, 9)
    g.fillStyle(bronzeDk, 1); g.fillRect(ex - 1, ey - 12, 2, 28) // door split
    // arch trim (bronze highlight)
    g.lineStyle(2, bronzeLite, 1); g.beginPath(); g.arc(ex, ey - 4, 10, Math.PI, 0); g.strokePath()
    // door studs (lighter bronze)
    g.fillStyle(bronzeLite, 1)
    for (const dy of [ey - 4, ey + 2, ey + 8]) { g.fillCircle(ex - 5, dy, 1.3); g.fillCircle(ex + 5, dy, 1.3) }

    // ── gate tower (城樓) on top — flat-topped with crenellations, NO tiled roof ──
    g.fillStyle(wall, 1); g.fillRect(ex - 17, ey - 34, 34, 20)
    g.fillStyle(wallSh, 1); g.fillRect(ex - 17, ey - 17, 34, 3)
    // wooden posts + bronze-framed window
    g.fillStyle(wood, 1); g.fillRect(ex - 15, ey - 34, 3, 20); g.fillRect(ex + 12, ey - 34, 3, 20)
    g.fillStyle(0x2a2018, 1); g.fillRect(ex - 7, ey - 31, 14, 12)       // dark opening
    g.lineStyle(2, bronze, 1); g.strokeRect(ex - 7, ey - 31, 14, 12)    // bronze frame
    g.lineStyle(1, bronzeLite, 0.9); g.beginPath(); g.moveTo(ex, ey - 31); g.lineTo(ex, ey - 19); g.strokePath()
    // tower-top crenellations
    g.fillStyle(wall, 1)
    for (let i = 0; i < 5; i++) g.fillRect(ex - 17 + i * 7, ey - 41, 5, 7)

    // flag pole — the cloth itself is a separate animated object (waves in the wind)
    g.lineStyle(2, 0x4a3a28, 1); g.beginPath(); g.moveTo(ex, ey - 41); g.lineTo(ex, ey - 60); g.strokePath()
    this.createWavingFlag(ex + 1, ey - 60)
  }

  /** A red banner that ripples in the wind (redrawn each frame in update). */
  private createWavingFlag(poleX: number, topY: number) {
    this.cityFlag?.destroy()
    const g = this.add.graphics().setDepth(6)
    this.cityFlag = g
    this.cityFlagPos = { x: poleX, y: topY }
  }

  private updateCityFlag(timeMs: number) {
    const g = this.cityFlag, pos = this.cityFlagPos
    if (!g || !pos) return
    g.clear()
    const W = 22, H = 15, segs = 6
    const t = timeMs / 1000
    // Build top & bottom edges with a travelling sine wave
    const topPts: Array<{ x: number; y: number }> = []
    const botPts: Array<{ x: number; y: number }> = []
    for (let i = 0; i <= segs; i++) {
      const fx = i / segs
      const wave = Math.sin(t * 6 - fx * 4) * 3 * fx        // amplitude grows toward the free end
      topPts.push({ x: pos.x + fx * W, y: pos.y + wave })
      botPts.push({ x: pos.x + fx * W, y: pos.y + H + wave })
    }
    g.fillStyle(0xd4302a, 1)
    g.beginPath()
    g.moveTo(topPts[0].x, topPts[0].y)
    for (let i = 1; i <= segs; i++) g.lineTo(topPts[i].x, topPts[i].y)
    for (let i = segs; i >= 0; i--) g.lineTo(botPts[i].x, botPts[i].y)
    g.closePath(); g.fillPath()
    // gold trim along the top
    g.lineStyle(1.5, 0xf6c945, 0.9)
    g.beginPath(); g.moveTo(topPts[0].x, topPts[0].y)
    for (let i = 1; i <= segs; i++) g.lineTo(topPts[i].x, topPts[i].y)
    g.strokePath()
  }

  // ── Hero Slot Panel (in HERO_PANEL_H strip below map) ──────────────────
  private buildHeroSlots() {
    const slotCount = GameScene.MAX_TOWERS
    const slotW = 64, slotH = 64, gap = 30   // a touch more spacing so the hotkey sits between frames
    const totalW = slotCount * slotW + (slotCount - 1) * gap
    const startX = (GAME_W - totalW) / 2 + slotW / 2
    const y = GAME_MAP_H + HERO_PANEL_H / 2  // vertical center of panel
    for (let i = 0; i < slotCount; i++) {
      const cx = startX + i * (slotW + gap)
      const container = this.add.container(cx, y).setDepth(50)
      // "ready" glow ring (pulses gold when the ult is chargeable) — tight, subtle
      const glow = this.add.rectangle(0, 0, slotW + 8, slotH + 8, 0xffe07a, 0)
        .setStrokeStyle(3, 0xffe07a, 0)
      const frameG = this.add.graphics(); drawGoldFrame(frameG, slotW, slotH, 10, false, 0.92)
      const bg = this.add.rectangle(0, 0, slotW, slotH, 0xffffff, 0)   // invisible hit target
      // hotkey number OUTSIDE the frame (bottom-left) so the portrait never covers it;
      // the first slot spells out the「按鍵快捷」hint.
      const hk = metalText(this, -slotW / 2 - 6, slotH / 2 - 7, i === 0 ? '按鍵快捷 1' : `${i + 1}`, i === 0 ? 13 : 15).setOrigin(1, 0.5)
      container.add([glow, frameG, bg, hk])
      // 「大招」標題：在第一格快捷鍵「按鍵快捷 1」那一欄的最上面，字體大一些，
      // 讓玩家知道 1~5 是放大招用的。
      if (i === 0) {
        const ultTitle = metalText(this, -slotW / 2 - 6, -slotH / 2 + 4, '大招', 18).setOrigin(1, 0.5)
        container.add(ultTitle)
      }
      bg.setInteractive({ useHandCursor: true })
      bg.on('pointerdown', () => this.onHeroSlotClick(i))
      this.heroSlots.push({ container, bg, glow, frameG })
    }
  }

  private onHeroSlotClick(idx: number) {
    const slot = this.heroSlots[idx]
    if (!slot.tower) return
    audio.click()
    // Ready → cast (gated for targeted ults); not ready → select to inspect/upgrade.
    if (slot.tower.canCastUltimate()) {
      this.castTowerUltimate(slot.tower)
      this.refreshHeroSlot(idx)
    } else {
      this.selectTower(slot.tower)
    }
  }

  private refreshAllHeroSlots() {
    for (let i = 0; i < this.heroSlots.length; i++) this.refreshHeroSlot(i)
  }

  private refreshHeroSlot(idx: number) {
    const slot = this.heroSlots[idx]
    const tower = this.towers[idx] ?? undefined

    // Identity changed (placed, sold, or shifted) → rebuild the slot visuals
    if (slot.tower !== tower) {
      slot.portrait?.destroy(); slot.portrait = undefined
      slot.energyBar?.destroy(); slot.energyBar = undefined
      slot.energyBarBg?.destroy(); slot.energyBarBg = undefined
      slot.levelText?.destroy(); slot.levelText = undefined
      slot.nameText?.destroy(); slot.nameText = undefined
      // reset ready state so the new occupant re-evaluates cleanly
      slot.pulse?.stop(); slot.pulse = undefined; slot.ready = undefined
      slot.glow.setAlpha(0).setScale(1)
      slot.tower = tower
      if (tower) {
        slot.portrait = this.add.image(0, -6, portraitKey(tower.def.id)).setDisplaySize(48, 48)
        slot.nameText = this.add.text(0, 22, tower.def.name, {
          fontSize: '12px', color: '#e8d9b8', fontStyle: 'bold', stroke: '#000', strokeThickness: 3
        }).setOrigin(0.5)
        slot.energyBarBg = this.add.rectangle(0, 33, 56, 4, 0x000000, 0.8)
        slot.energyBar = this.add.rectangle(-28, 33, 0, 4, 0x9b59b6, 1).setOrigin(0, 0.5)
        slot.levelText = this.add.text(22, -22, '', {
          fontSize: '11px', color: '#fff200', fontStyle: 'bold', stroke: '#000', strokeThickness: 2
        }).setOrigin(0.5)
        slot.container.add([slot.portrait, slot.nameText, slot.energyBarBg, slot.energyBar, slot.levelText])
      }
    }

    if (!tower) {
      this.setSlotReady(slot, false)
      return
    }
    slot.levelText?.setText(`Lv${tower.level + 1}`)
    const pct = tower.energy / tower.def.ultimateEnergyMax
    if (slot.energyBar) {
      slot.energyBar.width = 56 * pct
      slot.energyBar.fillColor = pct >= 1 ? 0xf1c40f : 0x9b59b6
    }
    this.setSlotReady(slot, pct >= 1)
  }

  /** Toggle a slot's「可放大招」state. Transition-only (called every frame, so it
   *  must be cheap): a gentle alpha-pulsing gold ring + a brightened frame. */
  private setSlotReady(slot: GameScene['heroSlots'][number], on: boolean) {
    if (slot.ready === on) return   // no per-frame redraws — only on change
    slot.ready = on
    if (on) {
      slot.glow.setStrokeStyle(3, 0xffe07a, 1).setAlpha(0.35).setScale(1)
      slot.pulse?.stop()
      slot.pulse = this.tweens.add({
        targets: slot.glow, alpha: 1, scaleX: 1.05, scaleY: 1.05,
        duration: 560, yoyo: true, repeat: -1, ease: 'Sine.easeInOut'
      })
      if (slot.frameG) drawGoldFrame(slot.frameG, 64, 64, 10, true, 0.92)
    } else {
      slot.pulse?.stop(); slot.pulse = undefined
      slot.glow.setAlpha(0).setScale(1)
      if (slot.frameG) drawGoldFrame(slot.frameG, 64, 64, 10, false, 0.92)
    }
  }

  // ── Sidebar ────────────────────────────────────────────────────────────
  private buildSidebar() {
    const x = GAME_W
    this.add.rectangle(x, 0, SIDEBAR_W, GAME_H, 0x1a1410, 1).setOrigin(0, 0)
    this.add.rectangle(x, 0, 2, GAME_H, 0x8b6f47, 1).setOrigin(0, 0)

    // Title = current mode name (metallic, left-aligned so the rogue buff chips
    // have clear room on the right).
    const MODE_NAME: Record<GameMode, string> = { normal: '一般模式', hard: '困難模式', rogue: '隨機模式' }
    metalText(this, x + 16, 30, MODE_NAME[this.runMode] ?? '三國塔防', 24).setOrigin(0, 0.5)
    if (this.runMode === 'rogue' && this.runRogue) this.buildRogueChips(x + SIDEBAR_W - 80, x + SIDEBAR_W - 26, 30)

    // Legacy HUD texts kept (refreshHud still writes them) but hidden — the
    // visible HUD is the floating map pills.
    this.goldText = this.add.text(-9999, -9999, '', { fontSize: '15px' }).setVisible(false)
    this.lifeText = this.add.text(-9999, -9999, '', { fontSize: '15px' }).setVisible(false)
    this.waveText = this.add.text(-9999, -9999, '', { fontSize: '13px' }).setVisible(false)

    // Speed + pause now live on the map's top-right controls; the sidebar keeps
    // only the roster and the start / next-wave button.
    this.startWaveBtn = this.makeButton(x + SIDEBAR_W / 2, GAME_H - 32, '開始下一波', () => this.startNextWave())
    // statusText kept as a hidden no-op target (other code references it)
    this.statusText = this.add.text(-9999, -9999, '', { fontSize: '1px' })

    // ── Scrollable hero list (moved up: HUD/speed no longer occupy the sidebar) ──
    const listTop = 70
    const listH = (GAME_H - 58) - listTop
    this.heroListViewTop = listTop
    this.heroListViewH = listH

    const container = this.add.container(x, listTop)
    this.heroListContainer = container
    const cardH = 72, gap = 6
    let cy = 0
    // Fixed card order (roster): 張飛 典韋 夏侯淵 黃忠 郭嘉 周瑜 諸葛亮
    const cardOrder = ['zhangfei', 'dianwei', 'xiahouyuan', 'huangzhong', 'taishici', 'liuye', 'pangtong', 'guojia', 'zhouyu', 'zhugeliang']
    // Roguelike「禁用職業」: those heroes simply vanish from the roster panel.
    const orderedHeroes = cardOrder.map(id => HEROES.find(h => h.id === id))
      .filter((h): h is typeof HEROES[number] => !!h && !this.mods.disabledCategories.includes(h.category))
    for (const h of orderedHeroes) {
      const card = this.makeHeroCard(12, cy, h)
      container.add(card.container)
      this.heroCards.push({ ...card, localY: cy })
      cy += cardH + gap
    }
    this.heroListContentH = cy
    this.heroCardH = cardH
    // Clip the list to its viewport
    const maskG = this.make.graphics({})
    maskG.fillRect(x, listTop, SIDEBAR_W, listH)
    container.setMask(maskG.createGeometryMask())

    // Scroll affordance: subtle top/bottom gradient fades that fade the roster into
    // the sidebar background, so the player can tell there's more to scroll to.
    // Drawn ONCE and only toggled visible/hidden (no per-frame redraw cost).
    const bg = 0x1a1410, fadeH = 86   // taller gradient → the scroll cue reads much more clearly
    const ftop = this.add.graphics().setDepth(70)
    ftop.fillGradientStyle(bg, bg, bg, bg, 1, 1, 0, 0); ftop.fillRect(x, listTop, SIDEBAR_W, fadeH)
    const fbot = this.add.graphics().setDepth(70)
    fbot.fillGradientStyle(bg, bg, bg, bg, 0, 0, 1, 1); fbot.fillRect(x, listTop + listH - fadeH, SIDEBAR_W, fadeH)
    this.heroFadeTop = ftop; this.heroFadeBottom = fbot

    // Wheel scroll when hovering the list region
    this.input.on('wheel', (ptr: Phaser.Input.Pointer, _o: unknown, _dx: number, dy: number) => {
      if (ptr.x < x || ptr.y < listTop || ptr.y > listTop + listH) return
      this.scrollHeroList(dy)
    })
    this.updateHeroListClip()
  }

  private scrollHeroList(dy: number) {
    if (!this.heroListContainer) return
    const maxScroll = Math.max(0, this.heroListContentH - this.heroListViewH)
    this.heroListScrollY = Phaser.Math.Clamp(this.heroListScrollY + dy * 0.5, 0, maxScroll)
    this.heroListContainer.y = this.heroListViewTop - this.heroListScrollY
    this.updateHeroListClip()
  }

  /** Clip each card's click area to the part that's actually visible inside the
   *  list viewport. A half-shown card stays clickable on its visible half, while
   *  the off-view portion never steals clicks from the controls below. */
  private updateHeroListClip() {
    for (const card of this.heroCards) {
      const top = card.localY - this.heroListScrollY            // card top relative to viewport top
      // visible portion in CARD-LOCAL coordinates (0..cardH)
      const visTop = Math.max(0, -top)
      const visBottom = Math.min(this.heroCardH, this.heroListViewH - top)
      const ha = card.bg.input?.hitArea as Phaser.Geom.Rectangle | undefined
      if (!card.bg.input || !ha) continue
      if (visBottom - visTop <= 2) {
        card.bg.input.enabled = false
      } else {
        card.bg.input.enabled = true
        ha.y = visTop
        ha.height = visBottom - visTop
      }
    }
    this.updateHeroFades()
  }

  /** Show the top/bottom scroll fades only when there is roster off-screen that way. */
  private updateHeroFades() {
    const maxScroll = Math.max(0, this.heroListContentH - this.heroListViewH)
    this.heroFadeTop?.setVisible(this.heroListScrollY > 2)
    this.heroFadeBottom?.setVisible(this.heroListScrollY < maxScroll - 2)
  }

  private setGameSpeed(sp: number) {
    this.gameSpeed = sp
    // Only apply when not paused (paused keeps timeScale = 0)
    if (!this.paused) {
      this.tweens.timeScale = sp
      this.time.timeScale = sp
    }
    this.refreshTopSpeed()
  }

  private static ROLE_LABEL: Record<string, string> = { warrior: '戰士', archer: '弓手', mage: '法師', siege: '拋投' }
  private static ROLE_COLOR: Record<string, string> = { warrior: '#e07a5a', archer: '#7ac86a', mage: '#6aa8ff', siege: '#d99a4a' }

  /** Ultimate coverage tag shown after the ult name. */
  private static ULT_SCOPE: Record<string, string> = {
    zhangfei: '全圖', dianwei: '範圍', xiahouyuan: '直線',
    huangzhong: '全圖', guojia: '全圖', zhouyu: '全圖', zhugeliang: '全圖',
    liuye: '全圖', pangtong: '範圍', taishici: '全圖'
  }

  /** Manual CJK word-wrap: Phaser's built-in wordWrap only breaks on spaces, so
   *  space-less Chinese never wraps. Insert newlines by accumulated character
   *  width (ASCII/digits ≈ half a full-width glyph). `maxUnits` = box width / font px. */
  private static wrapCJK(str: string, maxUnits: number): string {
    let line = 0, out = ''
    for (const ch of str) {
      if (ch === '\n') { out += ch; line = 0; continue }
      const w = ch.charCodeAt(0) < 0x2e80 ? 0.55 : 1
      if (line + w > maxUnits && line > 0) { out += '\n'; line = 0 }
      out += ch; line += w
    }
    return out
  }

  /** Short ability blurb (≤~30 chars each line) built from the hero's own data. */
  private heroBlurb(def: HeroDef): { atk: string; ult: string } {
    const s = def.levels[0]
    const pct = (v?: number) => `${Math.round((v ?? 0) * 100)}%`
    const sec = (v?: number) => `${((v ?? 0) / 1000).toFixed(1)}s`
    switch (def.id) {
      case 'zhangfei': return { atk: `${pct(s.stunChance)}機率小範圍暈${sec(s.stunDuration)}`, ult: `全圖暈眩3秒＋重擊` }
      case 'dianwei': return { atk: `極速單體連擊、鎖定猛攻`, ult: `神鬼亂舞：6秒攻速暴增` }
      case 'xiahouyuan': return { atk: `連弩穿透最多4敵、傷害遞減`, ult: `直線4連射穿透` }
      case 'huangzhong': return { atk: `長程炮擊、落點範圍傷害`, ult: `全圖箭雨轟炸` }
      case 'taishici': return { atk: `緩速30%3s、疊2層冰凍；打控場(暈/凍/緩)敵+30%傷；擊殺→範圍緩速`, ult: `精準射5發高傷冰箭、優先狙boss` }
      case 'guojia': return { atk: `冰霜緩速、疊2層冰凍`, ult: `全圖暴風雪緩速10秒` }
      case 'zhouyu': return { atk: `火焰範圍傷害＋燃燒`, ult: `全圖火箭雨＋燃燒` }
      case 'zhugeliang': return { atk: `雷電彈跳${s.chainCount}敵＋破甲加傷`, ult: `鎖血最高處全圖連環雷` }
      case 'liuye': return { atk: `投石車超遠程、落點範圍同傷`, ult: `連發拋射＋8顆隕石轟炸密集區` }
      case 'pangtong': return { atk: `投石車近程速射、落點範圍同傷`, ult: `攻速5/秒×5秒，隨機拋射範圍內敵兵` }
    }
    return { atk: def.description, ult: def.ultimateName }
  }

  private makeHeroCard(x: number, y: number, def: HeroDef) {
    const w = SIDEBAR_W - 24, h = 72
    const container = this.add.container(x, y)
    // Gold frame visual (menu style); an invisible rect on top stays the hit /
    // clip target so the list scroll logic is unchanged.
    const frameG = this.add.graphics().setPosition(w / 2, h / 2)
    drawGoldFrame(frameG, w, h, 10, false, 0.92)
    const bg = this.add.rectangle(0, 0, w, h, 0xffffff, 0).setOrigin(0, 0)
    const portrait = this.add.image(32, 36, portraitKey(def.id)).setDisplaySize(54, 54)

    const role = GameScene.ROLE_LABEL[def.category] ?? ''
    const roleColor = GameScene.ROLE_COLOR[def.category] ?? '#d9c9a8'
    // Line 1: 俗稱 - 名字 - 職業
    const title = this.add.text(66, 6, `${def.title}`, { fontSize: '11px', color: '#a8967a' })
    const nameLine = this.add.text(66, 20, def.name, { fontSize: '17px', color: '#f3e6c4', fontStyle: 'bold' })
    const roleTag = this.add.text(66 + nameLine.width + 8, 24, role, { fontSize: '12px', color: roleColor, fontStyle: 'bold' })

    const lv0 = def.levels[0]
    const stats = this.add.text(66, 42,
      `傷${lv0.damage} 程${lv0.range} 速${(1000 / lv0.attackInterval).toFixed(1)}`,
      { fontSize: '11px', color: '#a89878' })
    const scope = GameScene.ULT_SCOPE[def.id] ?? ''
    const ult = this.add.text(66, 56, `⚡${def.ultimateName}・${scope}`,
      { fontSize: '10px', color: '#d9b86a' })

    const cost = this.add.text(w - 6, 6, `$${def.cost}`, { fontSize: '13px', color: '#f1c40f', fontStyle: 'bold' }).setOrigin(1, 0)
    const reasonText = this.add.text(w - 6, h - 16, '', { fontSize: '10px', color: '#ff5555', fontStyle: 'bold' }).setOrigin(1, 0)
    container.add([frameG, portrait, title, nameLine, roleTag, stats, ult, cost, reasonText, bg])

    bg.setInteractive({ useHandCursor: true })
    bg.on('pointerdown', () => { audio.click(); this.selectHero(def) })
    bg.on('pointerover', () => { this.showHeroTip(def, y); this.tweens.add({ targets: container, scaleX: 1.03, scaleY: 1.03, duration: 90 }) })
    bg.on('pointerout', () => { this.hideHeroTip(); this.tweens.add({ targets: container, scaleX: 1, scaleY: 1, duration: 90 }) })

    // Memoized frame redraw — refreshHud() runs this for all cards on every gold
    // change; only re-draw the (expensive) graphics when enabled/selected flips.
    let lastFrameKey = ''
    const setEnabled = (on: boolean, reason?: string) => {
      const sel = this.selectedHero?.id === def.id
      const key = `${on ? 1 : 0}|${sel ? 1 : 0}`
      if (key !== lastFrameKey) {
        drawGoldFrame(frameG, w, h, 10, sel, on ? 0.92 : 0.7)
        lastFrameKey = key
      }
      container.setAlpha(on ? 1 : 0.55)
      reasonText.setText(on ? '' : (reason ?? ''))
      reasonText.setColor(reason === '已上場' ? '#5dde7a' : '#ff5555')
    }
    return { container, def, bg, setEnabled }
  }

  // Hover tooltip for a hero card — floats over the map (left of the sidebar) so it
  // never covers the other cards, and is kept translucent so the map still shows.
  private showHeroTip(def: HeroDef, _cardLocalY: number) {
    this.hideHeroTip()
    const b = this.heroBlurb(def)
    const scope = GameScene.ULT_SCOPE[def.id] ?? ''
    const role = GameScene.ROLE_LABEL[def.category] ?? ''
    const tw = 198, pad = 10, wrapW = tw - pad * 2
    const px = GAME_W - tw - 12
    const c = this.add.container(px, 0).setDepth(80)
    const lines = [
      { t: `${def.name}　${role}`, c: '#ffe9b0', s: '13px', bold: true },
      { t: `普攻：${b.atk}`, c: '#d9e8ff', s: '11px', bold: false },
      { t: `⚡${def.ultimateName}（${scope}）`, c: '#ffd86a', s: '11px', bold: true },
      { t: `　${b.ult}`, c: '#c9d6ea', s: '11px', bold: false },
      ...(def.category === 'siege' ? [{ t: `唯一可放置於石頭地形（攻擊+10%）`, c: '#8fd0a0', s: '10px', bold: false }] : [])
    ]
    // Each line wraps within the box; stack with dynamic heights so long ability
    // text (太史慈) no longer overruns the panel edge.
    let y = pad
    const texts: Phaser.GameObjects.Text[] = []
    for (const l of lines) {
      const wrapped = GameScene.wrapCJK(l.t, wrapW / parseInt(l.s))
      const t = this.add.text(pad, y, wrapped, { fontSize: l.s, color: l.c, fontStyle: l.bold ? 'bold' : 'normal', lineSpacing: 2 })
      texts.push(t); y += t.height + 4
    }
    const th = y + pad - 4
    const py = Phaser.Math.Clamp(this.input.activePointer.y - 20, 8, GAME_MAP_H - th - 8)
    c.y = py
    const bg = this.add.rectangle(0, 0, tw, th, 0x14100a, 0.85).setOrigin(0, 0).setStrokeStyle(1, 0xf1c40f, 0.7)
    c.add(bg); c.add(texts)
    this.heroTip = c
  }

  private hideHeroTip() {
    this.heroTip?.destroy(); this.heroTip = undefined
  }

  private makeButton(cx: number, cy: number, label: string, onClick: () => void) {
    const c = this.add.container(cx, cy)
    const w = SIDEBAR_W - 32, h = 42
    const frame = this.add.graphics(); drawGoldFrame(frame, w, h, 11, false, 0.96)
    // small play glyph to the left of the label
    const play = makeIcon(this, 'play', 16).setPosition(-w / 2 + 22, 0)
    const tx = metalText(this, 8, 0, label, 17)
    const bg = this.add.rectangle(0, 0, w, h, 0xffffff, 0).setInteractive({ useHandCursor: true })
    c.add([frame, play, tx, bg])
    bg.on('pointerdown', () => {
      audio.click()
      onClick()
      // click feedback: quick press-bounce + a bright frame flash
      this.tweens.add({ targets: c, scaleX: 0.95, scaleY: 0.95, duration: 70, yoyo: true })
      drawGoldFrame(frame, w, h, 11, true, 0.96)
      this.time.delayedCall(140, () => drawGoldFrame(frame, w, h, 11, false, 0.96))
    })
    bg.on('pointerover', () => { drawGoldFrame(frame, w, h, 11, true, 0.96); this.tweens.add({ targets: c, scale: 1.03, duration: 90 }) })
    bg.on('pointerout', () => { drawGoldFrame(frame, w, h, 11, false, 0.96); this.tweens.add({ targets: c, scale: 1, duration: 90 }) })
    ;(c as any)._bg = bg; (c as any)._tx = tx; (c as any)._frame = frame; (c as any)._w = w; (c as any)._h = h
    return c
  }

  private setButtonLabel(btn: Phaser.GameObjects.Container, label: string) {
    const tx = (btn as any)._tx as Phaser.GameObjects.Text
    tx.setText(label)
  }
  private setButtonEnabled(btn: Phaser.GameObjects.Container, on: boolean) {
    btn.setAlpha(on ? 1 : 0.5)
    const bg = (btn as any)._bg as Phaser.GameObjects.Rectangle
    if (!on) bg.disableInteractive()
    else bg.setInteractive({ useHandCursor: true })
  }

  // ── HUD ────────────────────────────────────────────────────────────────
  private refreshHud() {
    this.goldText.setText(`💰 金錢：${this.economy.gold}`)
    this.lifeText.setText(`❤  血量：${this.economy.life}`)
    this.waveText.setText(`第 ${this.level} 關　波次 ${this.waves.currentWaveNumber}/${this.waves.totalWaves}`)
    // Floating map HUD (icons)
    this.mapLifeText?.setText(`${this.economy.life}`)
    this.mapGoldText?.setText(`${this.economy.gold}`)
    this.mapWaveText?.setText(`${this.level} - ${this.waves.currentWaveNumber}/${this.waves.totalWaves}`)
    const placedIds = new Set(this.towers.map(t => t.def.id))
    const full = this.towers.length >= GameScene.MAX_TOWERS
    for (const card of this.heroCards) {
      const placed = placedIds.has(card.def.id)
      const enabled = !placed && !full && this.economy.canAfford(card.def.cost)
      card.setEnabled(enabled, placed ? '已上場' : (full ? '場上已滿' : undefined))
    }
  }

  static MAX_TOWERS = 5

  // ── Interaction ────────────────────────────────────────────────────────
  private selectHero(def: HeroDef) {
    if (!this.canSelectHero(def)) return
    this.clearTowerSelection()
    this.selectedHero = def
    this.refreshHud()
    this.refreshGhost()
  }

  private canSelectHero(def: HeroDef): boolean {
    if (!this.economy.canAfford(def.cost)) return false
    if (this.towers.length >= GameScene.MAX_TOWERS) return false
    if (this.towers.some(t => t.def.id === def.id)) return false
    return true
  }

  private clearSelection() {
    this.selectedHero = null
    this.placementGhost?.destroy(); this.placementGhost = undefined
    this.clearTowerSelection()
    this.refreshHud()
  }

  private clearTowerSelection() {
    if (this.selectedTower) {
      this.selectedTower.setSelected(false)
      this.selectedTower = null
    }
    this.upgradePanel?.destroy(); this.upgradePanel = undefined
    this.upgradePanelRect = undefined
  }

  private refreshGhost() {
    this.placementGhost?.destroy(); this.placementGhost = undefined
    if (!this.selectedHero) return
    const c = this.add.container(-9999, -9999).setDepth(50)
    const range = this.add.circle(0, 0, this.selectedHero.levels[0].range, this.selectedHero.color, 0.1)
      .setStrokeStyle(1, this.selectedHero.color, 0.6)
    const body = this.add.image(0, 0, portraitKey(this.selectedHero.id))
      .setDisplaySize(48, 48)
      .setAlpha(0.85)
    const bonus = this.add.text(0, -34, '', { fontSize: '12px', color: '#ffe066', fontStyle: 'bold', stroke: '#000', strokeThickness: 3 }).setOrigin(0.5)
    const warn = this.add.text(0, 33, '', { fontSize: '13px', color: '#ff6b6b', fontStyle: 'bold', stroke: '#1a0000', strokeThickness: 4 }).setOrigin(0.5)
    c.add([range, body, bonus, warn])
    ;(c as any)._bonusText = bonus
    ;(c as any)._warnText = warn
    ;(c as any)._body = body
    this.placementGhost = c
  }

  private onPointerMove(p: Phaser.Input.Pointer) {
    // Hover a placed hero (its tile) → preview range, no click needed.
    if (!this.selectedHero) {
      const ht = p.worldX < GAME_W ? this.towerAt(p.worldX, p.worldY) : null
      if (ht !== this.hoverTower) {
        if (this.hoverTower && !this.hoverTower.selected) this.hoverTower.showRange(false)
        this.hoverTower = ht ?? undefined
        if (ht && !ht.selected) ht.showRange(true)
      }
      return
    }
    if (!this.placementGhost) return
    const cell = this.worldToCell(p.worldX, p.worldY)
    if (!cell) { this.placementGhost.setPosition(-9999, -9999); return }
    const { cx, cy } = cell
    const wx = cx * TILE + TILE / 2
    const wy = cy * TILE + TILE / 2
    this.placementGhost.setPosition(wx, wy)
    const canPlace = this.canPlaceAt(cx, cy)
    // Keep the container fully opaque so the「不可放置」warning reads as solid text;
    // only the hero body dims when blocked (was: whole ghost → 0.55, which faded
    // the warning into a ghostly, hard-to-read state).
    this.placementGhost.setAlpha(1)
    const bonusText = (this.placementGhost as any)._bonusText as Phaser.GameObjects.Text
    const warnText = (this.placementGhost as any)._warnText as Phaser.GameObjects.Text
    const body = (this.placementGhost as any)._body as Phaser.GameObjects.Image
    const terr = this.gameMap.terrain.get(`${cx},${cy}`)
    if (bonusText) { const m = this.terrainDamageMul(this.selectedHero, cx, cy); bonusText.setText(canPlace && m > 1 ? `攻擊+${Math.round((m - 1) * 100)}%` : '') }
    if (warnText) {
      let reason = ''
      if (!canPlace) {
        if (terr === 'swamp') reason = '✕ 沼澤不可放置'
        else if (terr === 'mountain') reason = '✕ 石頭不可放置'
        else reason = '✕ 此處不可放置'
      }
      warnText.setText(reason)
    }
    body?.setTint(canPlace ? 0xffffff : 0xff7a7a)   // red wash when blocked
    body?.setAlpha(canPlace ? 0.85 : 0.5)           // dim the body (not the warning) when blocked
  }

  private onPointerDown(p: Phaser.Input.Pointer) {
    if (this.gameOver) return

    // Ignore clicks inside the floating upgrade popup — its own buttons handle them.
    // (Phaser's scene-level pointerdown fires regardless of stopPropagation.)
    if (this.upgradePanelRect) {
      const r = this.upgradePanelRect
      if (p.worldX >= r.x && p.worldX <= r.x + r.w && p.worldY >= r.y && p.worldY <= r.y + r.h) return
    }

    if (this.selectedHero) {
      const cell = this.worldToCell(p.worldX, p.worldY)
      if (!cell) return
      if (!this.canPlaceAt(cell.cx, cell.cy)) return
      if (!this.economy.spend(this.selectedHero.cost)) return
      this.placeTower(this.selectedHero, cell.cx, cell.cy)
      this.clearSelection()
      return
    }

    // Quick-upgrade arrow takes priority so the click never falls through to a
    // hero beneath the floating chip. While it's still upgradeable, repeated
    // clicks keep upgrading; once it's gone, a click selects the hero below.
    const upT = this.upgradeArrowAt(p.worldX, p.worldY)
    if (upT) { this.tryQuickUpgrade(upT); return }

    // Click on a tower?
    const wx = p.worldX, wy = p.worldY
    if (wx < GAME_W) {
      const t = this.towerAt(wx, wy)
      if (t) {
        this.selectTower(t)
        return
      } else {
        this.clearTowerSelection()
      }
    }
  }

  private worldToCell(wx: number, wy: number): { cx: number; cy: number } | null {
    if (wx < 0 || wx >= GAME_W || wy < 0 || wy >= GAME_MAP_H) return null
    return { cx: Math.floor(wx / TILE), cy: Math.floor(wy / TILE) }
  }

  private canPlaceAt(cx: number, cy: number): boolean {
    const key = `${cx},${cy}`
    if (this.gameMap.tileSet.has(key)) return false
    if (cx < 0 || cx >= COLS || cy < 0 || cy >= ROWS) return false
    // Swamp always blocks building. Boulders (石頭) block everyone EXCEPT the
    // 拋投(siege) class — they're the only ones who can set up on rocky ground
    // (no terrain bonus there, just a placement option most other heroes lack).
    const terr = this.gameMap.terrain.get(key)
    if (terr === 'swamp') return false
    if (terr === 'mountain' && this.selectedHero?.category !== 'siege') return false
    return !this.towers.some(t => t.tileKey === key)
  }

  /** Terrain attack bonus: 弓手→城池、法師→草叢、戰士→樹、拋投→石頭，各 +20%. */
  private terrainDamageMul(def: HeroDef, cx: number, cy: number): number {
    const terr = this.gameMap.terrain.get(`${cx},${cy}`)
    if (terr === 'fort' && def.category === 'archer') return 1.2
    if (terr === 'bush' && def.category === 'mage') return 1.2
    if (terr === 'tree' && def.category === 'warrior') return 1.2
    if (terr === 'mountain' && def.category === 'siege') return 1.1   // 拋投是唯一能站石頭的職業，站石頭 +10%
    return 1
  }

  private placeTower(def: HeroDef, cx: number, cy: number) {
    const x = cx * TILE + TILE / 2
    const y = cy * TILE + TILE / 2
    const mul = this.terrainDamageMul(def, cx, cy)
    const t = new Tower(this, def, x, y, `${cx},${cy}`, this.projectiles, () => this.enemies)
    t.setDamageMul(mul)
    t.energyActive = this.hasStarted   // only regen energy once the battle is under way
    if (mul > 1) {
      const fx = this.add.text(x, y - 30, `攻擊 +${Math.round((mul - 1) * 100)}%`, { fontSize: '13px', color: '#ffe066', fontStyle: 'bold', stroke: '#000', strokeThickness: 3 }).setOrigin(0.5).setDepth(45)
      this.tweens.add({ targets: fx, y: y - 56, alpha: 0, duration: 1200, onComplete: () => fx.destroy() })
    }
    t.baseObject().on('pointerdown', (e: Phaser.Input.Pointer) => {
      e.event.stopPropagation()
      this.selectTower(t)
    })
    this.towers.push(t)
    this.refreshAllHeroSlots()
    this.refreshHud()
  }

  private towerAt(wx: number, wy: number): Tower | null {
    for (const t of this.towers) {
      const p = t.position()
      if (Math.hypot(p.x - wx, p.y - wy) < 26) return t
    }
    return null
  }

  private selectTower(t: Tower) {
    this.clearTowerSelection()
    this.selectedHero = null
    this.placementGhost?.destroy(); this.placementGhost = undefined
    this.selectedTower = t
    t.setSelected(true)
    this.showUpgradePanel(t)
  }

  private showUpgradePanel(t: Tower) {
    this.upgradePanel?.destroy()
    const w = 210
    const cur = t.stats
    const nxt = t.isMaxLevel ? null : t.def.levels[t.level + 1]
    const arrow = (a: number | undefined, b: number | undefined, fmt = (v: number) => `${v}`) => {
      if (a === undefined) return ''
      if (b === undefined || b === a) return `  ${fmt(a)}`
      const better = b > a
      return `  ${fmt(a)} → §${better ? 'g' : 'r'}${fmt(b)}§`
    }
    const pctf = (v: number) => `${Math.round(v * 100)}%`
    const secf = (v: number) => `${(v / 1000).toFixed(1)}s`
    // Detailed per-level stats — only the fields this hero actually uses.
    const statLines: Array<[string, string]> = [
      ['傷害', arrow(cur.damage, nxt?.damage)],
      ['射程', arrow(cur.range, nxt?.range)],
      ['攻速', arrow(1000 / cur.attackInterval, nxt ? 1000 / nxt.attackInterval : undefined, v => `${v.toFixed(2)}/s`)]
    ]
    const optLine = (label: string, a?: number, b?: number, fmt?: (v: number) => string) => { if (a || b) statLines.push([label, arrow(a, b, fmt)]) }
    optLine('濺射', cur.splashRadius, nxt?.splashRadius)
    optLine('暈率', cur.stunChance, nxt?.stunChance, pctf)
    optLine('暈時', cur.stunDuration, nxt?.stunDuration, secf)
    optLine('暈範圍', cur.stunRadius, nxt?.stunRadius)
    optLine('鏈數', cur.chainCount, nxt?.chainCount)
    optLine('鏈程', cur.chainRange, nxt?.chainRange)
    optLine('破甲', cur.shockBonus, nxt?.shockBonus, pctf)
    optLine('燃燒', cur.burnDps, nxt?.burnDps, v => `${v}/s`)
    if (cur.slowFactor || nxt?.slowFactor) {
      const sa = cur.slowFactor != null ? Math.round((1 - cur.slowFactor) * 100) : undefined
      const sb = nxt?.slowFactor != null ? Math.round((1 - nxt.slowFactor) * 100) : undefined
      statLines.push(['緩速', arrow(sa, sb, v => `${v}%`)])
    }

    // Dynamic height: header + stat lines + buttons + trait block.
    const headerH = 46
    const linesH = statLines.length * 17
    const btnH = 34
    const traitH = 78   // room for wrapped ability text (太史慈 blurb spans 2 lines)
    const panelH = headerH + linesH + 6 + btnH + 10 + traitH + 8

    const tp = t.position()
    let x = tp.x + 34
    if (x + w > GAME_W - 6) x = tp.x - 34 - w
    x = Phaser.Math.Clamp(x, 6, GAME_W - w - 6)
    let y = Phaser.Math.Clamp(tp.y - panelH / 2, 6, GAME_MAP_H - panelH - 6)
    // Top layer (above the pause overlay) so heroes can be inspected while paused.
    const c = this.add.container(x, y).setDepth(130)
    this.upgradePanelRect = { x, y, w, h: panelH }
    const bg = this.add.rectangle(0, 0, w, panelH, 0x2a1f15, 0.9).setOrigin(0, 0).setStrokeStyle(2, 0xf1c40f)
    bg.setInteractive()
    bg.on('pointerdown', (e: Phaser.Input.Pointer) => e.event.stopPropagation())
    const portrait = this.add.image(24, 22, portraitKey(t.def.id)).setDisplaySize(40, 40)
    const name = this.add.text(48, 4, `${t.def.name}  Lv${t.level + 1}`, { fontSize: '15px', color: '#fff', fontStyle: 'bold' })
    const title = this.add.text(48, 22, t.def.title, { fontSize: '10px', color: '#8b6f47' })

    let yc = headerH + 6
    const statTexts: Phaser.GameObjects.Text[] = []
    const nextHint = nxt ? this.add.text(w - 8, headerH - 12, '（→ 升級後）', { fontSize: '9px', color: '#8b6f47' }).setOrigin(1, 0) : null
    if (nextHint) statTexts.push(nextHint)
    for (const [label, val] of statLines) {
      statTexts.push(this.add.text(8, yc, label, { fontSize: '12px', color: '#8b6f47' }))
      const parts = val.split(/§/)
      let lineX = 54
      for (const p of parts) {
        if (!p) continue
        let color = '#d9c9a8', text = p
        if (p.startsWith('g')) { color = '#2ecc71'; text = p.slice(1) }
        else if (p.startsWith('r')) { color = '#e74c3c'; text = p.slice(1) }
        const tx = this.add.text(lineX, yc, text, { fontSize: '12px', color, fontStyle: 'bold' })
        lineX += tx.width
        statTexts.push(tx)
      }
      yc += 17
    }

    const btnY = yc + 6
    const canAffordUpgrade = !t.isMaxLevel && this.economy.canAfford(t.upgradeCost)
    const upgradeLabel = t.isMaxLevel ? '已滿級' : `升級 $${t.upgradeCost}`
    const upColor = t.isMaxLevel ? 0x4a3a28 : (canAffordUpgrade ? 0x27ae60 : 0x3a4a38)
    const upBtn = this.add.rectangle(8, btnY, (w - 24) / 2, 28, upColor, 1)
      .setOrigin(0, 0).setStrokeStyle(1, 0xffffff, canAffordUpgrade ? 0.5 : 0.2)
    const upTx = this.add.text(8 + (w - 24) / 4, btnY + 14, upgradeLabel, { fontSize: '12px', color: canAffordUpgrade ? '#fff' : '#8a9888', fontStyle: 'bold' }).setOrigin(0.5)
    const sellBtn = this.add.rectangle(8 + (w - 24) / 2 + 8, btnY, (w - 24) / 2, 28, 0xc0392b, 1)
      .setOrigin(0, 0).setStrokeStyle(1, 0xffffff, 0.5)
    const sellTx = this.add.text(8 + (w - 24) / 2 + 8 + (w - 24) / 4, btnY + 14, `出售 $${t.sellValue}`, { fontSize: '12px', color: '#fff', fontStyle: 'bold' }).setOrigin(0.5)

    // Trait block (no more "Q"): character ability, from the same data as the card tip.
    const blurb = this.heroBlurb(t.def)
    const scope = GameScene.ULT_SCOPE[t.def.id] ?? ''
    const traitY = btnY + 36
    const ultReady = t.canCastUltimate()
    const wrapU = (w - 16) / 10
    const atkTx = this.add.text(8, traitY, GameScene.wrapCJK(`普攻：${blurb.atk}`, wrapU), { fontSize: '10px', color: '#c9d6ea', lineSpacing: 2 })
    const ultTx = this.add.text(8, atkTx.y + atkTx.height + 4, `⚡${t.def.ultimateName}（${scope}）`, { fontSize: '10px', color: '#ffd86a', fontStyle: 'bold' })
    const ultInfoTx = this.add.text(8, ultTx.y + ultTx.height + 3, GameScene.wrapCJK(ultReady ? `　${blurb.ult}　⚡可放` : `　${blurb.ult}　(${Math.round(t.energy)}/${t.def.ultimateEnergyMax})`, wrapU), { fontSize: '10px', color: ultReady ? '#8be08b' : '#9a8c72', lineSpacing: 2 })

    const closeBtn = this.add.text(w - 8, 4, '✕', { fontSize: '16px', color: '#8b6f47', fontStyle: 'bold' }).setOrigin(1, 0)
    closeBtn.setInteractive({ useHandCursor: true })
    closeBtn.on('pointerdown', (e: Phaser.Input.Pointer) => { e.event.stopPropagation(); this.clearTowerSelection() })

    c.add([bg, portrait, name, title, ...statTexts, upBtn, upTx, sellBtn, sellTx, atkTx, ultTx, ultInfoTx, closeBtn])
    this.upgradePanel = c

    // Only interactive when affordable & not maxed
    if (canAffordUpgrade) {
      upBtn.setInteractive({ useHandCursor: true }).on('pointerdown', (e: Phaser.Input.Pointer) => {
        e.event.stopPropagation()
        audio.click()
        if (this.economy.spend(t.upgradeCost)) {
          t.upgrade()
          this.refreshAllHeroSlots()
          // Keep the panel open only if the player can still upgrade again; otherwise close.
          if (!t.isMaxLevel && this.economy.canAfford(t.upgradeCost)) {
            this.showUpgradePanel(t)
          } else {
            this.clearTowerSelection()
          }
        }
      })
    }
    sellBtn.setInteractive({ useHandCursor: true }).on('pointerdown', (e: Phaser.Input.Pointer) => {
      e.event.stopPropagation()
      audio.click()
      this.economy.earn(t.sellValue)
      this.towers = this.towers.filter(x => x !== t)
      t.destroy()
      this.clearTowerSelection()
      this.refreshAllHeroSlots()
      this.refreshHud()
    })
  }

  private static SPEEDS = [0.5, 1, 2]
  private cycleSpeed() {
    const i = GameScene.SPEEDS.indexOf(this.gameSpeed)
    this.setGameSpeed(GameScene.SPEEDS[(i + 1) % GameScene.SPEEDS.length] ?? 1)
  }

  /** Number-key ultimate: fire the i-th deployed hero's ultimate (placement order). */
  private castHeroUltimate(i: number) {
    const t = this.towers[i]
    if (t) this.castTowerUltimate(t)
  }

  /** Shared ult-cast path: gates targeted ults (典韋/夏侯) on having an enemy in range. */
  private castTowerUltimate(t: Tower) {
    if (!t.canCastUltimate()) return
    if (t.ultNeedsTarget() && !t.hasTargetInRange()) {
      this.notify(t.x, t.y, '範圍沒有敵兵，無法施放', '#ff8a5a')
      return
    }
    if (t.castUltimate()) {
      this.refreshAllHeroSlots()
      audio.play('ult')
      this.showUltCutin(t.def)
    }
  }

  /**
   * Ultimate cut-in banner: slides the hero's illustration (ult name baked into
   * the art) in from the top-right of the map, holds ~1.1s, slides out. Multiple
   * casts stack downward. Silently no-ops if the hero's cut-in art isn't present.
   */
  private showUltCutin(def: HeroDef) {
    const key = `cutin_${def.id}`
    if (!this.textures.exists(key)) return

    // Impact: light white flash over the map + a gentle camera shake (~120ms).
    this.cameras.main.shake(120, 0.003)
    const flash = this.add.rectangle(GAME_W / 2, GAME_MAP_H / 2, GAME_W, GAME_MAP_H, 0xffffff, 0).setDepth(129)
    this.tweens.add({ targets: flash, alpha: 0.22, duration: 60, yoyo: true, onComplete: () => flash.destroy() })

    // Contain the art in a fixed slot box so any source size renders uniformly
    // and up to 5 banners stack within the map height (5×128 + top < 672).
    const SLOT_MAXW = 210, SLOT_MAXH = 120, SLOT_H = 128, MAX_STACK = 5
    const img = this.add.image(0, 0, key).setOrigin(1, 0)
    img.setScale(Math.min(SLOT_MAXW / img.width, SLOT_MAXH / img.height))
    const dispW = img.displayWidth

    // Take the lowest free slot; if all are taken, drop the oldest and reuse its
    // slot (so banners never overlap and always compact from the top).
    const used = new Set(this.activeCutins.map(cc => (cc as any)._slot))
    let slot = 0
    while (slot < MAX_STACK && used.has(slot)) slot++
    if (slot >= MAX_STACK) {
      const oldest = this.activeCutins.shift()
      slot = (oldest as any)?._slot ?? 0
      oldest?.destroy()
    }
    const targetX = GAME_W - 10
    const targetY = 10 + slot * SLOT_H

    const c = this.add.container(GAME_W + dispW + 20, targetY).setDepth(130)
    ;(c as any)._slot = slot
    c.add(img)
    this.activeCutins.push(c)

    // slide in → hold → slide out (≈3s total): entry 400 / hold 2080 / exit 520.
    this.tweens.add({ targets: c, x: targetX, duration: 400, ease: 'Back.easeOut' })
    this.tweens.add({
      targets: c, x: GAME_W + dispW + 20, duration: 520, ease: 'Cubic.easeIn', delay: 2480,
      onComplete: () => {
        const i = this.activeCutins.indexOf(c)
        if (i >= 0) this.activeCutins.splice(i, 1)
        c.destroy()
      }
    })
  }

  /** Small floating message above a point (e.g. why an ult couldn't fire). */
  private notify(x: number, y: number, text: string, color = '#ff8a5a') {
    const tx = this.add.text(x, y - 44, text, {
      fontSize: '13px', color, fontStyle: 'bold', stroke: '#000', strokeThickness: 3
    }).setOrigin(0.5).setDepth(120)
    this.tweens.add({ targets: tx, y: y - 66, alpha: 0, duration: 1100, delay: 250, onComplete: () => tx.destroy() })
  }

  // ── DEBUG cheats (testing only) ──────────────────────────────────────────
  private debugToast(text: string, color = '#ffe066') {
    const t = this.add.text(GAME_W / 2, 24, text, {
      fontSize: '16px', color, fontStyle: 'bold', stroke: '#000', strokeThickness: 4
    }).setOrigin(0.5).setDepth(120)
    this.tweens.add({ targets: t, y: 40, alpha: 0, duration: 900, delay: 300, onComplete: () => t.destroy() })
  }

  private debugAddGold() {
    this.economy.earn(100)
    this.refreshHud(); this.updateUpgradeArrows()
    this.debugToast('+100 💰')
  }

  private debugFillEnergy() {
    for (const t of this.towers) t.fillEnergy()
    this.refreshAllHeroSlots()
    this.debugToast('怒氣全滿 ⚡')
  }

  private debugSpawnOne(id: string) {
    if (!ENEMIES[id]) return
    this.spawnEnemy(ENEMIES[id])
  }

  // Central spawn: pushes the enemy and shows a one-time "XX來襲" banner for each
  // new boss / mini-boss the player sees.
  private spawnEnemy(def: EnemyDef, scale: { hpMul: number; armorMul: number } = { hpMul: 1, armorMul: 1 }) {
    const e = new Enemy(this, def, this.path, () => this.enemies, scale)
    this.enemies.push(e)
    if (def.tag && !this.seenBossTypes.has(def.id)) {
      this.seenBossTypes.add(def.id)
      // First sighting of a boss/mini-boss: pause and show its intro (name +
      // special ability + advice) so the player can adjust their line-up.
      if (!this.bossIntro) this.showBossIntro(def)
      else this.announce(`${def.name}　來襲`, 0xff5a5a)   // another already open → just banner
    }
    return e
  }

  // A sleek, translucent centre-screen banner (wave start / boss arrival).
  private announce(text: string, _color = 0xff5a5a) {
    // Unified metallic banner in a translucent gold frame (matches menu/popups).
    const cx = GAME_W / 2, cy = GAME_MAP_H / 2 - 26
    const root = this.add.container(cx, cy).setDepth(96).setAlpha(0)
    const t = metalText(this, 0, 0, text, 42)
    t.setLetterSpacing?.(6)
    const frame = this.add.graphics(); drawGoldFrame(frame, Math.max(220, t.width + 64), 74, 14, false, 0.5)
    root.add([frame, t])
    this.tweens.add({ targets: root, alpha: 1, scaleX: { from: 1.18, to: 1 }, scaleY: { from: 1.18, to: 1 }, duration: 260, ease: 'Back.easeOut' })
    this.tweens.add({ targets: root, alpha: 0, duration: 600, delay: 4400, onComplete: () => root.destroy() })
  }

  /** Spawn each mini-boss (5s apart), then after them each boss (5s apart). */
  private debugSpawnBosses() {
    const minibosses = Object.values(ENEMIES).filter(e => e.tag === 'MiniBoss')
    const bosses = Object.values(ENEMIES).filter(e => e.tag === 'Boss')
    let delay = 0
    for (const def of minibosses) { this.time.delayedCall(delay, () => this.debugSpawnOne(def.id)); delay += 5000 }
    for (const def of bosses) { this.time.delayedCall(delay, () => this.debugSpawnOne(def.id)); delay += 5000 }
    this.debugToast('召喚 Boss 序列（每 5 秒一隻）')
  }

  /** Spawn one of each mob, later-wave types first, 5s apart. */
  private debugSpawnMobs() {
    const order = ['healer', 'heavy', 'cavalry', 'footman']
    let delay = 0
    for (const id of order) { if (ENEMIES[id]) { this.time.delayedCall(delay, () => this.debugSpawnOne(id)); delay += 5000 } }
    this.debugToast('出小兵序列（每 5 秒一隻）')
  }

  // ── Quick-upgrade chips ──────────────────────────────────────────────────
  // A yellow ▲ appears over every tower the player can currently afford to
  // upgrade; one click upgrades it in place (no panel needed). z below popups.
  private makeUpgradeArrow(t: Tower): Phaser.GameObjects.Container {
    const c = this.add.container(t.x, t.y - 44).setDepth(62).setScale(1.1)   // a touch higher, +10% size
    // Two baked arrow layers: a normal-yellow base + a bright-gold ADD overlay
    // whose alpha pulses, giving a 金亮↔正常黃 blink so it clearly draws the eye.
    // Both are drawn ONCE (Graphics), then only tweens run — no per-frame redraw.
    const drawArrow = (g: Phaser.GameObjects.Graphics, color: number, lineAlpha: number) => {
      g.fillStyle(color, 1); g.lineStyle(1.8, 0x7a5600, lineAlpha)
      g.fillTriangle(-11, 0.6, 11, 0.6, 0, -14.5); g.strokeTriangle(-11, 0.6, 11, 0.6, 0, -14.5)
      g.fillRoundedRect(-3.8, 0.6, 7.6, 8, 1.8); g.strokeRoundedRect(-3.8, 0.6, 7.6, 8, 1.8)
    }
    const base = this.add.graphics(); drawArrow(base, 0xffd21a, 0.55)          // 正常黃
    const bright = this.add.graphics(); drawArrow(bright, 0xfff6b0, 0)         // 金亮疊層
    bright.setBlendMode(Phaser.BlendModes.ADD).setAlpha(0)
    // cursor-only hit target (no pointerdown — onPointerDown consumes the click)
    const hit = this.add.circle(0, -4, 15, 0xffffff, 0.001).setInteractive({ useHandCursor: true })
    c.add([base, bright, hit])
    this.tweens.add({ targets: c, y: t.y - 49, duration: 620, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' })
    this.tweens.add({ targets: bright, alpha: 0.95, duration: 480, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' })
    return c
  }

  /** If the pointer is over a visible upgrade arrow, return its tower. */
  private upgradeArrowAt(wx: number, wy: number): Tower | null {
    for (const [t, arr] of this.upgradeArrows) {
      if (!arr.visible) continue
      if (Math.hypot(wx - arr.x, wy - arr.y + 4) <= 18) return t
    }
    return null
  }

  /** Keep the quick-upgrade chips in sync with gold / tower levels (called each frame). */
  private updateUpgradeArrows() {
    for (const [t, arr] of this.upgradeArrows) {
      if (!this.towers.includes(t)) { arr.destroy(); this.upgradeArrows.delete(t) }
    }
    for (const t of this.towers) {
      // Hidden entirely while placing a hero — placement must never be interfered
      // with by a nearby tower's quick-upgrade chip.
      const show = !this.selectedHero && !t.isMaxLevel && this.economy.canAfford(t.upgradeCost)
      let arr = this.upgradeArrows.get(t)
      if (show && !arr) { arr = this.makeUpgradeArrow(t); this.upgradeArrows.set(t, arr) }
      if (arr) arr.setVisible(show)
    }
  }

  private tryQuickUpgrade(t: Tower) {
    // Placing a hero takes priority — never let an upgrade chip steal the click.
    if (this.selectedHero) return
    if (t.isMaxLevel || !this.economy.spend(t.upgradeCost)) return
    audio.click()
    t.upgrade()
    const fx = this.add.text(t.x, t.y - 30, `Lv${t.level + 1}!`, {
      fontSize: '14px', color: '#ffe066', fontStyle: 'bold', stroke: '#000', strokeThickness: 3
    }).setOrigin(0.5).setDepth(61)
    this.tweens.add({ targets: fx, y: t.y - 56, alpha: 0, duration: 800, onComplete: () => fx.destroy() })
    this.refreshHud()
    this.updateUpgradeArrows()
    if (this.selectedTower === t) this.showUpgradePanel(t)   // keep an open panel in sync
  }

  // ── Waves ──────────────────────────────────────────────────────────────
  private startNextWave() {
    if (!this.waves.hasMoreWaves) return
    if (this.waves.startNextWave()) {
      this.autoWaveTimer = this.autoWaveMs
      this.refreshWaveButton()
      this.refreshHud()
      this.statusText.setText('')
      // First wave ever → the battle begins: start energy regen + announce.
      if (!this.hasStarted) {
        this.hasStarted = true
        for (const t of this.towers) t.energyActive = true
        this.announce('敵軍來襲', 0xff5a5a)
      }
    }
  }

  private refreshWaveButton() {
    if (!this.waves.hasMoreWaves) {
      this.setButtonEnabled(this.startWaveBtn, false)
      this.setButtonLabel(this.startWaveBtn, '最後一波')
      return
    }
    this.setButtonEnabled(this.startWaveBtn, true)
    if (this.waves.currentWaveNumber > 0) {
      const sec = Math.max(0, Math.ceil(this.autoWaveTimer / 1000))
      this.setButtonLabel(this.startWaveBtn, `呼叫下一波 (${sec}s)`)
    } else {
      this.setButtonLabel(this.startWaveBtn, '開始第 1 波')
    }
  }

  /** HP/armor multipliers for an enemy spawned in a given wave (0-based). */
  private enemyScale(waveIdx: number): { hpMul: number; armorMul: number } {
    const levelMul = Math.pow(LEVEL_HP_GROWTH, this.level - 1)
    return {
      hpMul: Math.pow(WAVE_HP_GROWTH, waveIdx) * levelMul * this.mods.enemyHpMult,
      armorMul: Math.pow(WAVE_ARMOR_GROWTH, waveIdx)
    }
  }

  // ── Update loop ────────────────────────────────────────────────────────
  override update(_time: number, realDt: number) {
    this.updateCityFlag(_time) // cosmetic, runs even when paused/over
    if (this.gameOver) return
    if (this.paused) return
    const dtMs = realDt * this.gameSpeed

    for (const spawn of this.waves.tick(dtMs)) {
      this.spawnEnemy(ENEMIES[spawn.enemy], this.enemyScale(spawn.waveIdx))
    }

    // Auto-wave timer: after first wave starts, next wave fires automatically
    if (this.waves.currentWaveNumber > 0 && this.waves.hasMoreWaves) {
      this.autoWaveTimer -= dtMs
      if (this.autoWaveTimer <= 0) {
        this.startNextWave()
      }
    }

    for (const e of this.enemies) e.update(dtMs)
    for (const t of this.towers) t.update(dtMs)
    for (const p of this.projectiles) p.update(dtMs)

    // collect rewards & life loss
    for (const e of this.enemies) {
      if (!e.alive) {
        if (e.reachedEnd) this.economy.loseLife(e.def.tag === 'Boss' ? 3 : e.def.tag === 'MiniBoss' ? 2 : 1)
        else this.economy.earn(e.def.reward)
        e.destroy()
      }
    }
    // In-place removal so external references (Tower) stay valid
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      if (!this.enemies[i].alive) this.enemies.splice(i, 1)
    }
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      if (!this.projectiles[i].alive) this.projectiles.splice(i, 1)
    }

    // Update hero slot energy bars (every frame)
    this.refreshAllHeroSlots()
    // Gold changes during the wave (kill rewards) → refresh HUD + hero cards live
    if (this.economy.gold !== this.lastGold) { this.lastGold = this.economy.gold; this.refreshHud() }
    // Quick-upgrade chips follow gold/level changes
    this.updateUpgradeArrows()

    // refresh selected tower's upgrade panel for ultimate readiness display
    if (this.selectedTower) {
      // cheap: only update text every frame is fine
      // skip: re-creating is too heavy — instead toggle ult text only
    }

    // win/lose
    if (this.economy.isDead) {
      this.endGame(false)
      return
    }
    if (!this.waves.isSpawning && this.enemies.length === 0) {
      if (this.waves.hasMoreWaves) {
        this.refreshWaveButton()
        this.statusText.setText('準備下一波')
      } else {
        this.endGame(true)
      }
    } else {
      this.refreshWaveButton()
    }
  }

  private endGame(victory: boolean) {
    if (this.gameOver) return
    this.gameOver = true
    this.won = victory

    if (victory) {
      // Advance to next level on reload; new random map + full reset
      sessionStorage.setItem('td_level', String(this.level + 1))
    } else {
      // Defeat resets the campaign to level 1
      sessionStorage.setItem('td_level', '1')
    }

    const cx = GAME_W / 2, cy = GAME_H / 2
    const root = this.add.container(0, 0).setDepth(100)
    root.add(this.add.rectangle(cx, cy, GAME_W, GAME_H, 0x0a0e14, 0.6))
    const panel = this.add.graphics().setPosition(cx, cy - 6); drawGoldFrame(panel, 640, 300, 18, false, 0.96); root.add(panel)
    const title = metalText(this, cx, cy - 74, victory ? `第 ${this.level} 關 完成！` : '城池失守', 48)
    const sub = this.add.text(cx, cy - 28, victory ? `前往第 ${this.level + 1} 關（地圖重生成、全部重置）` : `第 ${this.waves.currentWaveNumber} 波失守，回到第 1 關`, {
      fontSize: '16px', color: '#e8d9b8'
    }).setOrigin(0.5)
    root.add([title, sub])

    // Fade the camera out, then transition WITHOUT a page reload (no black flash
    // / re-download). scene.restart() re-runs create(), which resets all state.
    let transitioning = false
    const fadeAndGo = (action: () => void) => {
      if (transitioning) return
      transitioning = true
      if (this.gameOverKey) { document.removeEventListener('keydown', this.gameOverKey); this.gameOverKey = undefined }
      this.tweens.timeScale = 1; this.time.timeScale = 1
      this.cameras.main.fadeOut(260, 0, 0, 0)
      this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => { showLoading(); action() })
    }
    const doNext = () => fadeAndGo(() => this.scene.restart())

    this.goldLabelButton(root, cx - 138, cy + 62, 250, 54, victory ? '前往下一關 (R/Enter)' : '重新開始 (R)', doNext, 17)
    this.goldLabelButton(root, cx + 138, cy + 62, 250, 54, '返回主選單', () => fadeAndGo(() => { exitToMenu(); this.scene.start('MenuScene') }), 17)

    this.gameOverKey = (ev: KeyboardEvent) => {
      if (ev.key === 'r' || ev.key === 'R' || ev.key === 'Enter') doNext()
    }
    document.addEventListener('keydown', this.gameOverKey)
  }

  // ── Restart (R key handler with mid-game confirm) ───────────────────────
  doFullRestart() {
    this.tweens.timeScale = 1
    this.time.timeScale = 1
    this.cameras.main.fadeOut(220, 0, 0, 0)
    this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => { showLoading(); this.scene.restart() })
  }

  private onPressR() {
    if (this.gameOver) {
      // After game over, R is direct restart
      this.doFullRestart()
      return
    }
    if (this.restartConfirmOpen) {
      // Already open; ENTER confirms, ESC cancels
      return
    }
    this.openRestartConfirm()
  }

  private openRestartConfirm() {
    if (this.restartConfirmOpen) return
    this.restartConfirmOpen = true
    const g = this.add.container(0, 0).setDepth(120)
    const cx = GAME_W / 2, cy = GAME_H / 2
    const overlay = this.add.rectangle(cx, cy, GAME_W, GAME_H, 0x0a0e14, 0.4).setInteractive()
    const panel = this.add.graphics().setPosition(cx, cy); drawGoldFrame(panel, 380, 190, 16, false, 0.97)
    const title = metalText(this, cx, cy - 52, '確定要重新開始？', 20)
    const hint = this.add.text(cx, cy - 22, '當前進度將遺失', { fontSize: '12px', color: '#c4b596' }).setOrigin(0.5)
    g.add([overlay, panel, title, hint])
    // 否 left (default / ESC), 是 right (Enter).
    this.goldLabelButton(g, cx - 88, cy + 42, 152, 46, '否 (ESC)', () => this.closeRestartConfirm(), 16)
    this.goldLabelButton(g, cx + 88, cy + 42, 152, 46, '是 (Enter)', () => this.doFullRestart(), 16)
    this.restartConfirmGroup = g
  }

  private closeRestartConfirm() {
    this.restartConfirmGroup?.destroy()
    this.restartConfirmGroup = undefined
    this.restartConfirmOpen = false
  }

  // ── Pause ───────────────────────────────────────────────────────────────
  togglePause() {
    if (this.gameOver || this.bossIntro) return   // don't fight the boss-intro pause
    this.paused = !this.paused
    if (this.paused) {
      this.tweens.timeScale = 0
      this.time.timeScale = 0
      this.pauseOverlay = this.add.rectangle(GAME_W / 2, GAME_H / 2, GAME_W, GAME_H, 0x0a0e14, 0.28).setDepth(95)
      // Compact borderless dark pill near the TOP (so it never covers the roster).
      const py = 52
      const panelG = this.add.graphics().setPosition(GAME_W / 2, py).setDepth(96)
      drawDarkPill(panelG, 272, 60, 15, false, 0.55)
      this.pauseText = metalText(this, GAME_W / 2, py - 9, 'PAUSED', 35).setDepth(97)
      this.pauseText.setLetterSpacing?.(8)
      const sub = this.add.text(GAME_W / 2, py + 16, '空白鍵 繼續', {
        fontSize: '13px', color: '#d9c9a8', fontStyle: 'bold'
      }).setOrigin(0.5).setDepth(97).setAlpha(0.9)
      ;(this.pauseText as any)._sub = sub
      ;(this.pauseText as any)._panel = panelG
    } else {
      this.tweens.timeScale = this.gameSpeed
      this.time.timeScale = this.gameSpeed
      this.pauseOverlay?.destroy(); this.pauseOverlay = undefined
      ;(this.pauseText as any)?._sub?.destroy()
      ;(this.pauseText as any)?._panel?.destroy()
      this.pauseText?.destroy(); this.pauseText = undefined
    }
    if (this.pauseBtn) {
      this.setButtonLabel(this.pauseBtn, this.paused ? '繼續 (P)' : '暫停 (P)')
    }
    this.refreshTopPause()
  }
}
