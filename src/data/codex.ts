// Content for the 遊戲介紹 popup (英雄 / 敵人 / 狀態) and the 更新內容 popup.
// Kept as plain data so future abilities (藤甲兵、華雄護盾、呂布減傷…) only need a
// data edit, not UI changes.
import type { HeroId, EnemyId } from '../types'

export interface HeroCodexEntry {
  id: HeroId
  /** Non-status signature traits, shown as short bullets. */
  traits: string[]
  usage: string
  synergy: string
  place: string
}

// Display order matches the in-game roster.
export const HERO_CODEX: HeroCodexEntry[] = [
  {
    id: 'zhangfei',
    traits: ['近戰高傷', '命中機率讓目標周圍小範圍「連環暈眩」'],
    usage: '擺在路徑轉角或必經瓶頸的前排，靠連環暈把整團卡住。',
    synergy: '配黃忠、周瑜等範圍輸出，趁敵群被暈時集中清場。',
    place: '森林地形 +20% 傷害。'
  },
  {
    id: 'dianwei',
    traits: ['極速單體連擊', '鎖定同一目標猛攻、不換目標'],
    usage: '單體 DPS 之王，讓他站在魔王與重裝的必經點，專咬硬目標。',
    synergy: '搭配諸葛亮破甲、郭嘉冰凍，把大血量單位定住後由他收割。',
    place: '森林地形 +20% 傷害。'
  },
  {
    id: 'xiahouyuan',
    traits: ['連弩直線穿透最多 4 敵', '傷害遞減 100/70/40/10%', '每命中一敵 20% 機率附加破甲（+30%）'],
    usage: '面向長直線路段擺放，一次貫穿一整排敵兵。',
    synergy: '對付騎兵潮、步兵潮特別有效；與黃忠分擔前後段火力。',
    place: '小城池地形 +20% 傷害。'
  },
  {
    id: 'huangzhong',
    traits: ['超長射程', '落點範圍傷害（中心全傷、邊緣衰減）'],
    usage: '全場火力核心，射程幾乎覆蓋整張地圖，放中央輻射四方。',
    synergy: '前排交給張飛/郭嘉控場，他負責遠端持續清群。',
    place: '小城池地形 +20% 傷害。'
  },
  {
    id: 'taishici',
    traits: ['普攻緩速 30%／3s、疊兩層即冰凍', '打控場中目標普攻 ×1.6', '大招專狙最靠近主堡的 boss'],
    usage: '緩速／控場替補，專門針對 boss、兼帶清漏。',
    synergy: '與控場隊友同守一點時普攻大增；配破甲收割凍住的 boss。',
    place: '小城池地形 +20% 傷害。'
  },
  {
    id: 'guojia',
    traits: ['小範圍冰霜緩速', '同一敵疊兩層即「冰凍」（暈住）'],
    usage: '控場核心：把敵人緩速、凍結在你的集火區裡。',
    synergy: '與劉曄、諸葛亮、典韋等高傷單位組合，凍住後一波帶走。',
    place: '草叢地形 +20% 傷害。'
  },
  {
    id: 'zhouyu',
    traits: ['火焰範圍攻擊', '留下「燃燒」持續傷害（受護甲影響）'],
    usage: '清雜兵潮效率極高，範圍加燃燒能大面積削血。',
    synergy: '對高護甲的重裝燃燒效果差，交給拋投或破甲後的隊友。',
    place: '草叢地形 +20% 傷害。'
  },
  {
    id: 'zhugeliang',
    traits: ['雷電彈跳連鎖最多 5 敵', '附加「破甲」使目標受擊 +30% 傷害'],
    usage: '團隊增傷樞紐——被他電過的敵人，全隊打起來都更痛。',
    synergy: '先由諸葛破甲，再讓典韋/劉曄/黃忠傾瀉傷害，效益最大。',
    place: '草叢地形 +20% 傷害。'
  },
  {
    id: 'liuye',
    traits: ['投石車超遠程拋射', '落地範圍內傷害「不衰減」', '攻高、攻速慢'],
    usage: '剋密集敵群與高防重裝，單發爆發極高。',
    synergy: '需要控場英雄把敵人聚在落點；配郭嘉冰凍最穩。',
    place: '唯一可放置於「石頭」地形（但無地形加成）。'
  },
  {
    id: 'pangtong',
    traits: ['投石車近程速射版', '落地範圍內傷害不衰減'],
    usage: '射速比劉曄快，補足拋投火力的射擊空窗。',
    synergy: '與劉曄前後接力，維持範圍傷害不間斷。',
    place: '唯一可放置於「石頭」地形（但無地形加成）。'
  }
]

