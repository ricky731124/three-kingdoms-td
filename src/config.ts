import type { HeroDef, EnemyDef, Wave, Point } from './types'

export const TILE = 56
export const COLS = 18
export const ROWS = 12
export const GAME_W = TILE * COLS // 1008
export const GAME_MAP_H = TILE * ROWS // 672
export const HERO_PANEL_H = 88
export const GAME_H = GAME_MAP_H + HERO_PANEL_H // 760

export const START_GOLD = 200
export const START_LIFE = 10

// Per-wave difficulty scaling
export const WAVE_HP_GROWTH = 1.1     // enemy HP × 1.1 per wave
export const WAVE_ARMOR_GROWTH = 1.05 // enemy armor × 1.05 per wave
export const LEVEL_HP_GROWTH = 1.2    // additional HP × 1.2 per cleared level
export const AUTO_WAVE_MS = 8000      // next wave auto-starts every 8s

const tileCenter = (cx: number, cy: number): Point => ({
  x: cx * TILE + TILE / 2,
  y: cy * TILE + TILE / 2
})

function tilesOnSegment(a: { cx: number; cy: number }, b: { cx: number; cy: number }): string[] {
  const out: string[] = []
  if (a.cx === b.cx) {
    const [s, e] = [Math.min(a.cy, b.cy), Math.max(a.cy, b.cy)]
    for (let y = s; y <= e; y++) out.push(`${a.cx},${y}`)
  } else {
    const [s, e] = [Math.min(a.cx, b.cx), Math.max(a.cx, b.cx)]
    for (let x = s; x <= e; x++) out.push(`${x},${a.cy}`)
  }
  return out
}

export interface GameMap {
  path: Point[]
  tileSet: Set<string>
  startTile: { cx: number; cy: number }
  endTile: { cx: number; cy: number }
  /** tileKey "cx,cy" → terrain feature on that tile */
  terrain: Map<string, TerrainType>
}

// mountain = boulder (石頭, BLOCKER); swamp = BLOCKER; fort = 小城池 (archer +20%);
// bush = 草 (mage +20%); tree = 森林 (warrior +20%).
export type TerrainType = 'mountain' | 'bush' | 'swamp' | 'tree' | 'fort'

