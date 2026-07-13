// Global run modifiers — the single source of truth for all three game modes
// (一般 / 困難 / 隨機肉鴿). Every mode, and every roguelike reward/penalty, is
// expressed as one GameModifiers object that GameScene / Tower / Enemy read.
//
// Persisted in sessionStorage so it survives the page reload that happens on
// each level transition (see GameScene.endGame → window.location.reload()).

import type { Wave } from '../types'
import { ENEMIES } from '../config'

export type HeroCategory = 'warrior' | 'archer' | 'mage' | 'siege'
export type GameMode = 'normal' | 'hard' | 'rogue'

export interface GameModifiers {
  enemyHpMult: number         // 敵人血量倍率
  enemySpeedMult: number      // 敵人移速倍率
  statusDurationMult: number  // 所有負面狀態時長倍率
  waveIntervalMult: number    // 波與波自動間隔倍率 (乘 AUTO_WAVE_MS)
  startGold: number
  startLife: number
  heroDamageMult: number      // 全體英雄傷害倍率
  heroAtkSpeedMult: number    // 全體英雄攻速倍率 (interval ÷ 此值)
  energyRegenMult: number     // 怒氣回復倍率 (被動 + 命中)
  extraBoss: boolean          // 有 boss 的波次各多一隻
  disabledCategories: HeroCategory[]
}

// ── Baseline per mode ──────────────────────────────────────────────────────
// 困難 = 目前實際玩的版本 (作者基準)，全部 identity。
export const HARD_MODS: GameModifiers = {
  enemyHpMult: 1, enemySpeedMult: 1, statusDurationMult: 1, waveIntervalMult: 1,
  startGold: 200, startLife: 10, heroDamageMult: 1, heroAtkSpeedMult: 1,
  energyRegenMult: 1, extraBoss: false, disabledCategories: []
}

// 一般 = 新手友善：波頻放慢到約 10s (8s×1.25)、敵血 0.9、金 250、命 20。
export const NORMAL_MODS: GameModifiers = {
  ...HARD_MODS,
  enemyHpMult: 0.9, startGold: 250, startLife: 20, waveIntervalMult: 1.25
}

// ── Roguelike option pools ──────────────────────────────────────────────────
export interface RogueOption { key: string; name: string; desc: string; icon: string }

export const ROGUE_PENALTIES: RogueOption[] = [
  { key: 'disable_warrior', name: '折戟・戰士', desc: '本關禁用所有戰士（張飛、典韋）', icon: '⚔' },
  { key: 'disable_archer',  name: '斷弦・弓手', desc: '本關禁用所有弓手（黃忠、夏侯淵、太史慈）', icon: '🏹' },
  { key: 'disable_mage',    name: '封印・法師', desc: '本關禁用所有法師（諸葛亮、周瑜、郭嘉）', icon: '✦' },
  { key: 'disable_siege',   name: '毀械・拋投', desc: '本關禁用所有拋投（劉曄、龐統）', icon: '☄' },
  { key: 'more_boss',       name: '群魔亂舞', desc: '有魔王出現的波次，各多一隻魔王', icon: '💀' },
  { key: 'energy_half',     name: '怒氣衰竭', desc: '怒氣回復速度 −50%', icon: '🩸' }
]

export const ROGUE_REWARDS: RogueOption[] = [
  { key: 'gold_300',      name: '軍需充裕', desc: '初始金幣 +300', icon: '💰' },
  { key: 'energy_150',    name: '怒氣澎湃', desc: '怒氣回復速度 +50%', icon: '🔥' },
  { key: 'atkspeed_130',  name: '疾風之勢', desc: '全體攻速 +30%', icon: '⚡' },
  { key: 'damage_120',    name: '破軍之威', desc: '全體傷害 +20%', icon: '🗡' },
  { key: 'enemyspeed_90', name: '泥濘之地', desc: '敵人移速 −10%', icon: '🕸' },
  { key: 'status_140',    name: '奇謀百出', desc: '負面狀態時長 +40%', icon: '🌀' }
]

export function rogueOption(key: string): RogueOption | undefined {
  return ROGUE_PENALTIES.find(o => o.key === key) ?? ROGUE_REWARDS.find(o => o.key === key)
}

// ── sessionStorage keys ──────────────────────────────────────────────────────
const K_MODE = 'td_mode'
const K_INGAME = 'td_ingame'
const K_LEVEL = 'td_level'
const K_ROGUE = 'td_rogue'  // JSON { level, penalty, reward }

// The active modifiers for this page load. GameScene sets it at create() before
// any Tower/Enemy is built; Tower/Enemy read it via getMods().
let active: GameModifiers = HARD_MODS
export function setMods(m: GameModifiers) { active = m }
export function getMods(): GameModifiers { return active }

