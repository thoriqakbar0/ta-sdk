import {
  createContext,
  createElement,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react'
import type { Model } from './model.ts'
import { Offer, offeredSomewhere, spotOf } from './offered.ts'
import type { InputOf, ItemOf, ListOperation, Only, Operation, OutputOf, QueryOf } from './operation.ts'
import type { Problem } from './problem.ts'
import { Runner } from './run.ts'
import { Screen } from './screen.ts'
import type { Session, SignedIn, WhoAmI } from './session.ts'
import type { State } from './state.ts'

const ScreenContext = createContext<Screen | undefined>(undefined)

const useScreen = () => {
  const screen = useContext(ScreenContext)
  if (!screen) throw new Error('Put your pages inside <OperationsProvider>.')
  return screen
}

/** The same value on the server, where nothing has been read yet. */
const useWatched = <T>({ watch, get }: Pick<State<T>, 'watch' | 'get'>) =>
  useSyncExternalStore(watch, get, get)

export interface OperationsProviderProps {
  /** Who is logged in, such as `account.WhoAmI`. Leave it out in an app without log in. */
  readonly whoAmI?: WhoAmI
  /**
   * The operation that ends the session, such as `account.LogOut`. Once it worked, nobody is
   * logged in and every list is dropped, also when the connection is lost. It needs no grant.
   */
  readonly logOut?: Pick<Operation, 'operation'>
  /** What needs no grant, such as `[account.SignUp, account.LogIn]`. */
  readonly alwaysAllowed?: ReadonlyArray<Pick<Operation, 'operation'>>
  readonly children?: ReactNode
}

/**
 * Goes around your pages, once. It knows who is logged in and what is on the screen.
 * `whoAmI`, `logOut` and `alwaysAllowed` are read when it first appears, and not again.
 *
 * @experimental
 */
export const OperationsProvider = ({
  whoAmI,
  logOut,
  alwaysAllowed,
  children,
}: OperationsProviderProps) => {
  const [screen] = useState(() => new Screen({ whoAmI, logOut, alwaysAllowed }))
  const { thrown } = useWatched(screen.session.state)
  useEffect(screen.session.start, [screen])
  if (thrown) throw thrown.error
  return createElement(ScreenContext, { value: screen }, children)
}

/**
 * Who is logged in. Name the type of your `whoAmI` to read more than its grants:
 * `useSession<OutputOf<typeof account.WhoAmI>>()`.
 *
 * @experimental
 */
export const useSession = <Me extends SignedIn = SignedIn>(): Session<Me> =>
  // Nobody checks an answer against its type, just as the typed client does not.
  useWatched(useScreen().session.state).session as Session<Me>

/**
 * Reads who is logged in and everything on the screen again, for a button such as
 * "Show the latest". A change through `useOperation` does it by itself.
 *
 * @experimental
 */
export const useRefresh = (): (() => Promise<void>) => useScreen().refresh

export interface UsedOperation<Op extends Operation> {
  /**
   * Resolves with the result once the screen shows the change, or with `undefined` when it
   * was refused, got no answer, or was busy already. It rejects only on a mistake in the page.
   */
  readonly run: <const Sent extends InputOf<Op>>(
    ...input: Only<Sent, InputOf<Op>>
  ) => Promise<OutputOf<Op> | undefined>
  readonly isBusy: boolean
  /** Why the last run did not work. The next run clears it. */
  readonly problem: Problem | undefined
  readonly clearProblem: () => void
  /** Only for hiding or disabling a button. `run` does not look at it, because the server decides. */
  readonly isAllowed: boolean
}

/**
 * Runs an operation that changes something, such as `useOperation(crm.WinDeal)`. After it,
 * everything on the screen is read again.
 *
 * @experimental
 */
export const useOperation = <Op extends Operation>(operation: Op): UsedOperation<Op> => {
  const screen = useScreen()
  const runner = useMemo(() => new Runner(screen, operation), [screen, operation])
  const { isBusy, problem } = useWatched(runner.state)
  useWatched(screen.session.state)
  return {
    run: runner.run as UsedOperation<Op>['run'],
    isBusy,
    problem,
    clearProblem: runner.clearProblem,
    isAllowed: screen.isAllowed(operation),
  }
}

export interface UsedList<Item> {
  /** `undefined` until the first answer. They stay when a later reading fails. */
  readonly items: ReadonlyArray<Item> | undefined
  /** Why the last reading did not work. */
  readonly problem: Problem | undefined
  readonly hasMore: boolean
  /** Adds the next page to `items`. */
  readonly more: () => void
}

/**
 * Reads a list, and reads it again after every change through `useOperation`. Components
 * that ask the same question share one request.
 *
 * @experimental
 */
export const useList = <Op extends ListOperation, const Sent extends QueryOf<Op> = QueryOf<Op>>(
  operation: Op,
  ...[query = {} as never]: Only<Sent, QueryOf<Op>>
): UsedList<ItemOf<Op>> => {
  const screen = useScreen()
  const asked = screen.question(operation, query)
  // The query is a new object on every render, so its text tells whether the question changed.
  const question = useMemo(() => asked, [screen, operation, asked.text])
  const { items, problem, hasMore, thrown } = useWatched(question)
  if (thrown) throw thrown.error
  return { items, problem, hasMore, more: question.more }
}

/**
 * The models of `readModels` that this person may see, each with only what they may do.
 * It is for hiding, like `isAllowed`: the server decides on every call.
 *
 * @experimental
 */
export const useModels = (models: ReadonlyArray<Model>): ReadonlyArray<Model> => {
  const screen = useScreen()
  const { session } = useWatched(screen.session.state)
  return useMemo(
    () => models.flatMap((model) => offeredSomewhere(model, screen) ?? []),
    [models, screen, session],
  )
}

/**
 * The same model with only what this person may do to this record, such as no `remove` on a unit
 * outside their branch. `create` is there when they may add one in the same place, so
 * `useOffered(project, { unitId }).create` tells it of a unit alone.
 *
 * Give it a record that this person sees. For a role that sees more than it may change, it first
 * reads what is below the branch, and offers nothing until it knows. The server decides on every call.
 *
 * @experimental
 */
export const useOffered = (model: Model, record: object): Model => {
  const screen = useScreen()
  const { session } = useWatched(screen.session.state)
  const { id, place } = spotOf(model, record)
  const offer = useMemo(() => new Offer(screen, model, { id, place }), [screen, session, model, id, place])
  const found = useWatched(offer.below)
  if (found.thrown) throw found.thrown.error
  return useMemo(() => offer.in(found), [offer, found])
}
