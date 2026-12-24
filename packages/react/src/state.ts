/** One value that components can watch, in the form `useSyncExternalStore` wants. */
export class State<T> {
  #now: T
  readonly #watchers = new Set<() => void>()

  constructor(first: T) {
    this.#now = first
  }

  readonly get = (): T => this.#now

  readonly set = (next: T): void => {
    this.#now = next
    for (const watcher of [...this.#watchers]) watcher()
  }

  readonly watch = (watcher: () => void): (() => void) => {
    this.#watchers.add(watcher)
    return () => void this.#watchers.delete(watcher)
  }

  get isWatched(): boolean {
    return this.#watchers.size > 0
  }
}
