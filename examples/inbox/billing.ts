import * as Domain from '@alchemy.run/domain'
import { Record, Schema } from 'effect'

export const plans = { free: { seats: 1 }, team: { seats: 3 } } as const
export const Plan = Schema.Literals(Record.keys(plans))
const positive = Schema.Int.check(Schema.isGreaterThan(0))

export class WorkspaceMissing extends Domain.Rejection('WorkspaceMissing') {}
export class SubscriptionChanged extends Domain.Event('SubscriptionChanged', {
  plan: Plan, seats: positive, version: positive,
}) {}

// Internal input from verified billing data. The member API cannot issue this command.
export class SyncSubscription extends Domain.Command('SyncSubscription', {
  input: { workspaceId: Schema.NonEmptyString, plan: Plan, version: positive },
  events: [SubscriptionChanged],
  rejects: [WorkspaceMissing],
}) {}

export function syncSubscription(
  workspace: { ownerId: string | null; version: number },
  { plan, version }: SyncSubscription,
) {
  if (!workspace.ownerId) return new WorkspaceMissing()
  if (version <= workspace.version) return []
  return [new SubscriptionChanged({ plan, seats: plans[plan].seats, version })]
}
