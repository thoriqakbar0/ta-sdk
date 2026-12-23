import type * as Effect from 'effect/Effect'

/**
 * One operation an app offers to outside callers, such as an AI agent. Any
 * package can supply these. Everything except `run` is sent to callers, so it
 * must not name anything private.
 *
 * @experimental
 */
export interface ExposedOperation<R = never> {
  /** Unique among the operations exposed together. */
  readonly name: string
  /** What it does, what it changes and what it returns. */
  readonly description: string
  /** `change` replaces existing values. The others are what they say. */
  readonly kind: 'read' | 'create' | 'change' | 'delete'
  /** The JSON Schema of the input, which is always an object. */
  readonly input: { readonly type: 'object'; readonly [keyword: string]: unknown }
  /** The failures a caller may see. Leave out the private ones. */
  readonly failures: ReadonlyArray<{ readonly code: string; readonly message: string }>
  /**
   * Checks the input and the caller's access, then runs. Takes and returns
   * plain JSON data. The caller sees a failure only through `publicError`.
   * Who is calling comes from `RequestHeaders`, never from the input.
   */
  readonly run: (input: unknown) => Effect.Effect<object, unknown, R>
}
