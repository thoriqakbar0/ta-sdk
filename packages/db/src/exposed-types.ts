import type { CallTypes, ExposedOperation } from '@ta-sdk/core'
import type * as Effect from 'effect/Effect'
import type { Asked, OrderedValues } from './aggregate.ts'
import type { Changes, CreateInput, Fields } from './fields.ts'
import type { Operations } from './operations.ts'
import type { Page, PageRequest } from './page.ts'
import type { Filter, Order } from './query.ts'
import type { AnyRelated } from './related.ts'

/** A value as it arrives in JSON. A moment is text, and a record has no methods. */
type Received<T> = T extends Date | bigint
  ? string
  : T extends ReadonlyArray<infer Item>
    ? ReadonlyArray<Received<Item>>
    : T extends object
      ? {
          readonly [K in keyof T as T[K] extends (...input: any) => any ? never : K]: Received<T[K]>
        }
      : T

/** A value a caller may send as JSON. `JSON.stringify` writes a `Date` as the text the app takes. */
type Sendable<T> = T extends Date
  ? Date | string
  : T extends bigint
    ? string
    : T extends ReadonlyArray<infer Item>
      ? ReadonlyArray<Sendable<Item>>
      : T extends object
        ? { readonly [K in keyof T]: Sendable<T[K]> }
        : T

type Facts<M> = M extends AnyRelated ? NonNullable<M['~related']> : never
type NameOf<M> = Facts<M> extends { readonly name: infer Name extends string } ? Name : never
type FieldsOf<M> = Facts<M> extends { readonly fields: infer F extends Fields } ? F : never
type RecordOf<M> = Facts<M>['record']

/** The codes a method of the model can be refused with. `InvalidRecord` has no public form, so no caller gets it. */
type CodeOf<Method> = Method extends (...input: any) => Effect.Effect<any, infer E, any>
  ? E extends { readonly _tag: infer Code extends string }
    ? Exclude<Code, 'InvalidRecord'>
    : never
  : never

/** Any caller can send input of the wrong form, so that refusal is always possible. */
type Call<Input, Output, Method> = CallTypes<
  Sendable<Input>,
  Received<Output>,
  CodeOf<Method> | 'InvalidInput'
>

type Version<M> = { readonly id: RecordOf<M>['id']; readonly revision: number }
type Matching<M> = { readonly where?: Filter<NameOf<M>, FieldsOf<M>> }
type Sorted<M> = Matching<M> & { readonly orderBy?: Order<FieldsOf<M>> }

/** An action's own input, under `input`. */
type Given<Arguments> = Arguments extends readonly [infer Input]
  ? {} extends Input
    ? { readonly input?: Input }
    : { readonly input: Input }
  : {}

type Member<M, K> = K extends keyof M ? M[K] : never

interface BuiltIn<M> {
  create: Call<CreateInput<FieldsOf<M>>, RecordOf<M>, Member<M, 'create'>>
  update: Call<
    Version<M> & { readonly changes: Changes<FieldsOf<M>> },
    RecordOf<M>,
    Member<M, 'update'>
  >
  delete: Call<Version<M>, { readonly deleted: RecordOf<M>['id'] }, Member<M, 'delete'>>
  find: Call<Pick<Version<M>, 'id'>, RecordOf<M>, Member<M, 'find'>>
  list: Call<Sorted<M> & Omit<PageRequest, 'page'>, Page<RecordOf<M>>, Member<M, 'paginate'>>
  first: Call<Sorted<M>, RecordOf<M>, Member<M, 'first'>>
  count: Call<Matching<M>, { readonly count: number }, Member<M, 'count'>>
  exists: Call<Matching<M>, { readonly exists: boolean }, Member<M, 'exists'>>
  /** Each result is under the name it was asked for. Only an average, lowest or highest can be `null`. */
  aggregate: Call<
    Matching<M> & { readonly aggregates: Readonly<Record<string, Asked<NameOf<M>, FieldsOf<M>>>> },
    Readonly<Record<string, OrderedValues<FieldsOf<M>>[keyof OrderedValues<FieldsOf<M>>] | number | null>>,
    Member<M, 'aggregate'>
  >
}

/** Told apart by `deleted`, because any model can have an action named `restore`. */
export interface RecoverableModel {
  readonly deleted: { readonly paginate: (...input: any) => any }
}

export interface RecoveryCalls<M extends RecoverableModel> {
  restore: Call<Version<M>, RecordOf<M>, Member<M, 'restore'>>
  forceDelete: Call<Version<M>, { readonly deleted: RecordOf<M>['id'] }, Member<M, 'forceDelete'>>
  listDeleted: Call<
    Sorted<M['deleted']> & Omit<PageRequest, 'page'>,
    Page<RecordOf<M['deleted']>>,
    M['deleted']['paginate']
  >
}

/** What `expose` offers of every model, and of a recoverable one. */
type Calls<M> = BuiltIn<M> & (M extends RecoverableModel ? RecoveryCalls<M> : {})

type ActionCall<M, K> =
  Member<RecordOf<M>, K> extends infer Run extends (...input: any) => any
    ? Call<Version<M> & Given<Parameters<Run>>, RecordOf<M>, Run>
    : never

/** One operation that `expose` offers, with what it takes and gives as JSON. */
export type ExposedModelOperation<M, K> = K extends string
  ? (K extends keyof Calls<M> ? Calls<M>[K] : ActionCall<M, K>) extends CallTypes<
      infer Input,
      infer Output,
      infer Code
    >
    ? ExposedOperation<Operations, `${Capitalize<K>}${NameOf<M>}`, Input, Output, Code>
    : never
  : never
