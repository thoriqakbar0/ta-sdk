# @ta-sdk/db

Models stored in your app's own database. Not published, and still
experimental: names and signatures may change.

```ts
import { email, model, models, text } from '@ta-sdk/db'
import { SQLite } from '@ta-sdk/db/sqlite'

export const Contact = model('Contact', {
  name: text.min(2).max(100).editable(),
  email: email.unique().editable(),
})

export const App = models('Crm', [Contact]).pipe(
  Layer.provide(SQLite.layer({ filename: 'crm.db' })),
  Layer.provide(MyAccessEvidence), // from @ta-sdk/core
)

const contact = yield* Contact.create({ name: 'Sam', email: 'sam@example.com' })
```

For Cloudflare D1, use `D1.layer(binding)` from `@ta-sdk/db/d1`.

- **Access.** Each call needs a grant: `CreateContact`, `FindContact` or
  `ListContact`. Pass the request's headers with `RequestHeaders`.
- **Scope.** Records belong to the caller's workspace, or to the caller when
  there is none. Unique values are unique within that scope.
- **Fields.** Private by default. `.readonly()` lets callers read a field.
  `.editable()` lets them set it too.
- **Storage.** A command's events, state, receipt and row commit in one write.
  Alchemy Domain runs every command.

## Not built yet

Update, delete, filters, pagination, relationships, migrations, PostgreSQL,
live reads, scheduled commands and Domain projections, policies and views.
`list` returns at most 1000 records. `createTables` fills an empty database for
tests and local use.
