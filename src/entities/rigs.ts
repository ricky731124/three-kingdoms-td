import Phaser from 'phaser'

/**
 * Flat-vector side-view "cut-out" character rigs, drawn entirely with Phaser
 * Graphics (no external art / no copyright). Each limb is its own Container with
 * its joint at local (0,0), so animating = rotating a container. This is the
 * route-A approach: lightweight, fully owned, and compatible with the existing
 * Container-based entities.
 *
 * Default facing is to the RIGHT (+x). setFacing(-1) mirrors via scaleX.
 */
export interface Rig {
  /** Add this to the entity's container as the visual. */
  container: Phaser.GameObjects.Container
  /** Face +1 (right) or -1 (left). Cheap; safe to call every frame. */
  setFacing(dir: 1 | -1): void
  /**
   * Orient by movement vector. Rigs with front/back templates switch view:
   * horizontal → side (mirrored by dx sign), down → front, up → back.
   * Falls back to setFacing when absent. Safe to call every frame.
   */
  setDirection?(dx: number, dy: number): void
  /** Trigger a one-shot attack animation (melee swing / draw). Optional. */
  attack?(): void
  /** Toggle a berserk/ultimate aura (e.g. 典韋 red-fire glow). Optional. */
  setBerserk?(on: boolean): void
  /** Play a one-shot ultimate flourish pose (roar / crouch-draw / etc). Optional. */
  ultimate?(): void
  destroy(): void
}

const OUTLINE = 0x16131a
const LW = 1.5

/** A limb = a container whose graphics are drawn relative to its joint at (0,0). */
function limb(scene: Phaser.Scene, draw: (g: Phaser.GameObjects.Graphics) => void): Phaser.GameObjects.Container {
  const c = scene.add.container(0, 0)
  const g = scene.add.graphics()
  draw(g)
  c.add(g)
  return c
}

function frr(g: Phaser.GameObjects.Graphics, color: number, x: number, y: number, w: number, h: number, r: number) {
  g.fillStyle(color, 1)
  g.fillRoundedRect(x, y, w, h, r)
  g.lineStyle(LW, OUTLINE, 1)
  g.strokeRoundedRect(x, y, w, h, r)
}

function circle(g: Phaser.GameObjects.Graphics, color: number, x: number, y: number, r: number) {
  g.fillStyle(color, 1)
  g.fillCircle(x, y, r)
  g.lineStyle(LW, OUTLINE, 1)
  g.strokeCircle(x, y, r)
}

/** A thick line segment (filled + outlined) from (x1,y1) to (x2,y2), width w. */
function seg(g: Phaser.GameObjects.Graphics, color: number, x1: number, y1: number, x2: number, y2: number, w: number) {
  const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1
  const nx = (-dy / len) * (w / 2), ny = (dx / len) * (w / 2)
  const pts = [{ x: x1 + nx, y: y1 + ny }, { x: x2 + nx, y: y2 + ny }, { x: x2 - nx, y: y2 - ny }, { x: x1 - nx, y: y1 - ny }]
  g.fillStyle(color, 1); g.fillPoints(pts, true)
  g.lineStyle(1, OUTLINE, 1); g.strokePoints(pts, true)
}

/** A bent 2-segment leg drawn in a limb's local frame: hip(0,0)→knee→foot, + boot. */
function bentLeg(g: Phaser.GameObjects.Graphics, col: number, kx: number, ky: number, fx: number, fy: number, boot: number) {
  seg(g, col, 0, 0, kx, ky, 6)            // thigh
  seg(g, col, kx, ky, fx, fy, 5.4)        // shin
  circle(g, col, kx, ky, 3)               // knee
  frr(g, boot, fx - 4.5, fy - 1, 11, 5, 2) // boot
}

// ── Texture baking ───────────────────────────────────────────────────────────
// Enemy rigs are PRE-RENDERED once to cached textures (per type/view/frame) and
// drawn as a single Image that "walks" by swapping 2 baked frames. This avoids
// per-frame Graphics re-tessellation + dozens of tweens per enemy — the main
// cost when many enemies are on screen. Towers stay live (few of them).
const _baked = new Set<string>()
const BW = 108, BH = 124, BOX = 54, BOY = 88   // texture box + where rig-(0,0) maps

/** Render a freshly-built (live) container into a cached texture, once per key. */
function snapshotTo(scene: Phaser.Scene, key: string, obj: Phaser.GameObjects.GameObject) {
  if (_baked.has(key)) return
  const rt = scene.make.renderTexture({ x: 0, y: 0, width: BW, height: BH }, false)
  rt.draw(obj, BOX, BOY)
  rt.saveTexture(key)
  _baked.add(key)
}

/** A baked rig: one Image, 3 views (side/front/back), `frames` walk-frames swapped on a timer. */
function bakedRig(scene: Phaser.Scene, id: string, frames = 2, stepMs = 230): Rig {
  const root = scene.add.container(0, 0)
  const key = (v: string, f: number) => `rig_${id}_${v}_${f}`
  const img = scene.add.image(0, 0, key('side', 0)).setOrigin(BOX / BW, BOY / BH)
  root.add(img)
  let view: 'side' | 'front' | 'back' = 'side', frame = 0, faceX = 1
  const apply = () => { img.setTexture(key(view, frame)); img.setOrigin(BOX / BW, BOY / BH); img.flipX = faceX < 0 }
  const timer = scene.time.addEvent({ delay: stepMs, loop: true, callback: () => { frame = (frame + 1) % frames; apply() } })
  return {
    container: root,
    setFacing(dir) { faceX = dir; view = 'side'; apply() },
    setDirection(dx, dy) {
      if (Math.abs(dx) < 0.03 && Math.abs(dy) < 0.03) return
      if (Math.abs(dx) >= Math.abs(dy)) { faceX = dx < 0 ? -1 : 1; view = 'side' }
      else view = dy > 0 ? 'front' : 'back'
      apply()
    },
    destroy() { timer.remove(); root.destroy() }
  }
}

// ────────────────────────────────────────────────────────────────────────────
// 步兵 — walking soldier (side / front / back), baked to textures.
// ────────────────────────────────────────────────────────────────────────────
export function buildFootman(scene: Phaser.Scene, trim = 0x95a5a6): Rig {
  const id = `ft_${trim.toString(16)}`
  if (!_baked.has(`rig_${id}_side_0`)) {
    const skin = 0xd8b88a, armor = 0x7c8794, armorDark = 0x515a66, boot = 0x2b2b30
    const shadow = (c: Phaser.GameObjects.Container) => { const s = scene.add.graphics(); s.fillStyle(0x000000, 0.28); s.fillEllipse(0, 17, 26, 7); c.add(s) }

    // SIDE
    {
      const c = scene.add.container(0, 0); shadow(c)
      const legBack = limb(scene, g => { frr(g, armorDark, -3, 0, 6, 14, 3); frr(g, boot, -3, 12, 9, 4, 2) }); legBack.setPosition(-1, 2)
      const legFront = limb(scene, g => { frr(g, armor, -3, 0, 6, 14, 3); frr(g, boot, -3, 12, 9, 4, 2) }); legFront.setPosition(3, 2)
      const upper = scene.add.container(0, 0)
      const armBack = limb(scene, g => { frr(g, armorDark, -2.5, 0, 5, 12, 2.5) }); armBack.setPosition(-3, -13)
      const body = scene.add.graphics()
      frr(body, armor, -8, -16, 16, 20, 5)
      body.fillStyle(trim, 1); body.fillRect(-8, -3, 16, 3)
      frr(body, skin, -3, -21, 6, 6, 2)
      circle(body, skin, 1, -27, 7)
      body.fillStyle(OUTLINE, 1); body.fillCircle(4.5, -27, 1.7)
      body.fillStyle(armorDark, 1); body.fillEllipse(1, -31, 17, 12)
      body.lineStyle(LW, OUTLINE, 1); body.strokeEllipse(1, -31, 17, 12)
      frr(body, armorDark, -8, -32, 18, 4, 2)
      body.fillStyle(trim, 1); body.fillTriangle(-4, -34, -4, -44, 2, -36)
      const armFront = limb(scene, g => {
        g.fillStyle(0x6b4a2f, 1); g.fillRect(8, -20, 2.4, 40)
        g.lineStyle(1, OUTLINE, 1); g.strokeRect(8, -20, 2.4, 40)
        g.fillStyle(0xcfd2d8, 1); g.fillTriangle(9.2, -28, 5.5, -19, 12.9, -19)
        g.lineStyle(1, OUTLINE, 1); g.strokeTriangle(9.2, -28, 5.5, -19, 12.9, -19)
        frr(g, armor, -2.5, 0, 5, 12, 2.5)
      }); armFront.setPosition(3, -13)
      upper.add([armBack, body, armFront]); c.add([legBack, legFront, upper])
      const pose = (f: number) => { const s = f ? -1 : 1; legFront.angle = 22 * s; legBack.angle = -22 * s; armFront.angle = -14 * s; armBack.angle = 14 * s; upper.y = f ? -2.2 : 0 }
      pose(0); snapshotTo(scene, `rig_${id}_side_0`, c)
      pose(1); snapshotTo(scene, `rig_${id}_side_1`, c)
      c.destroy()
    }

    // FRONT / BACK
    const buildFacing = (faceUp: boolean) => {
      const c = scene.add.container(0, 0); shadow(c)
      const legL = limb(scene, g => { frr(g, armorDark, -2.6, 0, 5.2, 13, 2.6); frr(g, boot, -3, 11, 7, 4, 2) }); legL.setPosition(-4, 3)
      const legR = limb(scene, g => { frr(g, armor, -2.6, 0, 5.2, 13, 2.6); frr(g, boot, -3, 11, 7, 4, 2) }); legR.setPosition(4, 3)
      const armL = limb(scene, g => { frr(g, armor, -2, 0, 4, 12, 2) }); armL.setPosition(-8, -12)
      const armR = limb(scene, g => {
        frr(g, armor, -2, 0, 4, 12, 2)
        g.fillStyle(0x6b4a2f, 1); g.fillRect(2.5, -16, 2.2, 34)
        g.lineStyle(1, OUTLINE, 1); g.strokeRect(2.5, -16, 2.2, 34)
        g.fillStyle(0xcfd2d8, 1); g.fillTriangle(3.6, -22, 1.4, -15, 5.8, -15)
      }); armR.setPosition(8, -12)
      const body = scene.add.graphics()
      frr(body, armor, -8, -15, 16, 20, 5)
      if (!faceUp) { body.fillStyle(trim, 1); body.fillRect(-8, -2, 16, 3) }
      else { body.fillStyle(armorDark, 1); body.fillRect(-1.5, -14, 3, 18) }
      circle(body, armorDark, -8, -12, 3.6); circle(body, armorDark, 8, -12, 3.6)
      frr(body, skin, -3, -20, 6, 5, 2)
      circle(body, faceUp ? armorDark : skin, 0, -26, 7)
      if (!faceUp) { body.fillStyle(OUTLINE, 1); body.fillCircle(-2.6, -26, 1.5); body.fillCircle(2.6, -26, 1.5) }
      body.fillStyle(armorDark, 1); body.fillEllipse(0, -30, 17, 11)
      body.lineStyle(LW, OUTLINE, 1); body.strokeEllipse(0, -30, 17, 11)
      frr(body, armorDark, -9, -31, 18, 4, 2)
      body.fillStyle(trim, 1); body.fillTriangle(-2.5, -33, 2.5, -33, 0, -44)
      c.add([legL, legR, armL, armR, body])
      const v = faceUp ? 'back' : 'front'
      const pose = (f: number) => { legL.y = f ? 6 : 1; legR.y = f ? 1 : 6 }
      pose(0); snapshotTo(scene, `rig_${id}_${v}_0`, c)
      pose(1); snapshotTo(scene, `rig_${id}_${v}_1`, c)
      c.destroy()
    }
    buildFacing(false); buildFacing(true)
  }
  return bakedRig(scene, id)
}

