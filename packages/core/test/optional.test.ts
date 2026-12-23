import { expect, expectTypeOf, it } from '@effect/vitest'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'
import { NotFound, optional } from '@ta-sdk/core'

class Offline extends Schema.TaggedError<Offline>()('Offline', {}) {}
class ForeignNotFound extends Schema.TaggedError<ForeignNotFound>()('NotFound', {
  path: Schema.String,
}) {}
class Contacts extends Context.Service<
  Contacts,
  { readonly find: (id: string) => Effect.Effect<string, NotFound | Offline | ForeignNotFound> }
>()('test/Contacts') {}

const find = (id: string) => Effect.flatMap(Contacts, (contacts) => contacts.find(id))

it.effect('turns only NotFound into null', () =>
  Effect.gen(function* () {
    expect(yield* find('c1').pipe(optional)).toBe('Ana')
    expect(yield* find('missing').pipe(optional)).toBeNull()
    expect(yield* find('offline').pipe(optional, Effect.flip)).toBeInstanceOf(Offline)
    expect(yield* find('foreign').pipe(optional, Effect.flip)).toBeInstanceOf(ForeignNotFound)
    const defect = yield* Effect.die('broken').pipe(optional, Effect.exit)
    expect(defect).toEqual(yield* Effect.exit(Effect.die('broken')))
  }).pipe(
    Effect.provideService(Contacts, {
      find: (id) => {
        if (id === 'missing') return Effect.fail(new NotFound({ model: 'Contact' }))
        if (id === 'offline') return Effect.fail(new Offline())
        if (id === 'foreign') return Effect.fail(new ForeignNotFound({ path: '/c' }))
        return Effect.succeed('Ana')
      },
    }),
  ),
)

it('keeps the other failures and the service requirements in the type', () => {
  expectTypeOf(optional(find('c1'))).toEqualTypeOf<
    Effect.Effect<string | null, Offline | ForeignNotFound, Contacts>
  >()
})
