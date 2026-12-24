import type { ListState } from './list.ts'
import type { Change, Model } from './model.ts'
import type { Operation } from './operation.ts'
import type { Question, Screen } from './screen.ts'

/** What a role in a branch leaves of a change: its place may not be emptied, and not every one may move a record. */
const inBranch = (change: Change, link: string, mayMove: boolean): Change | undefined => {
  // Always the same place, or none. No role in a branch can be sure to have it.
  if (link in change.sets) return undefined
  const place = change.inputs.find(({ name }) => name === link)
  // A new record that nobody can say the place of would be in no branch.
  if (!place) return change.key === 'create' ? undefined : change
  if (mayMove) {
    const needed = { ...place, nullable: false, required: place.required || change.key === 'create' }
    return { ...change, inputs: change.inputs.map((input) => (input === place ? needed : input)) }
  }
  const inputs = change.inputs.filter((input) => input !== place)
  return place.required || inputs.length === 0 ? undefined : { ...change, inputs }
}

/** The model with what `keep` leaves of each change. */
const withChanges = (model: Model, keep: (change: Change) => Change | undefined): Model => {
  const each = (changes: ReadonlyArray<Change>) => changes.flatMap((change) => keep(change) ?? [])
  return {
    ...model,
    create: model.create && keep(model.create),
    forms: each(model.forms),
    actions: each(model.actions),
    remove: model.remove && keep(model.remove),
  }
}

/** The same model with only what may be offered somewhere, or nothing when its records may not be read. */
export const offeredSomewhere = (model: Model, screen: Screen): Model | undefined => {
  const { list, within } = model
  // Who may list may count and add up: `CountDeal` and `AggregateDeal` need the grant `ListDeal`.
  const mayList = within ? screen.isAllowed(list) : screen.heldIn(list) === 'everywhere'
  if (!mayList) return undefined
  return withChanges(model, (change) => {
    if (screen.heldIn(change.operation) === 'everywhere') return change
    return within && screen.isAllowed(change.operation) ? inBranch(change, within.link, true) : undefined
  })
}

/** A record, or only the place of one, by what decides about it. */
export interface Spot {
  readonly id: unknown
  /** The value of the link that decides, such as the ID of the unit of a project. */
  readonly place: unknown
}

export const spotOf = ({ within }: Model, record: object): Spot => {
  const values = record as Readonly<Record<string, unknown>>
  return { id: values['id'], place: within && values[within.link] }
}

interface Found {
  /** For each branch that was asked about: itself and everything below it, as far as it is read. */
  readonly places: ReadonlyMap<string, ReadonlySet<unknown>>
  readonly thrown?: { readonly error: unknown } | undefined
}

/** Reads every record below some branches, for all components that ask, and page by page. */
class Below {
  readonly #branches: ReadonlyArray<string>
  readonly #questions: ReadonlyArray<Question>
  #answers: ReadonlyArray<unknown> = []
  #found: Found

  constructor(screen: Screen, { within }: Model, branches: ReadonlyArray<string>) {
    const { list, parent = '' } = within?.tree ?? {}
    const isReadable = list !== undefined && screen.isAllowed(list)
    this.#branches = branches
    this.#questions = isReadable
      ? branches.map((branch) => screen.question(list, { where: { [parent]: { within: branch } }, limit: 250 }))
      : []
    this.#found = { places: this.#placesIn([]) }
  }

  readonly get = (): Found => {
    const states = this.#questions.map((question) => question.get())
    const answers = states.flatMap(({ items, thrown }) => [items, thrown])
    if (answers.some((answer, at) => answer !== this.#answers[at])) {
      this.#answers = answers
      this.#found = { places: this.#placesIn(states), thrown: states.find(({ thrown }) => thrown)?.thrown }
    }
    return this.#found
  }

  /** Apart for each branch, because a role in one gives nothing in the other. */
  #placesIn(states: ReadonlyArray<ListState>): Found['places'] {
    return new Map(
      this.#branches.map((branch, at) => {
        const { items = [] } = states[at] ?? {}
        return [branch, new Set([branch, ...items.map(({ id }) => id)])]
      }),
    )
  }

  readonly watch = (watcher: () => void): (() => void) => {
    const leaves = this.#questions.map((question) => {
      const goOn = () => {
        const { hasMore, problem } = question.get()
        // After a lost connection the next reading of the screen goes on.
        if (hasMore && !problem) question.more()
      }
      const leave = question.watch(() => {
        // The list is still ending the reading that told this, and takes no wish for more until then.
        queueMicrotask(goOn)
        watcher()
      })
      goOn()
      return leave
    })
    return () => leaves.forEach((leave) => leave())
  }
}

/** Yes, no, or the branches to look through first. */
type Answer = boolean | ReadonlyArray<string>

/** What one person may do to one record. The answers stay the same until the session or the record changes. */
export class Offer {
  readonly below: Below
  readonly #screen: Screen
  readonly #model: Model
  readonly #spot: Spot

  constructor(screen: Screen, model: Model, spot: Spot) {
    this.#screen = screen
    this.#model = model
    this.#spot = spot
    const changes = [model.create, ...model.forms, ...model.actions, model.remove]
    const answers = changes.flatMap((change) =>
      change ? [this.#mayRun(change.operation), this.#mayPlace(change.operation)] : [],
    )
    const toRead = new Set(answers.flatMap((answer) => (typeof answer === 'boolean' ? [] : answer)))
    this.below = new Below(screen, model, [...toRead])
  }

  /** The model with what may be done to this record, as far as `found` tells. */
  in({ places }: Found): Model {
    const { within } = this.#model
    const { place } = this.#spot
    const isYes = (answer: Answer) =>
      typeof answer === 'boolean' ? answer : answer.some((branch) => places.get(branch)?.has(place))
    return withChanges(this.#model, (change) => {
      const { key, operation } = change
      if (this.#screen.heldIn(operation) === 'everywhere') return change
      if (!within) return undefined
      const mayPlace = isYes(this.#mayPlace(operation))
      // A new record is not there yet, and one that goes leaves its place.
      const isAboutPlace = key === 'create' || change === this.#model.remove
      const mayRun = isAboutPlace ? mayPlace : isYes(this.#mayRun(operation))
      return mayRun ? inBranch(change, within.link, mayPlace) : undefined
    })
  }

  /** Whether the record is at the top of a branch that holds the operation, or below it. */
  #mayRun(operation: Operation): Answer {
    const held = this.#screen.heldIn(operation)
    if (held === 'everywhere') return true
    return held.includes(this.#spot.id as string) || this.#mayPlace(operation)
  }

  /** Whether the place of the record is in such a branch. The place of the top itself is not. */
  #mayPlace(operation: Operation): Answer {
    const { id, place } = this.#spot
    const held = this.#screen.heldIn(operation)
    if (held === 'everywhere') return true
    if (held.length === 0 || !this.#model.within || !place) return false
    if (held.includes(place as string)) return true
    // The place of the only branch that holds it is above that branch.
    const isTop = held.includes(id as string)
    if (isTop && held.length === 1) return false
    // Whoever sees these only through such branches sees none that they do not reach. A place alone may come
    // from either list: a unit they see, or the unit of a project they see.
    const { list, within } = this.#model
    const lists = id === undefined && within.tree ? [list, within.tree.list] : [list]
    const isSeenThroughThem = lists.every((one) => {
      const seenIn = this.#screen.heldIn(one)
      return seenIn !== 'everywhere' && seenIn.every((branch) => held.includes(branch))
    })
    return isSeenThroughThem && !isTop ? true : held
  }
}
