import Phaser from 'phaser'
import { GAME_W, GAME_H, HEROES, ENEMIES } from '../config'
import { PORTRAIT_URLS, portraitKey } from '../data/assets'
import { ENEMY_RIGS } from '../entities/rigs'
import { HERO_CODEX, ENEMY_CODEX, STATUS_CODEX, CHANGELOG } from '../data/codex'
import { startRun, type GameMode } from '../systems/modifiers'
import { showLoading, hideLoading } from '../systems/loading'
import { audio } from '../systems/audio'
import { music } from '../systems/music'

const SIDEBAR_W = 220
const CW = GAME_W + SIDEBAR_W   // 1228
const CH = GAME_H               // 760

const ROLE_LABEL: Record<string, string> = { warrior: '戰士', archer: '弓手', mage: '法師', siege: '拋投' }
const ROLE_COLOR: Record<string, string> = { warrior: '#e07a5a', archer: '#7ac86a', mage: '#6aa8ff', siege: '#d99a4a' }

export class MenuScene extends Phaser.Scene {
  private modal?: Phaser.GameObjects.Container
  private modalWheel?: (p: Phaser.Input.Pointer, o: unknown, dx: number, dy: number) => void

  constructor() { super('MenuScene') }

  preload() {
    // Title art is a raster PNG the user drops into public/ later; load defensively
    // (a 404 just leaves the texture absent → themed fallback background is used).
    this.load.image('title_bg', `${import.meta.env.BASE_URL}title_bg.png`)
    for (const h of HEROES) this.load.svg(portraitKey(h.id), PORTRAIT_URLS[h.id], { width: 128, height: 128 })
    // Enemy codex art is rendered live from the same rigs used on the map (see
    // renderRigThumb), so no static enemy SVGs are needed here.
  }

  create() {
    this.cameras.main.setBackgroundColor('#0d0a06')
    hideLoading()   // clear any transition loading overlay
    music.playMenu()   // 主畫面音樂（回到主選單也會切回這首）

    // ── Background: title art if present, else a themed gradient fallback ──
    if (this.textures.exists('title_bg')) {
      const bg = this.add.image(CW / 2, CH / 2, 'title_bg')
      const tex = this.textures.get('title_bg').getSourceImage()
      const scale = Math.max(CW / tex.width, CH / tex.height)
      bg.setScale(scale)
      // Darken the lower half so the buttons read clearly over the artwork.
      const grad = this.add.graphics()
      grad.fillGradientStyle(0x0a0704, 0x0a0704, 0x0a0704, 0x0a0704, 0, 0, 0.75, 0.75)
      grad.fillRect(0, CH * 0.5, CW, CH * 0.5)
      // Give the baked-in title flames some life (方案3): rising embers + a
      // breathing warm glow over the title band.
      this.addTitleFlameFx()
    } else {
      this.buildFallbackBackground()
    }

    // ── Three main buttons, stacked lower-centre ──
    const bx = CW / 2
    const by = 500
    const gap = 74
    this.makeMenuButton(bx, by, 300, 60, '開 始 遊 戲', () => this.openModeSelect())
    this.makeMenuButton(bx, by + gap, 300, 60, '遊 戲 說 明', () => this.openIntro())
    this.makeMenuButton(bx, by + gap * 2, 300, 60, '更 新 內 容', () => this.openChangelog())

    // Footer: music toggle (🎵, default ON) + AIVA credit. This is now the SINGLE
    // control for background music (battle screen no longer toggles it).
    this.buildMusicFooter()

    this.input.keyboard?.on('keydown-ESC', () => this.closeModal())
  }

