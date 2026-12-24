import { List, type ListState, nothingYet } from './list.ts'
import { isClosedToBranches } from './model.ts'
import type { ListOperation, Operation } from './operation.ts'
import { SessionReader, type WhoAmI } from './session.ts'

export interface ScreenOptions {
  readonly whoAmI?: WhoAmI | undefined
  readonly logOut?: Pick<Operation, 'operation'> | undefined
  readonly alwaysAllowed?: ReadonlyArray<Pick<Operation, 'operation'>> | undefined
}

/**
 * The query as text, so that equal queries are one question. `JSON.stringify` alone writes
 * `NaN` as `null` and leaves `undefined` out, and would mix up questions that differ.
 */
const textOf = (query: object) =>
  JSON.stringify(query, function (this: Record<string, unknown>, key, value) {
    const raw = this[key]
    if (raw === undefined || typeof raw === 'number') return [typeof raw, String(raw)]
    // An invalid date arrives here as `null`, just like a real `null`.
    return value ?? [String(raw)]
  })

/** One question a component asks, ready for `useSyncExternalStore`. */
export interface Question {
  /** The query as text. Equal text is the same question. */
  readonly text: string
  readonly get: () => ListState
  readonly watch: (watcher: () => void) => () => void
  readonly more: () => void
}

/** Everything the components on the screen share: who is logged in, and the lists they show. */
export class Screen {
  readonly session: SessionReader
  readonly #alwaysAllowed: ReadonlySet<string>
  readonly #logOut: string | undefined
  // By the operation itself, because two APIs can both have a `ListDeal`.
  readonly #lists = new Map<ListOperation, Map<string, List>>()

  constructor({ whoAmI, logOut, alwaysAllowed = [] }: ScreenOptions = {}) {
    this.#logOut = logOut?.operation
    const always = logOut ? [logOut, ...alwaysAllowed] : alwaysAllowed
    this.#alwaysAllowed = new Set(always.map(({ operation }) => operation))
    this.session = new SessionReader(whoAmI, () => {
      for (const list of this.#allLists()) list.forget()
    })
  }

  /** Reads who is logged in and every list on the screen again. It never rejects. */
  readonly refresh = async (): Promise<void> => {
    void this.session.read()
    for (const list of this.#allLists()) list.read()
    // Another change may start newer readings meanwhile, and only those reach the screen.
    let waitedFor: ReadonlyArray<Promise<void>> = []
    let latest = this.#latest()
    while (latest.some((one) => !waitedFor.includes(one))) {
      await Promise.all(latest)
      waitedFor = latest
      latest = this.#latest()
    }
  }

  /** Shows what a finished operation changed. */
  async showResultOf({ operation }: Pick<Operation, 'operation'>): Promise<void> {
    // After a log out nothing stays, also when the connection is lost right after it.
    if (operation === this.#logOut) this.session.end()
    else await this.refresh()
  }

  /**
   * What the page may offer. The server decides again on every call. Held in one branch counts too,
   * because it opens the page. `Offer` tells for one record.
   */
  isAllowed(operation: Pick<Operation, 'operation'>): boolean {
    return this.heldIn(operation).length > 0
  }

  /** The branches in which this person may run it, or `everywhere`. */
  heldIn(called: Pick<Operation, 'operation'>): 'everywhere' | ReadonlyArray<string> {
    const { operation } = called
    const { session } = this.session.state.get()
    if (session.status === 'noLogin' || this.#alwaysAllowed.has(operation)) return 'everywhere'
    if (session.status !== 'loggedIn') return []
    const { grants, branches = [] } = session.me
    if (grants.includes(operation)) return 'everywhere'
    if (isClosedToBranches(called)) return []
    return branches.filter((branch) => branch.grants.includes(operation)).map(({ within }) => within)
  }

  /** Asks nothing yet. The first component that watches does, and the others share its answer. */
  question(operation: ListOperation, query: object): Question {
    const text = textOf(query)
    const find = () => this.#lists.get(operation)?.get(text)
    return {
      text,
      get: () => find()?.state.get() ?? nothingYet,
      more: () => find()?.more(),
      watch: (watcher) => {
        const found = find()
        const list = found ?? new List(operation, query, this.session)
        if (!found) this.#keep(operation, text, list)
        const leave = list.state.watch(watcher)
        if (!found) list.read()
        return () => {
          leave()
          // Strict mode leaves and comes back at once, so the list waits a moment before it goes.
          queueMicrotask(() => {
            if (!list.state.isWatched && find() === list) this.#drop(operation, text)
          })
        }
      },
    }
  }

  #latest() {
    return [this.session.settled, ...this.#allLists().map(({ latest }) => latest)]
  }

  #allLists() {
    return [...this.#lists.values()].flatMap((lists) => [...lists.values()])
  }

  #keep(operation: ListOperation, text: string, list: List) {
    const lists = this.#lists.get(operation) ?? new Map<string, List>()
    this.#lists.set(operation, lists.set(text, list))
  }

  #drop(operation: ListOperation, text: string) {
    const lists = this.#lists.get(operation)
    lists?.delete(text)
    if (lists?.size === 0) this.#lists.delete(operation)
  }
}