// ────────────────────────────────────────────────────────────────────────────
// 張飛 — fierce general with tiger helmet & snake spear (丈八蛇矛), side view.
// Designed to read like the portrait: gold tiger-head helmet, huge black beard,
// dark red-brown scale armor with gold trim, and the wavy serpent spear.
// ────────────────────────────────────────────────────────────────────────────
export function buildWarrior(scene: Phaser.Scene, _trim = 0xc0392b): Rig {
  const root = scene.add.container(0, 0)
  const skin = 0xe8b888
  const armor = 0x5a3424      // brown leather/scale armor
  const armorDark = 0x2a1408
  const red = 0x8b1a08        // sash / accents
  const gold = 0xc9a227
  const goldLite = 0xf0d878
  const black = 0x0a0502      // hair & beard
  const steel = 0xdadfe6
  const boot = 0x241208

  const shadow = scene.add.graphics()
  shadow.fillStyle(0x000000, 0.32)
  shadow.fillEllipse(0, 27, 40, 10)

  // ── Legs (wide planted stance) ──────────────────────────────────────────
  // Two-segment (knee) legs, BOTH slanting the same way (no pigeon-toe splay)
  const legBack = limb(scene, g => bentLeg(g, armorDark, 2, 11, 0, 21, boot))
  const legFront = limb(scene, g => bentLeg(g, armor, 2, 11, 0, 21, boot))
  legBack.setPosition(-6, 5); legBack.angle = 7
  legFront.setPosition(8, 5); legFront.angle = 12

  const upper = scene.add.container(0, 0)

  // ── Back arm (guard fist) ───────────────────────────────────────────────
  const armBack = limb(scene, g => {
    frr(g, armorDark, -3.5, 0, 7, 16, 3)
    circle(g, gold, 0, 1, 4)                              // shoulder pauldron stud
    circle(g, skin, 0, 16, 4)                             // fist
  })
  armBack.setPosition(-6, -20); armBack.angle = 22

  // ── Body / head / helmet (static, bobs with upper) ──────────────────────
  const body = scene.add.graphics()
  // broad torso
  frr(body, armor, -13, -26, 26, 32, 8)
  // scale-armor chevrons
  body.fillStyle(armorDark, 1)
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++)
      body.fillTriangle(-9 + c * 8, -19 + r * 8, -5 + c * 8, -19 + r * 8, -7 + c * 8, -15 + r * 8)
  // red waist sash
  body.fillStyle(red, 1); body.fillRect(-13, 0, 26, 5)
  body.fillStyle(gold, 1); body.fillRect(-13, 4, 26, 1.5)
  // gold neck guard
  frr(body, gold, -8, -30, 16, 6, 2)
  // chest pauldron (front shoulder)
  circle(body, armorDark, 11, -22, 6)
  circle(body, gold, 11, -22, 2)

  // ── Hair (thick black, shows under the helmet so he isn't bald) ──────────
  body.fillStyle(black, 1)
  body.fillEllipse(1, -39, 23, 22)                       // hair mass (back + crown)
  // face (skin), nudged forward so the hair rims the back/top of the head
  body.fillStyle(skin, 1); body.fillEllipse(4, -37, 18, 19)
  body.lineStyle(LW, OUTLINE, 1); body.strokeEllipse(4, -37, 18, 19)
  // sideburns: connect the hairline down into the beard on both jaw sides
  body.fillStyle(black, 1)
  body.fillTriangle(-10, -44, -3, -42, -8, -18)          // back sideburn → beard
  body.fillTriangle(14, -40, 9, -39, 13, -24)            // front sideburn → beard

  // ── HUGE bushy beard, joined to the sideburns (not floating) ─────────────
  body.fillStyle(black, 1)
  body.beginPath()
  body.moveTo(-8, -24); body.lineTo(14, -24)             // top edge tucks under the sideburns
  body.lineTo(13, -14); body.lineTo(3, -6); body.lineTo(-6, -12); body.lineTo(-8, -22)
  body.closePath(); body.fillPath()
  body.fillEllipse(8, -27, 14, 5)                        // swirled mustache (touches beard)
  // prominent nose
  body.fillStyle(0xc89968, 1); body.fillTriangle(12, -33, 15, -30, 11, -29)
  // fierce angled eyebrow + wide eye (faces right)
  body.fillStyle(black, 1); body.fillTriangle(4, -41, 13, -37, 4, -36)
  body.fillStyle(0xfff5e0, 1); body.fillEllipse(9.5, -36, 7, 4.5)  // eye white
  body.fillStyle(black, 1); body.fillCircle(10.5, -36, 2)          // pupil
  body.fillStyle(0xff6655, 1); body.fillCircle(10.9, -36.5, 0.9)   // red glint

  // ── TIGER-HEAD HELMET (gold), lowered to sit on the head ─────────────────
  body.fillStyle(gold, 1)
  body.fillEllipse(2, -49, 23, 13)                        // dome
  body.lineStyle(LW, OUTLINE, 1); body.strokeEllipse(2, -49, 23, 13)
  // darker brass band low on the dome (matches the portrait's gold→brown gradient)
  body.fillStyle(0x8b6322, 1); body.fillRect(-9, -45, 22, 2.4)
  frr(body, gold, -10, -47, 24, 4.5, 2)                   // brim
  body.fillStyle(0x6b4a18, 1); body.fillRect(-10, -43.5, 24, 1.4)  // brim shadow
  // tiger ears
  body.fillStyle(gold, 1)
  body.fillTriangle(-8, -55, -3, -55, -6, -66)
  body.fillTriangle(9, -55, 14, -55, 12, -65)
  body.lineStyle(1, OUTLINE, 1)
  body.strokeTriangle(-8, -55, -3, -55, -6, -66)
  body.strokeTriangle(9, -55, 14, -55, 12, -65)
  body.fillStyle(armorDark, 1); body.fillCircle(-6, -58, 1.3); body.fillCircle(12, -57, 1.3) // ear insides
  // forehead 王 stripes (tiger)
  body.lineStyle(1.4, armorDark, 1)
  body.lineBetween(0, -53, 0, -47); body.lineBetween(5, -53, 5, -47); body.lineBetween(-2, -50, 7, -50)
  // red center gem + gold highlight
  circle(body, red, 2, -51, 2.6)
  body.fillStyle(goldLite, 1); body.fillCircle(1.2, -51.6, 0.9)

  // ── Weapon arm + 丈八蛇矛 (the swinging part) ────────────────────────────
  // Bent (elbow) arm gripping the haft at x≈4, like a soldier's spear thrust.
  const armWeapon = limb(scene, g => {
    circle(g, gold, 0, 0, 3.8)                            // shoulder pauldron
    seg(g, armor, 0, 0, 1, 8, 7)                          // upper arm
    seg(g, armor, 1, 8, 4, 15, 6)                         // forearm
    circle(g, armorDark, 1, 8, 3.2)                       // elbow
    circle(g, skin, 4, 15, 4)                             // fist gripping haft
    // haft (long wooden shaft) through the hand (x≈4)
    g.fillStyle(0x6b4a1d, 1); g.fillRect(2, -24, 4, 64)
    g.fillStyle(0x3a2010, 1); g.fillRect(2, -24, 1.4, 64)
    g.lineStyle(1, OUTLINE, 1); g.strokeRect(2, -24, 4, 64)
    g.fillStyle(red, 1); g.fillTriangle(0, -22, 8, -22, 4, -14)   // tassel
    const sp = [{ x: 4, y: -24 }, { x: 9, y: -30 }, { x: 5, y: -36 }, { x: 9, y: -42 }, { x: 4, y: -50 }, { x: -1, y: -42 }, { x: 3, y: -36 }, { x: -1, y: -30 }]
    g.fillStyle(steel, 1); g.fillPoints(sp, true)
    g.lineStyle(1, OUTLINE, 1); g.strokePoints(sp, true)
  })
  armWeapon.setPosition(6, -16)
  const REST = 64           // resting: spear levelled forward (combat ready, not parade)
  armWeapon.angle = REST

  upper.add([armBack, body, armWeapon])
  // Forward-leaning combat stance (not standing straight up)
  const UX = 2, UA = 4
  upper.x = UX; upper.angle = UA
  root.add([shadow, legBack, legFront, upper])

  // Idle breathing (separate property from x/angle, so no conflict)
  const idle = scene.tweens.add({ targets: upper, y: -1.6, duration: 1100, yoyo: true, repeat: -1, ease: 'Sine.inOut' })

  let swing: Phaser.Tweens.Tween | undefined
  let upperTw: Phaser.Tweens.Tween | undefined
  // Always animate the body to a peak then explicitly back to (UX,UA) so it can
  // never get stranded away from the legs if attack/ult overlap.
  const lunge = (peakX: number, peakA: number, upMs: number, hold: number) => {
    upperTw?.stop()
    upperTw = scene.tweens.add({
      targets: upper, x: peakX, angle: peakA, duration: upMs, ease: 'Quad.easeOut', hold,
      onComplete: () => { upperTw = scene.tweens.add({ targets: upper, x: UX, angle: UA, duration: 200, ease: 'Quad.easeOut' }) }
    })
  }
  // Forward "thrust whoosh" streak lines at the spear's reach
  const thrustFx = () => {
    const g = scene.add.graphics(); root.add(g)
    g.lineStyle(2.6, 0xffffff, 0.9); g.beginPath()
    g.moveTo(20, -30); g.lineTo(48, -30); g.moveTo(22, -36); g.lineTo(42, -36); g.moveTo(22, -24); g.lineTo(42, -24)
    g.strokePath()
    g.alpha = 0; g.x = -6
    scene.tweens.add({ targets: g, alpha: 1, x: 8, duration: 70, ease: 'Quad.easeOut', onComplete: () => scene.tweens.add({ targets: g, alpha: 0, x: 20, duration: 130, onComplete: () => g.destroy() }) })
  }
  return {
    container: root,
    setFacing(dir) { root.scaleX = Math.abs(root.scaleX) * dir },
    attack() {
      swing?.stop()
      // 蛇矛 forward THRUST: cock back, lunge the body forward + stab, recover.
      thrustFx()
      armWeapon.angle = 30                              // cock back
      lunge(15, UA, 80, 40)                             // forceful forward drive (刺槍術)
      swing = scene.tweens.add({
        targets: armWeapon, angle: { from: 34, to: 86 },  // jab forward
        duration: 90, ease: 'Quad.easeIn',
        onComplete: () => scene.tweens.add({ targets: armWeapon, angle: REST, duration: 200, ease: 'Back.easeOut' })
      })
    },
    ultimate() {
      // 當陽橋怒吼: lurch the whole upper body forward in a roar, then settle.
      swing?.stop()
      lunge(13, 12, 150, 320)
      scene.tweens.add({ targets: upper, scaleY: { from: 1, to: 1.15 }, duration: 170, yoyo: true, hold: 300, ease: 'Sine.inOut' })
      armWeapon.angle = REST
    },
    destroy() { idle.stop(); swing?.stop(); root.destroy() }
  }
}

// ────────────────────────────────────────────────────────────────────────────
// 典韋 — brute bodyguard, DUAL iron halberds (雙鐵戟), berserk frenzy swing.
// Black iron armour, shaved head + red-banded topknot, snarl, cheek scar.
// ────────────────────────────────────────────────────────────────────────────
export function buildDianwei(scene: Phaser.Scene, _trim = 0xa83a18): Rig {
  const root = scene.add.container(0, 0)
  const skin = 0xe8b888
  const iron = 0x2a1408
  const ironDark = 0x0a0502
  const ironMid = 0x3a1a0a
  const red = 0xc83020
  const redBright = 0xff5522
  const gold = 0xd4a017
  const steel = 0xd0d0d8
  const black = 0x0a0502
  const boot = 0x241208

  const shadow = scene.add.graphics()
  shadow.fillStyle(0x000000, 0.3); shadow.fillEllipse(0, 22, 36, 9)

  // Wide brute crouch: clearly bent knees, planted apart (a fighting stance, not a bow)
  const legBack = limb(scene, g => bentLeg(g, ironDark, -1, 11, -6, 20, boot))
  const legFront = limb(scene, g => bentLeg(g, iron, 4, 11, 1, 20, boot))
  legBack.setPosition(-7, 3); legBack.angle = -12
  legFront.setPosition(8, 3); legFront.angle = 10

  const upper = scene.add.container(0, 0)

  // A 戟 (halberd): dark shaft, slender steel spear point + a crescent moon
  // side-blade (月牙刃) on a short neck, gold ferrule and red tassel.
  const drawJi = (g: Phaser.GameObjects.Graphics) => {
    // Two-segment arm with an elbow (shoulder→elbow→fist) for smoother swings
    seg(g, iron, 0, 0, 1, 8, 6)                    // upper arm
    seg(g, iron, 1, 8, 4, 15, 5.4)                 // forearm
    circle(g, ironMid, 1, 8, 3)                    // elbow
    circle(g, skin, 4, 15, 3.6)                    // fist (grips the haft at x≈4)
    // BIGGER 戟: thicker/longer shaft through the hand
    g.fillStyle(0x4a2c12, 1); g.fillRect(2, -42, 4.4, 62)
    g.fillStyle(0x2a1708, 1); g.fillRect(2, -42, 1.5, 62)
    g.lineStyle(1, OUTLINE, 1); g.strokeRect(2, -42, 4.4, 62)
    // larger spear point + ridge
    const tip = [{ x: 4.2, y: -58 }, { x: 9.5, y: -45 }, { x: 4.2, y: -37 }, { x: -1, y: -45 }]
    g.fillStyle(steel, 1); g.fillPoints(tip, true)
    g.lineStyle(1, OUTLINE, 1); g.strokePoints(tip, true)
    g.lineStyle(0.9, 0x9aa0ad, 1); g.beginPath(); g.moveTo(4.2, -57); g.lineTo(4.2, -38); g.strokePath()
    // larger crescent moon side-blade (月牙刃)
    const moon = [{ x: 6, y: -43 }, { x: 16, y: -49 }, { x: 21, y: -41 }, { x: 19, y: -35 }, { x: 14, y: -39 }, { x: 8, y: -36 }]
    g.fillStyle(steel, 1); g.fillPoints(moon, true)
    g.lineStyle(1, OUTLINE, 1); g.strokePoints(moon, true)
    // gold ferrule + red tassel
    g.fillStyle(gold, 1); g.fillRect(2, -36, 4.4, 2.6)
    g.fillStyle(red, 1); g.fillTriangle(1, -35, 7.4, -35, 4.2, -28)
  }
  const armBack = limb(scene, drawJi); armBack.setPosition(-5, -17)
  const armFront = limb(scene, drawJi); armFront.setPosition(6, -17)
  const REST_B = -18, REST_F = 22
  armBack.angle = REST_B; armFront.angle = REST_F

  const body = scene.add.graphics()
  frr(body, iron, -12, -24, 24, 30, 6)
  body.lineStyle(0.8, ironMid, 1)
  for (let i = -2; i <= 2; i++) { body.beginPath(); body.moveTo(i * 5, -22); body.lineTo(i * 5, 4); body.strokePath() }
  body.fillStyle(gold, 1); for (let i = -2; i <= 2; i++) body.fillCircle(i * 5, -18, 1.2)
  circle(body, ironMid, -11, -20, 5); circle(body, ironMid, 11, -20, 5)
  body.fillStyle(ironMid, 1); body.fillTriangle(-16, -22, -11, -27, -8, -20); body.fillTriangle(16, -22, 11, -27, 8, -20)
  frr(body, skin, -4, -28, 8, 6, 2)              // neck
  body.fillStyle(skin, 1); body.fillEllipse(2, -37, 19, 20)
  body.lineStyle(LW, OUTLINE, 1); body.strokeEllipse(2, -37, 19, 20)
  // ── Iron helmet (鐵頭盔) ────────────────────────────────────────────────
  body.fillStyle(iron, 1); body.fillEllipse(2, -45, 23, 16)                   // dome
  body.lineStyle(LW, OUTLINE, 1); body.strokeEllipse(2, -45, 23, 16)
  body.fillStyle(ironMid, 1); body.fillEllipse(2, -49, 14, 7)                 // crown highlight
  frr(body, ironMid, -10, -42, 23, 4, 1.5)                                    // brow rim
  body.fillStyle(iron, 1); body.fillTriangle(-9, -44, -12, -28, -5, -33)      // back neck guard
  frr(body, iron, 9, -42, 4.5, 10, 2)                                         // cheek guard (front)
  body.fillStyle(gold, 1); body.fillCircle(2, -45, 2.2)                       // centre stud
  body.fillStyle(gold, 1); body.fillCircle(-5, -43, 1); body.fillCircle(10, -45, 1) // rivets
  // red crest plume on top
  body.fillStyle(red, 1); body.fillTriangle(-3, -53, 5, -53, 1, -64)
  body.fillStyle(redBright, 1); body.fillTriangle(0, -53, 4, -53, 2, -62)
  // ── Fierce face below the brim ─────────────────────────────────────────
  body.fillStyle(black, 1); body.fillTriangle(3, -40, 12, -37, 3, -35.5)      // brow
  body.fillStyle(0xfff5e0, 1); body.fillEllipse(9, -35, 7, 5)                 // bulging eye
  body.fillStyle(black, 1); body.fillCircle(10, -35, 2.3)
  body.fillStyle(redBright, 1); body.fillCircle(10.4, -35.5, 0.9)
  body.lineStyle(1.2, 0xc8806a, 1); body.beginPath(); body.moveTo(6, -40); body.lineTo(3, -34); body.lineTo(2, -29); body.strokePath() // scar
  body.fillStyle(0xc89968, 1); body.fillTriangle(11, -32, 14, -28, 10, -28)   // nose
  body.fillStyle(0x3a1505, 1); body.fillRoundedRect(4, -29, 9, 4, 1)          // snarl
  body.fillStyle(0xfff5d0, 1); for (let i = 0; i < 3; i++) body.fillRect(5 + i * 2.6, -29, 1.2, 2)
  body.fillStyle(black, 1); body.fillEllipse(8, -30, 11, 3.5)                 // mustache
  body.fillTriangle(5, -25, 11, -25, 8, -19)                                  // goatee

  upper.add([armBack, body, armFront])
  root.add([shadow, legBack, legFront, upper])

  // Berserk: a Super-Saiyan-style energy aura (one cohesive flowing envelope)
  // behind the body, plus a red glow that flashes over the body itself.
  const aura = scene.add.graphics()
  const env = [{ x: -18, y: 20 }, { x: -23, y: -6 }, { x: -12, y: -30 }, { x: -17, y: -45 }, { x: -5, y: -52 }, { x: 0, y: -68 }, { x: 5, y: -52 }, { x: 17, y: -45 }, { x: 12, y: -30 }, { x: 23, y: -6 }, { x: 18, y: 20 }]
  aura.fillStyle(0xffcc33, 0.28); aura.fillPoints(env, true)
  const env2 = env.map(p => ({ x: p.x * 0.7, y: -12 + (p.y + 12) * 0.78 }))
  aura.fillStyle(0xff7a1a, 0.34); aura.fillPoints(env2, true)
  const env3 = env.map(p => ({ x: p.x * 0.4, y: -12 + (p.y + 12) * 0.58 }))
  aura.fillStyle(0xfff2a0, 0.42); aura.fillPoints(env3, true)
  aura.setVisible(false)
  const bodyGlow = scene.add.graphics()
  bodyGlow.fillStyle(0xff2a00, 0.5); bodyGlow.fillEllipse(0, -16, 30, 42)
  bodyGlow.setVisible(false)
  root.addAt(aura, 1)     // behind the body, above the shadow
  upper.add(bodyGlow)     // flashes red over the body

  // Near-upright rest (bent-knee crouch does the work). Each swing LUNGES the
  // body forward into the chop then snaps back — like chasing someone down,
  // one chop at a time — never a sustained forward bow.
  const LEAN = 1, LEAN_X = 1
  upper.angle = LEAN; upper.x = LEAN_X
  const idle = scene.tweens.add({ targets: upper, y: -1.4, duration: 900, yoyo: true, repeat: -1, ease: 'Sine.inOut' })
  let berserkTw: Phaser.Tweens.Tween | undefined
  let berserkTw2: Phaser.Tweens.Tween | undefined
  let upperTw: Phaser.Tweens.Tween | undefined
  let berserk = false

  // Lean into the chop, always returning to (LEAN_X, LEAN) so it can't get stuck.
  const lungeUpper = (px: number, pa: number, ms: number) => {
    upperTw?.stop()
    upperTw = scene.tweens.add({
      targets: upper, x: px, angle: pa, duration: ms, ease: 'Quad.easeIn',
      onComplete: () => { upperTw = scene.tweens.add({ targets: upper, x: LEAN_X, angle: LEAN, duration: 150, ease: 'Quad.easeOut' }) }
    })
  }

  const rnd = (a: number, b: number) => a + Math.random() * (b - a)
  // 典韋 普攻刀光：一道大而狂的白色弧光（隨機位置/角度）。開大招「神鬼亂舞」時，
  // 就在「同一個揮砍位置」把這道白弧「換成」現在的劍氣（白→橙→紅、橫掃感），
  // 而不是畫在敵人身上——普攻本身與命中效果都保持不變。
  const airSlash = () => {
    const g = scene.add.graphics(); root.add(g)
    const cx = rnd(6, 18), cy = rnd(-34, -4), R = rnd(46, 66)
    const a0 = rnd(-98, -48), a1 = a0 + rnd(120, 160)
    if (berserk) {
      // Bigger / longer / reaching further OUT than the plain 普攻 arc.
      const RB = R + 30                       // larger radius → longer, sweeping blade
      g.setPosition(cx + 12, cy - 2)          // pushed forward, away from the body
      const aMid = Phaser.Math.DegToRad((a0 + a1) / 2)
      const span = Phaser.Math.DegToRad((a1 - a0) * 1.1)   // a touch longer sweep
      // Tapered filled crescent (thin tips, fuller middle) — same 白→橙→紅 layering
      // as the cached 劍氣, drawn live here so it rides the swing arc.
      const cres = (width: number, col: number, al: number) => {
        const N = 28, outer: { x: number; y: number }[] = [], inner: { x: number; y: number }[] = []
        for (let i = 0; i <= N; i++) {
          const t = i / N
          const a = aMid - span / 2 + t * span
          const ww = width * Math.max(0.1, Math.pow(Math.sin(Math.PI * t), 0.75))
          outer.push({ x: Math.cos(a) * (RB + ww / 2), y: Math.sin(a) * (RB + ww / 2) })
          inner.push({ x: Math.cos(a) * (RB - ww / 2), y: Math.sin(a) * (RB - ww / 2) })
        }
        g.fillStyle(col, al); g.fillPoints([...outer, ...inner.reverse()], true)
      }
      cres(32, 0xd21a08, 0.5); cres(21, 0xff7a1a, 0.92); cres(10, 0xffe8b0, 1)
      g.alpha = 0
      scene.tweens.add({ targets: g, alpha: 1, duration: 55, ease: 'Quad.easeOut', onComplete: () => scene.tweens.add({ targets: g, alpha: 0, scaleX: 1.35, scaleY: 1.35, duration: 160, onComplete: () => g.destroy() }) })
      return
    }
    const arc = (w: number, col: number, al: number) => { g.lineStyle(w, col, al); g.beginPath(); g.arc(cx, cy, R, Phaser.Math.DegToRad(a0), Phaser.Math.DegToRad(a1)); g.strokePath() }
    arc(10, 0xffffff, 0.24); arc(5, 0xfff2c0, 0.7); arc(2, 0xffffff, 0.95)
    g.alpha = 0
    scene.tweens.add({ targets: g, alpha: 1, scaleX: 1.1, scaleY: 1.1, duration: 55, ease: 'Quad.easeOut', onComplete: () => scene.tweens.add({ targets: g, alpha: 0, scaleX: 1.35, scaleY: 1.35, duration: 140, onComplete: () => g.destroy() }) })
  }

  let leadFront = true
  let swing: Phaser.Tweens.Tween | undefined
  return {
    container: root,
    setFacing(dir) { root.scaleX = Math.abs(root.scaleX) * dir },
    attack() {
      swing?.stop()
      const lead = leadFront ? armFront : armBack
      const restA = leadFront ? REST_F : REST_B
      leadFront = !leadFront
      lungeUpper(berserk ? 10 : 9, berserk ? 15 : 13, 85)   // clear forward lean-in each chop
      lead.angle = -95
      swing = scene.tweens.add({ targets: lead, angle: 88, duration: berserk ? 85 : 115, ease: 'Quad.easeIn', onComplete: () => scene.tweens.add({ targets: lead, angle: restA, duration: 150, ease: 'Back.easeOut' }) })
      airSlash()
    },
    setBerserk(on) {
      berserk = on
      aura.setVisible(on); bodyGlow.setVisible(on)
      berserkTw?.stop(); berserkTw2?.stop()
      if (on) {
        aura.alpha = 1
        berserkTw = scene.tweens.add({ targets: aura, scaleY: { from: 1, to: 1.18 }, scaleX: { from: 0.92, to: 1.06 }, duration: 140, yoyo: true, repeat: -1, ease: 'Sine.inOut' })
        berserkTw2 = scene.tweens.add({ targets: bodyGlow, alpha: { from: 0.25, to: 0.7 }, duration: 220, yoyo: true, repeat: -1, ease: 'Sine.inOut' })
      }
    },
    destroy() { idle.stop(); swing?.stop(); upperTw?.stop(); berserkTw?.stop(); berserkTw2?.stop(); root.destroy() }
  }
}

