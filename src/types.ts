export interface Point {
  x: number
  y: number
}

export type HeroId = 'zhangfei' | 'huangzhong' | 'xiahouyuan' | 'zhugeliang' | 'zhouyu' | 'dianwei' | 'guojia' | 'liuye' | 'pangtong' | 'taishici'

export interface HeroLevelStats {
  damage: number
  range: number
  attackInterval: number
  splashRadius?: number
  stunChance?: number
  stunDuration?: number
  /** When stun triggers, also stun enemies within this radius of the primary target */
  stunRadius?: number
  burnDps?: number
  burnDuration?: number
  poisonDps?: number
  poisonDuration?: number
  slowFactor?: number
  slowDuration?: number
  chainCount?: number
  chainRange?: number
  chainFalloff?: number
  /** Each hit applies shock with this duration (ms) */
  shockDuration?: number
  /** Damage bonus enemies take while shocked (default 0.2 = +20%) */
  shockBonus?: number
  /** Probability [0..1] that a hit applies shock. Omit = always (100%). 夏侯淵普攻 20%。 */
  shockChance?: number
  /** Pierce mode: projectile travels straight, damaging enemies along the path */
  piercing?: boolean
  /** Damage multiplier for piercing per consecutive hit. If undefined, no falloff (1.0). Length determines max enemies pierced. */
  piercingFalloff?: number[]
  /** Targeting: prefer enemies not yet hit by this tower */
  preferUnmarkedTarget?: boolean
  upgradeCost: number
}

/** 'siege' = 拋投類（投石車/落石等），拋物線彈道、超遠程、範圍傷、攻速慢 */
export type HeroCategory = 'warrior' | 'archer' | 'mage' | 'siege'

export interface HeroDef {
  id: HeroId
  name: string
  title: string
  color: number
  cost: number
  description: string
  ultimateName: string
  ultimateEnergyMax: number
  category: HeroCategory
  /** Visual style for basic attack */
  attackVisual?: 'bullet' | 'fireball' | 'bolt' | 'arrow' | 'slash' | 'frost' | 'lob'
  levels: HeroLevelStats[]
}

export type EnemyId = 'footman' | 'cavalry' | 'heavy' | 'healer' | 'xiahuxiong' | 'lubu'

export interface EnemyDef {
  id: EnemyId
  name: string
  color: number
  hp: number
  speed: number
  reward: number
  radius: number
  /** Fixed damage reduction: actual = max(1, raw - armor) */
  armor?: number
  /** Heals nearby enemies for this much HP every healInterval ms */
  healPerTick?: number
  healInterval?: number
  healRadius?: number
  /** Display label tag like "Boss" or "MiniBoss" */
  tag?: string
  /** Per-boss rig scale coefficient (applied on top of radius/14). Default 0.77. */
  rigScale?: number
}

export interface WaveEntry {
  enemy: EnemyId
  count: number
  spacing: number
}

export interface Wave {
  entries: WaveEntry[]
  preDelay: number
}

export interface StatusEffect {
  kind: 'stun' | 'slow' | 'burn' | 'poison' | 'shock'
  remaining: number
  data?: Record<string, number>
}
