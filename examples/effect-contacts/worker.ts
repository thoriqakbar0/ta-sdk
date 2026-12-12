import { and, eq } from 'drizzle-orm'
import { primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { Effect, Layer } from 'effect'
import { HttpApiBuilder } from 'effect/http-api'
import { Actor, authorize, createApp, query, tenantScope } from 'ta-sdk/effect'
import { api, type Contact, DuplicateContact } from './api'
import { page } from './page'

const members = sqliteTable(
  'workspace_members',
  {
    workspaceId: text('workspace_id').notNull(),
    userId: text('user_id').notNull(),
    role: text('role', { enum: ['viewer', 'editor'] }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.userId] })],
)

const contacts = sqliteTable(
  'contacts',
  {
    workspaceId: text('workspace_id').notNull(),
    email: text('email').notNull(),
    name: text('name').notNull(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.email] })],
)

// The owner's account ID doubles as their personal workspace ID in this example.
const scope = tenantScope(
  Effect.fn('contacts.membership')(function* (workspaceId: string, userId: string) {
    const write = ['contacts:read', 'contacts:add']
    if (workspaceId === userId) return { role: 'owner', permissions: write }
    const member = yield* query((db) =>
      db
        .select({ role: members.role })
        .from(members)
        .where(and(eq(members.workspaceId, workspaceId), eq(members.userId, userId)))
        .get(),
    )
    if (!member) return null
    return { role: member.role, permissions: member.role === 'editor' ? write : ['contacts:read'] }
  }),
)

const list = Effect.fn('contacts.list')(function* () {
  const tenant = yield* authorize('contacts:read')
  return yield* query((db) =>
    db
      .select({ email: contacts.email, name: contacts.name })
      .from(contacts)
      .where(eq(contacts.workspaceId, tenant.id))
      .orderBy(contacts.email)
      .all(),
  )
})

const workspace = Effect.fn('contacts.workspace')(function* () {
  const tenant = yield* authorize('contacts:read')
  return { role: tenant.role, canAdd: tenant.permissions.includes('contacts:add') }
})

const add = Effect.fn('contacts.add')(function* (input: typeof Contact.Type) {
  const tenant = yield* authorize('contacts:add')
  const [created] = yield* query((db) =>
    db
      .insert(contacts)
      .values({
        workspaceId: tenant.id,
        name: input.name,
        email: input.email.toLowerCase(),
      })
      .onConflictDoNothing()
      .returning({ email: contacts.email, name: contacts.name })
      .all(),
  )
  if (!created) return yield* new DuplicateContact()
  return created
})

const handlers = HttpApiBuilder.group(api, 'contacts', (h) =>
  h
    .handle('me', () => Actor.pipe(Effect.map(({ id }) => ({ id }))))
    .handle('workspace', ({ params }) => scope(params.workspace, workspace()))
    .handle('list', ({ params }) => scope(params.workspace, list()))
    .handle('add', ({ params, payload }) => scope(params.workspace, add(payload))),
)

export default createApp({
  page,
  routes: HttpApiBuilder.layer(api).pipe(Layer.provide(handlers)),
})
