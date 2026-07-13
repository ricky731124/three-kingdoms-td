// Background music controller (separate from the procedural SFX in audio.ts).
// Two looping tracks — one for the main menu, one for battle — that cross-switch
// when scenes change. The two tracks have INDEPENDENT on/off flags (both default
// ON): the 主畫面 music note controls the menu track, the 戰鬥畫面 settings row
// controls the battle track. Each persists to its own localStorage key.
//
// Files live in public/ and are served at BASE_URL. Drop these two mp3s in:
//   public/music_menu.mp3      ← 主畫面音樂
//   public/music_battle.mp3    ← 戰鬥畫面音樂
// A missing file just fails to play silently (no crash), so the wiring is safe
// to ship before the assets are in place.

type Track = 'menu' | 'battle'

const FILES: Record<Track, string> = {
  menu: 'music_menu.mp3',
  battle: 'music_battle.mp3'
}
const VOLUME = 0.6
const K_MUSIC: Record<Track, string> = { menu: 'td_music_menu', battle: 'td_music_battle' }

const readFlag = (t: Track) => { try { return localStorage.getItem(K_MUSIC[t]) !== '0' } catch { return true } }
const enabled: Record<Track, boolean> = { menu: readFlag('menu'), battle: readFlag('battle') }
let current: Track | null = null
const els: Partial<Record<Track, HTMLAudioElement>> = {}

function el(track: Track): HTMLAudioElement {
  let a = els[track]
  if (!a) {
    a = new Audio(`${import.meta.env.BASE_URL}${FILES[track]}`)
    a.loop = true
    a.volume = VOLUME
    els[track] = a
  }
  return a
}

/** Switch to `track` (looping) and stop the other. Plays only while that track is on. */
function start(track: Track) {
  current = track
  for (const t of Object.keys(els) as Track[]) {
    if (t !== track && els[t]) els[t]!.pause()
  }
  if (!enabled[track]) return
  el(track).play().catch(() => { /* autoplay blocked until a user gesture — resume() retries */ })
}

function setEnabled(track: Track, on: boolean): boolean {
  enabled[track] = on
  try { localStorage.setItem(K_MUSIC[track], on ? '1' : '0') } catch { /* ignore */ }
  if (!on) {
    els[track]?.pause()
  } else if (current === track) {
    el(track).play().catch(() => {})
  }
  return on
}

export const music = {
  isMenuEnabled: () => enabled.menu,
  isBattleEnabled: () => enabled.battle,

  playMenu() { start('menu') },
  playBattle() { start('battle') },

  /** 主畫面音樂符號：只切換主畫面音樂。 */
  toggleMenu(): boolean { return setEnabled('menu', !enabled.menu) },
  /** 戰鬥畫面設定：只切換戰鬥音樂。 */
  toggleBattle(): boolean { return setEnabled('battle', !enabled.battle) },

  /** Re-attempt the current track — call on the first user gesture so music the
   *  browser blocked from autoplaying starts as soon as interaction happens. */
  resume() { if (current) start(current) }
}