// ────────────────────────────────────────────────────────────────────────────
// 騎兵 — mounted rider (horse + rider), side / front / back templates.
// ────────────────────────────────────────────────────────────────────────────
export function buildCavalry(scene: Phaser.Scene, _trim = 0xe67e22): Rig {
  const id = 'cav'
  if (!_baked.has(`rig_${id}_side_0`)) {
    const horse = 0x6b4423, horseDark = 0x3a2010, mane = 0x241407, armor = 0x8b3308, armorDark = 0x5a2106, plume = 0xff5522, skin = 0xe8b88a, steel = 0xdadcef
    const shadow = (c: Phaser.GameObjects.Container) => { const s = scene.add.graphics(); s.fillStyle(0x000000, 0.3); s.fillEllipse(0, 18, 40, 9); c.add(s) }
    const riderSide = (rg: Phaser.GameObjects.Graphics) => {
      frr(rg, armor, -5, -14, 11, 16, 4)
      frr(rg, armorDark, -5, -2, 11, 4, 2)
      frr(rg, skin, -2, -19, 5, 5, 2)
      circle(rg, skin, 1, -24, 5.5)
      rg.fillStyle(OUTLINE, 1); rg.fillCircle(4, -24, 1.1)
      rg.fillStyle(armorDark, 1); rg.fillEllipse(1, -27, 13, 7)
      rg.lineStyle(LW, OUTLINE, 1); rg.strokeEllipse(1, -27, 13, 7)
      rg.fillStyle(plume, 1); rg.fillTriangle(-3, -30, 1, -30, -5, -40)
      rg.fillStyle(steel, 1); rg.fillRect(8, -34, 2.6, 20)
      rg.lineStyle(1, OUTLINE, 1); rg.strokeRect(8, -34, 2.6, 20)
      rg.fillStyle(0xd4a017, 1); rg.fillRect(6, -15, 7, 2.4)
    }

    // SIDE
    {
      const c = scene.add.container(0, 0); shadow(c)
      const mkLeg = (col: number) => limb(scene, g => { frr(g, col, -2, 0, 4, 12, 1.5); frr(g, horseDark, -2.2, 10, 5, 3, 1) })
      const legBackR = mkLeg(horseDark), legFrontR = mkLeg(horseDark), legBackF = mkLeg(horse), legFrontF = mkLeg(horse)
      legBackR.setPosition(-10, 6); legFrontR.setPosition(9, 6); legBackF.setPosition(-7, 6); legFrontF.setPosition(12, 6)
      const hg = scene.add.graphics()
      hg.fillStyle(mane, 1); hg.fillTriangle(-16, -2, -23, 2, -16, 8)
      frr(hg, horse, -16, -6, 30, 13, 6)
      hg.fillStyle(horse, 1); hg.fillPoints([{ x: 9, y: -4 }, { x: 17, y: -16 }, { x: 23, y: -16 }, { x: 24, y: -9 }, { x: 14, y: 2 }], true)
      hg.lineStyle(1, OUTLINE, 1); hg.strokePoints([{ x: 9, y: -4 }, { x: 17, y: -16 }, { x: 23, y: -16 }, { x: 24, y: -9 }, { x: 14, y: 2 }], true)
      frr(hg, horse, 20, -16, 9, 7, 2)
      hg.fillStyle(mane, 1); hg.fillTriangle(16, -16, 20, -20, 21, -14); hg.fillRect(11, -14, 3, 10)
      hg.fillStyle(OUTLINE, 1); hg.fillCircle(23, -12, 1)
      const rider = scene.add.container(2, -6); const rg = scene.add.graphics(); riderSide(rg); rider.add(rg)
      c.add([legBackR, legFrontR, hg, legBackF, legFrontF, rider])
      const pose = (f: number) => { const s = f ? -1 : 1; legBackR.angle = -20 * s; legFrontR.angle = 18 * s; legBackF.angle = 16 * s; legFrontF.angle = -18 * s; rider.y = f ? -8 : -6 }
      pose(0); snapshotTo(scene, `rig_${id}_side_0`, c)
      pose(1); snapshotTo(scene, `rig_${id}_side_1`, c)
      c.destroy()
    }

    // FRONT / BACK
    const buildFacing = (faceUp: boolean) => {
      const c = scene.add.container(0, 0); shadow(c)
      const legL = limb(scene, g => { frr(g, horseDark, -2.2, 0, 4.4, 13, 1.5) }); legL.setPosition(-7, 5)
      const legR = limb(scene, g => { frr(g, horseDark, -2.2, 0, 4.4, 13, 1.5) }); legR.setPosition(7, 5)
      const hg = scene.add.graphics()
      frr(hg, horse, -11, -8, 22, 16, 6)
      if (faceUp) { hg.fillStyle(mane, 1); hg.fillTriangle(-3, -8, 3, -8, 0, 2) }
      else {
        frr(hg, horse, -5, -16, 10, 9, 3)
        hg.fillStyle(mane, 1); hg.fillTriangle(-5, -16, -2, -20, -1, -14); hg.fillTriangle(5, -16, 2, -20, 1, -14)
        hg.fillStyle(OUTLINE, 1); hg.fillCircle(-2, -12, 1); hg.fillCircle(2, -12, 1)
      }
      const rider = scene.add.container(0, -10); const rg = scene.add.graphics()
      frr(rg, armor, -6, -8, 12, 14, 4)
      frr(rg, faceUp ? armorDark : armor, -2, -13, 5, 6, 2)
      circle(rg, faceUp ? armorDark : skin, 0, -18, 5.5)
      if (!faceUp) { rg.fillStyle(OUTLINE, 1); rg.fillCircle(-2, -18, 1.1); rg.fillCircle(2, -18, 1.1) }
      rg.fillStyle(armorDark, 1); rg.fillEllipse(0, -21, 13, 7)
      rg.lineStyle(LW, OUTLINE, 1); rg.strokeEllipse(0, -21, 13, 7)
      rg.fillStyle(plume, 1); rg.fillTriangle(-2.5, -24, 2.5, -24, 0, -34)
      rg.fillStyle(steel, 1); rg.fillRect(7, -30, 2.4, 18)
      rider.add(rg)
      c.add([legL, legR, hg, rider])
      const v = faceUp ? 'back' : 'front'
      const pose = (f: number) => { legL.y = f ? 6 : 1; legR.y = f ? 1 : 6; rider.y = f ? -12 : -10 }
      pose(0); snapshotTo(scene, `rig_${id}_${v}_0`, c)
      pose(1); snapshotTo(scene, `rig_${id}_${v}_1`, c)
      c.destroy()
    }
    buildFacing(false); buildFacing(true)
  }
  return bakedRig(scene, id)
}

