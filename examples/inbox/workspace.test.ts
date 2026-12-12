import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Story } from '@alchemy.run/domain/Story'
import * as Domain from '@alchemy.run/domain'
import { Effect } from 'effect'
import {
  AccessDenied, AddMember, addMember, CurrentUser, MemberAdded, SeatsFull,
} from 'ta-sdk'
import { Inbox, Members } from './app.ts'
import { SyncSubscription, SubscriptionChanged } from './billing.ts'
import { Welcome, welcome } from './jobs/welcome.ts'
import { OpenWorkspace, Workspace, WorkspaceOpened } from './workspace.ts'

const story = Story.make(Inbox, { layer: welcome, stub: [Welcome] })
const team = Workspace.ref('design')
const owner = Story.provide(CurrentUser, 'aya')
const opened = new WorkspaceOpened({ ownerId: 'aya', seats: 1 })
const paid = new SubscriptionChanged({ plan: 'team', seats: 3, version: 1 })
const add = (userId: string) => new AddMember({ workspaceId: team.id, userId })

test('only the member operation is public', () => {
  assert.deepEqual(Members.commands.map((x) => x.tag), ['AddMember'])
})

test('one paid workspace can add a member and dispatch one welcome job', () =>
  Effect.runPromise(story(
    Story.when(new OpenWorkspace({ workspaceId: team.id, ownerId: 'aya' })),
    Story.then(team, opened),
    owner,
    Story.when(add('bea')),
    Story.rejected(new SeatsFull({ limit: 1 })),
    Story.when(new SyncSubscription({ workspaceId: team.id, plan: 'team', version: 1 })),
    Story.then(team, paid),
    Story.when(add('bea')),
    Story.then(team, new MemberAdded({ userId: 'bea' })),
    Story.call(Welcome.send, { workspaceId: team.id, userId: 'bea', deliveryId: 'Workspace/design:3' }),
    Story.succeed(Welcome.send, {}),
    Story.when(add('bea')),
    Story.then(team),
  )))

test('the override lets a teammate use the last seat but never grants outsiders access', () =>
  Effect.runPromise(story(
    Story.given(team, opened, paid, new MemberAdded({ userId: 'bea' })),
    Story.provide(CurrentUser, 'outsider'),
    Story.when(add('outsider')),
    Story.rejected(new AccessDenied()),
    Story.provide(CurrentUser, 'bea'),
    Story.when(add('chen')),
    Story.then(team, new MemberAdded({ userId: 'chen' })),
    Story.call(Welcome.send, { workspaceId: team.id, userId: 'chen' }),
    Story.succeed(Welcome.send, {}),
    Story.when(add('dan')),
    Story.rejected(new SeatsFull({ limit: 3 })),
    Story.state(team, { members: ['bea', 'chen'] }),
  )))

test('the default rule lets only the owner add members', () => {
  class PrivateWorkspace extends Domain.Aggregate('PrivateWorkspace', {
    ...Workspace.definition,
    keyOf: (command) => command.workspaceId,
    decide: { ...Workspace.definition.decide, AddMember: addMember },
  }) {}
  class Private extends Domain.Model('Private', { aggregates: [PrivateWorkspace] }) {}
  const check = Story.make(Private, {})
  return Effect.runPromise(check(
    Story.given(PrivateWorkspace.ref(team.id),
      new WorkspaceOpened({ ownerId: 'aya', seats: 3 }),
      new MemberAdded({ userId: 'bea' })),
    Story.provide(CurrentUser, 'bea'),
    Story.when(add('chen')),
    Story.rejected(new AccessDenied()),
    owner,
    Story.when(add('chen')),
    Story.then(PrivateWorkspace.ref(team.id), new MemberAdded({ userId: 'chen' })),
  ))
})

test('a downgrade preserves members and an old payment cannot restore seats', () =>
  Effect.runPromise(story(
    Story.given(team, opened, paid, new MemberAdded({ userId: 'bea' })),
    Story.when(new SyncSubscription({ workspaceId: team.id, plan: 'free', version: 2 })),
    Story.then(team, new SubscriptionChanged({ plan: 'free', seats: 1, version: 2 })),
    Story.when(new SyncSubscription({ workspaceId: team.id, plan: 'team', version: 1 })),
    Story.then(team),
    Story.when(new SyncSubscription({ workspaceId: team.id, plan: 'team', version: 2 })),
    Story.then(team),
    owner,
    Story.when(add('chen')),
    Story.rejected(new SeatsFull({ limit: 1 })),
    Story.state(team, { plan: 'free', members: ['bea'], version: 2 }),
  )))
