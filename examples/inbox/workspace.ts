import * as Domain from '@alchemy.run/domain'
import { Schema } from 'effect'
import { AddMember, addMemberIf } from 'ta-sdk'
import { Plan, plans, SyncSubscription, syncSubscription } from './billing.ts'

const id = Schema.NonEmptyString
const seats = Schema.Int.check(Schema.isGreaterThan(0))

export class WorkspaceExists extends Domain.Rejection('WorkspaceExists') {}
export class WorkspaceOpened extends Domain.Event('WorkspaceOpened', { ownerId: id, seats }) {}
export class OpenWorkspace extends Domain.Command('OpenWorkspace', {
  input: { workspaceId: id, ownerId: id },
  events: [WorkspaceOpened],
  rejects: [WorkspaceExists],
}) {}

export class Workspace extends Domain.Aggregate('Workspace', {
  id,
  state: Schema.Struct({
    ownerId: Schema.NullOr(id),
    members: Schema.Array(id),
    plan: Plan,
    seats,
    version: Schema.Int,
  }),
  initial: { ownerId: null, members: [], plan: 'free', seats: plans.free.seats, version: 0 },
  commands: [OpenWorkspace, AddMember, SyncSubscription],
  keyOf: (command) => command.workspaceId,
  decide: {
    OpenWorkspace: (state, { ownerId }) => state.ownerId
      ? new WorkspaceExists()
      : [new WorkspaceOpened({ ownerId, seats: plans.free.seats })],
    SyncSubscription: syncSubscription,
    AddMember: (workspace, command) =>
      addMemberIf(workspace, command, ({ role }) => role === 'owner' || workspace.plan === 'team'),
  },
  evolve: {
    WorkspaceOpened: (s, e) => ({ ...s, ownerId: e.ownerId, seats: e.seats }),
    SubscriptionChanged: (s, e) => ({ ...s, plan: e.plan, version: e.version, seats: e.seats }),
    MemberAdded: (s, e) => ({ ...s, members: [...s.members, e.userId] }),
  },
}) {}
