# @ta-sdk/react

The part of a page that is the same in every app: calling an operation, reading lists again
after a change, saying why something was refused, and knowing what to offer. It draws
nothing. The components are files in your app, and you change them freely:
[examples/crm](../../examples/crm/README.md) has a full set.

Not published, and still experimental: names and signatures may change.

```tsx
import { client } from '@ta-sdk/interop/client'
import { type ItemOf, OperationsProvider, useList, useOperation } from '@ta-sdk/react'
import type { Api, Auth } from './crm.ts'

const crm = client<typeof Api>('/api')
const account = client<typeof Auth>('/api/auth')

const Win = ({ deal }: { deal: ItemOf<typeof crm.ListDeal> }) => {
  const win = useOperation(crm.WinDeal)
  return (
    <>
      <button
        disabled={win.isBusy || !win.isAllowed}
        onClick={() => win.run({ id: deal.id, revision: deal.revision })}
      >
        Win
      </button>
      {win.problem && <p role="alert">{win.problem.message} {win.problem.next}</p>}
    </>
  )
}

const OpenDeals = () => {
  const { items, problem, hasMore, more } = useList(crm.ListDeal, { where: { stage: 'open' } })
  if (!items) return <p>{problem ? problem.message : 'Loading'}</p>
  return (
    <>
      {items.map((deal) => <p key={deal.id}>{deal.title} <Win deal={deal} /></p>)}
      {hasMore && <button onClick={more}>Show more</button>}
    </>
  )
}

export const Page = () => (
  <OperationsProvider whoAmI={account.WhoAmI} logOut={account.LogOut} alwaysAllowed={[account.LogIn]}>
    <OpenDeals />
  </OperationsProvider>
)
```

Now guess: Ana clicks Win twice, fast. What is sent, and what does she see?

One `WinDeal`. The button stays busy until every list on the screen has been read again,
so the deal is gone from the open ones before she can click anything old. Ben, a member,
sees the button disabled.

## `isAllowed` protects nothing

It only hides or disables a button. The server decides, on every call. `run` does not look
at `isAllowed` either: run something you may not, and the server refuses it with
`AccessDenied`, which you get as `problem`.

