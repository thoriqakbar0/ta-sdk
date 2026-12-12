// Compile-only checks on Alchemy's generated client and Effect requirements.
import { Effect } from 'effect'
import { AccessDenied, AddMember, addMember, addMemberIf, CurrentUser, SeatsFull } from 'ta-sdk'
import { Members } from './app.ts'
import { SyncSubscription } from './billing.ts'

const input = { workspaceId: 'design', userId: 'bea' }
const decision: Effect.Effect<unknown, AccessDenied | SeatsFull, CurrentUser> =
  addMember({ ownerId: 'aya', members: [], seats: 2 }, new AddMember(input))
// @ts-expect-error The decision needs a session identity.
const anonymous: Effect.Effect<unknown, AccessDenied | SeatsFull> = decision
// @ts-expect-error A permission rule must be synchronous.
addMemberIf({ ownerId: 'aya', members: [], seats: 2 }, new AddMember(input), async () => true)
// @ts-expect-error The app declares only free and team.
new SyncSubscription({ workspaceId: 'design', plan: 'unlimited', version: 1 })

Effect.gen(function* () {
  const api = yield* Members.clientInProcess
  yield* api.AddMember(input)
  // @ts-expect-error Every write names its workspace.
  api.AddMember({ userId: 'bea' })
  // @ts-expect-error A caller cannot choose the acting user.
  api.AddMember({ ...input, actorId: 'aya' })
  // @ts-expect-error Billing belongs to a server integration.
  api.SyncSubscription({ workspaceId: 'design', plan: 'team', version: 1 })
})
