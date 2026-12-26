# @ta-sdk/db

Models stored in your app's own database. Not published, and still
experimental: names and signatures may change.

```ts
import { error } from '@ta-sdk/core'
import { boolean, email, inspect, model, models, text } from '@ta-sdk/db'
import { SQLite } from '@ta-sdk/db/sqlite'
import { Layer } from 'effect'

const AlreadyArchived = error('AlreadyArchived', 'This contact is already archived.')

export const Contact = model('Contact', {
  name: text.min(2).max(100).editable(),
  email: email.unique().editable(),
  archived: boolean.default(false).readonly(),
}).actions({
  archive: {
    errors: [AlreadyArchived],
    *run(contact) {
      if (contact.archived) return yield* AlreadyArchived()
      return { archived: true }
    },
  },
  restore: { set: { archived: false } },
  rename: { set: ['name'] },
  toggle: { set: (contact) => ({ archived: !contact.archived }) },
})

export const App = models('Crm', [Contact]).pipe(
  Layer.provide(SQLite.layer({ filename: 'crm.db' })),
  Layer.provide(MyAccessEvidence), // from @ta-sdk/core
)

const contact = yield* Contact.create({ name: 'Sam', email: 'sam@example.com' })
const renamed = yield* Contact.update(contact, { name: 'Sarah' })
const archived = yield* renamed.archive()
const again = yield* archived.rename({ name: 'Sam' })
yield* Contact.delete(again)
```

`inspect` says what a model does, from the same definition the app runs:

```ts
console.log(String(inspect(Contact)))
```

```text
restore needs the grant RestoreContact
  takes    the record you read
  changes  archived to false
  fails    AccessDenied, InvalidInput, NotFound, Conflict, InvalidRecord
```

It covers every field and operation. Without `String` you get the same facts as
plain data. It names private fields, so keep it on the server.

`expose` offers operations to AI agents, and only the ones you name:

```ts
const Tools = mcp('Crm', [expose(Contact, ['find', 'archive'])]) // mcp is from @ta-sdk/rpc/agent
```

See [@ta-sdk/rpc](../rpc/README.md).

For Cloudflare D1, use `D1.layer(binding)` from `@ta-sdk/db/d1`.

