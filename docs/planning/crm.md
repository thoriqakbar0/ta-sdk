# A multi-tenant CRM as the API design test

[Planning index](README.md) · [Runtime](runtime.md) · [Verification](verification.md)

**Proposed syntax.** Start with a sales team that shares contacts and deals. An owner can delete contacts. Editors can create them. Viewers can read them. The free plan permits 100 contacts per workspace. A person can own one workspace and be a viewer in another.

## Where an agent starts

The proposed setup uses `ta add tenancy` and `ta add billing`. The [tenancy generator](batteries.md#tenancy-is-the-reference-battery) supplies editable models and a permission map. The generator wires the map once. The CRM author adds contact and deal grants to `rules/workspace.ts` and uses `ta make:model Contact --scope workspace` to select shared ownership.

```text
app/
  layout.tsx
  contacts/page.tsx
  deals/page.tsx
  settings/team/page.tsx
  settings/billing/page.tsx
models/
  contact.ts
  deal.ts
  subscription.ts
  workspace.ts
  membership.ts
rules/workspace.ts
rules/contact.ts
factories/contact.ts
migrations/
admin.ts
jobs/import-contacts.ts
workflows/follow-up.ts
mail/welcome.tsx
auth.ts
billing.ts
api.ts
alchemy.run.ts
tests/contact.test.ts
tests/tenancy.test.ts
```

Keep data declarations and server operations together. Split a growing model into schema, commands, queries, events and tests behind the same exports. Keep application code editable. A generator should create ordinary files and show the diff before overwriting anything.

## Contact policy

```ts
// rules/contact.ts
import { policy } from '@ta-sdk/core'

export const ContactPolicy = policy({
  list: 'contacts.read',
  create: 'contacts.create',
  remove: 'contacts.delete',
})
```

This optional map connects operations to grants. Keep role assignments in [one workspace rule](batteries.md#tenancy-is-the-reference-battery). Bind the policy once on the server. Without a policy, use an explicit grant such as `Contact.list({ allow: 'contacts.read' })`. A shared operation with neither a mapping nor a grant fails checks and denies access. Reject conflicting declarations. Custom handlers use the same authorization path.

## One contact model

```ts
// models/contact.ts
import { model, id, text, email } from '@ta-sdk/db'
import { workspace } from '@ta-sdk/tenancy'
import { ContactPolicy } from '~/rules/contact'

const Contact = model('contact', {
  scope: workspace,
  policy: ContactPolicy,
  fields: {
    id: id().readonly(),
    name: text().min(2).max(100).editable(),
    email: email().unique().editable(),
    company: text().optional().editable(),
    internalNote: text().optional(),
  },
})

export const list = Contact.list()
export const create = Contact.create({ limit: 'contacts' })
export const remove = Contact.remove()
```

The [record adapter](database.md) supplies validation, tenant predicates and scoped uniqueness. The generator writes the stable key and structure. The page imports the public operation references directly. No controller or route handler file is needed. The app selects the grants, fields and quota. Register the chosen operations in `api.ts` once. A removal accepts an ID and returns a receipt without returning the deleted row.

For custom behavior keep the export and replace its implementation. The same operation contract must enforce the grant, input, output and capacity checks even with a custom handler.

Keep `allow`, `input` and `run` consistent. Preserve concrete result schemas and typed errors such as `Forbidden`, `DuplicateEmail` and `QuotaExceeded`. Infer types from the declaration where possible and require an explicit output schema when inference loses information. The Effect implementation retains required services until the server supplies them.

**Change test.** Let editors delete contacts by adding `contacts.delete` to the editor role in `rules/workspace.ts`. Next, prohibit deletion while an active deal references the contact. Replace the shorthand with a custom action using the same export. Enforce the relationship and deletion together in a transaction or a native Domain decision. Race a delete against creating the deal.

## Ownership and isolation

A workspace is a tenant boundary. The selected workspace ID identifies the target, and a verified session identifies the actor. Always resolve current membership server-side. Deny or reject a missing or revoked target. Never silently send a failed shared write to the caller's private workspace.

| Scope | Examples | Required behavior |
| --- | --- | --- |
| User | Personal notes and preferences | Resolve the owner from the session |
| Workspace | Contacts, deals and invoices | Scope every read, write, join, relation and unique index to the target tenant |
| Global | Shared catalog | Require explicit read and write access rules. Global data can still be private |

Use Better Auth directly for sign-in and sessions. Choose one authority for membership per application. The CRM could use the Better Auth organization plugin, or a native workspace aggregate as in the [inbox](../../examples/inbox/workspace.ts). If both are present, specify which one decides and how the other receives updates.

A deal has a title, amount in minor units with currency, stage and contact reference. A composite relation on workspace and contact IDs must block cross-tenant links even when the user belongs to both workspaces. Normalize email before enforcing uniqueness on workspace plus normalized email. Protect concurrent inserts and quota reservations together. Do not expose tenant, owner or role fields through the create input.

## When to use Alchemy Domain directly

| Decision | Owner | Evidence |
| --- | --- | --- |
| Who is signed in? | Better Auth | Session cookies and revoked-session tests |
| May this person join? | Workspace authority | Membership, role and last-seat race |
| Was an invoice paid? | Billing integration | Verified provider event and replay record |
| Which features are active? | Subscription model | Versioned entitlement change |
| Can this contact be inserted? | CRM write transaction or aggregate | Uniqueness and capacity under concurrent requests |

Use the scoped Drizzle adapter for straightforward records. For a business invariant, identify the smallest aggregate that can decide it from authoritative state. A **command** requests a change. The **aggregate** either records an **event** or returns a typed rejection. A **policy** reacts after commit. A **view** supplies a read model. A **projection** can write an app-owned Drizzle table. Keep one authoritative write path for each fact.

If a rule spans multiple instances, use an atomic decision where supported or model a reservation with explicit expiry and compensation. A delayed projection cannot enforce an immediate limit. A change to an event schema needs an upgrade and replay plan. Detect conflicting table owners, duplicate public operation names, missing services and circular initialization before deployment.

## Billing and infrastructure

```ts
// billing.ts
import { plan } from '@ta-sdk/billing'

export const free = plan({ limits: { contacts: 100, seats: 2 } })
export const pro = plan({
  monthly: { amount: 2900, currency: 'usd' },
  limits: { contacts: 10_000, seats: 10 },
  features: ['exports', 'automations'],
})
```

Keep plan names, limits and features in app code. Resolve a stable plan name to a stage-specific price on the server. Declare products, prices, webhook endpoints, Worker, the configured database (initially D1), migrations, queue, consumer, buckets and secret bindings through Alchemy as needed. Keep customer operations behind runtime bindings. A redirect cannot grant access. Verify events, bind each to a known tenant, deduplicate deliveries and reconcile out-of-order changes.

On downgrade, preserve existing data and block new over-limit writes. Decide explicitly when previously scheduled paid work must stop. Keep feature rollout flags independent from paid entitlements and permissions.

## Client and UI

```tsx
// app/contacts/page.tsx
import * as Contact from '~/models/contact'
import { useAction, useQuery } from '@ta-sdk/react'
import { Form, Input, Button, Table } from '@ta-sdk/ui'

export default function ContactsPage() {
  const rows = useQuery(Contact.list)
  const create = useAction(Contact.create)

  return <>
    <Form action={create}>
      <Input name="name" />
      <Input name="email" />
      <Button>Add contact</Button>
    </Form>
    <Table rows={rows} />
  </>
}
```

The direct import is a design question. It requires a build boundary that emits only typed public references. Compare it with importing an explicit generated client from `~/api`. Reject a design if server code, provider credentials or internal commands reach the browser. Selecting a new workspace must invalidate old subscription state.

The list above returns a snapshot. Adding a [live source](runtime.md#live-sync) to the model leaves the page unchanged. Add editable shadcn components for authentication, user menu, workspace switcher, invitation, plan picker, billing portal and usage meter. Expose loading, empty, denied and retry states. Hiding a button is only a UI convenience.

## Proposed module boundaries

Follow the [scoped package map](batteries.md#package-map). The CRM imports only the capabilities it uses. Keep React bindings separate from editable UI components. Compare generated rules and scoped operations with native Effect Schema and Alchemy implementations in the same maintenance test.