// ────────────────────────────────────────────────────────────────────────────
// Archer general (shared): bow + draw-and-loose, 弓箭步 stance, back quiver.
// 夏侯淵 = purple (recoil ult); 黃忠 = gold veteran w/ beard (sky-volley ult).
// ────────────────────────────────────────────────────────────────────────────
interface ArcherOpts {
  skin: number; armor: number; armorDk: number; helm: number
  accent: number; accentMid: number; hair: number
  beard?: number      // veteran beard colour (黃忠); omit for a young mustache (夏侯)
  ultUp?: boolean      // true = aim to the sky for a volley (黃忠); false = recoil back (夏侯)
}
function buildArcherRig(scene: Phaser.Scene, o: ArcherOpts): Rig {
  const root = scene.add.container(0, 0)
  const { skin, armor, armorDk, helm, accent, accentMid, hair } = o
  const black = 0x0a0502, wood = 0x6b4a2f, gold = 0xd4a017, boot = 0x2a2030
  const D = (d: number) => Phaser.Math.DegToRad(d)

  const shadow = scene.add.graphics(); shadow.fillStyle(0x000000, 0.3); shadow.fillEllipse(0, 23, 32, 8)

  const cape = scene.add.graphics()
  cape.fillStyle(armorDk, 1)
  cape.fillPoints([{ x: -4, y: -19 }, { x: -13, y: 4 }, { x: -19, y: 20 }, { x: -6, y: 17 }, { x: -1, y: -3 }], true)
  cape.lineStyle(1, OUTLINE, 1); cape.strokePoints([{ x: -4, y: -19 }, { x: -13, y: 4 }, { x: -19, y: 20 }, { x: -6, y: 17 }, { x: -1, y: -3 }], true)

  const legBack = limb(scene, g => bentLeg(g, armorDk, -1, 10, -4, 19, boot))
  const legFront = limb(scene, g => bentLeg(g, armor, 4, 9, 1, 19, boot))
  legBack.setPosition(-7, 5); legBack.angle = -22
  legFront.setPosition(8, 6); legFront.angle = 14

  const upper = scene.add.container(0, 0)

  const quiver = scene.add.graphics()
  quiver.fillStyle(0x4a2c12, 1); quiver.fillRoundedRect(-14, -20, 6, 17, 2)
  quiver.lineStyle(1, OUTLINE, 1); quiver.strokeRoundedRect(-14, -20, 6, 17, 2)
  for (let i = 0; i < 3; i++) { quiver.fillStyle(0xeae0c0, 1); quiver.fillRect(-13 + i * 2, -26, 1.4, 7); quiver.fillStyle(accent, 1); quiver.fillTriangle(-13.6 + i * 2, -26, -11.6 + i * 2, -26, -12.6 + i * 2, -29) }

  const body = scene.add.graphics()
  frr(body, armor, -10, -19, 20, 24, 6)
  frr(body, armorDk, -10, -3, 20, 4, 2)
  body.fillStyle(gold, 1); body.fillRect(-10, -1.5, 20, 1.2)
  circle(body, helm, -10, -16, 5); circle(body, helm, 10, -16, 5)
  body.fillStyle(accent, 1); body.fillPoints([{ x: 0, y: -14 }, { x: 4.5, y: -8 }, { x: 0, y: -2 }, { x: -4.5, y: -8 }], true) // chest gem
  frr(body, skin, -3.5, -24, 7, 6, 2)
  body.fillStyle(skin, 1); body.fillEllipse(2, -33, 16, 18)
  body.lineStyle(LW, OUTLINE, 1); body.strokeEllipse(2, -33, 16, 18)
  body.fillStyle(hair, 1); body.fillTriangle(-6, -39, -1, -39, -5, -24)            // hair
  body.fillStyle(accent, 1); body.fillPoints([{ x: -3, y: -49 }, { x: -13, y: -47 }, { x: -18, y: -39 }, { x: -11, y: -40 }, { x: -6, y: -43 }], true)
  body.fillStyle(accentMid, 1); body.fillPoints([{ x: -4, y: -47 }, { x: -11, y: -45 }, { x: -14, y: -40 }, { x: -7, y: -42 }], true)
  body.fillStyle(helm, 1); body.fillEllipse(2, -42, 19, 13)
  body.lineStyle(LW, OUTLINE, 1); body.strokeEllipse(2, -42, 19, 13)
  frr(body, armorDk, -8, -40, 20, 4, 1.5)
  body.fillStyle(gold, 1); body.fillRect(-8, -40, 20, 1.4)
  body.fillStyle(accent, 1); body.fillPoints([{ x: 2, y: -43 }, { x: 4, y: -40 }, { x: 2, y: -37 }, { x: 0, y: -40 }], true)
  frr(body, helm, 8, -40, 4, 10, 2)
  // fierce eyes/brow
  body.fillStyle(black, 1); body.fillTriangle(3, -37, 11, -34, 3, -33)
  body.fillStyle(0xfff5e0, 1); body.fillEllipse(8, -33, 6, 3.6)
  body.fillStyle(black, 1); body.fillCircle(9, -33, 1.7)
  body.fillStyle(accent, 1); body.fillCircle(9.3, -33.4, 0.7)
  body.fillStyle(0xc89968, 1); body.fillTriangle(10, -31, 13, -28, 9, -27)         // nose
  if (o.beard) {                                                                    // veteran (老將) beard
    body.fillStyle(o.beard, 1)
    body.fillPoints([{ x: -3, y: -30 }, { x: 12, y: -30 }, { x: 11, y: -21 }, { x: 4, y: -15 }, { x: -3, y: -20 }], true)
    body.fillEllipse(6, -30, 12, 4)                                                 // moustache blends into beard
  } else {
    body.lineStyle(1.3, black, 1); body.beginPath(); body.moveTo(4, -29); body.lineTo(7, -29); body.strokePath()
    body.lineStyle(1.4, black, 1); body.beginPath(); body.moveTo(5, -25); body.lineTo(11, -25); body.strokePath()
  }

  const bowFront = scene.add.graphics()
  seg(bowFront, armor, 0, -18, 7, -15, 5)                                           // bow arm: upper
  seg(bowFront, armor, 7, -15, 14, -14, 4.5)                                        // bow arm: forearm (elbow bend)
  circle(bowFront, armorDk, 7, -15, 2.6)                                            // elbow
  bowFront.fillStyle(skin, 1); bowFront.fillCircle(14, -14, 2.8)                    // grip fist
  bowFront.lineStyle(3, wood, 1); bowFront.beginPath(); bowFront.arc(4, -14, 18, D(-63), D(63)); bowFront.strokePath()
  bowFront.fillStyle(0x4a3018, 1); bowFront.fillCircle(12, -30, 1.6); bowFront.fillCircle(12, 2, 1.6)

  const TT = { x: 12, y: -30 }, TB = { x: 12, y: 2 }, NY = -14
  const drawFx = scene.add.graphics()
  const renderDraw = (nx: number) => {
    drawFx.clear()
    if (nx < 9) {
      drawFx.fillStyle(wood, 1); drawFx.fillRect(nx, NY - 1, 24 - nx, 2)
      drawFx.fillStyle(0xd6dae2, 1); drawFx.fillTriangle(24, NY - 3, 24, NY + 3, 30, NY)
      drawFx.fillStyle(accent, 1); drawFx.fillTriangle(nx, NY, nx - 4, NY - 3, nx + 1, NY - 1); drawFx.fillTriangle(nx, NY, nx - 4, NY + 3, nx + 1, NY + 1)
    }
    drawFx.lineStyle(1.3, 0xe8e8f0, 0.95)
    drawFx.beginPath(); drawFx.moveTo(TT.x, TT.y); drawFx.lineTo(nx, NY); drawFx.lineTo(TB.x, TB.y); drawFx.strokePath()
    // bent draw arm: shoulder → elbow (out-back) → drawing hand at the nock
    seg(drawFx, armor, -9, -19, -5, -11, 5)
    seg(drawFx, armor, -5, -11, nx, NY, 4.5)
    circle(drawFx, armorDk, -5, -11, 2.4)
    drawFx.fillStyle(skin, 1); drawFx.fillCircle(nx, NY, 2.8)
  }
  renderDraw(TT.x)

  upper.add([quiver, body, bowFront, drawFx])
  upper.angle = 5; upper.x = 3
  root.add([shadow, cape, legBack, legFront, upper])

  const idle = scene.tweens.add({ targets: upper, y: -1, duration: 1200, yoyo: true, repeat: -1, ease: 'Sine.inOut' })

  let drawTw: Phaser.Tweens.Tween | undefined
  return {
    container: root,
    setFacing(dir) { root.scaleX = Math.abs(root.scaleX) * dir },
    attack() {
      drawTw?.stop()
      const s = { v: TT.x }
      drawTw = scene.tweens.add({
        targets: s, v: -4, duration: 110, ease: 'Quad.easeOut', onUpdate: () => renderDraw(s.v),
        onComplete: () => scene.tweens.add({ targets: s, v: TT.x, duration: 70, delay: 50, ease: 'Quad.easeIn', onUpdate: () => renderDraw(s.v) })
      })
    },
    ultimate() {
      if (o.ultUp) {
        // 萬箭齊發: rear back and aim to the SKY + a golden glow, held through the volley.
        const glow = scene.add.graphics(); glow.fillStyle(0xffd23a, 0.4); glow.fillEllipse(0, -16, 46, 60); glow.alpha = 0
        root.addAt(glow, 1)
        scene.tweens.add({ targets: glow, alpha: 1, duration: 160, yoyo: true, hold: 900, onComplete: () => glow.destroy() })
        scene.tweens.add({ targets: upper, angle: -18, duration: 160, yoyo: true, hold: 900, ease: 'Quad.easeOut' })
      } else {
        // 百步穿楊 recoil: whole body steps back a pace + slight upper back-lean.
        const dir = Math.sign(root.scaleX) || 1
        scene.tweens.add({ targets: root, x: -dir * 8, duration: 110, ease: 'Quad.easeOut', yoyo: true, hold: 520 })
        scene.tweens.add({ targets: upper, angle: -5, duration: 110, ease: 'Quad.easeOut', yoyo: true, hold: 520 })
        scene.tweens.add({ targets: legBack, angle: -30, duration: 110, ease: 'Quad.easeOut', yoyo: true, hold: 520 })
      }
    },
    destroy() { idle.stop(); drawTw?.stop(); root.destroy() }
  }
}

export function buildArcher(scene: Phaser.Scene, _trim = 0x6c5ce7): Rig {
  return buildArcherRig(scene, { skin: 0xe8c098, armor: 0x3a2a50, armorDk: 0x1c1430, helm: 0x4a3858, accent: 0xc8a8ff, accentMid: 0xb088e8, hair: 0x0a0502 })
}
export function buildHuangzhong(scene: Phaser.Scene, _trim = 0xd4a017): Rig {
  return buildArcherRig(scene, { skin: 0xe8c098, armor: 0x7a5a1e, armorDk: 0x3a2a0a, helm: 0x8b6322, accent: 0xffe066, accentMid: 0xd4a017, hair: 0x9a9088, beard: 0xdcd6c8, ultUp: true })
}
// 太史慈 — 篤烈之士：紅甲白飾的年輕神射手（主紅帶白），大招朝天齊射（同黃忠 ultUp）。
export function buildTaishici(scene: Phaser.Scene, _trim = 0xc0392b): Rig {
  return buildArcherRig(scene, { skin: 0xe8c098, armor: 0xc0392b, armorDk: 0x781810, helm: 0xb52a1c, accent: 0xf4f0e6, accentMid: 0xd8d2c4, hair: 0x1a1712, ultUp: true })
}