  /** 方案3: rising embers + breathing warm glow over the title's flame band. */
  private addTitleFlameFx() {
    if (!this.textures.exists('ember_dot')) {
      const g = this.make.graphics({})
      g.fillStyle(0xffffff, 0.4); g.fillCircle(6, 6, 6)
      g.fillStyle(0xffffff, 1); g.fillCircle(6, 6, 4)
      g.generateTexture('ember_dot', 12, 12); g.destroy()
    }
    if (!this.textures.exists('glow_soft')) {
      const g = this.make.graphics({})
      for (let i = 11; i >= 1; i--) { g.fillStyle(0xffffff, 0.045); g.fillCircle(64, 64, i * 5.6) }
      g.generateTexture('glow_soft', 128, 128); g.destroy()
    }
    const baseY = CH * 0.245           // ≈ the flame line across the top of the letters
    // breathing warm glow
    const glow = this.add.image(CW / 2, baseY, 'glow_soft')
      .setBlendMode(Phaser.BlendModes.ADD).setTint(0xff8a2a)
      .setScale((CW * 0.52) / 128, (CH * 0.30) / 128).setAlpha(0.12).setDepth(4)
    this.tweens.add({ targets: glow, alpha: 0.30, duration: 1100, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' })
    // rising embers
    this.add.particles(0, 0, 'ember_dot', {
      x: { min: CW * 0.22, max: CW * 0.78 },
      y: { min: baseY - 30, max: baseY + 24 },
      lifespan: { min: 900, max: 1700 },
      speedY: { min: -110, max: -45 },
      speedX: { min: -18, max: 18 },
      scale: { start: 0.8, end: 0 },
      alpha: { start: 0.85, end: 0 },
      tint: [0xffd66a, 0xff9a2e, 0xff5a1a],
      frequency: 70,
      blendMode: 'ADD'
    }).setDepth(5)
  }

  /** Bottom footer: a 🎵 toggle (music note, borrowed from the battle screen's
   *  settings glyph) followed by the「Music composed by AIVA」credit. The note is
   *  the sole control for background music (default ON; click toggles). */
  private buildMusicFooter() {
    const y = CH - 26
    const noteSize = 22, gap = 10
    const credit = this.add.text(0, y, 'Music composed by AIVA', {
      fontSize: '14px', color: '#c9b892', fontStyle: 'bold'
    }).setOrigin(0, 0.5).setAlpha(0.82)
    const total = noteSize + gap + credit.width
    const startX = CW / 2 - total / 2
    const noteX = startX + noteSize / 2
    credit.setPosition(startX + noteSize + gap, y)
    const note = this.add.text(noteX, y, '🎵', { fontSize: `${noteSize}px` }).setOrigin(0.5)
    // Diagonal "off" strike-through, shown only while music is disabled.
    const slash = this.add.rectangle(noteX, y, noteSize + 8, 3, 0xff5a5a).setRotation(-0.62).setVisible(false)
    const refresh = () => {
      const on = music.isMenuEnabled()
      note.setAlpha(on ? 1 : 0.4)
      credit.setAlpha(on ? 0.82 : 0.45)
      slash.setVisible(!on)
    }
    refresh()
    const hit = this.add.rectangle(noteX, y, noteSize + 12, noteSize + 12, 0xffffff, 0).setInteractive({ useHandCursor: true })
    hit.on('pointerover', () => this.tweens.add({ targets: note, scale: 1.15, duration: 90 }))
    hit.on('pointerout', () => this.tweens.add({ targets: note, scale: 1, duration: 90 }))
    hit.on('pointerdown', () => { audio.click(); music.toggleMenu(); refresh() })
    // Autoplay is blocked until a user gesture — start the menu track on first click.
    this.input.once('pointerdown', () => music.resume())
  }

  private buildFallbackBackground() {
    const g = this.add.graphics()
    g.fillGradientStyle(0x1a1207, 0x1a1207, 0x2a1d10, 0x120c05, 1, 1, 1, 1)
    g.fillRect(0, 0, CW, CH)
    this.add.text(CW / 2, 210, '三國塔防', {
      fontSize: '96px', color: '#f1c40f', fontStyle: 'bold',
      stroke: '#3a2410', strokeThickness: 10
    }).setOrigin(0.5)
    this.add.text(CW / 2, 300, '（標題主視覺待放入 public/title_bg.png）', {
      fontSize: '15px', color: '#a8967a'
    }).setOrigin(0.5)
  }

  // ── Metallic gradient text ─────────────────────────────────────────────────
  private metalText(x: number, y: number, str: string, size: number): Phaser.GameObjects.Text {
    const t = this.add.text(x, y, str, {
      fontFamily: '"Microsoft JhengHei","PingFang TC",sans-serif',
      fontSize: `${size}px`, fontStyle: 'bold', color: '#f4d67a'
    }).setOrigin(0.5)
    try {
      const grad = (t as any).context.createLinearGradient(0, 0, 0, t.height)
      grad.addColorStop(0, '#fff7db')
      grad.addColorStop(0.45, '#f4d67a')
      grad.addColorStop(0.52, '#b8801f')
      grad.addColorStop(0.6, '#e9c25f')
      grad.addColorStop(1, '#fff2c6')
      ;(t as any).setFill(grad)
    } catch { /* keep solid gold fallback */ }
    t.setStroke('#3a2410', 4)
    t.setShadow(0, 2, '#000000', 4, false, true)
    return t
  }

  // ── Ornate sword-framed button ───────────────────────────────────────────
  private drawSword(g: Phaser.GameObjects.Graphics, cx: number, cy: number, len: number) {
    g.fillStyle(0xe6d6a2, 1)
    g.fillTriangle(cx - 1.6, cy - len / 2, cx + 1.6, cy - len / 2, cx, cy - len / 2 - 5)  // tip
    g.fillRect(cx - 1.6, cy - len / 2, 3.2, len)                                          // blade
    g.fillStyle(0xc9a24a, 1); g.fillRect(cx - 7, cy + len / 2 - 2, 14, 3.5)               // guard
    g.fillStyle(0x6b4f28, 1); g.fillRect(cx - 2, cy + len / 2 + 1.5, 4, 7)                // grip
    g.fillStyle(0xd9c9a8, 1); g.fillCircle(cx, cy + len / 2 + 9.5, 2.2)                   // pommel
  }

  private makeMenuButton(cx: number, cy: number, w: number, h: number, label: string, onClick: () => void) {
    const c = this.add.container(cx, cy).setSize(w, h)
    const glow = this.add.graphics()
    glow.fillStyle(0xf1c40f, 0.0)
    glow.fillRoundedRect(-w / 2 - 6, -h / 2 - 6, w + 12, h + 12, 14)
    const g = this.add.graphics()
    const drawPlaque = (hover: boolean) => {
      g.clear()
      g.fillStyle(0x241708, 1); g.fillRoundedRect(-w / 2, -h / 2, w, h, 12)
      g.fillStyle(0x3d2a12, 0.9); g.fillRoundedRect(-w / 2 + 3, -h / 2 + 3, w - 6, h / 2 - 3, 9)  // top bevel
      g.lineStyle(3, hover ? 0xffe07a : 0xc9a24a, 1); g.strokeRoundedRect(-w / 2, -h / 2, w, h, 12)
      g.lineStyle(1.5, 0x6b4f28, 1); g.strokeRoundedRect(-w / 2 + 5, -h / 2 + 5, w - 10, h - 10, 8)
      // corner rivets
      g.fillStyle(0xd9c9a8, 1)
      for (const [rx, ry] of [[-w / 2 + 12, -h / 2 + 12], [w / 2 - 12, -h / 2 + 12], [-w / 2 + 12, h / 2 - 12], [w / 2 - 12, h / 2 - 12]] as const)
        g.fillCircle(rx, ry, 2.4)
      // flanking swords
      this.drawSword(g, -w / 2 + 26, 0, h * 0.5)
      this.drawSword(g, w / 2 - 26, 0, h * 0.5)
    }
    drawPlaque(false)
    const tx = this.metalText(0, 0, label, 26)
    c.add([glow, g, tx])

    const hit = this.add.rectangle(0, 0, w, h, 0xffffff, 0).setInteractive({ useHandCursor: true })
    c.add(hit)
    hit.on('pointerover', () => {
      drawPlaque(true)
      glow.clear(); glow.fillStyle(0xf1c40f, 0.22); glow.fillRoundedRect(-w / 2 - 6, -h / 2 - 6, w + 12, h + 12, 14)
      this.tweens.add({ targets: c, scale: 1.04, duration: 110 })
    })
    hit.on('pointerout', () => {
      drawPlaque(false)
      glow.clear()
      this.tweens.add({ targets: c, scale: 1, duration: 110 })
    })
    hit.on('pointerdown', () => { audio.click(); this.tweens.add({ targets: c, scale: 0.97, duration: 60, yoyo: true, onComplete: onClick }) })
    return c
  }

  // ── Modal scaffolding ──────────────────────────────────────────────────────
  private closeModal() {
    if (this.modalWheel) { this.input.off('wheel', this.modalWheel); this.modalWheel = undefined }
    this.modal?.destroy(); this.modal = undefined
  }

  /** Create a centred modal panel; returns { root, panelW, panelH, contentTop }. */
  private openPanel(title: string, panelW: number, panelH: number) {
    this.closeModal()
    const root = this.add.container(0, 0).setDepth(200)
    this.modal = root
    const backdrop = this.add.rectangle(CW / 2, CH / 2, CW, CH, 0x000000, 0.68).setInteractive()
    backdrop.on('pointerdown', () => this.closeModal())
    const px = CW / 2, py = CH / 2
    const panel = this.add.graphics()
    panel.fillStyle(0x1c1409, 0.98); panel.fillRoundedRect(px - panelW / 2, py - panelH / 2, panelW, panelH, 16)
    panel.lineStyle(3, 0xc9a24a, 1); panel.strokeRoundedRect(px - panelW / 2, py - panelH / 2, panelW, panelH, 16)
    panel.lineStyle(1.5, 0x6b4f28, 1); panel.strokeRoundedRect(px - panelW / 2 + 6, py - panelH / 2 + 6, panelW - 12, panelH - 12, 12)
    // title bar
    const titleY = py - panelH / 2 + 34
    const titleTx = this.metalText(px, titleY, title, 26)
    const rule = this.add.graphics()
    rule.lineStyle(2, 0x8b6f47, 0.8); rule.lineBetween(px - panelW / 2 + 28, titleY + 24, px + panelW / 2 - 28, titleY + 24)
    // block clicks on the panel from closing it
    const eat = this.add.rectangle(px, py, panelW, panelH, 0xffffff, 0).setInteractive()
    // close button
    const closeC = this.add.container(px + panelW / 2 - 26, py - panelH / 2 + 26)
    const closeBg = this.add.circle(0, 0, 15, 0x3d2a12, 1).setStrokeStyle(2, 0xc9a24a).setInteractive({ useHandCursor: true })
    const closeX = this.add.text(0, 0, '✕', { fontSize: '18px', color: '#e8d9b8', fontStyle: 'bold' }).setOrigin(0.5)
    closeC.add([closeBg, closeX])
    closeBg.on('pointerover', () => closeBg.setFillStyle(0x8b3a2a))
    closeBg.on('pointerout', () => closeBg.setFillStyle(0x3d2a12))
    closeBg.on('pointerdown', () => this.closeModal())

    root.add([backdrop, panel, eat, titleTx, rule, closeC])
    return { root, px, py, panelW, panelH, contentTop: titleY + 40 }
  }

  /**
   * A vertically scrolling, masked content region inside the current modal.
   * Returns a container to add content into, plus a finalize() to enable scroll
   * once the content height is known.
   */
  private makeScrollBox(px: number, top: number, w: number, h: number) {
    const left = px - w / 2
    const content = this.add.container(left, top)
    this.modal?.add(content)
    const maskG = this.make.graphics({})
    maskG.fillRect(left, top, w, h)
    content.setMask(maskG.createGeometryMask())
    let scrollY = 0
    let contentH = 0
    const clampScroll = () => {
      const maxS = Math.max(0, contentH - h)
      scrollY = Phaser.Math.Clamp(scrollY, 0, maxS)
      content.y = top - scrollY
    }
    const finalize = (measuredH: number) => {
      contentH = measuredH
      const wheel = (ptr: Phaser.Input.Pointer, _o: unknown, _dx: number, dy: number) => {
        if (ptr.x < left || ptr.x > left + w || ptr.y < top || ptr.y > top + h) return
        scrollY += dy * 0.5; clampScroll()
      }
      this.modalWheel = wheel
      this.input.on('wheel', wheel)
      // scrollbar hint
      if (contentH > h) {
        const track = this.add.graphics()
        track.fillStyle(0x8b6f47, 0.35); track.fillRoundedRect(left + w + 4, top, 4, h, 2)
        ;(track as any)._tabContent = true
        this.modal?.add(track)
      }
    }
    return { content, left, finalize }
  }

  // ── 開始遊戲 → 模式選擇 ─────────────────────────────────────────────────────
  private openModeSelect() {
    const { px, contentTop } = this.openPanel('選 擇 難 度', 660, 566)
    const modes: Array<{ mode: GameMode; name: string; color: number; lines: string[] }> = [
      { mode: 'normal', name: '一般模式', color: 0x4a8f5a, lines: ['新手友善的節奏', '敵人血量 90%、波次放慢（約 10 秒／波）', '起始金幣 250、起始城池生命 20'] },
      { mode: 'hard',   name: '困難模式', color: 0xc0392b, lines: ['作者原版・標準挑戰', '標準數值、約 8 秒／波', '起始金幣 200、起始城池生命 10'] },
      { mode: 'rogue',  name: '隨機模式（Roguelike）', color: 0x8e5ac0, lines: ['以困難為底，入場拉霸抽「一懲一獎」', '每過一關重新抽取一次', '每局都是全新玩法組合'] }
    ]
    const cardW = 580, cardH = 120, gap = 16
    let cy = contentTop + cardH / 2 + 6
    for (const m of modes) {
      const card = this.add.container(px, cy)
      const bg = this.add.graphics()
      bg.fillStyle(0x241708, 1); bg.fillRoundedRect(-cardW / 2, -cardH / 2, cardW, cardH, 12)
      bg.lineStyle(2.5, m.color, 1); bg.strokeRoundedRect(-cardW / 2, -cardH / 2, cardW, cardH, 12)
      const badge = this.add.rectangle(-cardW / 2 + 5, 0, 6, cardH - 10, m.color, 1).setOrigin(0.5)
      const name = this.add.text(-cardW / 2 + 28, -cardH / 2 + 16, m.name, {
        fontSize: '24px', color: '#f3e6c4', fontStyle: 'bold'
      })
      const desc = this.add.text(-cardW / 2 + 28, -cardH / 2 + 52, m.lines.join('\n'), {
        fontSize: '14px', color: '#c4b596', lineSpacing: 5
      })
      card.add([bg, badge, name, desc])
      const hit = this.add.rectangle(0, 0, cardW, cardH, 0xffffff, 0).setInteractive({ useHandCursor: true })
      card.add(hit)
      hit.on('pointerover', () => { bg.clear(); bg.fillStyle(0x33200c, 1); bg.fillRoundedRect(-cardW / 2, -cardH / 2, cardW, cardH, 12); bg.lineStyle(3, m.color, 1); bg.strokeRoundedRect(-cardW / 2, -cardH / 2, cardW, cardH, 12) })
      hit.on('pointerout', () => { bg.clear(); bg.fillStyle(0x241708, 1); bg.fillRoundedRect(-cardW / 2, -cardH / 2, cardW, cardH, 12); bg.lineStyle(2.5, m.color, 1); bg.strokeRoundedRect(-cardW / 2, -cardH / 2, cardW, cardH, 12) })
      hit.on('pointerdown', () => { audio.click(); this.launch(m.mode) })
      this.modal?.add(card)
      cy += cardH + gap
    }
  }

  private launch(mode: GameMode) {
    startRun(mode)
    this.closeModal()
    showLoading()
    this.scene.start('GameScene')
  }

  // ── 遊戲介紹（三分頁）───────────────────────────────────────────────────────
  private openIntro() {
    const panelW = 940, panelH = 660
    const { px, py, contentTop } = this.openPanel('遊 戲 說 明', panelW, panelH)
    const tabs = ['英雄介紹', '敵人介紹', '狀態說明']
    const tabW = 150, tabH = 38, tabGap = 8
    const totalW = tabs.length * tabW + (tabs.length - 1) * tabGap
    let startX = px - totalW / 2 + tabW / 2
    const tabObjs: Array<{ bg: Phaser.GameObjects.Rectangle; tx: Phaser.GameObjects.Text }> = []
    const boxTop = contentTop + tabH + 12
    const boxH = py + panelH / 2 - boxTop - 24
    const boxW = panelW - 80
    let current = -1

    const renderTab = (idx: number) => {
      if (current === idx) return
      current = idx
      tabObjs.forEach((t, i) => {
        const on = i === idx
        t.bg.setFillStyle(on ? 0xc9a24a : 0x2a1c10, 1)
        t.bg.setStrokeStyle(2, on ? 0xffe07a : 0x6b4f28)
        t.tx.setColor(on ? '#1a1410' : '#d9c9a8')
      })
      if (this.modalWheel) { this.input.off('wheel', this.modalWheel); this.modalWheel = undefined }
      // remove previous content container(s) tagged as tab content
      ;(this.modal?.list.filter(o => (o as any)._tabContent) ?? []).forEach(o => (o as any).destroy())
      if (idx === 0) this.buildHeroTab(px, boxTop, boxW, boxH)
      else if (idx === 1) this.buildEnemyTab(px, boxTop, boxW, boxH)
      else this.buildStatusTab(px, boxTop, boxW, boxH)
    }

    tabs.forEach((label, i) => {
      const bg = this.add.rectangle(startX, contentTop + tabH / 2, tabW, tabH, 0x2a1c10, 1).setStrokeStyle(2, 0x6b4f28).setInteractive({ useHandCursor: true })
      const tx = this.add.text(startX, contentTop + tabH / 2, label, { fontSize: '17px', color: '#d9c9a8', fontStyle: 'bold' }).setOrigin(0.5)
      bg.on('pointerdown', () => { audio.click(); renderTab(i) })
      this.modal?.add([bg, tx])
      tabObjs.push({ bg, tx })
      startX += tabW + tabGap
    })
    renderTab(0)
  }

  private buildHeroTab(px: number, top: number, w: number, h: number) {
    const box = this.makeScrollBox(px, top, w, h)
    let y = 6
    const cardW = w - 8, cardH = 128
    for (const entry of HERO_CODEX) {
      const def = HEROES.find(hh => hh.id === entry.id)!
      const card = this.add.container(4, y)
      const bg = this.add.graphics()
      bg.fillStyle(0x231708, 0.9); bg.fillRoundedRect(0, 0, cardW, cardH, 10)
      bg.lineStyle(1.5, 0x6b4f28, 1); bg.strokeRoundedRect(0, 0, cardW, cardH, 10)
      const portrait = this.add.image(60, cardH / 2, portraitKey(def.id)).setDisplaySize(84, 84)
      const role = ROLE_LABEL[def.category] ?? ''
      const roleColor = ROLE_COLOR[def.category] ?? '#d9c9a8'
      const name = this.add.text(118, 12, def.name, { fontSize: '22px', color: '#f3e6c4', fontStyle: 'bold' })
      const roleTag = this.add.text(118 + name.width + 10, 20, `${role}`, { fontSize: '14px', color: roleColor, fontStyle: 'bold' })
      const title = this.add.text(118 + name.width + 10 + roleTag.width + 10, 20, def.title, { fontSize: '13px', color: '#a8967a' })
      const traits = this.add.text(118, 44, entry.traits.map(t => `・${t}`).join('　'), { fontSize: '13px', color: '#e0c98a', wordWrap: { width: cardW - 130, useAdvancedWrap: true } })
      const usage = this.add.text(118, 66, `用法：${entry.usage}`, { fontSize: '13px', color: '#c9d6ea', wordWrap: { width: cardW - 130, useAdvancedWrap: true } })
      const synergy = this.add.text(118, 88, `搭配：${entry.synergy}`, { fontSize: '13px', color: '#b7e0c0', wordWrap: { width: cardW - 130, useAdvancedWrap: true } })
      const place = this.add.text(118, 108, `擺放：${entry.place}`, { fontSize: '12px', color: '#d9b86a', wordWrap: { width: cardW - 130, useAdvancedWrap: true } })
      card.add([bg, portrait, name, roleTag, title, traits, usage, synergy, place])
      ;(card as any)._tabContent = true
      box.content.add(card)
      y += cardH + 10
    }
    ;(box.content as any)._tabContent = true
    box.finalize(y)
  }

  /**
   * Tight opaque-pixel bounds of each enemy's baked rig, as fractions of the
   * padded render size (measured once via an alpha snapshot; baked art is
   * deterministic). Used to crop away the large transparent margins so the
   * figure fills its codex slot like a hero portrait does.
   */
  private static ENEMY_BBOX: Record<string, { x: number; y: number; w: number; h: number }> = {
    footman:    { x: 0.395, y: 0.379, w: 0.250, h: 0.450 },
    cavalry:    { x: 0.323, y: 0.364, w: 0.419, h: 0.479 },
    heavy:      { x: 0.339, y: 0.329, w: 0.371, h: 0.564 },
    healer:     { x: 0.371, y: 0.407, w: 0.258, h: 0.443 },
    xiahuxiong: { x: 0.306, y: 0.279, w: 0.492, h: 0.643 },
    lubu:       { x: 0.282, y: 0.207, w: 0.653, h: 0.657 }
  }

  /**
   * Renders an enemy's rig (the exact art shown on the map) into a tightly-fitted
   * RenderTexture — cropped to the character's real pixels and to ~3/4 body — so
   * the codex thumbnail fills its slot rather than floating in empty space.
   */
  private renderRigThumb(id: string, color: number): Phaser.GameObjects.RenderTexture {
    const rig = ENEMY_RIGS[id](this, color)
    rig.container.setScale(1).setPosition(0, 0)
    const b = rig.container.getBounds()
    const pad = 8
    const fullW = Math.ceil(b.width) + pad * 2
    const fullH = Math.ceil(b.height) + pad * 2
    const f = MenuScene.ENEMY_BBOX[id] ?? { x: 0, y: 0, w: 1, h: 1 }
    const bx = f.x * fullW, by = f.y * fullH, bw = f.w * fullW, bh = f.h * fullH
    const outW = Math.max(4, Math.round(bw))
    const outH = Math.max(4, Math.round(bh))   // full body (low-res art; keep it whole)
    const rt = this.add.renderTexture(0, 0, outW, outH)
    // Draw so the character's top-left corner lands at (0,0) of the tight RT.
    rt.draw(rig.container, (pad - b.x) - bx, (pad - b.y) - by)
    rig.destroy()
    return rt.setOrigin(0.5, 0.5)
  }

  private buildEnemyTab(px: number, top: number, w: number, h: number) {
    const box = this.makeScrollBox(px, top, w, h)
    let y = 6
    const cardW = w - 8, cardH = 124   // taller so boss ability text (2 lines) fits
    const tx0 = 150   // text column starts right of the figure
    for (const entry of ENEMY_CODEX) {
      const def = ENEMIES[entry.id]
      const card = this.add.container(4, y)
      const bg = this.add.graphics()
      bg.fillStyle(0x231708, 0.9); bg.fillRoundedRect(0, 0, cardW, cardH, 10)
      const isBoss = !!def.tag
      bg.lineStyle(1.5, isBoss ? 0xd4302a : 0x6b4f28, 1); bg.strokeRoundedRect(0, 0, cardW, cardH, 10)
      // Same rig art the map uses, shown near native size (figure ≈ 90px, at least
      // as big as a hero portrait). The baked sprite has empty space below the
      // feet — crop it (and the shins) so it reads as a ~3/4-body portrait.
      const portrait = this.renderRigThumb(entry.id, def.color)
      // Cap upscaling at 1.15× so the low-res baked art doesn't turn blocky.
      const boxW = 92, boxH = 88
      portrait.setScale(Math.min(boxW / portrait.width, boxH / portrait.height, 1.15))
      portrait.setPosition(72, cardH / 2)
      const name = this.add.text(tx0, 16, def.name, { fontSize: '21px', color: isBoss ? '#ffcf5a' : '#f3e6c4', fontStyle: 'bold' })
      const tag = def.tag ? this.add.text(tx0 + name.width + 10, 22, def.tag === 'Boss' ? '魔王' : '精英', { fontSize: '13px', color: '#ff8855', fontStyle: 'bold' }) : null
      const traits = this.add.text(tx0, 48, entry.traits.map(t => `［${t}］`).join(' '), { fontSize: '14px', color: '#e0c98a' })
      const desc = this.add.text(tx0, 72, entry.desc, { fontSize: '14px', color: '#c9d6ea', wordWrap: { width: cardW - tx0 - 20, useAdvancedWrap: true } })
      card.add([bg, portrait, name, traits, desc])
      if (tag) card.add(tag)
      box.content.add(card)
      y += cardH + 10
    }
    ;(box.content as any)._tabContent = true
    box.finalize(y)
  }

  /** Cracked steel shield (破甲/感電), scaled up from the in-game status icon. */
  private drawShockIcon(cx: number, cy: number): Phaser.GameObjects.Graphics {
    const g = this.add.graphics().setPosition(cx, cy)
    const k = 2.6, OUT = 0x16131a
    const pts = [{ x: 0, y: -6 }, { x: 5.2, y: -3.5 }, { x: 5.2, y: 1.6 }, { x: 0, y: 6.6 }, { x: -5.2, y: 1.6 }, { x: -5.2, y: -3.5 }].map(p => ({ x: p.x * k, y: p.y * k }))
    g.fillStyle(0x8fc0ff, 1); g.fillPoints(pts, true)
    g.lineStyle(2, OUT, 1); g.strokePoints(pts, true)
    g.lineStyle(3, 0x274063, 1)
    g.beginPath(); g.moveTo(0, -5 * k); g.lineTo(-1.7 * k, -1.4 * k); g.lineTo(1.5 * k, 1 * k); g.lineTo(-0.7 * k, 5.6 * k); g.strokePath()
    return g
  }

  /** Ring-with-gap glyph (matches the in-game stun/freeze status), scaled up. */
  private drawStunIcon(cx: number, cy: number, color = 0xffd11a): Phaser.GameObjects.Graphics {
    const g = this.add.graphics().setPosition(cx, cy)
    const R = 13
    g.lineStyle(3, color, 1)
    g.beginPath(); g.arc(0, 0, R, Phaser.Math.DegToRad(35), Phaser.Math.DegToRad(305)); g.strokePath()
    g.fillStyle(color, 1)
    g.fillCircle(R * Math.cos(Phaser.Math.DegToRad(35)), R * Math.sin(Phaser.Math.DegToRad(35)), 3)
    return g
  }

  private buildStatusTab(px: number, top: number, w: number, h: number) {
    const box = this.makeScrollBox(px, top, w, h)
    let y = 6
    const cardW = w - 8, cardH = 92
    for (const s of STATUS_CODEX) {
      const card = this.add.container(4, y)
      const bg = this.add.graphics()
      bg.fillStyle(0x231708, 0.9); bg.fillRoundedRect(0, 0, cardW, cardH, 10)
      bg.lineStyle(1.5, 0x6b4f28, 1); bg.strokeRoundedRect(0, 0, cardW, cardH, 10)
      // 破甲 uses the same cracked-shield glyph as the in-game status row; others
      // use their emoji/char icon.
      const icon = s.name === '破甲'
        ? this.drawShockIcon(40, cardH / 2)
        : s.name === '暈眩'
          ? this.drawStunIcon(40, cardH / 2)
          : s.name === '冰凍'
            ? this.drawStunIcon(40, cardH / 2, 0x8fe3ff)
            : this.add.text(40, cardH / 2, s.icon, { fontSize: '30px', color: s.color }).setOrigin(0.5)
      const name = this.add.text(84, 12, s.name, { fontSize: '20px', color: s.color, fontStyle: 'bold' })
      const effect = this.add.text(84, 42, s.effect, { fontSize: '13px', color: '#c9d6ea', wordWrap: { width: cardW - 100 } })
      const src = this.add.text(84, 66, `來源：${s.sources}`, { fontSize: '13px', color: '#e0c98a', wordWrap: { width: cardW - 100 } })
      card.add([bg, icon, name, effect, src])
      box.content.add(card)
      y += cardH + 10
    }
    ;(box.content as any)._tabContent = true
    box.finalize(y)
  }

  // ── 更新內容 ─────────────────────────────────────────────────────────────
  private openChangelog() {
    const panelW = 720, panelH = 560
    const { px, contentTop } = this.openPanel('更 新 內 容', panelW, panelH)
    const box = this.makeScrollBox(px, contentTop + 6, panelW - 80, panelH / 2 + 150)
    let y = 6
    const cw = panelW - 88
    for (const log of CHANGELOG) {
      const ver = this.add.text(4, y, `${log.version}`, { fontSize: '26px', color: '#f1c40f', fontStyle: 'bold' })
      const date = this.add.text(4 + ver.width + 12, y + 8, log.date, { fontSize: '14px', color: '#a8967a' })
      box.content.add([ver, date]); y += 42
      const h1 = this.add.text(4, y, '本次更新', { fontSize: '16px', color: '#7ac86a', fontStyle: 'bold' })
      box.content.add(h1); y += 26
      for (const line of log.changes) {
        const t = this.add.text(16, y, `・${line}`, { fontSize: '14px', color: '#e8d9b8', wordWrap: { width: cw - 20 } })
        box.content.add(t); y += t.height + 8
      }
      y += 8
      const h2 = this.add.text(4, y, '未來更新', { fontSize: '16px', color: '#6aa8ff', fontStyle: 'bold' })
      box.content.add(h2); y += 26
      for (const line of log.future) {
        const t = this.add.text(16, y, `・${line}`, { fontSize: '14px', color: '#c4b596', wordWrap: { width: cw - 20, useAdvancedWrap: true } })
        box.content.add(t); y += t.height + 8
      }
      y += 8
      if (log.feedback && log.feedback.length) {
        const h3 = this.add.text(4, y, '衷心希望得到的回饋', { fontSize: '16px', color: '#f1c40f', fontStyle: 'bold' })
        box.content.add(h3); y += 26
        for (const line of log.feedback) {
          const t = this.add.text(16, y, `・${line}`, { fontSize: '14px', color: '#e8d9b8', wordWrap: { width: cw - 20, useAdvancedWrap: true } })
          box.content.add(t); y += t.height + 8
        }
      }
      y += 20
    }
    ;(box.content as any)._tabContent = true
    box.finalize(y)
  }
}
