export class SelectionHistory {
  private entries: string[]
  private index: number
  private deselected = false
  private readonly limit: number

  constructor(initialId: string, limit = 20) {
    this.entries = [initialId]
    this.index = 0
    this.limit = limit
  }

  record(id: string | null): void {
    this.deselected = id === null
    if (id === null) return
    if (this.entries[this.index] === id) return
    this.entries.splice(this.index + 1)
    this.entries.push(id)
    if (this.entries.length > this.limit) this.entries.splice(0, this.entries.length - this.limit)
    this.index = this.entries.length - 1
  }

  canGoBack(available: (id: string) => boolean): boolean {
    return this.find(-1, available) !== -1
  }

  canGoForward(available: (id: string) => boolean): boolean {
    return this.find(1, available) !== -1
  }

  peekBack(available: (id: string) => boolean): string | null {
    const destination = this.find(-1, available)
    return destination === -1 ? null : this.entries[destination]!
  }

  peekForward(available: (id: string) => boolean): string | null {
    const destination = this.find(1, available)
    return destination === -1 ? null : this.entries[destination]!
  }

  /** Every available object in one direction, nearest first, each listed once and never the selected one. */
  list(direction: 'back' | 'forward', available: (id: string) => boolean): string[] {
    const step = direction === 'back' ? -1 : 1
    const ids = new Set<string>()
    for (let candidate = this.start(step); candidate >= 0 && candidate < this.entries.length; candidate += step) {
      const id = this.entries[candidate]!
      if (available(id)) ids.add(id)
    }
    if (!this.deselected) ids.delete(this.entries[this.index]!)
    return [...ids]
  }

  /** Steps once, or to the nearest entry of `id` in that direction. */
  back(available: (id: string) => boolean, id?: string): string | null {
    return this.move(-1, available, id)
  }

  forward(available: (id: string) => boolean, id?: string): string | null {
    return this.move(1, available, id)
  }

  // After deselection, Back first restores the object at the current history position.
  private start(direction: -1 | 1): number {
    return direction === -1 && this.deselected ? this.index : this.index + direction
  }

  private find(direction: -1 | 1, available: (id: string) => boolean, id?: string): number {
    for (let candidate = this.start(direction); candidate >= 0 && candidate < this.entries.length; candidate += direction) {
      const entry = this.entries[candidate]!
      if (available(entry) && (id === undefined || entry === id)) return candidate
    }
    return -1
  }

  private move(direction: -1 | 1, available: (id: string) => boolean, id?: string): string | null {
    const destination = this.find(direction, available, id)
    if (destination === -1) return null
    this.index = destination
    this.deselected = false
    return this.entries[destination]!
  }
}