// ────────────────────────────────────────────────────────────────────────────
// Shared MAGE base (robe + trapezoid cap + straight arms). Both 諸葛亮 and 周瑜
// use it; only look (colours / beard / hand item) and ultimate differ.
//   hand='fan'  ult='levitate'  → 諸葛亮 (throw bolt; rise into an overhead V)
//   hand='sword' ult='command'  → 周瑜   (thrust fireball; point sword forward)
// Arms are drawn STRAIGHT (colinear segments) so the raised V reads cleanly.
// ────────────────────────────────────────────────────────────────────────────
interface MageOpts {
  robe: number; robeShade: number
  cap?: number; capDk?: number   // omit = bare-headed with flowing long hair (周瑜)
  hair: number
  longHair?: boolean             // 飄逸長髮, no cap (周瑜)
  hairBun?: boolean              // neat scholar top-knot + hairband, no cap (郭嘉)
  beard?: number                 // omit = clean-shaven (周瑜/郭嘉)
  hand: 'fan' | 'sword' | 'flag' | 'book'
  ult: 'levitate' | 'command' | 'stow'
  glow: number                   // ultimate aura tint
  lining?: number                // inner-lining colour shown at collar + hem (周瑜 = black)
  fanW?: number; fanG?: number; fanRib?: number
  flag?: number; flagDk?: number
}
function buildMageRig(scene: Phaser.Scene, o: MageOpts): Rig {
  const root = scene.add.container(0, 0)
  const skin = 0xecc9a2
  const { robe, robeShade, cap: capC, capDk, hair } = o
  const gold = 0xd4a017, black = 0x141414, steel = 0xe2e4f0
  const fanW = o.fanW ?? 0xfdfdff, fanG = o.fanG ?? 0xb6bcc6, fanRib = o.fanRib ?? 0x8d95a0
  const flagC = o.flag ?? 0xc0392b, flagDk = o.flagDk ?? 0x8a1c12

  const shadow = scene.add.graphics()
  shadow.fillStyle(0x000000, 0.28); shadow.fillEllipse(0, 27, 32, 9)

  // Everything that lifts during the ultimate lives in `figure` (shadow stays put).
  const figure = scene.add.container(0, 0)

  // ── Long robe skirt (covers the legs; feather hem) ─────────────────────────
  const skirt = scene.add.graphics()
  skirt.fillStyle(robe, 1)
  skirt.fillPoints([{ x: -9, y: -6 }, { x: 9, y: -6 }, { x: 15, y: 26 }, { x: -15, y: 26 }], true)
  skirt.lineStyle(LW, OUTLINE, 1); skirt.strokePoints([{ x: -9, y: -6 }, { x: 9, y: -6 }, { x: 15, y: 26 }, { x: -15, y: 26 }], true)
  skirt.lineStyle(0.8, robeShade, 1)
  for (let i = -1; i <= 1; i++) { skirt.beginPath(); skirt.moveTo(i * 6, -4); skirt.lineTo(i * 9, 24); skirt.strokePath() }
  skirt.fillStyle(robeShade, 1)
  for (let i = -2; i <= 2; i++) skirt.fillTriangle(i * 6 - 3, 25, i * 6 + 3, 25, i * 6, 29)   // hem scallops
  if (o.lining) {                                                                              // black inner lining at hem + front opening
    skirt.fillStyle(o.lining, 1); skirt.fillPoints([{ x: -14, y: 22 }, { x: 14, y: 22 }, { x: 15, y: 26 }, { x: -15, y: 26 }], true)
    skirt.lineStyle(2, o.lining, 1); skirt.beginPath(); skirt.moveTo(2, -6); skirt.lineTo(4, 22); skirt.strokePath()
  }
  skirt.fillStyle(black, 1); skirt.fillEllipse(-5, 26, 7, 4); skirt.fillEllipse(6, 26, 7, 4)  // feet

  const upper = scene.add.container(0, 0)

  // ── Back arm (STRAIGHT; near chest at idle, raises for the ult) ────────────
  const armBack = limb(scene, g => {
    seg(g, robe, 0, 0, 1, 8, 6)                  // sleeve
    seg(g, robe, 1, 8, 2, 15, 5)                 // forearm (colinear → straight arm)
    circle(g, skin, 2, 15, 3)                    // hand
  })
  armBack.setPosition(-4, -19); armBack.angle = 14

  // ── Body + head + hair + trapezoid cap ─────────────────────────────────────
  const body = scene.add.graphics()
  frr(body, robe, -10, -22, 20, 24, 7)
  if (o.lining) { body.fillStyle(o.lining, 1); body.fillTriangle(-3, -21, 4, -21, 0.5, -11) }  // black inner-collar V (under-layer)
  body.lineStyle(1.6, o.lining ?? robeShade, 1); body.beginPath(); body.moveTo(-6, -22); body.lineTo(2, -12); body.lineTo(8, -20); body.strokePath() // 交領
  body.fillStyle(gold, 1); body.fillCircle(2, -11, 1.6)                         // jade toggle
  body.lineStyle(0.7, robeShade, 1)
  for (const p of [[-6, -16], [-2, -8], [4, -14], [6, -6]]) { body.beginPath(); body.arc(p[0], p[1], 2.2, Phaser.Math.DegToRad(200), Phaser.Math.DegToRad(340)); body.strokePath() }
  frr(body, skin, -0.5, -26, 6, 5, 2)                                           // short centred neck
  body.fillStyle(hair, 1); body.fillEllipse(0, -37, 16.5, 17.5)                 // hair behind head
  body.fillStyle(skin, 1); body.fillEllipse(2.5, -34.5, 14, 16)                 // face
  body.lineStyle(LW, OUTLINE, 1); body.strokeEllipse(2.5, -34.5, 14, 16)
  body.fillStyle(hair, 1); body.fillTriangle(-5, -43, -1, -41, -4, -27)         // back sideburn
  body.lineStyle(1.4, black, 1); body.beginPath(); body.moveTo(4, -39); body.lineTo(10, -38); body.strokePath() // brow
  body.fillStyle(0xfff8ec, 1); body.fillEllipse(8, -35, 5, 3.2)                 // eye
  body.fillStyle(black, 1); body.fillCircle(9, -35, 1.6)
  body.fillStyle(0xc89968, 1); body.fillTriangle(10, -33, 13, -30, 9, -29)      // nose
  if (o.beard) {                                                                // short sparse beard (諸葛), skip for 周瑜
    body.fillStyle(o.beard, 1); body.fillEllipse(7, -30, 6.5, 1.6)              // thin moustache
    body.fillPoints([{ x: 3.5, y: -28 }, { x: 9, y: -28 }, { x: 6.5, y: -20 }, { x: 4, y: -22 }], true) // goatee
  }
  if (o.longHair) {
    // 美周郎: bare-headed, FLOWING wind-blown long hair (no band)
    body.fillStyle(hair, 1)
    body.fillEllipse(2, -45, 15, 9)                                             // hair crown
    body.fillPoints([{ x: -5, y: -49 }, { x: -16, y: -52 }, { x: -24, y: -45 }, { x: -14, y: -46 }, { x: -5, y: -44 }], true) // top sweep-back lock (windblown)
    body.fillPoints([{ x: -6, y: -43 }, { x: -14, y: -30 }, { x: -11, y: -16 }, { x: -14, y: -4 }, { x: -6, y: -13 }, { x: -3, y: -28 }, { x: -2, y: -41 }], true) // long wavy back lock
    body.fillPoints([{ x: 10, y: -44 }, { x: 15, y: -30 }, { x: 11, y: -18 }, { x: 8, y: -30 }, { x: 8, y: -40 }], true)     // front side lock
  }
  if (o.hairBun) {
    // 郭嘉 (書生): tidy black hair + a small top-knot bun and a white hairband, no cap
    body.fillStyle(hair, 1)
    body.fillEllipse(2, -44, 15, 9)                                             // hair crown
    body.fillCircle(2, -53, 4.4)                                               // top-knot bun (髮包)
    body.lineStyle(LW, OUTLINE, 1); body.strokeCircle(2, -53, 4.4)
    body.fillStyle(hair, 1); body.fillTriangle(-5, -44, -8, -30, -3, -36); body.fillTriangle(10, -44, 13, -30, 8, -36) // neat side locks
    body.fillStyle(0x2f6fb0, 1); body.fillRect(-7, -45, 17, 2.4)                // blue hairband
  }
  if (capC !== undefined) {
    // trapezoid scholar-cap (進賢冠) — leans back; sides & inner ridges slant "\"
    const capPts = [{ x: 10, y: -44 }, { x: -6, y: -44 }, { x: -9, y: -59 }, { x: 5, y: -56 }]
    body.fillStyle(capC, 1); body.fillPoints(capPts, true)
    body.lineStyle(LW, OUTLINE, 1); body.strokePoints(capPts, true)
    body.lineStyle(1.1, capDk!, 1)
    body.beginPath(); body.moveTo(1, -45); body.lineTo(-2, -57); body.strokePath()
    body.beginPath(); body.moveTo(6, -45); body.lineTo(3, -55); body.strokePath()
    frr(body, capC, -8, -46, 20, 4, 1.5)                                        // brim band
    body.lineStyle(1, OUTLINE, 1); body.strokeRoundedRect(-8, -46, 20, 4, 1.5)
    body.fillStyle(capDk!, 1); body.fillRect(-8, -43, 20, 1.4)                  // brim shadow
  }

  // ── Front arm (STRAIGHT) holding the fan OR the sword ──────────────────────
  const drawFan = (g: Phaser.GameObjects.Graphics) => {
    g.fillStyle(0x6a4a2a, 1); g.fillRect(7, 9, 2, 7)                            // handle
    const outer = [{ x: 8, y: 9 }, { x: 1, y: 4 }, { x: 2, y: -3 }, { x: 8, y: -6 }, { x: 14, y: -3 }, { x: 16, y: 4 }]
    g.fillStyle(fanG, 1); g.fillPoints(outer, true); g.lineStyle(1, OUTLINE, 1); g.strokePoints(outer, true)
    const inner = [{ x: 8, y: 8 }, { x: 3, y: 4 }, { x: 4, y: -1 }, { x: 8, y: -3 }, { x: 12, y: -1 }, { x: 13, y: 4 }]
    g.fillStyle(fanW, 1); g.fillPoints(inner, true)
    g.lineStyle(0.8, fanRib, 1)
    for (const p of [{ x: 1, y: 4 }, { x: 3, y: -2 }, { x: 8, y: -4 }, { x: 13, y: -2 }, { x: 15, y: 4 }]) { g.beginPath(); g.moveTo(8, 8); g.lineTo(p.x, p.y); g.strokePath() }
  }
  const drawSword = (g: Phaser.GameObjects.Graphics) => {
    // jian: blade extends along the arm (+y beyond the hand) → points forward when the arm is levelled
    g.fillStyle(0xc83020, 1); g.fillCircle(8, 5.5, 1.6)                         // pommel tassel
    g.fillStyle(0x6a4a2a, 1); g.fillRect(6.7, 6, 2.6, 7)                        // grip
    g.fillStyle(gold, 1); g.fillRect(4.5, 12, 7, 2)                            // crossguard
    const bl = [{ x: 6.6, y: 14 }, { x: 9.4, y: 14 }, { x: 8.8, y: 30 }, { x: 8, y: 34 }, { x: 7.2, y: 30 }]
    g.fillStyle(steel, 1); g.fillPoints(bl, true); g.lineStyle(1, OUTLINE, 1); g.strokePoints(bl, true)
    g.lineStyle(0.8, 0x9aa0ad, 1); g.beginPath(); g.moveTo(8, 15); g.lineTo(8, 30); g.strokePath()
  }
  const drawFlag = (g: Phaser.GameObjects.Graphics) => {
    // 三角令旗: the POLE runs COLLINEAR with the forearm (the hand grips it in line
    // with the arm), and the triangular banner flies off one side of the pole.
    // Pole lies along the arm's local line y = 1.25x (through the hand at (8,10)).
    const pole = [{ x: 2.94, y: 1.75 }, { x: 23.94, y: 28.0 }, { x: 22.06, y: 29.5 }, { x: 1.06, y: 3.25 }]
    g.fillStyle(0x6a4a2a, 1); g.fillPoints(pole, true); g.lineStyle(1, OUTLINE, 1); g.strokePoints(pole, true)
    g.fillStyle(flagDk, 1); g.fillCircle(23, 28.75, 2)                          // finial at the far end
    // banner attached along the pole, flying off the OTHER side (apex toward -n = down-left)
    const flag = [{ x: 12, y: 15 }, { x: 21, y: 26.25 }, { x: 4.8, y: 30 }]
    g.fillStyle(flagC, 1); g.fillPoints(flag, true); g.lineStyle(1, OUTLINE, 1); g.strokePoints(flag, true)
    g.fillStyle(flagDk, 1); g.fillTriangle(12, 15, 16.5, 20.6, 8.5, 23.5)       // inner shade
    g.fillStyle(0xffe6b0, 1); g.fillCircle(11.5, 21, 1.4)                       // emblem
  }
  const drawBook = (g: Phaser.GameObjects.Graphics) => {
    // OPEN book held at a ~45° reading angle (long axis up-forward), kept below the face — 兵書
    const cover = [{ x: 0, y: 11 }, { x: 12, y: -1 }, { x: 17, y: 3 }, { x: 5, y: 15 }]   // blue back cover, tilted 45°
    g.fillStyle(0x2f6fb0, 1); g.fillPoints(cover, true); g.lineStyle(1, OUTLINE, 1); g.strokePoints(cover, true)
    g.fillStyle(0xf4f7fb, 1)                                                    // two open white page panels
    g.fillPoints([{ x: 3, y: 11 }, { x: 9, y: 5 }, { x: 12, y: 7.5 }, { x: 6, y: 13.5 }], true)
    g.fillPoints([{ x: 9, y: 5 }, { x: 14, y: 0.5 }, { x: 16.5, y: 3 }, { x: 11.5, y: 7.5 }], true)
    g.lineStyle(0.7, 0xbcd0e6, 1); g.beginPath(); g.moveTo(9, 5); g.lineTo(11.5, 7.5); g.strokePath()   // spine
    g.lineStyle(0.5, 0xbcd0e6, 0.8)                                             // page text lines
    g.beginPath(); g.moveTo(5, 10.5); g.lineTo(9, 6); g.strokePath()
    g.beginPath(); g.moveTo(11, 6.6); g.lineTo(14.5, 3.2); g.strokePath()
  }
  const armMain = limb(scene, g => {
    seg(g, robe, 0, 0, 4, 5, 6)                  // sleeve
    seg(g, robe, 4, 5, 8, 10, 5)                 // forearm (colinear → straight arm)
    circle(g, skin, 8, 10, 3)                    // hand
    if (o.hand === 'fan') drawFan(g); else if (o.hand === 'sword') drawSword(g)
    else if (o.hand === 'flag') drawFlag(g); else drawBook(g)
  })
  const MAIN_REST = o.hand === 'sword' ? -32 : o.hand === 'flag' ? -14 : -4
  armMain.setPosition(6, -16); armMain.angle = MAIN_REST

  upper.add([armBack, body, armMain])

  // Ultimate aura (behind the body; shown only during the ult)
  const glow = scene.add.graphics()
  glow.fillStyle(o.glow, 0.5); glow.fillEllipse(0, -18, 42, 56)
  glow.setVisible(false)

  // Yellow "!" that pops above the head (used by the 'stow' ultimate — 郭嘉's 靈光)
  const exclaim = scene.add.graphics()
  exclaim.fillStyle(0xffd21a, 1); exclaim.lineStyle(1.5, 0x7a5600, 1)
  exclaim.fillRoundedRect(-1.8, -8, 3.6, 9, 1.4); exclaim.strokeRoundedRect(-1.8, -8, 3.6, 9, 1.4)
  exclaim.fillCircle(0, 4, 2.2); exclaim.lineStyle(1.5, 0x7a5600, 1); exclaim.strokeCircle(0, 4, 2.2)
  exclaim.setPosition(14, -42); exclaim.setVisible(false)   // beside the head (clear of the centred ult-name text)

  figure.add([glow, skirt, upper, exclaim])
  root.add([shadow, figure])

  const idle = scene.tweens.add({ targets: upper, y: -1.2, duration: 1300, yoyo: true, repeat: -1, ease: 'Sine.inOut' })

  let castTw: Phaser.Tweens.Tween | undefined
  let ultTw: Phaser.Tweens.Tween | undefined

  return {
    container: root,
    setFacing(dir) { root.scaleX = Math.abs(root.scaleX) * dir },
    attack() {
      castTw?.stop()
      if (o.hand === 'fan') {
        // big throwing swing — the flying bolt IS the effect (no hand swoosh)
        armMain.angle = 46
        castTw = scene.tweens.add({ targets: armMain, angle: -78, duration: 150, ease: 'Quad.easeIn',
          onComplete: () => scene.tweens.add({ targets: armMain, angle: MAIN_REST, duration: 280, ease: 'Back.easeOut' }) })
      } else {
        // sword: a quick forward thrust to hurl the fireball
        castTw = scene.tweens.add({ targets: armMain, angle: -82, duration: 130, ease: 'Quad.easeOut',
          onComplete: () => scene.tweens.add({ targets: armMain, angle: MAIN_REST, duration: 240, ease: 'Back.easeOut' }) })
      }
    },
    ultimate() {
      ultTw?.stop()
      glow.setVisible(true); glow.alpha = 0
      if (o.ult === 'levitate') {
        // 五雷轟頂: both STRAIGHT arms into an overhead V + smooth 800ms float (shadow stays)
        scene.tweens.add({ targets: glow, alpha: 0.85, duration: 320, hold: 160, yoyo: true, ease: 'Sine.inOut', onComplete: () => glow.setVisible(false) })
        ultTw = scene.tweens.add({ targets: figure, y: -22, duration: 320, hold: 160, yoyo: true, ease: 'Sine.inOut' })
        scene.tweens.add({ targets: shadow, alpha: 0.12, duration: 320, hold: 160, yoyo: true, ease: 'Sine.inOut' })
        scene.tweens.add({ targets: armMain, angle: -135, duration: 320, hold: 160, yoyo: true, ease: 'Sine.inOut', onComplete: () => { armMain.angle = MAIN_REST } }) // up-right "/"
        scene.tweens.add({ targets: armBack, angle: 135, duration: 320, hold: 160, yoyo: true, ease: 'Sine.inOut', onComplete: () => { armBack.angle = 14 } })         // up-left "\"
      } else if (o.ult === 'command') {
        // 號令進攻 (command): SMOOTHLY raise the banner forward (parallel to ground),
        // hold the point for ~500ms, then ease back — same gentle feel as 諸葛.
        scene.tweens.add({ targets: glow, alpha: 0.7, duration: 300, hold: 500, yoyo: true, ease: 'Sine.inOut', onComplete: () => glow.setVisible(false) })
        ultTw = scene.tweens.add({ targets: upper, x: 4, duration: 300, hold: 500, yoyo: true, ease: 'Sine.inOut' })
        scene.tweens.add({ targets: armMain, angle: -95, duration: 300, hold: 500, yoyo: true, ease: 'Sine.inOut', onComplete: () => { armMain.angle = MAIN_REST } })  // pole ~horizontal (tip up ~5°), banner hangs down
        scene.tweens.add({ targets: armBack, angle: -22, duration: 300, hold: 500, yoyo: true, ease: 'Sine.inOut', onComplete: () => { armBack.angle = 14 } })
      } else {
        // 算無遺策 (stow): a yellow "!" of insight pops beside the head, then he calmly
        // brings the book in, closes it, and stows it to the side — one smooth arc, no jitter.
        exclaim.setVisible(true); exclaim.alpha = 0; exclaim.y = -38; exclaim.scaleX = 0.4; exclaim.scaleY = 0.4
        scene.tweens.add({ targets: exclaim, alpha: 1, y: -46, scaleX: 1, scaleY: 1, duration: 240, ease: 'Back.easeOut',
          onComplete: () => scene.tweens.add({ targets: exclaim, alpha: 0, duration: 300, delay: 700, onComplete: () => exclaim.setVisible(false) }) })
        glow.setVisible(true); glow.alpha = 0
        scene.tweens.add({ targets: glow, alpha: 0.55, duration: 420, hold: 720, yoyo: true, ease: 'Sine.inOut', onComplete: () => glow.setVisible(false) })
        // bring the book in (close) → stow down to the side → settle — all Sine.inOut, chained
        ultTw = scene.tweens.add({ targets: armMain, angle: 18, duration: 380, ease: 'Sine.inOut',
          onComplete: () => scene.tweens.add({ targets: armMain, angle: 52, duration: 360, ease: 'Sine.inOut',
            onComplete: () => scene.tweens.add({ targets: armMain, angle: MAIN_REST, duration: 420, delay: 260, ease: 'Sine.inOut' }) }) })
      }
    },
    destroy() { idle.stop(); castTw?.stop(); ultTw?.stop(); root.destroy() }
  }
}

// 諸葛亮 — white robe, green cap, black hair + short black beard, feather fan, levitate ult.
export function buildZhugeliang(scene: Phaser.Scene, _trim = 0x55aaff): Rig {
  return buildMageRig(scene, {
    robe: 0xf6f3ea, robeShade: 0xd6d0c0, cap: 0x2f8f4f, capDk: 0x1c6636,
    hair: 0x141414, beard: 0x141414, hand: 'fan', ult: 'levitate', glow: 0xdff0ff
  })
}

// 周瑜 — 美周郎: young, clean-shaven, LIGHT (no helmet), flowing long hair + red
// head-ribbon, cream robe, holds a red triangular COMMAND FLAG (都督 號令).
// Basic attack hurls a small fireball; ultimate raises the banner forward.
export function buildZhouyu(scene: Phaser.Scene, _trim = 0xff8833): Rig {
  return buildMageRig(scene, {
    robe: 0xc0392b, robeShade: 0x8a1c12, lining: 0x141414,
    hair: 0x141414, longHair: true, hand: 'flag', ult: 'command', glow: 0xffcaa0,
    flag: 0xe0483a, flagDk: 0x8a1c12
  })
}

// 郭嘉 — 鬼才謀士: young scholar (書生), blue robe + white trim, black hair with a
// neat top-knot + white hairband (no helmet), holds a book. Basic attack throws
// ice; ultimate (算無遺策) pops a yellow "!" then snaps the book shut & stows it.
export function buildGuojia(scene: Phaser.Scene, _trim = 0x5ad0e0): Rig {
  return buildMageRig(scene, {
    robe: 0x3a6fb0, robeShade: 0x2a5488, lining: 0xeef2f6,
    hair: 0x141414, hairBun: true, hand: 'book', ult: 'stow', glow: 0xcfe8ff
  })
}

