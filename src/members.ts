import * as Domain from '@alchemy.run/domain'
import { Effect, Schema } from 'effect'
import { CurrentUser, Session } from './session.ts'

export class AccessDenied extends Domain.Rejection('AccessDenied') {}
export class SeatsFull extends Domain.Rejection('SeatsFull', { limit: Schema.Int }) {}
export class MemberAdded extends Domain.Event('MemberAdded', { userId: Schema.NonEmptyString }) {}
export class AddMember extends Domain.Command('AddMember', {
  middleware: [Session],
  input: { workspaceId: Schema.NonEmptyString, userId: Schema.NonEmptyString },
  events: [MemberAdded],
  rejects: [AccessDenied, SeatsFull],
}) {}

interface Membership {
  readonly ownerId: string | null
  readonly members: readonly string[]
  readonly seats: number
}

/** The default Alchemy decision allows only the owner to add members. */
export const addMember = (workspace: Membership, command: AddMember) =>
  addMemberIf(workspace, command, ({ role }) => role === 'owner')

/** Customize the rule for existing members. The owner occupies the first seat. */
export const addMemberIf = Effect.fn('ta.addMember')(function* (
  workspace: Membership,
  { userId }: AddMember,
  allow: (actor: { id: string; role: 'owner' | 'member' }) => boolean,
) {
  const id = yield* CurrentUser
  const role = workspace.ownerId === id ? 'owner' : 'member'
  if (!workspace.ownerId || (role === 'member' && !workspace.members.includes(id))) {
    return yield* new AccessDenied()
  }
  if (allow({ id, role }) !== true) return yield* new AccessDenied()
  if (workspace.ownerId === userId || workspace.members.includes(userId)) return []
  if (1 + workspace.members.length >= workspace.seats) return yield* new SeatsFull({ limit: workspace.seats })
  return [new MemberAdded({ userId })]
})
