import type * as Effect from 'effect/Effect'

/** What a caller sends and receives as JSON, and the codes it can be refused with. */
export interface CallTypes<Input = unknown, Output = unknown, Code extends string = string> {
  readonly input: Input
  readonly output: Output
  readonly code: Code
}

/** What one value may be. `min` and `max` count characters, or bound a number. */
export interface OutlinedField {
  /** Such as `text`, `email`, `integer`, `date`, `oneOf` or `id`. */
  readonly type: string
  readonly nullable: boolean
  /** What a `oneOf` allows. */
  readonly choices?: ReadonlyArray<string>
  /** The model an `id` points to. */
  readonly of?: string
  readonly min?: number
  readonly max?: number
}

/** One operation as facts instead of sentences, so that a page can draw its lists, forms and buttons. */
export interface OperationOutline {
  /** The model it works on, such as `Deal`. */
  readonly model: string
  /** What it is called on that model, such as `win`. */
  readonly key: string
  /**
   * The link that decides which branch a record is in, such as `unitId`. Missing when only a role
   * for the whole scope reaches the model.
   */
  readonly within?: string
  /** What a caller reads of each record, beside its `id`, `revision` and times. */
  readonly fields: Readonly<Record<string, OutlinedField>>
  /**
   * What a caller fills in. Missing when that is nothing. A rule without a word here, such as a
   * pattern, is left out: the operation still checks it, and refuses what breaks it.
   */
  readonly input?: Readonly<Record<string, OutlinedField & { readonly required: boolean }>>
  /**
   * There is more to fill in than `input` says, such as a list or an object. A page cannot draw
   * a form for that by itself. The JSON Schema of the operation describes it in full.
   */
  readonly undescribed?: true
  /** The values it always sets. A record that has them already needs no button for it. */
  readonly sets?: Readonly<Record<string, unknown>>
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
  /** Missing when it does not work on a model. */
  readonly outline?: OperationOutline
  /**
   * Checks the input and the caller's access, then runs. Takes and returns
   * plain JSON data. The caller sees a failure only through `publicError`.
   * Who is calling comes from `RequestHeaders`, never from the input.
   */
  readonly run: (input: unknown) => Effect.Effect<object, unknown, R>
}