// 劉曄 / 龐統 — 拋投(siege)類共用底座: not a (fully) humanoid rig — a small wooden
// CATAPULT (two spoked wheels + an A-frame + a throwing arm with a counterweight
// box and a sling-held stone) with a small OPERATOR figure standing to one side
// (opposite the arm's loaded stone) so the hero still reads as a person, just
// smaller than the machine. attack() whips the long arm up-and-over (release)
// then winches back to loaded; ultimate() cranks it back further and holds.
interface SiegeFigureOpts {
  skin: number; robe: number; robeDk: number; hair: number
  pose?: 'formal' | 'point'
  /** Colour of a proper 軍師帽 (trapezoid cap + brim); omitted = bare/messy hair, no hat. */
  cap?: number
  /** 軍師 wear a full-length robe to the ground — no separate trouser legs showing. */
  longRobe?: boolean
}

/** A standing figure — decorative only, no combat animation of its own, but drawn
 *  BIGGER than the machine (scaled up by the caller) so the hero still reads as a
 *  person first. `pose` differentiates silhouettes between siege heroes:
 *  'formal' = both arms down, hands clasped; 'point' = one arm raised/pointing. */
function buildSiegeOperator(scene: Phaser.Scene, o: SiegeFigureOpts): Phaser.GameObjects.Container {
  const c = scene.add.container(0, 0)
  const g = scene.add.graphics()
  const hem = o.longRobe ? 17 : 8   // long robe reaches the ground; casual attire stops at the hip
  if (!o.longRobe) {
    frr(g, o.robeDk, -5, 8, 4, 9, 1.5)
    frr(g, o.robeDk, 1, 8, 4, 9, 1.5)
  }
  const robePts = [{ x: -7, y: hem }, { x: 7, y: hem }, { x: 9, y: -8 }, { x: -9, y: -8 }]
  g.fillStyle(o.robe, 1); g.fillPoints(robePts, true)
  g.lineStyle(LW, OUTLINE, 1); g.strokePoints(robePts, true)
  if (o.longRobe) { g.fillStyle(o.robeDk, 1); g.fillRect(-7, hem - 4, 14, 4) }   // dark hem band
  if (o.pose === 'point') {
    // one arm raised/pointing forward-up (directing the strike), other hangs at rest
    seg(g, o.robe, -8, -6, -10, 4, 4)
    seg(g, o.robe, 8, -6, 16, -15, 4.4)
    circle(g, o.skin, 17, -17, 2.8)
  } else {
    // formal: both arms hang, hands clasped low in front
    seg(g, o.robe, -8, -6, -5, 6, 4)
    seg(g, o.robe, 8, -6, 5, 6, 4)
    circle(g, o.skin, 0, 7, 3)
  }
  frr(g, o.skin, -2, -12, 4, 4, 1)
  circle(g, o.skin, 0, -17, 6.2)
  // Eyes — small dark pupils + a tiny highlight so the face isn't a blank circle.
  g.fillStyle(0x1c1408, 1); g.fillCircle(-2.3, -17.6, 1.1); g.fillCircle(2.3, -17.6, 1.1)
  g.fillStyle(0xffffff, 0.85); g.fillCircle(-2.0, -18.0, 0.4); g.fillCircle(2.6, -18.0, 0.4)
  g.fillStyle(o.hair, 1)
  if (o.cap) {
    g.fillEllipse(0, -21, 11.5, 6)                          // hair peeking out under the cap
    // 軍師帽: trapezoid crown + a brim band across the forehead
    g.fillStyle(o.cap, 1)
    const capPts = [{ x: -6, y: -21 }, { x: 6, y: -21 }, { x: 4.5, y: -30 }, { x: -4.5, y: -30 }]
    g.fillPoints(capPts, true)
    g.lineStyle(LW, OUTLINE, 1); g.strokePoints(capPts, true)
    g.fillRect(-7.5, -22.5, 15, 3); g.lineStyle(LW, OUTLINE, 1); g.strokeRect(-7.5, -22.5, 15, 3)
  } else {
    // no cap = looser, slightly unkempt hair (a stray tuft sticking out)
    g.fillEllipse(0, -21, 12.5, 6.6)
    g.fillTriangle(-9, -20, -12.5, -11, -5.5, -18)
    g.fillTriangle(7.5, -21.5, 10, -13, 4, -19.5)
  }
  c.add(g)
  return c
}

interface CatapultOpts { trim: number; figure: SiegeFigureOpts; armLen?: number }

function buildCatapultRig(scene: Phaser.Scene, o: CatapultOpts): Rig {
  const trim = o.trim
  const armLen = o.armLen ?? 58
  const wood = 0x6b4a2f, woodDk = 0x46301e, armWood = 0x9c7a48, iron = 0x5a5048, ironDk = 0x322c26, rope = 0xc9a86a
  // Arm is drawn in its own local frame with the LONG throwing end pointing straight
  // UP (0,-58) when angle=0. REST (loaded/cocked) rotates that end down-and-forward,
  // clear of the wheels and the static frame; the release swing (attack peak) brings
  // it back up past vertical — a clean low→high whip that reads as "flings the stone up".
  const REST_ANGLE = 120
  const PEAK_ANGLE = -10
  const root = scene.add.container(0, 0)

  const shadow = scene.add.graphics(); shadow.fillStyle(0x000000, 0.3); shadow.fillEllipse(0, 24, 46, 10)

  const wheel = (wx: number) => {
    const g = scene.add.graphics()
    circle(g, ironDk, wx, 16, 11)
    circle(g, iron, wx, 16, 4)
    g.lineStyle(1.2, 0x1a1610, 1)
    for (let k = 0; k < 6; k++) {
      const a = (Math.PI * 2 * k) / 6
      g.beginPath(); g.moveTo(wx, 16); g.lineTo(wx + Math.cos(a) * 11, 16 + Math.sin(a) * 11); g.strokePath()
    }
    return g
  }
  const wheelBack = wheel(-13), wheelFront = wheel(11)

  const chassis = scene.add.graphics()
  frr(chassis, wood, -22, 6, 44, 10, 3)
  chassis.fillStyle(woodDk, 1); chassis.fillRect(-22, 14, 44, 3)

  // Static A-frame: darker + thinner than the arm so the (lighter, thicker) rotating
  // arm always reads as the distinct moving part, not a third indistinguishable beam.
  // The frame stops short of the pivot; a small iron post + bolt carries the arm above it.
  const frame = scene.add.graphics()
  seg(frame, woodDk, -16, 6, -3, -14, 5)
  seg(frame, woodDk, 16, 6, 3, -14, 5)
  seg(frame, woodDk, -14, 3, 14, 3, 4)   // cross brace
  seg(frame, ironDk, 0, -14, 0, -20, 4)  // pivot post
  circle(frame, ironDk, 0, -20, 4)        // pivot bolt

  // Throwing arm: pivots at (0,-20) in root space; drawn in its own local frame
  // with the long end pointing up (-y) and the counterweight end pointing down (+y).
  // Lighter wood + a thin pale centre-line make it pop against the darker frame.
  const arm = scene.add.container(0, -20)
  const armG = scene.add.graphics()
  const slingTip = armLen + 12
  seg(armG, armWood, 0, 0, 0, -armLen, 7)        // long throwing end
  armG.lineStyle(1, 0xd8bc86, 0.8); armG.beginPath(); armG.moveTo(0, -4); armG.lineTo(0, -(armLen - 4)); armG.strokePath()
  seg(armG, armWood, 0, 0, 0, 20, 7.5)           // short counterweight end
  frr(armG, ironDk, -7, 13, 14, 11, 2)           // counterweight box
  armG.lineStyle(1.8, rope, 1)
  armG.beginPath(); armG.moveTo(-6, -armLen); armG.lineTo(0, -slingTip); armG.lineTo(6, -armLen); armG.strokePath()   // sling
  circle(armG, trim, 0, -slingTip, 6.5)           // loaded stone, tinted with hero colour
  arm.add(armG)
  arm.angle = REST_ANGLE

  // Operator is drawn BIGGER than the machine (scale 1.65, well over half its
  // visual footprint) and stands overlapping the frame/wheels so the hero reads
  // as a person first, catapult second. Positioned left-of-centre, clear of the
  // arm's resting stone (which sits to the right).
  const operator = buildSiegeOperator(scene, o.figure)
  operator.setPosition(-10, -6)
  operator.setScale(1.65)

  // Draw order: operator goes LAST (frontmost) so the arm never swings in front
  // of / cuts through him — the person should always read as fully on top of the
  // machine, not sandwiched between the frame and the arm.
  root.add([shadow, wheelBack, chassis, frame, wheelFront, arm, operator])

  // Idle "creak": a tiny independent bob on a DIFFERENT property (arm.y) than the
  // one used by attack/ultimate (arm.angle) — keeps them from fighting each other.
  const idle = scene.tweens.add({ targets: arm, y: -21.3, duration: 1300, yoyo: true, repeat: -1, ease: 'Sine.inOut' })
  // Operator breathing: the human figure lacked any idle motion (unlike the other
  // heroes) — give it a gentle vertical bob so 劉曄/龐統 feel alive, not frozen.
  const opIdle = scene.tweens.add({ targets: operator, y: -7.4, duration: 1250, yoyo: true, repeat: -1, ease: 'Sine.inOut', delay: 300 })

  let armTw: Phaser.Tweens.Tween | undefined
  const swingArm = (peak: number, upDur: number, downDur: number, downDelay: number, ease: string) => {
    armTw?.stop()
    arm.angle = REST_ANGLE
    armTw = scene.tweens.add({
      targets: arm, angle: peak, duration: upDur, ease,
      onComplete: () => { armTw = scene.tweens.add({ targets: arm, angle: REST_ANGLE, duration: downDur, delay: downDelay, ease: 'Sine.easeInOut' }) }
    })
  }

  return {
    container: root,
    setFacing(dir) { root.scaleX = Math.abs(root.scaleX) * dir },
    attack() { swingArm(PEAK_ANGLE, 130, 380, 90, 'Back.easeIn') },
    ultimate() {
      // crank the arm back even further than a normal shot and hold the
      // tension for a beat before the barrage starts (called once at cast time).
      swingArm(REST_ANGLE + 26, 220, 460, 140, 'Quad.easeOut')
      const flash = scene.add.circle(0, -20, 10, 0xffcf6a, 0.85).setDepth(5)
      root.add(flash)
      scene.tweens.add({ targets: flash, alpha: 0, scale: 2.2, duration: 420, onComplete: () => flash.destroy() })
    },
    destroy() { idle.stop(); opIdle.stop(); armTw?.stop(); root.destroy() }
  }
}

// 劉曄 — 計破土山: campaign headwrap + bronze/brown robes, calm formal stance
// (hands clasped) — long sling arm (full-power siege throw, extreme range).
export function buildLiuYe(scene: Phaser.Scene, trim = 0xd9962e): Rig {
  return buildCatapultRig(scene, {
    trim,
    armLen: 58,
    figure: { skin: 0xe3b98e, robe: 0x7a5a34, robeDk: 0x46301e, hair: 0x22201c, cap: 0x241a0e, longRobe: true, pose: 'formal' }
  })
}
// 龐統 — 鳳雛軍師: no hat, casual khaki-green clothing, one arm raised directing
// the strike — short lever arm (rolled from a hilltop, not a full sling throw).
export function buildPangTong(scene: Phaser.Scene, trim = 0x8f9b46): Rig {
  return buildCatapultRig(scene, {
    trim,
    armLen: 29,
    figure: { skin: 0xe0b088, robe: 0x5a7a3a, robeDk: 0x3a5024, hair: 0x1a1a14, pose: 'point' }
  })
}

// ────────────────────────────────────────────────────────────────────────────
// 重裝兵 — heavy plate knight with a tower shield. Slow heavy walk. 3 views.
// ────────────────────────────────────────────────────────────────────────────
export function buildHeavy(scene: Phaser.Scene, _trim = 0x2c3e50): Rig {
  const id = 'hv'
  if (!_baked.has(`rig_${id}_side_0`)) {
    const steel = 0xc2cad8, steelLite = 0xeef2f8, steelDark = 0x7a8498, gold = 0xffcc44
    const boot = 0x3a4458, skinC = 0xd8b88a
    const shadow = (c: Phaser.GameObjects.Container) => { const s = scene.add.graphics(); s.fillStyle(0x000000, 0.32); s.fillEllipse(0, 24, 40, 10); c.add(s) }
    // Open-face iron helmet: a human soldier — skin face + eyes, not a robot.
    const drawHelm = (g: Phaser.GameObjects.Graphics, front: boolean) => {
      frr(g, skinC, -8, -34, 16, 14, 5)                                      // skin face (open visor)
      if (front) {
        g.fillStyle(OUTLINE, 1); g.fillCircle(-3.6, -28, 1.7); g.fillCircle(3.6, -28, 1.7)  // eyes
        g.fillStyle(0xb08868, 1); g.fillTriangle(-1.4, -26, 1.4, -26, 0, -23)               // nose
        g.lineStyle(1.3, 0x6b4a2f, 1); g.beginPath(); g.moveTo(-3, -23); g.lineTo(3, -23); g.strokePath() // mouth
      } else {
        g.fillStyle(OUTLINE, 1); g.fillCircle(3.6, -28, 1.7)                 // one eye (profile)
      }
      // iron helmet shell over the crown + cheek guards
      g.fillStyle(steel, 1); g.fillRoundedRect(-10, -46, 20, 16, 6)          // dome covering forehead
      g.lineStyle(LW, OUTLINE, 1); g.strokeRoundedRect(-10, -46, 20, 16, 6)
      g.fillStyle(steelLite, 1); g.fillRoundedRect(-7, -45, 14, 2.5, 1)      // highlight
      g.fillStyle(steel, 1); frr(g, steel, -10, -33, 3.5, 11, 2); frr(g, steel, 6.5, -33, 3.5, 11, 2) // cheek guards
      g.fillStyle(steelDark, 1); g.fillRect(-1.4, -50, 2.8, 5)               // small crest stub
    }
    // Plain iron shield (torso-height, so the face stays visible above it):
    // steel boss + engraved cross-ridges + steel rivets, no gold.
    const shield = (g: Phaser.GameObjects.Graphics) => {
      g.fillStyle(steelDark, 1); g.fillRoundedRect(-10, -18, 20, 34, 5)            // rim
      g.lineStyle(LW, OUTLINE, 1); g.strokeRoundedRect(-10, -18, 20, 34, 5)
      g.fillStyle(steel, 1); g.fillRoundedRect(-7.5, -15, 15, 28, 4)               // face
      g.lineStyle(LW, OUTLINE, 1); g.strokeRoundedRect(-7.5, -15, 15, 28, 4)
      g.lineStyle(1.3, steelDark, 1)                                               // engraved ridges
      g.beginPath(); g.moveTo(0, -15); g.lineTo(0, 13); g.moveTo(-7.5, -1); g.lineTo(7.5, -1); g.strokePath()
      g.fillStyle(steelLite, 1); g.fillCircle(0, -1, 3.5); g.lineStyle(1, OUTLINE, 1); g.strokeCircle(0, -1, 3.5) // steel boss
      g.fillStyle(steelDark, 1); g.fillCircle(0, -1, 1.4)
      g.fillStyle(steelLite, 1);[[-5, -11], [5, -11], [-5, 8], [5, 8]].forEach(p => g.fillCircle(p[0], p[1], 1.1)) // rivets
    }

    // SIDE
    {
      const c = scene.add.container(0, 0); shadow(c)
      const legBack = limb(scene, g => { frr(g, steelDark, -4, 0, 8, 18, 3); frr(g, boot, -4.5, 16, 12, 5, 2) }); legBack.setPosition(-5, 6)
      const legFront = limb(scene, g => { frr(g, steel, -4, 0, 8, 18, 3); frr(g, boot, -4.5, 16, 12, 5, 2) }); legFront.setPosition(6, 6)
      const upper = scene.add.container(0, 0)
      const body = scene.add.graphics()
      frr(body, steel, -11, -24, 22, 30, 6)
      body.lineStyle(1, OUTLINE, 1); body.beginPath(); body.moveTo(-11, -10); body.lineTo(11, -10); body.strokePath()
      body.fillStyle(gold, 1); body.fillPoints([{ x: 0, y: -18 }, { x: 5, y: -11 }, { x: 0, y: -4 }, { x: -5, y: -11 }], true)
      circle(body, steelLite, -10, -20, 5); circle(body, steelLite, 10, -20, 5)
      const headG = scene.add.graphics(); drawHelm(headG, true)
      // gripping forearm + shield held OUT FRONT at torso height (face stays clear)
      const armShield = scene.add.graphics()
      seg(armShield, steel, -2, -12, 11, -2, 5)                  // forearm reaching forward
      circle(armShield, steel, 11, -2, 3)                        // fist/grip
      const sh = scene.add.graphics(); shield(sh); sh.setPosition(15, -1)
      upper.add([body, headG, armShield, sh]); c.add([legBack, legFront, upper])
      const pose = (f: number) => { const s = f ? -1 : 1; legBack.angle = -10 * s; legFront.angle = 9 * s; upper.y = f ? -1.6 : 0 }
      pose(0); snapshotTo(scene, `rig_${id}_side_0`, c)
      pose(1); snapshotTo(scene, `rig_${id}_side_1`, c)
      c.destroy()
    }

    // FRONT / BACK
    const buildFacing = (faceUp: boolean) => {
      const c = scene.add.container(0, 0); shadow(c)
      const legL = limb(scene, g => { frr(g, steelDark, -3, 0, 6, 17, 2.5); frr(g, boot, -3.5, 15, 9, 5, 2) }); legL.setPosition(-5, 6)
      const legR = limb(scene, g => { frr(g, steelDark, -3, 0, 6, 17, 2.5); frr(g, boot, -3.5, 15, 9, 5, 2) }); legR.setPosition(5, 6)
      const body = scene.add.graphics()
      frr(body, steel, -11, -24, 22, 30, 6)
      if (!faceUp) { body.fillStyle(gold, 1); body.fillPoints([{ x: 0, y: -18 }, { x: 5, y: -11 }, { x: 0, y: -4 }, { x: -5, y: -11 }], true) }
      circle(body, steelLite, -11, -20, 5); circle(body, steelLite, 11, -20, 5)
      const headG = scene.add.graphics(); drawHelm(headG, !faceUp)
      c.add([legL, legR, body, headG])
      if (!faceUp) { const sh = scene.add.graphics(); shield(sh); sh.setPosition(0, 4); c.add(sh) }   // torso shield, face clear above
      const v = faceUp ? 'back' : 'front'
      const pose = (f: number) => { legL.y = f ? 7 : 2; legR.y = f ? 2 : 7 }
      pose(0); snapshotTo(scene, `rig_${id}_${v}_0`, c)
      pose(1); snapshotTo(scene, `rig_${id}_${v}_1`, c)
      c.destroy()
    }
    buildFacing(false); buildFacing(true)
  }
  return bakedRig(scene, id, 2, 320)
}