/** Generate a random orthogonal zig-zag path from the left edge to the right edge. */
export function generateMap(): GameMap {
  const ri = (lo: number, hi: number) => lo + Math.floor(Math.random() * (hi - lo + 1))
  const pts: Array<{ cx: number; cy: number }> = []
  const tileSet = new Set<string>()
  // Commit a waypoint and occupy the tiles of the segment leading to it.
  const commit = (p: { cx: number; cy: number }) => {
    if (pts.length > 0) for (const k of tilesOnSegment(pts[pts.length - 1], p)) tileSet.add(k)
    pts.push(p)
  }
  // Would segment a→b (excluding the shared start corner) overlap existing path?
  const collides = (a: { cx: number; cy: number }, b: { cx: number; cy: number }) => {
    const startKey = `${a.cx},${a.cy}`
    for (const k of tilesOnSegment(a, b)) {
      if (k === startKey) continue
      if (tileSet.has(k)) return true
    }
    return false
  }
  const pickRow = (cur: number) => {
    let ny = cur, t = 0
    while (Math.abs(ny - cur) < 3 && t < 12) { ny = ri(1, ROWS - 2); t++ }
    return ny
  }

  // Start no higher than the 3rd row (keeps the entrance clear of the top HUD).
  let y = ri(2, ROWS - 2)
  const startTile = { cx: 0, cy: y }
  commit({ cx: -1, cy: y })

  // Choose ascending turn columns
  const cols: number[] = []
  let x = ri(2, 4)
  while (x <= COLS - 3) {
    cols.push(x)
    x += ri(3, 5)
  }

  // At most ONE leftward fold (2–4 cols). Pick among turns with enough room to
  // the left (cx ≥ 6); validated against the occupied set so it never self-crosses.
  const eligible = cols.map((c, idx) => ({ c, idx })).filter(o => o.c >= 6)
  const foldIdx = eligible.length > 0 ? eligible[ri(0, eligible.length - 1)].idx : -1
  let folded = false

  for (let i = 0; i < cols.length; i++) {
    const cx = cols[i]
    const arriveY = y
    commit({ cx, cy: y })            // arrive horizontally (always rightward)
    const ny = pickRow(y)
    commit({ cx, cy: ny })           // vertical turn
    y = ny

    if (i === foldIdx && !folded) {
      const lx = cx - ri(2, 4)       // fold back to the left
      // Continue the vertical in the SAME direction as the turn we just made, so
      // the rightward return runs on a clear row and never re-crosses this riser.
      const dirV = Math.sign(ny - arriveY) || (ny < ROWS / 2 ? 1 : -1)
      let ny2 = ny + dirV * ri(3, 4)
      if (ny2 < 1 || ny2 > ROWS - 2) ny2 = ny - dirV * ri(3, 4)  // fall back the other way
      const nextCx = cols[i + 1] ?? (COLS - 1)
      const a = { cx, cy: y }, b = { cx: lx, cy: y }, c = { cx: lx, cy: ny2 }
      if (lx >= 1 && ny2 >= 1 && ny2 <= ROWS - 2 &&
          !collides(a, b) && !collides(b, c) && !collides(c, { cx: nextCx, cy: ny2 })) {
        commit(b)                    // leftward run
        commit(c)                    // vertical at the folded column
        y = ny2
        folded = true
      }
    }
  }
  // End AT the last in-bounds column so the city/castle is the terminus —
  // no road stub poking past it into the sidebar.
  commit({ cx: COLS - 1, cy: y })
  const endTile = { cx: COLS - 1, cy: y }

  const path = pts.map(t => tileCenter(t.cx, t.cy))

  // Scatter terrain features on non-path tiles.
  const terrain = new Map<string, TerrainType>()
  const tkey = (c: number, r: number) => `${c},${r}`
  // Keep the top row clear where the HUD sits: first 6 columns (life/gold/wave)
  // and the last 3 columns (settings cluster) get no scattered decorations.
  const hudBlocked = (cx: number, cy: number) => cy === 0 && (cx < 6 || cx >= COLS - 3)
  const free: Array<{ cx: number; cy: number }> = []
  for (let cy = 0; cy < ROWS; cy++)
    for (let cx = 0; cx < COLS; cx++)
      if (!tileSet.has(tkey(cx, cy)) && !hudBlocked(cx, cy)) free.push({ cx, cy })
  const shuffle = <T,>(a: T[]) => { for (let i = a.length - 1; i > 0; i--) { const j = ri(0, i);[a[i], a[j]] = [a[j], a[i]] } return a }

  const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]]
  const N8 = [...N4, [1, 1], [1, -1], [-1, 1], [-1, -1]]
  const turnSet = new Set(pts.map(p => tkey(p.cx, p.cy)))      // path waypoints (turn corners)
  // free tiles hugging the walkway (prime hero spots) and those beside a turn corner
  const pathAdj = shuffle(free.filter(t => N4.some(([dx, dy]) => tileSet.has(tkey(t.cx + dx, t.cy + dy)))))
  const nearTurn = shuffle(free.filter(t => N8.some(([dx, dy]) => turnSet.has(tkey(t.cx + dx, t.cy + dy)))))
  const rnd = shuffle([...free])

  // Place n tiles of `type`, drawing from the given pools in order, skipping used tiles.
  const place = (type: TerrainType, n: number, ...pools: Array<Array<{ cx: number; cy: number }>>) => {
    let placed = 0
    for (const pool of pools) {
      for (const t of pool) {
        if (placed >= n) return
        const k = tkey(t.cx, t.cy)
        if (terrain.has(k)) continue
        terrain.set(k, type); placed++
      }
    }
  }
  // 石頭 boulders (blocker): 10 total — 5 in the 九宮格 around turns, 5 fully random.
  place('mountain', 5, nearTurn, rnd)
  place('mountain', 5, rnd)
  // 沼澤 (blocker): 10 total — 5 hugging the walkway, 5 fully random.
  place('swamp', 5, pathAdj, rnd)
  place('swamp', 5, rnd)
  // Placeable buff tiles: 7 each, random.
  place('fort', 7, rnd)                          // 小城池: archer +20%
  place('bush', 7, rnd)                          // 草: mage +20%
  place('tree', 7, rnd)                          // 森林: warrior +20%

  return { path, tileSet, startTile, endTile, terrain }
}

