import * as Context from 'effect/Context'
import type * as Effect from 'effect/Effect'

/** Runs a named operation through the app's Domain Api, so every call is checked for access. */
export class Operations extends Context.Service<
  Operations,
  { readonly call: (operation: string, input: unknown) => Effect.Effect<any, any> }
>()('@ta-sdk/db/Operations') {}
