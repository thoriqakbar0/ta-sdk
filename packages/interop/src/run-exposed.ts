import { type ExposedOperation, type PublicError, publicError, RequestHeaders } from '@ta-sdk/core'
import * as Effect from 'effect/Effect'
import * as Predicate from 'effect/Predicate'

/** What a caller outside the app gets back. `refusal` is also what `json` holds then. */
export interface ExposedReply {
  readonly json: string
  readonly refusal?: PublicError
}

/** What a caller sees when the app itself is at fault. */
export const unexplained: ExposedReply = (() => {
  const refusal = publicError(undefined)
  return { json: JSON.stringify(refusal), refusal }
})()

export const refuse = Effect.fnUntraced(function* (name: string, failure: unknown) {
  const refusal = publicError(failure)
  if (refusal.code === undefined) {
    // The caller learns nothing from this failure, so the log says which one it was.
    const code = Predicate.hasProperty(failure, '_tag') ? String(failure._tag) : 'an unknown failure'
    yield* Effect.logWarning(`${name} failed with ${code}, which has no public message`)
  }
  return { json: JSON.stringify(refusal), refusal }
})

/** Runs one operation as the caller these headers prove. It always gives a reply that is safe to send. */
export const runExposed = <R>(
  operation: ExposedOperation<R>,
  input: unknown,
  headers: Readonly<Record<string, string>>,
): Effect.Effect<ExposedReply, never, R> =>
  Effect.suspend(() => operation.run(input)).pipe(
    Effect.map((result): ExposedReply => ({ json: JSON.stringify(result) })),
    Effect.catch((failure) => refuse(operation.name, failure)),
    // A defect may hold anything, so the caller never sees even its class.
    Effect.catchDefect((defect) =>
      Effect.as(
        Effect.logError(`${operation.name} stopped on an unexpected error`, defect),
        unexplained,
      ),
    ),
    Effect.provideService(RequestHeaders, headers),
  )

/** What `api` and `mcp` take: operations, and lists of them such as `expose` gives. */
export type Listed = ReadonlyArray<ExposedOperation<any> | ReadonlyArray<ExposedOperation<any>>>

/** Each operation in the list, on its own. */
export type OneOf<Operations extends Listed> =
  Operations[number] extends infer Entry
    ? Entry extends ReadonlyArray<infer Operation>
      ? Operation
      : Entry
    : never

/** The services the operations need. */
export type NeedsOf<Operation> = Operation extends ExposedOperation<infer R> ? R : never

/** The operations as one list. Throws when a name does not suit a `kind`, or is used twice. */
export const namedOperations = (
  kind: 'tool' | 'route',
  operations: Listed,
): ReadonlyArray<ExposedOperation<any>> => {
  const all = operations.flat() as ReadonlyArray<ExposedOperation<any>>
  const seen = new Set<string>()
  for (const { name } of all) {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(name)) {
      throw new TypeError(
        `${name} cannot name a ${kind}. Use up to 64 letters, digits, underscores and hyphens.`,
      )
    }
    if (seen.has(name)) throw new TypeError(`Two ${kind}s are named ${name}. Rename one.`)
    seen.add(name)
  }
  return all
}
