import type { NothingElse } from '@ta-sdk/interop/client'

/** One call of the typed client, such as `crm.WinDeal`. */
export interface Operation<Input = any, Output = any> {
  (input: Input): Promise<Output>
  readonly operation: string
  /** Only for TypeScript. It holds no value. */
  readonly '~types'?: { readonly input: Input; readonly output: Output }
}

/** An operation that gives a page of records, such as `crm.ListDeal`. */
export type ListOperation = Operation<any, Page<any>>

interface Page<Item> {
  readonly items: ReadonlyArray<Item>
  readonly nextCursor: string | null
}

type Types<Op extends Operation> = NonNullable<Op['~types']>
/** What an operation takes. */
export type InputOf<Op extends Operation> = Types<Op>['input']
/** What an operation gives. */
export type OutputOf<Op extends Operation> = Types<Op>['output']

/** One record of a list, as in `ItemOf<typeof crm.ListDeal>`. */
export type ItemOf<Op extends ListOperation> = OutputOf<Op>['items'][number]
/** What a list can be asked. `after` is left out, because `more` moves through the pages. */
export type QueryOf<Op extends ListOperation> = Omit<InputOf<Op>, 'after'>

/** One argument that takes nothing it does not know, and may be left out when nothing in it is needed. */
export type Only<Sent, Wanted> = {} extends Wanted
  ? [input?: Sent & NothingElse<Sent, Wanted>]
  : [input: Sent & NothingElse<Sent, Wanted>]
