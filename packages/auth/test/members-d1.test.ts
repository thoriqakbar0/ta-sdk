import * as Effect from 'effect/Effect'
import { localD1 } from '../../db/test/local-d1.fixture.test.ts'
import { checkMembers } from './members-cases.ts'

// In a file of its own, so that it runs beside the one for SQLite.
checkMembers('local D1', () => Effect.runPromise(localD1))
