// Shared asset URL maps + texture-key helpers, used by both GameScene and
// MenuScene so the portrait/enemy art is declared in one place.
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

export const PORTRAIT_URLS: Record<string, string> = {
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

export const ENEMY_URLS: Record<string, string> = {
  footman: footmanUrl,
  cavalry: cavalryUrl,
  heavy: heavyUrl,
  healer: healerUrl,
  xiahuxiong: xiahuxiongUrl,
  lubu: lubuUrl
}

export const portraitKey = (id: string) => `portrait_${id}`
export const enemyKey = (id: string) => `enemy_${id}`
