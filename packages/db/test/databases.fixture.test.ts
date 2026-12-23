import { RequestHeaders } from '@ta-sdk/core'
import type { Database } from '@ta-sdk/db'
import { D1 } from '@ta-sdk/db/d1'
import { SQLite } from '@ta-sdk/db/sqlite'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { localD1 } from './local-d1.fixture.test.ts'

/** Every database the package supports, each empty. */
export const databases: ReadonlyArray<readonly [string, Layer.Layer<Database>]> = [
  ['SQLite', Layer.orDie(SQLite.layer({ filename: ':memory:' }))],
  ['local D1', Layer.orDie(Layer.unwrap(Effect.map(localD1, D1.layer)))],
]

/** Makes every call inside come from this person. */
export const as = (id: string) => Effect.provideService(RequestHeaders, { 'x-actor': id })

/** The tag of the failure an operation must end with. */
export const tagOf = <A, E extends { readonly _tag: string }, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.flip(effect), (error) => error._tag)