export function getMode(): GameMode {
  return (sessionStorage.getItem(K_MODE) as GameMode) ?? 'hard'
}
export function isInGame(): boolean { return sessionStorage.getItem(K_INGAME) === '1' }

/** Called from the menu when the player picks a mode → starts a fresh run. */
export function startRun(mode: GameMode) {
  sessionStorage.setItem(K_MODE, mode)
  sessionStorage.setItem(K_INGAME, '1')
  sessionStorage.setItem(K_LEVEL, '1')
  sessionStorage.removeItem(K_ROGUE)
}

/** Return to the main menu (clears the in-game flag; boot goes to MenuScene). */
export function exitToMenu() {
  sessionStorage.removeItem(K_INGAME)
}

const pick = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)]

function drawRogue(): { penalty: string; reward: string } {
  const penalty = pick(ROGUE_PENALTIES).key
  // 若抽中「怒氣衰竭」，就把互斥的「怒氣澎湃」從獎勵池移除再抽。
  let rewardPool = ROGUE_REWARDS
  if (penalty === 'energy_half') rewardPool = rewardPool.filter(r => r.key !== 'energy_150')
  return { penalty, reward: pick(rewardPool).key }
}

function applyRogue(base: GameModifiers, penalty: string, reward: string): GameModifiers {
  const m: GameModifiers = { ...base, disabledCategories: [...base.disabledCategories] }
  switch (penalty) {
    case 'disable_warrior': m.disabledCategories.push('warrior'); break
    case 'disable_archer':  m.disabledCategories.push('archer'); break
    case 'disable_mage':    m.disabledCategories.push('mage'); break
    case 'disable_siege':   m.disabledCategories.push('siege'); break
    case 'more_boss':       m.extraBoss = true; break
    case 'energy_half':     m.energyRegenMult *= 0.5; break
  }
  switch (reward) {
    case 'gold_300':      m.startGold += 300; break
    case 'energy_150':    m.energyRegenMult *= 1.5; break
    case 'atkspeed_130':  m.heroAtkSpeedMult *= 1.3; break
    case 'damage_120':    m.heroDamageMult *= 1.2; break
    case 'enemyspeed_90': m.enemySpeedMult *= 0.9; break
    case 'status_140':    m.statusDurationMult *= 1.4; break
  }
  return m
}

export interface RunState {
  mode: GameMode
  mods: GameModifiers
  /** Present only for rogue mode. `fresh` = this level rolled a new draw (show the slot ceremony). */
  rogue?: { penalty: string; reward: string; fresh: boolean }
}

/**
 * Resolve the effective modifiers for the current level. For rogue mode this
 * re-rolls the penalty/reward whenever the level changes (下一關重抽) and keeps
 * the same draw on an accidental same-level reload.
 */
export function resolveRun(level: number): RunState {
  const mode = getMode()
  if (mode === 'normal') return { mode, mods: NORMAL_MODS }
  if (mode !== 'rogue') return { mode: 'hard', mods: HARD_MODS }

  let penalty: string, reward: string, fresh: boolean
  const raw = sessionStorage.getItem(K_ROGUE)
  const stored = raw ? (JSON.parse(raw) as { level: number; penalty: string; reward: string }) : null
  if (stored && stored.level === level) {
    penalty = stored.penalty; reward = stored.reward; fresh = false
  } else {
    const d = drawRogue(); penalty = d.penalty; reward = d.reward; fresh = true
    sessionStorage.setItem(K_ROGUE, JSON.stringify({ level, penalty, reward }))
  }
  return { mode, mods: applyRogue(HARD_MODS, penalty, reward), rogue: { penalty, reward, fresh } }
}

/**
 * Produce a copy of the wave list where every wave that already contains a
 * boss/mini-boss gets ONE extra boss unit. If a wave has more than one boss
 * type, the extra is a random pick among the present types.
 * (華雄=MiniBoss, 呂布=Boss)
 */
export function withExtraBoss(waves: Wave[]): Wave[] {
  const isBoss = (id: string) => ENEMIES[id]?.tag === 'Boss' || ENEMIES[id]?.tag === 'MiniBoss'
  return waves.map(w => {
    const bossEntries = w.entries.filter(e => isBoss(e.enemy))
    if (bossEntries.length === 0) return w
    const types = [...new Set(bossEntries.map(e => e.enemy))]
    const chosen = pick(types)
    const entries = w.entries.map(e => e.enemy === chosen ? { ...e, count: e.count + 1 } : { ...e })
    return { ...w, entries }
  })
}
