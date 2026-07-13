import Phaser from 'phaser'
import { GameScene } from './scenes/GameScene'
import { MenuScene } from './scenes/MenuScene'
import { GAME_W, GAME_H } from './config'
import { music } from './systems/music'

const SIDEBAR_W = 220

// Global text fix: Phaser sizes the text canvas from measured metrics that fall
// short for bold CJK glyphs, clipping their top edge. Give every Text a small
// vertical padding unless it already specifies its own.
{
  const factory = Phaser.GameObjects.GameObjectFactory.prototype as any
  const origText = factory.text
  factory.text = function (x: number, y: number, text: any, style: any) {
    const s = style ? { ...style } : {}
    if (s.padding === undefined) s.padding = { left: 0, right: 0, top: 3, bottom: 2 }
    return origText.call(this, x, y, text, s)
  }
}

// Level transitions happen in-scene (scene.restart / scene.start) with no page
// reload, so a manual browser refresh always returns to the main menu.
const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  backgroundColor: '#11160d',
  width: GAME_W + SIDEBAR_W,
  height: GAME_H,
  scene: [MenuScene, GameScene],
  // Disable delta-smoothing: after a tab switch the smoothed delta stays skewed
  // (→ lingering slow-motion). Raw delta recovers instantly on refocus.
  fps: { smoothStep: false },
  render: { antialias: true },
  // FIT scales the whole game to fill the window (preserving aspect), centered —
  // no clipping at the top and minimal black margins.
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH }
})

// After the tab is backgrounded, Phaser's smoothed frame-delta can stay skewed
// (→ temporary slow-motion). Reset it on refocus so speed returns to normal.
const resetLoop = () => { if (!document.hidden) (game.loop as any)?.resetDelta?.() }
document.addEventListener('visibilitychange', resetLoop)
window.addEventListener('focus', resetLoop)

// Browsers block audio until a user gesture. Retry the current music track on the
// first interaction so it starts the moment the player clicks/taps/keys anything.
const unlockMusic = () => { music.resume() }
window.addEventListener('pointerdown', unlockMusic, { once: true })
window.addEventListener('keydown', unlockMusic, { once: true })