// ────────────────────────────────────────────────────────────────────────────
// 治療兵 — robed priest. White robe + green stole, cowl + jade, green halo &
// floating motes. Glides (robe sway) rather than marches. 3 views.
// ────────────────────────────────────────────────────────────────────────────
export function buildHealer(scene: Phaser.Scene, _trim = 0x27ae60): Rig {
  const id = 'hl'
  if (!_baked.has(`rig_${id}_side_0`)) {
    const green = 0x27ae60, greenLite = 0x5dde7a, robe = 0xfffaf0, robeShade = 0xd8d0b0
    const skin = 0xf0c8a0, gold = 0xd4a017, dark = 0x1a3010
    const shadow = (c: Phaser.GameObjects.Container) => { const s = scene.add.graphics(); s.fillStyle(0x000000, 0.26); s.fillEllipse(0, 20, 28, 7); c.add(s) }
    const drawHead = (g: Phaser.GameObjects.Graphics, front: boolean) => {
      g.fillStyle(skin, 1); g.fillEllipse(0, -26, 14, 16); g.lineStyle(LW, OUTLINE, 1); g.strokeEllipse(0, -26, 14, 16)
      g.fillStyle(robe, 1); g.fillEllipse(0, -31, 16, 12)
      g.lineStyle(LW, OUTLINE, 1); g.strokeEllipse(0, -31, 16, 12)
      g.lineStyle(1.4, green, 1); g.beginPath(); g.arc(0, -29, 8, Phaser.Math.DegToRad(200), Phaser.Math.DegToRad(340)); g.strokePath()
      if (front) {
        g.fillStyle(greenLite, 1); g.fillEllipse(0, -28, 3, 2.4)
        g.lineStyle(1.3, dark, 1)
        g.beginPath(); g.arc(-3.5, -24, 2.2, Phaser.Math.DegToRad(200), Phaser.Math.DegToRad(340)); g.strokePath()
        g.beginPath(); g.arc(3.5, -24, 2.2, Phaser.Math.DegToRad(200), Phaser.Math.DegToRad(340)); g.strokePath()
        g.lineStyle(1.1, dark, 1); g.beginPath(); g.arc(0, -20, 3, Phaser.Math.DegToRad(20), Phaser.Math.DegToRad(160)); g.strokePath()
      }
    }
    const haloMotes = (g: Phaser.GameObjects.Graphics, f: number) => {
      g.lineStyle(2.2, greenLite, 0.9); g.strokeEllipse(0, -34, 22, 8)
      g.lineStyle(1, greenLite, 0.5); g.strokeEllipse(0, -34, 26, 10)
      for (let i = 0; i < 5; i++) { g.fillStyle(i % 2 ? greenLite : green, 0.8); g.fillCircle(-14 + i * 7, -18 - (i % 3) * 6 - (f ? 4 : 0), 1.6 + (i % 2)) }
    }
    const drawView = (g: Phaser.GameObjects.Graphics, kind: 'side' | 'front' | 'back') => {
      g.fillStyle(robe, 1)
      g.fillPoints([{ x: -6, y: -14 }, { x: 6, y: -14 }, { x: 12, y: 18 }, { x: -12, y: 18 }], true)
      g.lineStyle(LW, OUTLINE, 1); g.strokePoints([{ x: -6, y: -14 }, { x: 6, y: -14 }, { x: 12, y: 18 }, { x: -12, y: 18 }], true)
      g.lineStyle(0.8, robeShade, 1); for (let i = -1; i <= 1; i++) { g.beginPath(); g.moveTo(i * 6, -12); g.lineTo(i * 7, 17); g.strokePath() }
      g.fillStyle(green, 1); g.fillPoints([{ x: -7, y: -12 }, { x: 7, y: -12 }, { x: 5, y: -4 }, { x: -5, y: -4 }], true)
      g.lineStyle(1, gold, 1); g.beginPath(); g.moveTo(-5, -4); g.lineTo(5, -4); g.strokePath()
      if (kind !== 'back') { g.fillStyle(skin, 1); g.fillRoundedRect(-3, -8, 6, 8, 2); g.lineStyle(1, OUTLINE, 1); g.strokeRoundedRect(-3, -8, 6, 8, 2) }
      drawHead(g, kind === 'front')
    }
    for (const kind of ['side', 'front', 'back'] as const) {
      for (let f = 0; f < 2; f++) {
        const c = scene.add.container(0, 0); shadow(c)
        const g = scene.add.graphics(); drawView(g, kind); haloMotes(g, f); c.add(g)
        snapshotTo(scene, `rig_${id}_${kind}_${f}`, c)
        c.destroy()
      }
    }
  }
  return bakedRig(scene, id, 2, 420)
}

/** Registry: entity id → rig builder. Absent = use the legacy circular sprite. */
// ────────────────────────────────────────────────────────────────────────────
// 華雄 — blue mounted mini-boss. Bigger dark steed, blue-armoured general with a
// tall plume, cape, and a broad blade shouldered — an arrogant "視敵如無物" set.
// (Enemy scales bosses up by radius, so this is drawn at normal art size.)
// ────────────────────────────────────────────────────────────────────────────
export function buildXiahuxiong(scene: Phaser.Scene, _trim = 0x2e6db0): Rig {
  const id = 'xhx'
  if (!_baked.has(`rig_${id}_side_0`)) {
    const horse = 0x33384a, horseDark = 0x1c2030, mane = 0x101017
    const armor = 0x2e6db0, armorDk = 0x173a66, plume = 0x8fd6ff, gold = 0xd4a017, skin = 0xe8b88a, steel = 0xdadcef, cape = 0x1a4a86
    const shadow = (c: Phaser.GameObjects.Container) => { const s = scene.add.graphics(); s.fillStyle(0x000000, 0.32); s.fillEllipse(0, 19, 44, 10); c.add(s) }
    const riderSide = (rg: Phaser.GameObjects.Graphics) => {
      rg.fillStyle(cape, 1); rg.fillPoints([{ x: -5, y: -18 }, { x: -14, y: 4 }, { x: -4, y: 0 }], true)   // cape behind
      frr(rg, armor, -6, -18, 13, 20, 4)                                            // broad torso
      frr(rg, armorDk, -6, -3, 13, 4, 2)
      rg.fillStyle(gold, 1); rg.fillRect(-6, -1.4, 13, 1.4)
      circle(rg, armorDk, -6, -15, 4); circle(rg, armorDk, 7, -15, 4)               // pauldrons
      rg.fillStyle(plume, 1); rg.fillPoints([{ x: 0.5, y: -14 }, { x: 4, y: -9 }, { x: 0.5, y: -4 }, { x: -3, y: -9 }], true) // chest gem
      frr(rg, skin, -3, -23, 6, 5, 2)                                               // neck
      circle(rg, skin, 1, -28, 6)                                                   // head
      // helmet FIRST so the face features below always sit on top (eyes stay visible)
      rg.fillStyle(armorDk, 1); rg.fillEllipse(1, -32, 15, 9)                       // helmet
      rg.lineStyle(LW, OUTLINE, 1); rg.strokeEllipse(1, -32, 15, 9)
      rg.fillStyle(gold, 1); rg.fillRect(-6, -32, 15, 2)                            // gold brow
      rg.fillStyle(plume, 1); rg.fillTriangle(-2, -37, 2, -37, -3, -50)             // tall plume
      // face ON TOP — big fierce eye
      rg.fillStyle(0x0a0502, 1); rg.fillTriangle(1, -30, 7, -28.5, 1, -27)          // brow
      rg.fillStyle(0xfff5e0, 1); rg.fillEllipse(5, -26.5, 5.5, 3.8)                 // eye white (big)
      rg.fillStyle(OUTLINE, 1); rg.fillCircle(6, -26.5, 1.9)                        // pupil
      rg.fillStyle(0x8fd6ff, 1); rg.fillCircle(6.6, -27, 0.9)                       // glint
      // 青龍偃月刀 held low; blade continues the shaft's diagonal (~45° down-forward)
      seg(rg, 0x5a3a1a, 8, -4, 18, 13, 3)                                           // shaft, angled down-forward
      rg.fillStyle(skin, 1); rg.fillCircle(8, -4, 2.6)                              // lowered fist
      rg.fillStyle(0xc83020, 1); rg.fillTriangle(6, -3, 10, -3, 8, 3)               // red tassel
      rg.fillStyle(gold, 1); rg.fillCircle(18, 13, 2)                              // blade collar
      // long slender blade whose long axis runs PARALLEL to the shaft (~60°)
      const gd = [{ x: 22, y: 13 }, { x: 30, y: 24 }, { x: 33, y: 34 }, { x: 34, y: 41 }, { x: 29, y: 37 }, { x: 22, y: 28 }, { x: 16, y: 16 }]
      rg.fillStyle(steel, 1); rg.fillPoints(gd, true); rg.lineStyle(1, OUTLINE, 1); rg.strokePoints(gd, true)
      rg.lineStyle(0.9, 0x9aa0ad, 1); rg.beginPath(); rg.moveTo(23, 15); rg.lineTo(33, 35); rg.strokePath() // spine highlight
    }

    // SIDE
    {
      const c = scene.add.container(0, 0); shadow(c)
      const mkLeg = (col: number) => limb(scene, g => { frr(g, col, -2.2, 0, 4.4, 13, 1.5); frr(g, horseDark, -2.4, 11, 5.5, 3, 1) })
      const lbR = mkLeg(horseDark), lfR = mkLeg(horseDark), lbF = mkLeg(horse), lfF = mkLeg(horse)
      lbR.setPosition(-11, 6); lfR.setPosition(10, 6); lbF.setPosition(-8, 6); lfF.setPosition(13, 6)
      const hg = scene.add.graphics()
      hg.fillStyle(mane, 1); hg.fillTriangle(-17, -2, -25, 3, -17, 9)               // tail
      frr(hg, horse, -17, -7, 33, 15, 6)                                            // body
      hg.fillStyle(horse, 1); hg.fillPoints([{ x: 10, y: -5 }, { x: 19, y: -18 }, { x: 25, y: -18 }, { x: 26, y: -10 }, { x: 15, y: 3 }], true)
      hg.lineStyle(1, OUTLINE, 1); hg.strokePoints([{ x: 10, y: -5 }, { x: 19, y: -18 }, { x: 25, y: -18 }, { x: 26, y: -10 }, { x: 15, y: 3 }], true)
      frr(hg, horse, 22, -18, 10, 8, 2)                                             // muzzle
      hg.fillStyle(mane, 1); hg.fillTriangle(18, -18, 22, -23, 23, -16); hg.fillRect(12, -16, 3, 11)
      hg.fillStyle(OUTLINE, 1); hg.fillCircle(25, -14, 1.1)                         // eye
      const rider = scene.add.container(3, -8); const rg = scene.add.graphics(); riderSide(rg); rider.add(rg)
      c.add([lbR, lfR, hg, lbF, lfF, rider])
      const pose = (f: number) => { const s = f ? -1 : 1; lbR.angle = -18 * s; lfR.angle = 16 * s; lbF.angle = 15 * s; lfF.angle = -16 * s; rider.y = f ? -10 : -8 }
      pose(0); snapshotTo(scene, `rig_${id}_side_0`, c)
      pose(1); snapshotTo(scene, `rig_${id}_side_1`, c)
      c.destroy()
    }

    // FRONT / BACK
    const buildFacing = (faceUp: boolean) => {
      const c = scene.add.container(0, 0); shadow(c)
      const legL = limb(scene, g => { frr(g, horseDark, -2.4, 0, 4.8, 14, 1.5) }); legL.setPosition(-8, 5)
      const legR = limb(scene, g => { frr(g, horseDark, -2.4, 0, 4.8, 14, 1.5) }); legR.setPosition(8, 5)
      const hg = scene.add.graphics()
      frr(hg, horse, -12, -9, 24, 18, 6)
      if (faceUp) { hg.fillStyle(mane, 1); hg.fillTriangle(-3, -9, 3, -9, 0, 3) }
      else {
        frr(hg, horse, -6, -18, 12, 10, 3)
        hg.fillStyle(mane, 1); hg.fillTriangle(-6, -18, -2, -23, -1, -16); hg.fillTriangle(6, -18, 2, -23, 1, -16)
        hg.fillStyle(OUTLINE, 1); hg.fillCircle(-2.5, -13, 1.1); hg.fillCircle(2.5, -13, 1.1)
      }
      const rider = scene.add.container(0, -11); const rg = scene.add.graphics()
      frr(rg, armor, -7, -9, 14, 15, 4)
      frr(rg, faceUp ? armorDk : armor, -2.5, -14, 6, 6, 2)
      circle(rg, faceUp ? armorDk : skin, 0, -20, 6)
      if (!faceUp) { rg.fillStyle(OUTLINE, 1); rg.fillCircle(-2.5, -20, 1.3); rg.fillCircle(2.5, -20, 1.3) }
      rg.fillStyle(armorDk, 1); rg.fillEllipse(0, -23, 15, 8)
      rg.lineStyle(LW, OUTLINE, 1); rg.strokeEllipse(0, -23, 15, 8)
      rg.fillStyle(plume, 1); rg.fillTriangle(-2.5, -27, 2.5, -27, 0, -39)
      rg.fillStyle(0x5a3a1a, 1); rg.fillRect(9, -14, 2.6, 26)                       // guandao shaft hangs down at the side
      // slim vertical blade running alongside the shaft (long, not a fat blob)
      const gdf = [{ x: 11, y: -11 }, { x: 18, y: -6 }, { x: 20, y: 4 }, { x: 16, y: 12 }, { x: 11, y: 10 }, { x: 11, y: -1 }]
      rg.fillStyle(steel, 1); rg.fillPoints(gdf, true); rg.lineStyle(1, OUTLINE, 1); rg.strokePoints(gdf, true)
      rider.add(rg)
      c.add([legL, legR, hg, rider])
      const v = faceUp ? 'back' : 'front'
      const pose = (f: number) => { legL.y = f ? 6 : 1; legR.y = f ? 1 : 6; rider.y = f ? -13 : -11 }
      pose(0); snapshotTo(scene, `rig_${id}_${v}_0`, c)
      pose(1); snapshotTo(scene, `rig_${id}_${v}_1`, c)
      c.destroy()
    }
    buildFacing(false); buildFacing(true)
  }
  return bakedRig(scene, id, 2, 320)
}

