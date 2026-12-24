import { Refused } from '@ta-sdk/interop/client'
import { knownProblem, type Problem } from './problem.ts'
import { State } from './state.ts'

/** What `whoAmI` has to give. Anything else in it, such as a name, is there for your pages. */
export interface SignedIn {
  /** The names of the operations this person may run, such as `WinDeal`. */
  readonly grants: ReadonlyArray<string>
  /** What they may run beside that, each only in one branch of the records. */
  readonly branches?: ReadonlyArray<{
    /** The ID of the record at the top of that branch. */
    readonly within: string
    readonly grants: ReadonlyArray<string>
  }>
}

/** Who is using the page, as far as it knows. */
export type Session<Me extends SignedIn = SignedIn> =
  /** This app has no log in. */
  | { readonly status: 'noLogin' }
  /** The first answer is still on its way. */
  | { readonly status: 'checking' }
  | { readonly status: 'loggedIn'; readonly me: Me }
  | { readonly status: 'loggedOut' }
  /** The first question got no answer, so nobody can tell. */
  | { readonly status: 'unknown'; readonly problem: Problem }

/**
 * Gives who is logged in, such as `account.WhoAmI` of `@ta-sdk/auth`. When that is nobody,
 * it gives `null`, or is refused with the code `NotLoggedIn`.
 */
export type WhoAmI = () => Promise<SignedIn | null | undefined>

/** `thrown` holds an error that is no answer of the app. The provider throws it while drawing. */
export interface SessionState {
  readonly session: Session
  readonly thrown?: { readonly error: unknown }
}

/** Differs when somebody else is logged in, or the same person may do other things. */
const meIn = (session: Session) =>
  session.status === 'loggedIn' ? JSON.stringify(session.me) : session.status
const isKnown = ({ status }: Session) => status === 'loggedIn' || status === 'loggedOut'

export class SessionReader {
  readonly state: State<SessionState>
  /** Resolves when the newest question about who is logged in has its answer. It never rejects. */
  settled: Promise<void> = Promise.resolve()
  readonly #whoAmI: WhoAmI | undefined
  readonly #onOther: () => void
  #newest = 0

  /** `onOther` runs when somebody else is logged in than before, or the same person may do other things. */
  constructor(whoAmI: WhoAmI | undefined, onOther: () => void) {
    this.#whoAmI = whoAmI
    this.#onOther = onOther
    this.state = new State<SessionState>({ session: { status: whoAmI ? 'checking' : 'noLogin' } })
  }

  /** Asks once, however often the provider starts. */
  readonly start = (): void => {
    if (this.#newest === 0) void this.read()
  }

  read(): Promise<void> {
    if (this.#whoAmI) this.settled = this.#ask(this.#whoAmI)
    return this.settled
  }

  /** The session ended for sure, so nobody has to answer first. A question still out no longer counts. */
  end(): void {
    this.#newest += 1
    this.settled = Promise.resolve()
    this.state.set({ session: { status: 'loggedOut' } })
    this.#onOther()
  }

  /** How often it asked. A list remembers this when it sends its own request. */
  get asked(): number {
    return this.#newest
  }

  /**
   * Asks again after a list was refused. Once is enough for all lists that were on their way
   * together, and nobody has to be asked when it is known that nobody is logged in.
   */
  checkAfter(asked: number): void {
    if (asked === this.#newest && this.state.get().session.status !== 'loggedOut') void this.read()
  }

  async #ask(whoAmI: WhoAmI) {
    const turn = ++this.#newest
    const answer = await this.#answerOf(whoAmI)
    if (turn !== this.#newest) return
    const { session: before } = this.state.get()
    if ('thrown' in answer) return this.state.set({ session: before, thrown: answer.thrown })
    const { session } = answer
    // A lost connection does not log anybody out.
    if (session.status === 'unknown' && isKnown(before)) return
    if (meIn(session) === meIn(before) && session.status !== 'unknown') return
    this.state.set({ session })
    // Lists show themselves before anybody is known when the first question got no answer.
    if (before.status !== 'checking' && session.status !== 'unknown') this.#onOther()
  }

  async #answerOf(whoAmI: WhoAmI): Promise<{ session: Session } | { thrown: { error: unknown } }> {
    try {
      const me = await whoAmI()
      return { session: me ? { status: 'loggedIn', me } : { status: 'loggedOut' } }
    } catch (error) {
      const isNobody = error instanceof Refused && error.code === 'NotLoggedIn'
      if (isNobody) return { session: { status: 'loggedOut' } }
      const problem = knownProblem(error, 'read')
      return problem ? { session: { status: 'unknown', problem } } : { thrown: { error } }
    }
  }
}