`isAllowed` is true when `grants`, or those of one of the `branches`, holds the operation's own name, when the operation is in
`alwaysAllowed` or is your `logOut`, or when the app has no log in. It is false until the page knows who is
logged in. For a role in one branch, yes means "maybe somewhere": an operation by itself does not know which records
branches reach. [`useModels`](#pages-drawn-from-the-model) leaves out what no branch reaches, and
[`useOffered`](#only-what-this-person-may-do-to-this-record) tells about one record. Some reads share the grant of another operation: `CountDeal` and `AggregateDeal` need `ListDeal`.
For those it always says false, so ask about the other one: `useOperation(crm.ListDeal).isAllowed`.
[`useModels`](#pages-drawn-from-the-model) does that for those two by itself.

## Pages drawn from the model

`readModels` turns `Api.outline` into what a page needs: a title, a state, columns, forms
and one-click actions. Add a field to the model, and it is in all of them.

```tsx
const models = readModels(outline, crm) // the outline as your server gives it out

const Models = () =>
  useModels(models).map(({ name, columns, actions, create }) => (
    <section key={name}>
      <h2>{name}</h2>
      <p>{columns.map((field) => field.name).join(', ')}</p>
      {create && <p>You may add one.</p>}
      {actions.map(({ key }) => <p key={key}>You may {key}.</p>)}
    </section>
  ))
```

`useModels` gives only the models this person may list, each with only what they may do.
`count` and `aggregate` are there for whoever may list, if the app exposes them. It hides things, as `isAllowed` does, and protects nothing.

### Only what this person may do to this record

A role can hold [in one branch](../auth/README.md#a-role-in-one-branch). Then one unit gets a button and the next one does not:

```tsx
const Finish = ({ model, project }: { model: Model; project: Project }) =>
  useOffered(model, project).actions.map(({ key }) => <button key={key}>{key}</button>)
```

It gives back the same kind of model, without what the server would refuse for this record. Now guess: Cleo sees
the whole company and manages only Berlin. What does she get for a project in London? No button at all.

- **Adding.** `create` tells whether one more may be added in the same place. A place alone is enough:
  `useOffered(model, { unitId }).create`.
- **The top of a branch.** Its manager may edit it, and never move or delete it.
- **What it reads.** Nothing, for somebody who sees only what they may change. For Cleo it reads which units are
  below Berlin, once for the whole page. Until it knows, it offers nothing. This needs the right to list units there. Without
  it, she gets buttons on what is directly in Berlin, and none deeper, though the server would accept them.
- **What to ask about.** Only records, and places, that this person sees. For a unit they can't see it may say yes.
- **What decides.** `model.within` names the link that puts a record in a branch, such as `unitId`.
- **What it can't know.** An action with a `run` function may still refuse, or move the record out of the branch.

It hides buttons and protects nothing, as `isAllowed` does.

### What it reads from the outline

It takes everything from the outline, by these rules:

- **Title:** the first `text` field.
- **State:** the first `oneOf` that an action always sets, or that neither `create` nor
  `update` takes. A list has no state when nothing says so.
- **Columns:** every other field, except a text whose `max` passes 200 characters. A `text`
  without `max` counts as short, because most fields are written that way. Give notes a `max`.
- **One click or a form:** an action with nothing to fill in is under `actions`. `update` and
  the other actions are under `forms`.
- **Running it:** `change.inputFrom(values, record)` builds the input for `change.operation`.
  `change.isDone(record)` is true when the record already has what the action always sets.
- **What it leads to:** `change.sets` holds what the action always sets, such as
  `{ stage: 'won' }`, so a board knows where a card may go. It is `{}` for an action with a
  `run` function, because only that code knows.

An action whose input is an Effect Schema gets a form too, when that schema is a struct of
texts, numbers, dates, choices and yes or no. When it takes anything else, such as a list, it is
left out: draw that one yourself. A `Schema.Date` is a moment with a time. A rule the outline has
no word for, such as a pattern, is only told by the refusal.

The outline does not say everything. An action with a `run` function does not say when it
applies, so it is always offered. The outline knows no labels, no currencies and no starting
values. Restoring deleted records is not read yet.

## What to expect

- **Who is logged in.** `whoAmI` is any function that gives `{ grants }`, and whatever else
  your pages show. It can add `branches`, a list of `{ within, grants }` for roles that hold in one branch only,
  where `within` is the ID of the record at its top. For nobody it gives `null`, or is refused with `NotLoggedIn`, as the
  `WhoAmI` of [@ta-sdk/auth](../auth/README.md) is. `useSession()` tells which it is:
  `checking`, `loggedIn` with `me`, `loggedOut`, `unknown` when the first question got no
  answer, or `noLogin`. It is asked again after every change, and when an operation or a
  list is refused with `AccessDenied` or `NotLoggedIn`. A lost connection logs nobody out.
- **Log out.** Name the operation as `logOut`. Once it worked, `useSession()` says `loggedOut`
  and the lists are dropped, also when the connection is lost right after it. Without `logOut`,
  the page waits for `whoAmI` to say so.
- **Without log in.** Leave `whoAmI` out, and everything is offered.
- **Somebody else.** When anything in what `whoAmI` gives changes, the lists drop what they
  hold and read again. So leave out values that differ each time, such as the hour.
- **After a change.** `run` resolves with the result once the lists are read again. It
  resolves with `undefined` when it was refused, got no answer, or was busy. When nobody
  knows whether a change went through, the lists are read again too. Use `useOperation` for
  changes, and call `crm.CountDeal()` directly when you only want an answer.
- **Lists.** `items` is `undefined` until the first answer, also after the query changes. If
  reading again fails, the old items stay and `problem` says why. After an `AccessDenied` or
  `NotLoggedIn` they go, because this person may no longer see them. They also go when the app no longer takes the
  place where the next page starts, as after a lost branch, and the list starts again at its first page. An answer to an older
  question never replaces a newer one. Equal queries share one request. Nothing is kept once no
  component shows the list. After three pages, a change reads those three pages again.
- **"Show the latest".** `useRefresh()` gives a function that reads everything again. Offer
  it after a `Conflict`.
- **Problems.** A `problem` has a `message`, often a `next`, a `code`, and `fields` with one
  message for each wrong field, such as `{ title: 'Use at least 2 characters.' }`. An update
  and an action name a field like a create does: `title`, not `changes.title`. The words are
  English. `problemFrom(error)` makes the same from an error you caught yourself. A change
  without an answer may have gone through, and the words say so. A list never says that, and
  `problemFrom(error, 'read')` does not either.
- **Mistakes in the page.** An error that is no answer of the app is never shown as a problem.
  `run` rejects with it, `problemFrom` throws it, and a failed list or `whoAmI` throws it
  while drawing, so an error boundary catches it.
- **Clients.** Make each client once, outside your components. A new client on every render
  is a new question every time.

## Not built yet

Live updates, showing a change before the server confirms it, noticing a log in from another
tab before the next change, and words in other languages. A board, a calendar and charts are files in the
[example CRM](../../examples/crm/README.md#look-at-records-another-way), not in this package. It needs React 19 and the typed client of
[@ta-sdk/interop](../interop/README.md#typed-client). It needs no `@ta-sdk/auth`.
