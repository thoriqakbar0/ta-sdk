import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'
import { disclose } from './error.ts'

/** No record matched. */
export class NotFound extends Schema.TaggedError<NotFound>()('NotFound', {
  model: Schema.String,
}) {}
disclose(NotFound, {
  message: 'There is no such record, or you may not see it.',
  next: 'Check the id. The record may have been deleted.',
})

/**
 * Turns `NotFound` into `null`, as in `Contact.find(id).pipe(optional)`.
 * Every other failure and all service requirements stay as they were.
 */
export const optional = <A, E, R>(
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A | null, Exclude<E, NotFound>, R> =>
  // By class, not tag: other libraries also fail with a `NotFound` tag.
  // `catchIf` cannot narrow a generic `E`, so the result type is stated here.
  Effect.catchIf(
    effect,
    (error) => error instanceof NotFound,
    () => Effect.succeed(null),
  ) as Effect.Effect<A | null, Exclude<E, NotFound>, R>