- **Access.** Each call needs a grant: `CreateContact`, `UpdateContact`,
  `DeleteContact`, `FindContact` or `ListContact`, which covers every other read of many records too.
  A [recoverable](#delete-and-bring-back) model adds `RestoreContact` and `ForceDeleteContact`. Pass the request's headers with `RequestHeaders`
  from `@ta-sdk/core`.
  They are the only thing that says who is calling, and each call is checked with its own. So it does not
  matter where the app is built, not even inside the request of somebody else.
- **Scope.** Records belong to the caller's workspace, or to the caller when
  there is none. Unique values are unique within that scope.
- **Reading many.** `where` narrows, `orderBy` sorts, and nothing runs until you
  end with `list`, `paginate`, `stream`, `first`, `count`, `exists` or `aggregate`. All need only
  `ListContact`, except `within` on a link to another model:

  ```ts
  const open = Deal.where({ stage: 'open', amount: { min: 1000 } })
  const biggest = yield* open.orderBy({ amount: 'desc' }).first()
  const total = yield* open.count()
  ```

  | Condition | Matches |
  | --- | --- |
  | `{ stage: 'open' }` | exactly this value, with the same upper and lower case |
  | `{ owner: null }` | an empty field |
  | `{ stage: { not: 'won' } }` | anything else, empty fields too |
  | `{ stage: { oneOf: ['won', 'lost'] } }` | any of these |
  | `{ amount: { min: 10, max: 20 } }` | a number, date or datetime in this range, ends included |
  | `{ title: { contains: 'website' } }` | a `text` or `email` field with this text anywhere in it |

  Every condition must hold, also across several `where` calls. Only fields
  callers can read may be named. A value of the wrong type fails with
  `InvalidInput`, but a value past a field's limits simply matches nothing. Each call returns
  a new query, so you can keep one and build on it.
  Without `orderBy` the oldest comes first, and age also settles ties. Empty
  fields sort lowest, and capitals before small letters. `first` fails with
  `NotFound` when nothing matches. `count` has no limit. One query
  takes up to 50 conditions and 90 values, and more fails with `InvalidInput`. A
  `oneOf` list counts as one value, except on `number` fields.
- **Searching text.** `contains` takes 1 to 100 characters, and other lengths fail with `InvalidInput`.
  `%`, `_`, `\` and spaces mean themselves. A to Z match a to z, and every other
  character matches only itself: `É` does not find `é`, and `e` does not find `é`. An empty field never
  matches. Links, choices, dates, numbers and `url` fields do not take it.

  No index helps, so the database reads every record in the caller's scope that the other conditions leave.
  With 100,000 records in one scope, a count or a page took about 0.1 seconds on SQLite and 0.2 on local
  D1 for a short title, and 0.2 and 0.3 for a field of 500 characters.
  Matches come in the order of the query, not best first.
- **Adding up.** `aggregate` calculates in the database, from every record that matches:

  ```ts
  import { avg, count, sum } from '@ta-sdk/db'

  const { open, won, deals } = yield* Deal.where({ ownerId }).aggregate({
    open: sum('amount', { where: { stage: 'proposal' } }),
    won: sum('amount', { where: { stage: 'won' } }),
    deals: count(),
  })
  ```

  | | Takes | Of nothing |
  | --- | --- | --- |
  | `count()` | no field | 0 |
  | `sum('amount')` | an `integer` or `number` field | 0 |
  | `avg('amount')` | an `integer` or `number` field | `null` |
  | `min('closes')`, `max('closes')` | also a `date` or `datetime` | `null` |

  Each takes a `where` like the query's, and both must hold. Empty fields are left out, so `avg`
  divides only by the records that have a value. A field that callers cannot read is refused.
  All of it is one read, so every result is from the same moment.

  The sum of an `integer` field is exact. When it passes what JavaScript holds, about 9 quadrillion
  either way, the whole call fails with `SumTooLarge`. A `number` field adds up as decimals do in
  JavaScript, so its last digits can be off. Decimals too large to add up
  fail the same way, also in `avg`. Keep money as whole cents in an `integer`.

  One call takes 1 to 40 aggregates. Each filter takes 50 conditions, and all filters
  together 100 conditions and 90 values. More fails with `InvalidInput`. The database reads every record that the
  query matches, so on a very large table narrow the query itself.
- **Pages.** `list` stops at 1000 records. `paginate` gives 50 at a time, or up to
  250 with `limit`:

  ```ts
  const page = yield* open.paginate({ limit: 20 }) // { items, hasMore, nextCursor }
  if (page.nextCursor) yield* open.paginate({ limit: 20, after: page.nextCursor })
  ```

  `nextCursor` is `null` exactly when nothing more matches. It marks a place, not a
  count, so records added or deleted before it never make you skip or repeat one.
  A record whose sorted field changes between two pages moves, so you may miss it or
  see it twice. Use a cursor with the same conditions and order, in the same
  workspace, or by the same caller where there is none. Otherwise it fails with
  `InvalidInput`. It holds the last record's sorted values, so treat it like the
  record. `paginate({ page: 3 })` jumps to a
  numbered page, where a record can be skipped or repeated as others come and go.
  Each field you sort pages by counts as two of the 90 values.
- **Related records.** `with` loads them under names you choose, in either direction:

  ```ts
  const deals = yield* Deal.with({ company: Company }).list()
  deals[0].company.name

  const top = Deal.where({ stage: 'open' }).orderBy({ amount: 'desc' })
  const companies = yield* Company.with({ deals: top }, { limit: 3 }).list()
  companies[0].deals.items // up to 3, with hasMore and nextCursor
  ```

  A name that is a link of the model, such as `company`, loads the one record it points
  to, or `null` when the link is empty or the record is [deleted](#delete-and-bring-back). Any other name loads a page of the records that
  link to this one: 5 for each, or up to 50 with `limit`. If a model links here twice,
  say which link: `Person.with({ sales: Deal.by('seller') })`. A wrong name or a private
  link is a type error, and throws.

  Pass a query to choose or sort what is loaded, or to load further from there, up to 3
  models deep. A `where` on it never removes the record that holds it. Loading needs the
  grant `List…` of each model loaded, and without one the whole read fails with
  `AccessDenied`. Each relationship is one extra read for all records together, not one
  per record. For the next page of a company's deals, use
  `top.where({ companyId: company.id })` with its `nextCursor`. A read that could give
  more than 40,000 records in all fails with `InvalidInput` before it starts.
  On D1 a model can hold 95 fields, and a recoverable one 94. An app with a wider one stops when it starts.
- **Streams.** `open.stream()` is an Effect `Stream` of every match, however many.
  It reads 250 at a time as you take them, and checks access each time, so a revoked
  grant ends it with `AccessDenied`. It is not a snapshot: it reads on from its place,
  like pages do.
- **IDs.** Each model has its own ID type, `Id<typeof Contact>`, written
  `contact_…`. A deal's ID passed to `Contact.find` is a type error. Check text
  from outside, such as a URL, with `Contact.isId(text)`.
- **Fields.** Private by default. `.readonly()` lets callers read a field.
  `.editable()` lets them set it too.

  | Field | Value |
  | --- | --- |
  | `text`, `email` | text |
  | `url` | text holding a full `http` or `https` address |
  | `integer` | a whole number JavaScript holds exactly |
  | `number` | any finite number |
  | `boolean` | `true` or `false` |
  | `json(schema)` | a plain JSON value checked by an Effect Schema |
  | `date` | a calendar day as text, such as `'2026-12-23'` |
  | `datetime` | one moment, as a `Date` |
  | `oneOf('lead', 'customer')` | one of these texts |
  | `belongsTo(Company)` | the ID of a company |
  | `belongsTo(itself)` | the ID of another record of the same model |

  `.min()` and `.max()` count characters in `text`, `email` and `url`. An emoji
  counts as one, except joined ones such as flags and families. In `integer` and
  `number` they bound the value. Both ends are allowed. A limit or default that
  cannot work throws where you declare it.
- **JSON fields.** Pass the value directly, including in actions. For example,
  with `Schema` from `effect` and `json` from `@ta-sdk/db`:

  ```ts
  const Body = Schema.Struct({ labels: Schema.Array(Schema.String) })
  const Draft = model('Draft', {
    body: json(Body).default({ labels: [] }).editable(),
  })
  const draft = yield* Draft.create({ body: { labels: ['Home'] } })
  ```

  A write replaces the whole field. A create gets its own copy of the default.
  Use plain JSON schemas without transformations. Numbers must be finite and
  cannot be minus zero. Nested values can be null when their schema allows it.
  Use `.nullable()` for the whole field. The database stores JSON as text and an
  empty field as SQL NULL. JSON fields cannot be unique, filtered, sorted or
  aggregated. Exposed operations mark JSON inputs as `undescribed` in their
  outline. Use the operation's input schema for the nested fields.
- **Empty fields.** A create must give every editable field, unless you say
  otherwise:

  | Declared | On create | When empty it reads as | Cleared with |
  | --- | --- | --- | --- |
  | `text` | required | never empty | |
  | `text.optional()` | may be left out | missing from the record | not built yet |
  | `text.nullable()` | required, `null` allowed | `null` | `null` |
  | `text.nullable().optional()` | may be left out | `null` | `null` |

  `.default(value)` fills in a field that a create leaves out. Any number of
  records may leave a unique field empty.
- **Relationships.** `company: belongsTo(Company)` stores and reads a
  `companyId`, which callers pass as `{ companyId: company.id }`. It has the same
  modifiers as other fields. An ID that is not in the caller's scope fails with
  `MissingReference`. Deleting a record for good while others point to it fails with
  `StillReferenced`. The database enforces both. An action's own `input` keeps the
  names you give it, so `input: { company: belongsTo(Company) }` takes `company`.
- **Trees.** `belongsTo(itself)` links a model to itself, for departments in departments or
  replies to replies:

  ```ts
  const Unit = model('Unit', {
    name: text.editable(),
    parent: belongsTo(itself).nullable().default(null).editable(),
  })

  Unit.where({ parentId: { within: nordics.id } }) // everything below it, however deep
  Unit.with({ parent: Unit, children: Unit.by('parent') })
  ```

  It works like any other link, and it needs `.nullable()` or `.optional()`, because the first
  record has nothing to point to. A change that would put a record under itself, directly or
  further down, fails with `UnderItself`, also when two people move records at the same time. A
  model can have several such links, and each is a tree of its own. So do not use it for links
  that may go in a circle, such as two people who are each other's partner. `within` leaves out the
  record you name. On a recoverable model it goes past deleted records to what is below them.
  In an action, name the model's own field, as in `input: ['parentId']`.

  A link to such a model takes `within` too. It finds what belongs to that record or to any below it,
  the record you name included, in one query:

  ```ts
  const Project = model('Project', { title: text.editable(), unit: belongsTo(Unit).editable() })

  Project.where({ unitId: { within: nordics.id } }) // the projects of Nordics and of every unit below it
  ```

  The answer tells about the units, so it also needs the grant `ListUnit`, as loading them does. Without it
  the read fails with `AccessDenied`. An ID from another workspace finds nothing.
  Projects of a deleted unit are included, also when you name the deleted unit itself: they still exist,
  and a total without them would be wrong. It works when callers can read exactly one link of `Unit` to itself. With none, or with two, `within` is a type error and fails
  with `InvalidInput`.
- **A role in one branch.** See [Work in one branch](#work-in-one-branch).
- **Changes.** `update` and `delete` take the record you read, or its ID and
  `{ revision }`. If someone changed it since, they fail with `Conflict` and
  write nothing. An update leaves omitted fields as they are.
- **Actions.** `set` holds the new values, the editable fields the caller
  supplies, or a pure function of the current record. An action may change any
  field, also ones callers cannot set. Each needs its own grant, such as
  `ArchiveContact`, and `Contact.archive.operation` holds that name. It runs on
  the revision its record was read at, and fails with `Conflict` after another
  change. Copying a record with `{ ...contact }` leaves its actions behind.
- **Rules.** Use `run` instead of `set` when an action can refuse. It gets the
  current record, returns the new values from an Effect or a generator, and may
  fail only with an error listed in `errors`. Make one with `error` from
  `@ta-sdk/core`, or list a tagged Effect error class. The caller gets that
  same error, and nothing is written. Any other error is treated as a bug: the
  caller sees no typed failure, and the server log names the action. Two actions
  can share an error, but two errors of one model cannot share a code.
  A value returned as `undefined` leaves its field unchanged.
- **Input.** `input` says what the caller passes to `run` or a `set` function:
  fields of the model as `['name']`, new ones as `{ reason: text.optional() }`,
  or an Effect Schema that works both ways, so not a one-way hash. It is checked
  before your code runs, and before the grant, so bad input gives `InvalidInput`
  to any caller.
- **Bad values.** `InvalidInput` means the caller sent something the model does
  not allow. Its `issue` names every wrong field and the rule it broke. `InvalidChange` means an action's function
  gave such a value. It names the action, not the value, which may be private.
- **Deletion.** `delete` removes the record for good and frees its unique
  values, unless the model is [recoverable](#delete-and-bring-back). Its past values stay
  in the event log and in stored receipts, so this is not erasure of personal data.
- **Rows that no longer fit.** A record's row is its only copy. When a model changed and its rows did not,
  such as after removing a choice, anything that reads such a record fails with `InvalidRecord`: `find`, a
  list, page or stream, a record loaded with `with`, and every command on it. One such record fails the whole
  read, so that none goes missing unnoticed, and a command changes nothing. Only the fields that callers read
  are checked. An old private value outside the rules stops nothing. The error names the model and those
  fields, never a value. Only the server log names the records, up to 50 for each read. Fix the rows or
  loosen the model. `count`, `exists` and `aggregate` read no records, so they still answer. A value of the wrong type,
  such as text that somebody put in a number field by hand, can make the result of `aggregate` wrong. Callers over HTTP
  and MCP only see `Something went wrong.`
- **Storage.** A command's events, receipt and row commit in one write.
  Alchemy Domain runs every command.

## Delete and bring back

`delete` is for good, unless the model says `.recoverable()`:

```ts
const Deal = model('Deal', { title: text.unique().editable() }).recoverable()

yield* Deal.delete(deal) // gone from every ordinary read
const [gone] = yield* Deal.deleted.orderBy({ deletedAt: 'desc' }).list()
const back = yield* Deal.restore(gone) // the deal as it was
yield* Deal.forceDelete(back) // for good
```

| Call | Works on | Needs the grant | Can also fail with |
| --- | --- | --- | --- |
| `Deal.delete` | a record that is not deleted | `DeleteDeal` | |
| `Deal.restore` | a deleted record | `RestoreDeal` | `NotUnique` |
| `Deal.forceDelete` | either | `ForceDeleteDeal` | `StillReferenced` |
| `Deal.deleted` | reads deleted records | `RestoreDeal` | |

- **What the calls take.** The same as `update`: the record, or its ID and `{ revision }`. Deleting
  and restoring each raise `revision` by one and set `updatedAt`. An older revision fails with
  `Conflict`. To undo a delete, read the record from `Deal.deleted`, because that one has the new
  revision.
- **The wrong kind of record gives `NotFound`.** `find`, `update`, `delete` and every action say so for
  a deleted record, and `restore` for one that is not deleted. When two people delete or restore the
  same record at once, one succeeds and the other gets `NotFound`.
- **Reading.** Ordinary reads never give a deleted record, by ID or in a list, count, page, stream or
  `with`. `Deal.deleted` takes everything a query does, also `find(id)`, and its `where` and `orderBy`
  take `deletedAt` too. Without `orderBy` the oldest record comes first, not the one deleted first.
- **`deletedAt`.** `null` on an ordinary record, and a `Date` on a deleted one. Only the server sets it.
  Naming it in `Deal.where` fails with `InvalidInput`: use `Deal.deleted`. A deleted record has no
  action methods.
- **Links.** A record can be deleted while others point to it. They keep their link, and `with` gives
  `null` for it until the record is back. That is why the type of a link to a recoverable model always
  includes `null`. `Deal.with({ company: Company.deleted })` loads the deleted one instead, and
  needs the grant `RestoreCompany`. A new link to a deleted record fails with `MissingReference`, but an
  update may send along a link the record already has. A restored record keeps its own links, also to records deleted meanwhile.
- **For good.** `forceDelete` fails with `StillReferenced` while anything points to the record, and
  deleted records count too. Force delete those first.
- **Unique values.** A deleted record frees its values, so someone else can take them. `restore` then
  fails with `NotUnique` and the record stays deleted. `text.unique({ includeDeleted: true })` keeps the
  value reserved until `forceDelete`. The database enforces both.
- **Names.** On a recoverable model no action can be called `deleted`, `restore`, `forceDelete` or
  `deletedAt`, and no field `deletedAt`. Such a name is a type error, and throws. So the `Contact` above,
  with its own `restore` action, would have to rename it first. `.recoverable()` can come before or after
  `.actions()`, but pass the finished model to `belongsTo`. Without `.recoverable()`, none of these exist,
  and `includeDeleted` is refused where the model is used, such as in `models()`. `models()` also refuses two
  names that would mean the same: an action `listDeleted` here, or a model `DealSoft` beside a recoverable `Deal`.
- **Events.** The log holds `DealSoftDeleted` and `DealRestored`. `DealDeleted` means gone for good, as in
  every model.

For agents and HTTP, expose `delete`, `restore`, `forceDelete` and `listDeleted`. That last one is
called `ListDeletedDeal`, works like `ListDeal`, and needs the grant `RestoreDeal`.

There are no migrations yet, so `.recoverable()` works only on a table that was created with it.

## Work in one branch

Somebody can see and change one branch of a tree and nothing else. Each model says which of its links decides:

```ts
const Unit = model('Unit', {
  name: text.editable(),
  parent: belongsTo(itself).nullable().default(null).editable(),
}).access({ within: 'parent' })

const Project = model('Project', {
  title: text.editable(),
  unit: belongsTo(Unit).editable(),
}).access({ within: 'unit' })
```

With [@ta-sdk/auth](../auth/README.md#a-role-in-one-branch), `Auth.addMember({ …, role: 'manager', within: berlin.id })` gives
somebody that branch. Without it, your own `AccessEvidence` says who has which:

```ts
{ actor, grants: new Set(), branches: [{ within: berlin.id, grants: new Set(['ListUnit', 'ListProject', 'FindProject', 'UpdateProject']) }] }
```

Now this person can reach exactly the projects that `Project.where({ unitId: { within: berlin.id } })` finds, and
of the units Berlin itself and all below it. For them nothing else exists:

| They ask for | They get |
| --- | --- |
| a list, page, stream, count, sum or search, also of deleted records | only what is in the branch |
| `find` of a record outside it | `NotFound`, as for an ID that never existed |
| `within` a unit above or beside theirs | nothing, as for an ID that never existed |
| a related record outside it, loaded with `with` | `null`, or a page without it |
| a change, an action, a delete or a restore of a record in the branch | the same as with a role for the whole workspace |
| any of those on a record outside it, also with an old revision | `NotFound`, as for an ID that never existed |
| a new record outside it, a move out of it, or a new link to a record outside it | `MissingReference` on that field, as for an ID that never existed |
| a record whose `unit` is empty, where the model allows it | `MissingReference` on `unitId`, because it would be in no branch |
| to move or delete Berlin itself, or to restore it | `AccessDenied`, or `Conflict` with an old revision. Its name and other fields they can change |
| a model without `.access` | `AccessDenied` |

- **Whoever has a grant for the whole workspace** sees everything, as without `.access`. A read whose own grant is for the
  whole workspace is never narrowed: when it also needs a grant held only in a branch, it fails with `AccessDenied`.
- **The place of a branch belongs to whoever has the unit above it.** That is why Berlin itself stays where it is, while
  every unit below it can move to any place in Berlin. Sending along the parent that Berlin already has is no move.
- **Nothing goes out and nothing comes in.** The check runs inside the write itself. When somebody else moves a unit away
  at the same moment, a project can no longer be put in it. When the unit takes the project itself along, a move, a new link or a
  delete for good is answered as if it came just after that. Any other change counts as made just before it. A link that a record already has may stay and be sent along, also
  one to a hidden record. Handing a project to another branch takes a role with that operation in both.
- **Something still points here.** A delete for good fails with `StillReferenced`, and `by` names only models with a record
  in the branches where this person may delete. It does so also when they may not read those models. When only others point here, `by` is empty and the message says "Something you may not see still points here".
- **Several branches** add up, and a record in two of them counts once. Each operation works only in the branches that
  grant all it needs, so a right to delete in London is none in Berlin. And `within` on `unitId` finds only projects of branches with both `ListProject` and `ListUnit`.
- **`with` checks each model on its own**, and `within` needs its grants together. Take `ListProject` for the whole workspace
  and `ListUnit` in Berlin. `Project.with({ unit: Unit })` gives every project, with `unit: null` outside Berlin.
  `Project.where({ unitId: { within: berlin.id } })` fails with `AccessDenied` for `ListUnit`.
- **Another tree** is filtered by its own branches. If projects also stand on a shelf, `within` on `shelfId` finds something
  only for somebody who has a branch in the tree of shelves too.
- **It follows the tree.** Move a unit, and from the next call on its records are seen from its new place.
  The branch is read in every call, and nothing about it is stored on a project.
- **Cursors and streams** belong to the branches too. When the caller's branches change, an old cursor fails with
  `InvalidInput`, and a running stream ends with it.
- **Loaded links may be `null`.** `Project.with({ unit: Unit })` gives `Unit | null` once `Unit` has `.access`, for every
  caller, because the type cannot know who asks. Somebody who sees everything can get `null` too, also for a required
  link, if the link moved during the read and its old target was deleted.
- **What can still show.** A visible record keeps the ID of a hidden one it links to, such as the `parentId` of Berlin.
  The ID is random and nothing can be read with it. Two refusals can tell that something hidden is there, because the
  database must refuse: `StillReferenced` as above, and `UnderItself` when a chain of links leads through a hidden record back to this one.
  Everybody who can link to a model without `.access` learns whether an ID of it exists.
- **Don't give changes for the whole workspace together with reads for one branch.** A grant for the whole workspace is
  never narrowed. So somebody with `UpdateProject` for everything and `ListProject` in Berlin can change any project whose
  ID and revision they know, and the update gives them the whole hidden record back. They also learn whether an ID exists. The other way round is safe:
  reads for the whole workspace and changes in one branch. A change outside it then fails with `NotFound`, although the list shows the record.
- **Forgetting the mark hides too much, never too little.** For a list that everybody shares, such as products,
  give `ListProduct` for the whole workspace. Filtering `within` its tree finds nothing for a role in one
  branch, unless that tree has `.access` too and the role is in a branch of it.
- **An empty link** is in no branch, so only a role for the whole workspace sees that record.
- **The app stops when it starts** if the link is not there, is private, or leads to a model that is not itself
  a tree with `.access`. So a comment on a project needs a `unit` of its own. It also stops for a unique field on a model
  with `.access`: "already taken" would tell about other branches.
- **`access` is a reserved name.** No action can be called that.
- `inspect(Project).within` is `'unit'`, and as text it says so in a sentence.

A branch costs no extra query, but it is found again in each read. On local D1 with 2,000 units and 200,000
projects, a branch of 259 units and 25,900 projects counts in about 27,000 rows read, where the whole workspace
takes 200,000. A list sorted by `id` is the exception. Its first 50 read 1,115 rows there, and 51 for the whole
workspace. A change reads the way up from its record, about two rows for each level. It reads it again for each new link and for a
delete for good, and a new link also reads the way up from its target. A caller with many branches adds about a row for each. For
somebody with a role for the whole workspace it reads what it did without `.access`. How long an answer takes was not
studied, so it might tell something.

## Not built yet

Unique values in each branch, custom action results, clearing an
`.optional()` field
that is not `.nullable()`, erasure, filters on related records, adding up related records or by group, text search over several fields, by rank or with typos, bulk
writes and restores, removing deleted records after a time, loading related records for agents and HTTP callers,
cascading deletes, migrations, PostgreSQL, live
reads, scheduled commands and Domain projections, policies and views. `list`
returns at most 1000 records. `createTables` fills an empty database for tests
and local use.

## Keep derived rows in the same write

The optional third argument of `models(name, models, project)` is a synchronous
`Projection`. For every accepted event, it returns parameterized SQL statements
for the database to run after the row change in the same transaction or D1 batch.
The [database host tests](test/host.test.ts) cover rollback and command replay.

The callback sees the model name, workspace scope, record ID, revision, prior
state and event. Treat these as private server data. Check the event shape
before using it. The callback can run again after a race, so keep it free of
external effects. A replayed receipt skips the projection. A failure rolls back
the row, event, receipt and derived rows together.

Custom database adapters now implement `read({ sql, params })` as well as
`execute` and `write`. Use trusted SQL and bound parameters only. This low-level
method does not check model permissions. Authorize the record before reading
its derived data.