export interface EnemyCodexEntry {
  id: EnemyId
  traits: string[]
  desc: string
  /** Short one-line advice shown on the boss-arrival popup's「建議」row. */
  advice?: string
}

export const ENEMY_CODEX: EnemyCodexEntry[] = [
  { id: 'footman', traits: ['基礎兵種'], desc: '血量普通、僅微量護甲，成群結隊出現。任何範圍攻擊都能有效清理。' },
  { id: 'cavalry', traits: ['高速', '低血'], desc: '移速快、血量薄，容易衝破防線。用緩速/暈眩控住，或以高攻速單體攔截。' },
  { id: 'heavy', traits: ['高血', '高護甲', '極慢'], desc: '護甲會大幅削減普通傷害。改用拋投（劉曄/龐統）或破甲後的高傷法師擊殺。' },
  { id: 'healer', traits: ['治療光環'], desc: '定期治療周圍友軍、拖長戰線。應優先點掉，或用穿透/範圍把它連同友軍一起打。' },
  { id: 'xiahuxiong', traits: ['精英', '護盾', '衝刺'],
    desc: '頑強勇武：每 10 秒為自己套上 10% 最大生命的白色護盾，並短暫加速。',
    advice: '用高爆發單體或破甲後集火速拆護盾；緩速／冰凍可壓制它的加速。' },
  { id: 'lubu', traits: ['魔王', '紅盾減傷'],
    desc: '戰神無雙：每 10 秒開啟持續 5 秒的紅色護盾，期間弓手與拋投對它的傷害減半。',
    advice: '用戰士或法師集火即可；若有弓手／拋投，待紅盾消失再開大招。' }
]

export interface StatusCodexEntry {
  name: string
  icon: string
  color: string
  effect: string
  sources: string
}

export const STATUS_CODEX: StatusCodexEntry[] = [
  { name: '暈眩', icon: '★', color: '#ffd11a', effect: '敵人完全停止移動一段時間，無法前進。', sources: '張飛（命中機率小範圍連環暈）、諸葛亮（機率）、郭嘉（冰凍）' },
  { name: '緩速', icon: '❄', color: '#6cc8ff', effect: '敵人移動速度下降。', sources: '郭嘉（冰霜普攻）、太史慈（普攻）' },
  { name: '冰凍', icon: '❄★', color: '#bfefff', effect: '郭嘉專屬：對已被緩速的敵人再疊一層，立即冰凍（等同暈眩約 1 秒）。', sources: '郭嘉（疊兩層緩速觸發）' },
  { name: '燃燒', icon: '🔥', color: '#ff7733', effect: '每秒持續扣血，傷害會被護甲削減；對高護甲效果較差。', sources: '周瑜' },
  { name: '破甲', icon: '⚡', color: '#c8a8ff', effect: '被標記的敵人受到的所有傷害提升（+30%），全隊通用；不疊加，重複命中只重置時間。', sources: '諸葛亮（雷電命中附加）、夏侯淵（普攻 20% 機率）' }
]

export interface ChangelogEntry {
  version: string
  date: string
  changes: string[]
  future: string[]
  /** Optional「衷心希望得到的回饋」wishlist section. */
  feedback?: string[]
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: 'V1.0',
    date: '2026/07/13',
    changes: [
      '10 位可用武將：張飛、典韋、夏侯淵、黃忠、太史慈、郭嘉、周瑜、諸葛亮、劉曄、龐統',
      '三種難度模式：一般 / 困難 / 隨機（Roguelike）',
      '隨機模式：入場拉霸抽取「一懲一獎」，每過一關重抽一次',
      'Boss 大招：華雄「頑強勇武」護盾＋短暫加速、呂布「戰神無雙」紅盾減傷',
      '新增主選單、遊戲說明圖鑑（英雄／敵人／狀態）、更新內容頁'
    ],
    future: [
      '新增過關關卡制度',
      '英雄解鎖制度',
      '新增英雄、職業',
      '氣候因素調整'
    ],
    feedback: [
      '遊戲操作介面是否友善？是否有任何困惑的地方？',
      '遊戲平衡度與遊戲節奏是否合理？',
      '是否有增加遊戲耐玩度或想增加的機制建議？',
      '其它想法？'
    ]
  }
]
