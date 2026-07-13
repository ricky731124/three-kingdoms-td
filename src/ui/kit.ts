// Shared in-game UI kit: gold-framed buttons/panels, metallic text, and vector
// icons — so the HUD, controls, dropdowns and popups all share one look that
// matches the main menu. Everything is drawn (no assets), theme-aware gold.
import Phaser from 'phaser'
import { audio } from '../systems/audio'

export type IconKind = 'heart' | 'coin' | 'swords' | 'gear' | 'pause' | 'play' | 'ff' | 'flag' | 'home' | 'back'

/** Metallic gold gradient text (same treatment as the title screen). */
export function metalText(scene: Phaser.Scene, x: number, y: number, str: string, size: number): Phaser.GameObjects.Text {
  const t = scene.add.text(x, y, str, {
    fontFamily: '"Microsoft JhengHei","PingFang TC",sans-serif',
    fontSize: `${size}px`, fontStyle: 'bold', color: '#f4d67a'
  }).setOrigin(0.5)
  try {
    const grad = (t as any).context.createLinearGradient(0, 0, 0, t.height)
    grad.addColorStop(0, '#fff7db'); grad.addColorStop(0.5, '#f4d67a')
    grad.addColorStop(0.55, '#c8962f'); grad.addColorStop(1, '#ffedbf')
    ;(t as any).setFill(grad)
  } catch { /* keep solid gold fallback */ }
  t.setStroke('#3a2410', Math.max(3, size * 0.14))
  t.setShadow(0, 2, '#000000', 3, false, true)
  return t
}

/** Draw a rounded gold frame (dark translucent fill + double bevel) into g. */
export function drawGoldFrame(g: Phaser.GameObjects.Graphics, w: number, h: number, r: number, hover = false, fillAlpha = 0.82, single = false) {
  g.clear()
  g.fillStyle(0x1c1409, fillAlpha); g.fillRoundedRect(-w / 2, -h / 2, w, h, r)
  if (single) {
    g.lineStyle(2, hover ? 0xffe07a : 0xc9a24a, 1); g.strokeRoundedRect(-w / 2, -h / 2, w, h, r)
    return
  }
  g.fillStyle(0x3d2a12, hover ? 0.55 : 0.35); g.fillRoundedRect(-w / 2 + 2, -h / 2 + 2, w - 4, h / 2 - 2, Math.max(2, r - 3))
  g.lineStyle(2.5, hover ? 0xffe07a : 0xc9a24a, 1); g.strokeRoundedRect(-w / 2, -h / 2, w, h, r)
  g.lineStyle(1, 0x6b4f28, 1); g.strokeRoundedRect(-w / 2 + 4, -h / 2 + 4, w - 8, h - 8, Math.max(1, r - 3))
}

interface GoldButton {
  container: Phaser.GameObjects.Container
  frame: Phaser.GameObjects.Graphics
  hit: Phaser.GameObjects.Rectangle
  setHover(on: boolean): void
}

/**
 * A gold-framed clickable button. Caller adds content (icon/text) into
 * `container` after creation. Handles hover glow + press bounce.
 */
export function goldButton(scene: Phaser.Scene, cx: number, cy: number, w: number, h: number, r: number, onClick: () => void): GoldButton {
  const container = scene.add.container(cx, cy)
  const frame = scene.add.graphics()
  drawGoldFrame(frame, w, h, r, false)
  container.add(frame)
  const hit = scene.add.rectangle(0, 0, w, h, 0xffffff, 0).setInteractive({ useHandCursor: true })
  container.add(hit)
  const setHover = (on: boolean) => drawGoldFrame(frame, w, h, r, on)
  hit.on('pointerover', () => { setHover(true); scene.tweens.add({ targets: container, scale: 1.05, duration: 90 }) })
  hit.on('pointerout', () => { setHover(false); scene.tweens.add({ targets: container, scale: 1, duration: 90 }) })
  // Fire immediately + a cosmetic bounce. (Must NOT gate onClick on the tween:
  // pausing sets tweens.timeScale=0, which would freeze the tween and drop the click.)
  hit.on('pointerdown', () => { audio.click(); onClick(); scene.tweens.add({ targets: container, scale: 0.94, duration: 55, yoyo: true }) })
  return { container, frame, hit, setHover }
}

/** Draw a borderless dark translucent pill into g (modern HUD background). */
export function drawDarkPill(g: Phaser.GameObjects.Graphics, w: number, h: number, r: number, hover = false, alpha = 0.42) {
  g.clear()
  g.fillStyle(0x000000, hover ? alpha + 0.12 : alpha)
  g.fillRoundedRect(-w / 2, -h / 2, w, h, r)
}

