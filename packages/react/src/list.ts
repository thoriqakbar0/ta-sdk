import type { ListOperation } from './operation.ts'
import { isDenied, knownProblem, type Problem } from './problem.ts'
import type { SessionReader } from './session.ts'
import { State } from './state.ts'

export interface ListState {
  readonly items: ReadonlyArray<any> | undefined
  readonly problem: Problem | undefined
  readonly hasMore: boolean
  /** An error that is no answer of the app. The hook throws it while drawing. */
  readonly thrown?: { readonly error: unknown }
}

export const nothingYet: ListState = { items: undefined, problem: undefined, hasMore: false }

/** The answer to one question, for every component that asks it. */
export class List {
  readonly state = new State<ListState>(nothingYet)
  /** Resolves when the newest reading ends, whatever came of it. It never rejects. */
  latest: Promise<void> = Promise.resolve()
  readonly #operation: ListOperation
  readonly #query: object
  readonly #session: SessionReader
  #newest = 0
  #isReading = false
  /** Pages on the screen, and how many there should be after the next answer. */
  #shown = 0
  #wanted = 1
  #next: string | undefined

  constructor(operation: ListOperation, query: object, session: SessionReader) {
    this.#operation = operation
    this.#query = query
    this.#session = session
  }

  /** Reads every page on the screen again. An answer that is still on its way no longer counts. */
  read(): void {
    this.latest = this.#load([], 0, undefined)
  }

  /** Adds one page. While that page is on its way, asking again changes nothing. */
  readonly more = (): void => {
    const { items = [], hasMore } = this.state.get()
    if (!hasMore) return
    this.#wanted = this.#shown + 1
    // A reading that is busy anyway goes on to the new page by itself.
    if (!this.#isReading) this.latest = this.#load(items, this.#shown, this.#next)
  }

  /** Drops everything that was read, for when somebody else is logged in. */
  forget(): void {
    this.#shown = 0
    this.#wanted = 1
    this.state.set(nothingYet)
    this.read()
  }

  async #load(before: ReadonlyArray<unknown>, pagesBefore: number, from: string | undefined) {
    const turn = ++this.#newest
    const { asked } = this.#session
    this.#isReading = true
    const items = [...before]
    let pages = pagesBefore
    let after = from
    try {
      do {
        const page = await this.#page(after)
        if (turn !== this.#newest) return
        items.push(...page.items)
        after = page.nextCursor ?? undefined
        pages += 1
      } while (after !== undefined && pages < this.#wanted)
      this.#shown = pages
      this.#next = after
      this.state.set({ items, hasMore: after !== undefined, problem: undefined })
    } catch (error) {
      if (turn !== this.#newest) return
      const problem = knownProblem(error, 'read')
      if (after !== undefined && problem?.code === 'InvalidInput') {
        // The app no longer takes this cursor, as when the person lost a branch, so what was read before
        // may not be theirs any more. Only the first page can still be asked for.
        this.#session.checkAfter(asked)
        return this.forget()
      }
      if (problem && isDenied(problem)) {
        // What this person may no longer see does not stay on the screen.
        this.#shown = 0
        this.state.set({ ...nothingYet, problem })
        this.#session.checkAfter(asked)
      } else {
        const { items: shown, hasMore } = this.state.get()
        this.state.set({ items: shown, hasMore, problem, ...(problem ? {} : { thrown: { error } }) })
      }
    }
    this.#wanted = Math.max(1, this.#shown)
    this.#isReading = false
  }

  async #page(after: string | undefined) {
    try {
      return await this.#operation(after === undefined ? this.#query : { ...this.#query, after })
    } finally {
      // If somebody else turns out to be logged in, this answer is dropped before anyone sees it.
      await this.#session.settled
    }
  }
}
