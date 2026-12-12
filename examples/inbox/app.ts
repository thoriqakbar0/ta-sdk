import * as Domain from '@alchemy.run/domain'
import { WelcomeMember } from './jobs/welcome.ts'
import { Workspace } from './workspace.ts'

export class Inbox extends Domain.Model('Inbox', {
  aggregates: [Workspace],
  policies: [WelcomeMember],
}) {}

export class Members extends Domain.Api('Members', {
  model: Inbox,
  commands: ['AddMember'],
}) {}