interface DarkButton { container: Phaser.GameObjects.Container; hit: Phaser.GameObjects.Rectangle }
/** A borderless dark-pill button with hover lighten + press bounce. */
export function darkButton(scene: Phaser.Scene, cx: number, cy: number, w: number, h: number, r: number, onClick: () => void): DarkButton {
  const container = scene.add.container(cx, cy)
  const g = scene.add.graphics(); drawDarkPill(g, w, h, r, false)
  container.add(g)
  const hit = scene.add.rectangle(0, 0, w, h, 0xffffff, 0).setInteractive({ useHandCursor: true })
  container.add(hit)
  hit.on('pointerover', () => { drawDarkPill(g, w, h, r, true); scene.tweens.add({ targets: container, scale: 1.08, duration: 90 }) })
  hit.on('pointerout', () => { drawDarkPill(g, w, h, r, false); scene.tweens.add({ targets: container, scale: 1, duration: 90 }) })
  // Fire immediately + cosmetic bounce (see goldButton note re: pause + timeScale).
  hit.on('pointerdown', () => { audio.click(); onClick(); scene.tweens.add({ targets: container, scale: 0.92, duration: 55, yoyo: true }) })
  return { container, hit }
}

/** A vector icon centred at (0,0), sized to roughly fit an s×s box. */
export function makeIcon(scene: Phaser.Scene, kind: IconKind, s: number): Phaser.GameObjects.Graphics {
  const g = scene.add.graphics()
  const OUT = 0x2a1608
  const k = s / 2
  const polar = (rad: number, a: number) => ({ x: Math.cos(a) * rad, y: Math.sin(a) * rad })
  switch (kind) {
    case 'heart': {
      // rounded glossy heart
      g.lineStyle(Math.max(2, s * 0.11), OUT, 1)
      g.fillStyle(0xe23b4e, 1)
      const lobe = k * 0.52
      g.fillCircle(-k * 0.44, -k * 0.24, lobe)
      g.fillCircle(k * 0.44, -k * 0.24, lobe)
      g.fillTriangle(-k * 0.92, k * 0.02, k * 0.92, k * 0.02, 0, k * 0.98)
      // outline
      g.beginPath()
      g.moveTo(0, k * 0.98)
      g.lineTo(-k * 0.92, k * 0.02)
      g.arc(-k * 0.44, -k * 0.24, lobe, Math.PI * 0.75, Math.PI * 1.98, false)
      g.arc(k * 0.44, -k * 0.24, lobe, Math.PI * 1.02, Math.PI * 2.25, false)
      g.lineTo(0, k * 0.98)
      g.strokePath()
      g.fillStyle(0xffb3bd, 0.85); g.fillEllipse(-k * 0.4, -k * 0.42, k * 0.34, k * 0.22)  // gloss
      break
    }
    case 'coin': {
      // plump Q coin: rim, face, big glint, 4-point sparkle
      g.fillStyle(0xb8791e, 1); g.fillCircle(0, k * 0.06, k * 0.98)               // rim shadow
      g.fillStyle(0xf6c944, 1); g.fillCircle(0, 0, k * 0.96)                       // rim
      g.fillStyle(0xffe27a, 1); g.fillCircle(0, 0, k * 0.7)                        // face
      g.lineStyle(Math.max(1.5, s * 0.05), 0xd99a2e, 1); g.strokeCircle(0, 0, k * 0.7)
      // 4-point sparkle mark
      g.fillStyle(0xfff6cf, 1)
      const sp = k * 0.42
      g.fillTriangle(0, -sp, k * 0.16, 0, -k * 0.16, 0)
      g.fillTriangle(0, sp, k * 0.16, 0, -k * 0.16, 0)
      g.fillTriangle(-sp, 0, 0, k * 0.16, 0, -k * 0.16)
      g.fillTriangle(sp, 0, 0, k * 0.16, 0, -k * 0.16)
      g.fillStyle(0xffffff, 0.9); g.fillCircle(-k * 0.34, -k * 0.36, k * 0.16)     // glint
      break
    }
    case 'swords': {
      // two crossed sabers: silver blade quads + gold guards
      const saber = (dir: 1 | -1) => {
        const tipX = dir * k * 0.86, tipY = -k * 0.86
        const hiltX = dir * -k * 0.7, hiltY = k * 0.7
        const nx = dir * 0.16 * k, ny = 0.16 * k
        g.fillStyle(0xe6ecf3, 1)
        g.fillPoints([{ x: tipX, y: tipY }, { x: hiltX + nx, y: hiltY + ny }, { x: hiltX - nx, y: hiltY - ny }], true)  // blade
        g.fillStyle(0xc9a24a, 1)
        g.fillRoundedRect(dir * -k * 0.62 - 5, k * 0.5, 10, 5, 2)   // guard
        g.fillStyle(0x6b4f28, 1); g.fillCircle(dir * -k * 0.78, k * 0.82, k * 0.12) // pommel
      }
      saber(1); saber(-1)
      break
    }
    case 'gear': {
      // Hollow cog: a thick ring body (its centre stays genuinely transparent, so
      // you see through the hub — that's what makes it read as a gear) + tooth stubs.
      const teeth = 8
      const ro = k * 0.66      // ring outer radius
      const ri = k * 0.2       // small round hub hole (transparent centre)
      const ringR = (ro + ri) / 2
      const step = (Math.PI * 2) / teeth, tw = step * 0.3
      g.fillStyle(0xe8d9b8, 1)
      for (let i = 0; i < teeth; i++) {
        const a = i * step
        g.fillPoints([polar(ro - 1, a - tw), polar(ro - 1, a + tw), polar(k * 0.98, a + tw * 0.7), polar(k * 0.98, a - tw * 0.7)], true)
      }
      g.lineStyle(ro - ri, 0xe8d9b8, 1); g.strokeCircle(0, 0, ringR)     // ring body (thick stroke → hollow centre)
      g.lineStyle(Math.max(1.2, s * 0.045), 0x6b4f28, 1)
      g.strokeCircle(0, 0, ro)                                          // outer rim outline
      g.strokeCircle(0, 0, ri)                                          // hub-hole outline
      break
    }
    case 'pause': {
      g.fillStyle(0xf3e6c4, 1)
      g.fillRoundedRect(-k * 0.5, -k * 0.7, k * 0.34, k * 1.4, 2)
      g.fillRoundedRect(k * 0.16, -k * 0.7, k * 0.34, k * 1.4, 2)
      break
    }
    case 'play': {
      g.fillStyle(0xf3e6c4, 1)
      g.fillTriangle(-k * 0.5, -k * 0.72, -k * 0.5, k * 0.72, k * 0.7, 0)
      break
    }
    case 'ff': {
      g.fillStyle(0xf3e6c4, 1)
      g.fillTriangle(-k * 0.75, -k * 0.6, -k * 0.75, k * 0.6, -k * 0.05, 0)
      g.fillTriangle(-k * 0.05, -k * 0.6, -k * 0.05, k * 0.6, k * 0.7, 0)
      break
    }
    case 'flag': {
      g.lineStyle(Math.max(1.5, s * 0.06), 0x6b4f28, 1)
      g.beginPath(); g.moveTo(-k * 0.5, -k); g.lineTo(-k * 0.5, k); g.strokePath()
      g.fillStyle(0xd4302a, 1); g.fillTriangle(-k * 0.5, -k, k * 0.7, -k * 0.5, -k * 0.5, 0)
      break
    }
    case 'home': {
      g.fillStyle(0xf3e6c4, 1)
      g.fillTriangle(0, -k * 0.92, -k * 0.98, -k * 0.02, k * 0.98, -k * 0.02)   // roof
      g.fillRoundedRect(-k * 0.62, -k * 0.08, k * 1.24, k * 0.92, 3)             // body
      g.fillStyle(0x14100a, 1); g.fillRoundedRect(-k * 0.2, k * 0.24, k * 0.4, k * 0.6, 2)  // door
      break
    }
    case 'back': {
      g.lineStyle(Math.max(2.4, s * 0.12), 0xf3e6c4, 1)
      g.beginPath(); g.arc(0, 0, k * 0.62, Math.PI * 0.35, Math.PI * 1.75, false); g.strokePath()
      // arrow head at the arc's start
      const ax = Math.cos(Math.PI * 0.35) * k * 0.62, ay = Math.sin(Math.PI * 0.35) * k * 0.62
      g.fillStyle(0xf3e6c4, 1); g.fillTriangle(ax + k * 0.28, ay - k * 0.02, ax - k * 0.1, ay - k * 0.3, ax - k * 0.02, ay + k * 0.28)
      break
    }
  }
  return g
}
