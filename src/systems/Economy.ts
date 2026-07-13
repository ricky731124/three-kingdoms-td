type Listener = () => void

export class Economy {
  private listeners: Listener[] = []

  constructor(public gold: number, public life: number) {}

  onChange(l: Listener) { this.listeners.push(l) }
  private emit() { this.listeners.forEach(l => l()) }

  canAfford(n: number): boolean { return this.gold >= n }
  spend(n: number): boolean {
    if (this.gold < n) return false
    this.gold -= n
    this.emit()
    return true
  }
  earn(n: number) { this.gold += n; this.emit() }
  loseLife(n: number) { this.life = Math.max(0, this.life - n); this.emit() }
  get isDead(): boolean { return this.life <= 0 }
}
