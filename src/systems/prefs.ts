// Lightweight persisted UI preferences (separate from run modifiers/audio).
// Currently: whether enemy HP bars show their numeric value.
const K_HPNUM = 'td_hpnum'

// Default ON (numbers shown) — preserves the previous behaviour.
let hpNumbers = (() => { try { return localStorage.getItem(K_HPNUM) !== '0' } catch { return true } })()

export const prefs = {
  hpNumbers: () => hpNumbers,
  setHpNumbers(on: boolean) {
    hpNumbers = on
    try { localStorage.setItem(K_HPNUM, on ? '1' : '0') } catch { /* ignore */ }
  },
  toggleHpNumbers(): boolean { this.setHpNumbers(!hpNumbers); return hpNumbers }
}
