import type * as Effect from 'effect/Effect'

/** What a caller sends and receives as JSON, and the codes it can be refused with. */
export interface CallTypes<Input = unknown, Output = unknown, Code extends string = string> {
  readonly input: Input
  readonly output: Output
  readonly code: Code
}

/**
 * One operation an app offers to outside callers, such as an AI agent. Any
 * package can supply these. Everything except `run` is sent to callers, so it
 * must not name anything private.
 *
 * The types after `R` describe one call for `client` from `@ta-sdk/interop/client`. Leave
 * them out, and the client takes and gives `unknown`.
 *
 * @experimental
 */
export interface ExposedOperation<
  R = never,
  Name extends string = string,
  Input = unknown,
  Output = unknown,
  Code extends string = string,
> {
  /** Unique among the operations exposed together. */
  readonly name: Name
  /** Only a type. It holds no value. */
  readonly '~call'?: CallTypes<Input, Output, Code>
  /** What it does, what it changes and what it returns. */
  readonly description: string
  /**
   * `change` replaces existing values. `reversible` changes a record too, but loses nothing
   * and can be undone, such as deleting a record that can be restored. The others are what
   * they say, and `delete` is for good.
   */
  readonly kind: 'read' | 'create' | 'change' | 'reversible' | 'delete'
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