export const HEROES: HeroDef[] = [
  {
    id: 'zhangfei',
    name: '張飛',
    title: '燕人猛將',
    color: 0xc0392b,
    cost: 100,
    description: '短程控場，命中時周圍敵人連環暈眩',
    ultimateName: '當陽怒吼',
    ultimateEnergyMax: 100,
    category: 'warrior',
    attackVisual: 'slash',
    levels: [
      { damage: 45,  range: 120, attackInterval: 1000, stunChance: 0.30, stunDuration: 900,  stunRadius: 45, upgradeCost: 140 },
      { damage: 72,  range: 129, attackInterval: 950,  stunChance: 0.33, stunDuration: 1050, stunRadius: 52, upgradeCost: 240 },
      { damage: 116, range: 138, attackInterval: 900,  stunChance: 0.36, stunDuration: 1200, stunRadius: 60, upgradeCost: 420 },
      { damage: 177, range: 149, attackInterval: 850,  stunChance: 0.40, stunDuration: 1400, stunRadius: 68, upgradeCost: 720 },
      { damage: 268, range: 160, attackInterval: 800,  stunChance: 0.45, stunDuration: 1600, stunRadius: 78, upgradeCost: 0 }
    ]
  },
  {
    id: 'huangzhong',
    name: '黃忠',
    title: '神箭將軍',
    color: 0xd4a017,
    cost: 150,
    description: '長射程火箭炮，落點範圍傷害',
    ultimateName: '萬箭齊發',
    ultimateEnergyMax: 120,
    category: 'archer',
    attackVisual: 'arrow',
    levels: [
      { damage: 30,  range: 310, attackInterval: 833, splashRadius: 46, upgradeCost: 200 },
      { damage: 48,  range: 326, attackInterval: 780, splashRadius: 52, upgradeCost: 320 },
      { damage: 77,  range: 343, attackInterval: 720, splashRadius: 58, upgradeCost: 520 },
      { damage: 117, range: 359, attackInterval: 670, splashRadius: 64, upgradeCost: 820 },
      { damage: 178, range: 381, attackInterval: 620, splashRadius: 72, upgradeCost: 0 }
    ]
  },
  {
    id: 'xiahouyuan',
    name: '夏侯淵',
    title: '虎步關右',
    color: 0x6c5ce7,
    cost: 120,
    description: '連弩穿透：最多穿 4 敵，傷害遞減 100/70/40/10%',
    ultimateName: '百步穿楊',
    ultimateEnergyMax: 110,
    category: 'archer',
    attackVisual: 'arrow',
    // 普攻穿透每命中一敵，15% 機率附加「破甲」(+30% 受擊傷害，時長比照諸葛)；不疊加、只重置時間。
    levels: [
      { damage: 30,  range: 270, attackInterval: 769, piercing: true, piercingFalloff: [1, 0.7, 0.4, 0.1], shockChance: 0.15, shockDuration: 2400, shockBonus: 0.30, upgradeCost: 180 },
      { damage: 48,  range: 285, attackInterval: 711, piercing: true, piercingFalloff: [1, 0.7, 0.4, 0.1], shockChance: 0.15, shockDuration: 2600, shockBonus: 0.30, upgradeCost: 300 },
      { damage: 77,  range: 299, attackInterval: 656, piercing: true, piercingFalloff: [1, 0.7, 0.4, 0.1], shockChance: 0.15, shockDuration: 2800, shockBonus: 0.30, upgradeCost: 500 },
      { damage: 117, range: 314, attackInterval: 610, piercing: true, piercingFalloff: [1, 0.75, 0.5, 0.25], shockChance: 0.15, shockDuration: 3100, shockBonus: 0.30, upgradeCost: 800 },
      { damage: 178, range: 332, attackInterval: 563, piercing: true, piercingFalloff: [1, 0.8, 0.6, 0.4], shockChance: 0.15, shockDuration: 3400, shockBonus: 0.30, upgradeCost: 0 }
    ]
  },
  {
    id: 'zhugeliang',
    name: '諸葛亮',
    title: '臥龍軍師',
    color: 0x55aaff,
    cost: 250,
    description: '雷電彈跳，連鎖多敵並造成 shock 破甲',
    ultimateName: '五雷轟頂',
    ultimateEnergyMax: 130,
    category: 'mage',
    attackVisual: 'bolt',
    levels: [
      // 電痛/久/範圍仍保留，但傷害與鏈數比上一版略降一點點
      { damage: 28,  range: 200, attackInterval: 1000, chainCount: 3, chainRange: 115, chainFalloff: 0.72, stunChance: 0.20, stunDuration: 700, shockDuration: 2400, shockBonus: 0.30, upgradeCost: 325 },
      { damage: 44,  range: 210, attackInterval: 940,  chainCount: 3, chainRange: 125, chainFalloff: 0.72, stunChance: 0.22, stunDuration: 800, shockDuration: 2600, shockBonus: 0.30, upgradeCost: 500 },
      { damage: 69,  range: 220, attackInterval: 880,  chainCount: 4, chainRange: 138, chainFalloff: 0.75, stunChance: 0.24, stunDuration: 900, shockDuration: 2800, shockBonus: 0.30, upgradeCost: 800 },
      { damage: 107, range: 230, attackInterval: 820,  chainCount: 4, chainRange: 152, chainFalloff: 0.77, stunChance: 0.26, stunDuration: 1000, shockDuration: 3100, shockBonus: 0.30, upgradeCost: 1250 },
      { damage: 163, range: 240, attackInterval: 760,  chainCount: 5, chainRange: 166, chainFalloff: 0.80, stunChance: 0.30, stunDuration: 1100, shockDuration: 3400, shockBonus: 0.30, upgradeCost: 0 }
    ]
  },
  {
    id: 'zhouyu',
    name: '周瑜',
    title: '美周郎',
    color: 0xff8833,
    cost: 250,
    description: '火焰範圍攻擊，留下燃燒（受護甲影響）',
    ultimateName: '火燒赤壁',
    ultimateEnergyMax: 120,
    category: 'mage',
    attackVisual: 'fireball',
    levels: [
      { damage: 26,  range: 170, attackInterval: 1000, splashRadius: 48, burnDps: 14, burnDuration: 3000, upgradeCost: 300 },
      { damage: 41,  range: 180, attackInterval: 950,  splashRadius: 54, burnDps: 22, burnDuration: 3200, upgradeCost: 475 },
      { damage: 66,  range: 190, attackInterval: 900,  splashRadius: 60, burnDps: 34, burnDuration: 3500, upgradeCost: 750 },
      { damage: 104, range: 200, attackInterval: 850,  splashRadius: 66, burnDps: 52, burnDuration: 3800, upgradeCost: 1190 },
      { damage: 160, range: 210, attackInterval: 800,  splashRadius: 74, burnDps: 78, burnDuration: 4000, upgradeCost: 0 }
    ]
  },
  {
    id: 'dianwei',
    name: '典韋',
    title: '古之惡來',
    color: 0xa83a18,
    cost: 100,
    description: '極速單體連擊，鎖定同一目標猛攻',
    ultimateName: '神鬼亂舞',
    ultimateEnergyMax: 100,
    category: 'warrior',
    attackVisual: 'slash',
    levels: [
      // 攻速 2.5/s (400ms) 起、傷害高、純單體、不再切換目標
      { damage: 48,  range: 150, attackInterval: 400, upgradeCost: 150 },
      { damage: 76,  range: 160, attackInterval: 360, upgradeCost: 250 },
      { damage: 120, range: 170, attackInterval: 330, upgradeCost: 430 },
      { damage: 184, range: 180, attackInterval: 300, upgradeCost: 720 },
      { damage: 281, range: 190, attackInterval: 270, upgradeCost: 0 }
    ]
  },
  {
    id: 'liuye',
    name: '劉曄',
    title: '計破土山',
    color: 0xd9962e,
    cost: 220,
    description: '投石車超遠程拋射，落地範圍傷害；攻高攻速慢',
    ultimateName: '炬石煉獄',
    ultimateEnergyMax: 140,
    category: 'siege',
    attackVisual: 'lob',
    levels: [
      { damage: 78,  range: 330, attackInterval: 2000, splashRadius: 38, upgradeCost: 300 },
      { damage: 124, range: 340, attackInterval: 1860, splashRadius: 43, upgradeCost: 480 },
      { damage: 197, range: 350, attackInterval: 1720, splashRadius: 48, upgradeCost: 760 },
      { damage: 312, range: 360, attackInterval: 1580, splashRadius: 54, upgradeCost: 1200 },
      { damage: 494, range: 370, attackInterval: 1440, splashRadius: 60, upgradeCost: 0 }
    ]
  },
  {
    id: 'pangtong',
    name: '龐統',
    title: '鳳雛軍師',
    color: 0x8f9b46,
    cost: 220,
    description: '投石車近程速射，落地範圍傷害',
    ultimateName: '連環落石',
    ultimateEnergyMax: 120,
    category: 'siege',
    attackVisual: 'lob',
    levels: [
      { damage: 63,  range: 250, attackInterval: 1429, splashRadius: 38, upgradeCost: 300 },
      { damage: 99,  range: 260, attackInterval: 1326, splashRadius: 43, upgradeCost: 480 },
      { damage: 158, range: 270, attackInterval: 1223, splashRadius: 48, upgradeCost: 760 },
      { damage: 239, range: 280, attackInterval: 1120, splashRadius: 54, upgradeCost: 1200 },
      { damage: 360, range: 290, attackInterval: 1017, splashRadius: 60, upgradeCost: 0 }
    ]
  },
  {
    id: 'taishici',
    name: '太史慈',
    title: '篤烈之士',
    color: 0xc0392b,
    cost: 150,
    description: '精準弓手：普攻緩速、疊兩層即冰凍；大招專狙 boss',
    ultimateName: '精準射擊',
    ultimateEnergyMax: 120,
    category: 'archer',
    attackVisual: 'arrow',
    // 普攻：單體箭矢，命中緩速 30%／3s；同一目標疊 2 層緩速→冰凍 1s（同郭嘉機制）。
    // 攻速固定 1.3/s (769ms)，緩速數值固定，升級主要成長傷害與射程。
    levels: [
      { damage: 30,  range: 290, attackInterval: 714, slowFactor: 0.7, slowDuration: 3000, upgradeCost: 200 },
      { damage: 48,  range: 302, attackInterval: 678, slowFactor: 0.7, slowDuration: 3000, upgradeCost: 330 },
      { damage: 77,  range: 314, attackInterval: 641, slowFactor: 0.7, slowDuration: 3000, upgradeCost: 540 },
      { damage: 118, range: 327, attackInterval: 604, slowFactor: 0.7, slowDuration: 3000, upgradeCost: 850 },
      { damage: 180, range: 340, attackInterval: 566, slowFactor: 0.7, slowDuration: 3000, upgradeCost: 0 }
    ]
  },
  {
    id: 'guojia',
    name: '郭嘉',
    title: '鬼才謀士',
    color: 0x5ad0e0,
    cost: 220,
    description: '極小範圍冰霜緩速，疊兩層即冰凍敵人',
    ultimateName: '算無遺策',
    ultimateEnergyMax: 130,
    category: 'mage',
    attackVisual: 'frost',
    levels: [
      // 普攻：30% 緩速 2s，小範圍；疊 2 層 → 冰凍(暈) 1s
      { damage: 24,  range: 180, attackInterval: 909, splashRadius: 36, slowFactor: 0.7, slowDuration: 2000, upgradeCost: 275 },
      { damage: 38,  range: 190, attackInterval: 864, splashRadius: 42, slowFactor: 0.7, slowDuration: 2000, upgradeCost: 430 },
      { damage: 62,  range: 200, attackInterval: 818, splashRadius: 48, slowFactor: 0.65, slowDuration: 2200, upgradeCost: 680 },
      { damage: 98,  range: 210, attackInterval: 773, splashRadius: 54, slowFactor: 0.65, slowDuration: 2400, upgradeCost: 1080 },
      { damage: 151, range: 220, attackInterval: 727, splashRadius: 62, slowFactor: 0.6,  slowDuration: 2600, upgradeCost: 0 }
    ]
  }
]

