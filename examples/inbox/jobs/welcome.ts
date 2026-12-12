import * as Domain from '@alchemy.run/domain'
import { Effect, Schema } from 'effect'
import { MemberAdded } from 'ta-sdk'
import { Workspace } from '../workspace.ts'

export class Welcome extends Domain.ExternalSystem('Welcome', {
  send: {
    args: { workspaceId: Schema.NonEmptyString, userId: Schema.NonEmptyString, deliveryId: Schema.NonEmptyString },
    success: {},
  },
}) {}

export class WelcomeMember extends Domain.Policy('WelcomeMember', {
  from: Workspace,
  on: [MemberAdded],
}) {}

export const welcome = WelcomeMember.toLayer(Effect.gen(function* () {
  const mail = yield* Welcome
  return ({ source, event, envelope }) => mail.send({
    workspaceId: source.id,
    userId: event.userId,
    deliveryId: `${envelope.stream}:${envelope.seq}`,
  })
}))