// ────────────────────────────────────────────────────────────────────────────
// 呂布 — 飛將 Boss on 赤兔馬 (fiery-red steed). Red-and-gold armour, tall red/gold
// plume, cape, brandishing 方天畫戟 (crescent halberd) raised overhead — the
// "以一擋百" tyrant. Bigger than 華雄 (scaled up via def.rigScale).
// ────────────────────────────────────────────────────────────────────────────
export function buildLubu(scene: Phaser.Scene, _trim = 0xd4302a): Rig {
  const id = 'lb'
  if (!_baked.has(`rig_${id}_side_0`)) {
    const horse = 0xb5382a, horseDark = 0x772016, mane = 0x3a0f08          // 赤兔馬
    const armor = 0xd4302a, armorDk = 0x8a1c12, gold = 0xf0c020, goldDk = 0xb8860b
    const plume = 0xffd24a, skin = 0xe8b888, steel = 0xe2e4f0, cape = 0xa01c14
    const shadow = (c: Phaser.GameObjects.Container) => { const s = scene.add.graphics(); s.fillStyle(0x000000, 0.34); s.fillEllipse(0, 20, 50, 11); c.add(s) }
    const riderSide = (rg: Phaser.GameObjects.Graphics) => {
      rg.fillStyle(cape, 1); rg.fillPoints([{ x: -6, y: -19 }, { x: -17, y: 6 }, { x: -5, y: 1 }], true)   // billowing cape
      rg.lineStyle(1, OUTLINE, 1); rg.strokePoints([{ x: -6, y: -19 }, { x: -17, y: 6 }, { x: -5, y: 1 }], true)
      frr(rg, armor, -7, -20, 15, 22, 4)                                            // broad torso
      frr(rg, armorDk, -7, -3, 15, 4, 2)
      rg.fillStyle(gold, 1); rg.fillRect(-7, -1.4, 15, 1.6)                         // belt
      // layered plate + gold studs
      rg.lineStyle(0.8, armorDk, 1)
      for (let i = -1; i <= 1; i++) { rg.beginPath(); rg.moveTo(i * 5, -18); rg.lineTo(i * 5, 0); rg.strokePath() }
      rg.fillStyle(gold, 1); for (let i = -1; i <= 1; i++) rg.fillCircle(i * 5, -15, 1.2)
      circle(rg, goldDk, -7, -16, 4.5); circle(rg, goldDk, 8, -16, 4.5)            // pauldrons
      rg.fillStyle(gold, 1); rg.fillCircle(-7, -16, 1.6); rg.fillCircle(8, -16, 1.6)
      rg.fillStyle(plume, 1); rg.fillPoints([{ x: 0.5, y: -15 }, { x: 4.5, y: -9 }, { x: 0.5, y: -3 }, { x: -3.5, y: -9 }], true) // chest gem
      frr(rg, skin, -3, -25, 6, 5, 2)                                              // neck
      circle(rg, skin, 1, -30, 6.5)                                                // head
      // helmet FIRST so the face below always shows on top (eyes stay visible)
      rg.fillStyle(armorDk, 1); rg.fillEllipse(1, -34, 16, 9)
      rg.lineStyle(LW, OUTLINE, 1); rg.strokeEllipse(1, -34, 16, 9)
      rg.fillStyle(gold, 1); rg.fillRect(-7, -34, 16, 2.2)                         // gold brow
      rg.fillStyle(goldDk, 1); rg.fillCircle(1, -37, 2)                            // helm stud
      // two long pheasant-tail feathers (雉尾): arch UP from the helmet then DROOP
      // back down behind the head (an inverted-U), never stiff antennae.
      const feather = (ox: number) => {
        rg.lineStyle(3.4, plume, 1); rg.beginPath()
        rg.moveTo(-1 + ox, -38); rg.lineTo(-6 + ox, -51); rg.lineTo(-15 + ox, -57); rg.lineTo(-23 + ox, -51); rg.lineTo(-27 + ox, -41)
        rg.strokePath()
        rg.lineStyle(1.3, 0xffe680, 0.9); rg.strokePath()   // bright core
      }
      feather(0); feather(3)
      // face ON TOP — big fierce eye
      rg.fillStyle(0x0a0502, 1); rg.fillTriangle(1, -32, 7.5, -30.5, 1, -29)       // brow
      rg.fillStyle(0xfff5e0, 1); rg.fillEllipse(5.2, -28.5, 5.5, 3.8)              // eye white (big)
      rg.fillStyle(OUTLINE, 1); rg.fillCircle(6.2, -28.5, 1.9)                     // pupil
      rg.fillStyle(0xffd24a, 1); rg.fillCircle(6.8, -29, 0.9)                      // glint
      rg.fillStyle(0x1a0e06, 1); rg.fillEllipse(4, -24.5, 6, 2)                    // moustache
      // ── 方天畫戟 — gripped at the MIDDLE, held at a bold ~50° diagonal ────────
      // Built vertically about the grip, then rotated 38° so the shaft sits ~52°
      // from the ground. NO gold on the weapon (steel + wood + red tassel only).
      const G = { x: 21, y: -12 }                                                 // grip pivot (the fist)
      const TH = 38 * Math.PI / 180, cs = Math.cos(TH), sn = Math.sin(TH)
      const R = (x: number, y: number) => ({ x: G.x + (x - G.x) * cs - (y - G.y) * sn, y: G.y + (x - G.x) * sn + (y - G.y) * cs })
      seg(rg, armor, 7, -15, G.x, G.y, 4)                                         // arm reaching to the grip
      const B = R(21, 20), S = R(21, -48)
      seg(rg, 0x5a3a1a, B.x, B.y, S.x, S.y, 3.4)                                   // shaft (tilted)
      rg.fillStyle(skin, 1); rg.fillCircle(G.x, G.y, 3)                           // fist at the middle
      { const a = R(19, -11), b = R(23, -11), c2 = R(21, -4); rg.fillStyle(0xc83020, 1); rg.fillTriangle(a.x, a.y, b.x, b.y, c2.x, c2.y) } // red tassel
      const tip = [R(21, -56), R(24, -47), R(21, -43), R(18, -47)]                // spear point
      rg.fillStyle(steel, 1); rg.fillPoints(tip, true); rg.lineStyle(1, OUTLINE, 1); rg.strokePoints(tip, true)
      // twin crescents, each with 2 horns → 二面四角 (the 方天畫戟 signature)
      const moonR = [R(22, -49), R(31, -53), R(25, -46), R(31, -40), R(22, -43)]
      rg.fillStyle(steel, 1); rg.fillPoints(moonR, true); rg.lineStyle(1, OUTLINE, 1); rg.strokePoints(moonR, true)
      const moonL = [R(20, -49), R(11, -53), R(17, -46), R(11, -40), R(20, -43)]
      rg.fillStyle(steel, 1); rg.fillPoints(moonL, true); rg.lineStyle(1, OUTLINE, 1); rg.strokePoints(moonL, true)
      { const cc = R(21, -44); rg.fillStyle(0x9aa0ad, 1); rg.fillCircle(cc.x, cc.y, 2) }  // steel collar (no gold)
    }

    // SIDE
    {
      const c = scene.add.container(0, 0); shadow(c)
      const mkLeg = (col: number) => limb(scene, g => { frr(g, col, -2.4, 0, 4.8, 14, 1.5); frr(g, horseDark, -2.6, 12, 6, 3, 1) })
      const lbR = mkLeg(horseDark), lfR = mkLeg(horseDark), lbF = mkLeg(horse), lfF = mkLeg(horse)
      lbR.setPosition(-12, 6); lfR.setPosition(11, 6); lbF.setPosition(-9, 6); lfF.setPosition(14, 6)
      const hg = scene.add.graphics()
      hg.fillStyle(mane, 1); hg.fillTriangle(-19, -3, -28, 3, -19, 10)             // flowing tail
      frr(hg, horse, -19, -8, 37, 17, 7)                                          // body
      hg.fillStyle(horse, 1); hg.fillPoints([{ x: 11, y: -6 }, { x: 21, y: -20 }, { x: 28, y: -20 }, { x: 29, y: -11 }, { x: 17, y: 3 }], true) // neck
      hg.lineStyle(1, OUTLINE, 1); hg.strokePoints([{ x: 11, y: -6 }, { x: 21, y: -20 }, { x: 28, y: -20 }, { x: 29, y: -11 }, { x: 17, y: 3 }], true)
      frr(hg, horse, 25, -20, 11, 9, 2)                                           // muzzle
      hg.fillStyle(mane, 1); hg.fillTriangle(20, -20, 24, -26, 25, -18); hg.fillRect(13, -18, 3, 12) // mane
      hg.fillStyle(OUTLINE, 1); hg.fillCircle(28, -15, 1.2)                       // eye
      hg.fillStyle(plume, 1); hg.fillEllipse(29, -21, 4, 2)                       // gold brow tassel on the steed
      const rider = scene.add.container(3, -9); const rg = scene.add.graphics(); riderSide(rg); rider.add(rg)
      c.add([lbR, lfR, hg, lbF, lfF, rider])
      const pose = (f: number) => { const s = f ? -1 : 1; lbR.angle = -20 * s; lfR.angle = 18 * s; lbF.angle = 16 * s; lfF.angle = -18 * s; rider.y = f ? -11 : -9 }
      pose(0); snapshotTo(scene, `rig_${id}_side_0`, c)
      pose(1); snapshotTo(scene, `rig_${id}_side_1`, c)
      c.destroy()
    }

    // FRONT / BACK
    const buildFacing = (faceUp: boolean) => {
      const c = scene.add.container(0, 0); shadow(c)
      const legL = limb(scene, g => { frr(g, horseDark, -2.6, 0, 5.2, 15, 1.5) }); legL.setPosition(-9, 5)
      const legR = limb(scene, g => { frr(g, horseDark, -2.6, 0, 5.2, 15, 1.5) }); legR.setPosition(9, 5)
      const hg = scene.add.graphics()
      frr(hg, horse, -13, -9, 26, 19, 7)
      if (faceUp) { hg.fillStyle(mane, 1); hg.fillTriangle(-3, -9, 3, -9, 0, 4) }
      else {
        frr(hg, horse, -6, -19, 13, 11, 3)
        hg.fillStyle(mane, 1); hg.fillTriangle(-6, -19, -2, -25, -1, -17); hg.fillTriangle(6, -19, 2, -25, 1, -17)
        hg.fillStyle(OUTLINE, 1); hg.fillCircle(-2.5, -14, 1.2); hg.fillCircle(2.5, -14, 1.2)
      }
      const rider = scene.add.container(0, -12); const rg = scene.add.graphics()
      frr(rg, armor, -8, -10, 16, 16, 4)
      frr(rg, faceUp ? armorDk : armor, -3, -15, 6, 6, 2)
      circle(rg, goldDk, -8, -8, 3.6); circle(rg, goldDk, 8, -8, 3.6)             // pauldrons
      circle(rg, faceUp ? armorDk : skin, 0, -21, 6.5)
      if (!faceUp) { rg.fillStyle(OUTLINE, 1); rg.fillCircle(-2.6, -21, 1.4); rg.fillCircle(2.6, -21, 1.4) }
      rg.fillStyle(armorDk, 1); rg.fillEllipse(0, -24, 16, 9)
      rg.lineStyle(LW, OUTLINE, 1); rg.strokeEllipse(0, -24, 16, 9)
      rg.fillStyle(gold, 1); rg.fillRect(-8, -24, 16, 2)
      rg.fillStyle(plume, 1); rg.fillTriangle(-3, -28, 3, -28, 0, -44)            // plume
      // 方天畫戟 held vertically to the side
      rg.fillStyle(0x5a3a1a, 1); rg.fillRect(10, -20, 2.8, 30)
      const tipf = [{ x: 11.4, y: -30 }, { x: 14, y: -22 }, { x: 11.4, y: -18 }, { x: 9, y: -22 }]
      rg.fillStyle(steel, 1); rg.fillPoints(tipf, true); rg.lineStyle(1, OUTLINE, 1); rg.strokePoints(tipf, true)
      const moonf = [{ x: 12, y: -24 }, { x: 19, y: -26 }, { x: 21, y: -20 }, { x: 17, y: -19 }, { x: 14, y: -21 }]
      rg.fillStyle(steel, 1); rg.fillPoints(moonf, true); rg.lineStyle(1, OUTLINE, 1); rg.strokePoints(moonf, true)
      rider.add(rg)
      c.add([legL, legR, hg, rider])
      const v = faceUp ? 'back' : 'front'
      const pose = (f: number) => { legL.y = f ? 6 : 1; legR.y = f ? 1 : 6; rider.y = f ? -14 : -12 }
      pose(0); snapshotTo(scene, `rig_${id}_${v}_0`, c)
      pose(1); snapshotTo(scene, `rig_${id}_${v}_1`, c)
      c.destroy()
    }
    buildFacing(false); buildFacing(true)
  }
  return bakedRig(scene, id, 2, 300)
}

export const ENEMY_RIGS: Record<string, (s: Phaser.Scene, color: number) => Rig> = {
  footman: buildFootman,
  cavalry: buildCavalry,
  heavy: buildHeavy,
  healer: buildHealer,
  xiahuxiong: buildXiahuxiong,
  lubu: buildLubu
}
export const HERO_RIGS: Record<string, (s: Phaser.Scene, color: number) => Rig> = {
  zhangfei: buildWarrior,
  dianwei: buildDianwei,
  xiahouyuan: buildArcher,
  huangzhong: buildHuangzhong,
  taishici: buildTaishici,   // 紅白配色的弓手（與黃忠區隔）
  zhugeliang: buildZhugeliang,
  zhouyu: buildZhouyu,
  guojia: buildGuojia,
  liuye: buildLiuYe,
  pangtong: buildPangTong
}