export const ENEMIES: Record<string, EnemyDef> = {
  footman:    { id: 'footman',    name: '步兵',   color: 0x95a5a6, hp: 150,  armor: 2,  speed: 50, reward: 7,  radius: 14 },
  cavalry:    { id: 'cavalry',    name: '騎兵',   color: 0xe67e22, hp: 90,   armor: 4,  speed: 95, reward: 10, radius: 13 },
  heavy:      { id: 'heavy',      name: '重裝兵', color: 0x2c3e50, hp: 420,  armor: 18, speed: 22, reward: 20, radius: 19 },
  healer:     { id: 'healer',     name: '治療兵', color: 0x27ae60, hp: 130,  armor: 4,  speed: 30, reward: 8,  radius: 14,
                healPerTick: 30, healInterval: 2000, healRadius: 95 },
  xiahuxiong: { id: 'xiahuxiong', name: '華雄',   color: 0x2e6db0, hp: 500, armor: 6,  speed: 38, reward: 45, radius: 32, tag: 'MiniBoss', rigScale: 0.6 },
  lubu:       { id: 'lubu',       name: '呂布',   color: 0xd4302a, hp: 850, armor: 9,  speed: 40, reward: 80, radius: 40, tag: 'Boss', rigScale: 0.6 }
}

// 30-wave campaign. HP/armor scale automatically per wave (see WAVE_*_GROWTH).
export const WAVES: Wave[] = [
  // Act 1 — 步兵潮 (1-5)
  { preDelay: 1500, entries: [{ enemy: 'footman', count: 8,  spacing: 700 }] },
  { preDelay: 1200, entries: [{ enemy: 'footman', count: 12, spacing: 650 }] },
  { preDelay: 1200, entries: [{ enemy: 'footman', count: 10, spacing: 600 }, { enemy: 'cavalry', count: 4, spacing: 500 }] },
  { preDelay: 1200, entries: [{ enemy: 'cavalry', count: 10, spacing: 450 }] },
  { preDelay: 1200, entries: [{ enemy: 'footman', count: 14, spacing: 500 }, { enemy: 'heavy', count: 1, spacing: 0 }] },

  // Act 2 — 兵種混合 (6-10)
  { preDelay: 1200, entries: [{ enemy: 'cavalry', count: 8, spacing: 400 }, { enemy: 'heavy', count: 2, spacing: 1200 }] },
  { preDelay: 1200, entries: [{ enemy: 'footman', count: 12, spacing: 450 }, { enemy: 'healer', count: 1, spacing: 0 }, { enemy: 'cavalry', count: 6, spacing: 400 }] },
  { preDelay: 1200, entries: [{ enemy: 'heavy', count: 3, spacing: 1000 }, { enemy: 'healer', count: 1, spacing: 0 }, { enemy: 'footman', count: 10, spacing: 450 }] },
  { preDelay: 1200, entries: [{ enemy: 'cavalry', count: 16, spacing: 320 }] },
  { preDelay: 1500, entries: [{ enemy: 'xiahuxiong', count: 1, spacing: 0 }, { enemy: 'footman', count: 10, spacing: 450 }] },

  // Act 3 — 重裝與治療 (11-15)
  { preDelay: 1200, entries: [{ enemy: 'heavy', count: 4, spacing: 900 }, { enemy: 'healer', count: 2, spacing: 700 }] },
  { preDelay: 1200, entries: [{ enemy: 'footman', count: 18, spacing: 350 }, { enemy: 'healer', count: 2, spacing: 800 }] },
  { preDelay: 1200, entries: [{ enemy: 'cavalry', count: 14, spacing: 320 }, { enemy: 'heavy', count: 3, spacing: 900 }] },
  { preDelay: 1500, entries: [{ enemy: 'xiahuxiong', count: 1, spacing: 0 }, { enemy: 'cavalry', count: 12, spacing: 350 }, { enemy: 'healer', count: 1, spacing: 0 }] },
  { preDelay: 1200, entries: [{ enemy: 'heavy', count: 6, spacing: 800 }, { enemy: 'healer', count: 2, spacing: 600 }] },

  // Act 4 — 大軍壓境 (16-20)
  { preDelay: 1200, entries: [{ enemy: 'footman', count: 24, spacing: 300 }, { enemy: 'heavy', count: 4, spacing: 800 }] },
  { preDelay: 1200, entries: [{ enemy: 'cavalry', count: 20, spacing: 280 }, { enemy: 'healer', count: 2, spacing: 700 }] },
  { preDelay: 1500, entries: [{ enemy: 'xiahuxiong', count: 2, spacing: 1800 }, { enemy: 'cavalry', count: 12, spacing: 320 }] },
  { preDelay: 1200, entries: [{ enemy: 'heavy', count: 8, spacing: 700 }, { enemy: 'healer', count: 3, spacing: 600 }] },
  { preDelay: 1500, entries: [{ enemy: 'xiahuxiong', count: 1, spacing: 0 }, { enemy: 'footman', count: 20, spacing: 300 }, { enemy: 'heavy', count: 3, spacing: 900 }] },

  // Act 5 — 群雄並起 (21-25)
  { preDelay: 1200, entries: [{ enemy: 'cavalry', count: 24, spacing: 250 }, { enemy: 'healer', count: 3, spacing: 600 }] },
  { preDelay: 1200, entries: [{ enemy: 'heavy', count: 10, spacing: 650 }, { enemy: 'healer', count: 3, spacing: 600 }] },
  { preDelay: 1500, entries: [{ enemy: 'xiahuxiong', count: 2, spacing: 1500 }, { enemy: 'cavalry', count: 16, spacing: 280 }, { enemy: 'healer', count: 2, spacing: 700 }] },
  { preDelay: 1200, entries: [{ enemy: 'footman', count: 30, spacing: 250 }, { enemy: 'heavy', count: 6, spacing: 700 }] },
  { preDelay: 1800, entries: [{ enemy: 'lubu', count: 1, spacing: 0 }, { enemy: 'heavy', count: 4, spacing: 800 }] },

  // Act 6 — 終局 (26-30)
  { preDelay: 1200, entries: [{ enemy: 'cavalry', count: 28, spacing: 230 }, { enemy: 'healer', count: 4, spacing: 550 }] },
  { preDelay: 1500, entries: [{ enemy: 'xiahuxiong', count: 3, spacing: 1300 }, { enemy: 'heavy', count: 6, spacing: 700 }, { enemy: 'healer', count: 3, spacing: 600 }] },
  { preDelay: 1200, entries: [{ enemy: 'heavy', count: 12, spacing: 550 }, { enemy: 'healer', count: 4, spacing: 500 }, { enemy: 'cavalry', count: 12, spacing: 280 }] },
  { preDelay: 1800, entries: [{ enemy: 'lubu', count: 1, spacing: 0 }, { enemy: 'xiahuxiong', count: 2, spacing: 1500 }, { enemy: 'cavalry', count: 16, spacing: 260 }] },
  { preDelay: 2000, entries: [{ enemy: 'lubu', count: 2, spacing: 4000 }, { enemy: 'xiahuxiong', count: 2, spacing: 2000 }, { enemy: 'heavy', count: 8, spacing: 600 }, { enemy: 'healer', count: 4, spacing: 500 }] }
]
