# The example CRM

Run `pnpm install`, then `pnpm crm`, from the root of this repository. Open the address it
prints. Every start is a fresh one.

Now guess: you add this line to `Deal` in [crm.ts](crm.ts), and start it again. What changes?

```ts
source: oneOf('referral', 'website').nullable().default(null).editable(),
```

The list has a column Source and can filter by it. The record shows it, and the form to add
or edit a deal asks for it. You edited nothing else, because the pages draw themselves from
what the API offers.

## Change a part

The components are plain files, and they are yours. Start in [page/app.tsx](page/app.tsx),
where one list screen draws every model. Name a model there to change a part of its screen:

```tsx
const pages = {
  Deal: (
    <ListScreen
      of={crm.ListDeal}
      values={{ amount: (deal) => dollars.format(deal.amount) }}
      Form={DealForm}
    />
  ),
}
```

| To change | Do this |
| --- | --- |
| How a value looks, in its column and in the record | `values` |
| When an action such as Win is offered | `applies` |
| The form to add and edit | `Form`, a component that takes the props of [record-form.tsx](page/components/record-form.tsx) |
| A whole page | Put your own component in `pages` instead of `<ListScreen>` |
| Colors, the font and round corners, light and dark | [page/theme.css](page/theme.css) |
| Everything else | The component's own file in [page/components](page/components) |

## Good to know

- **Who may do what.** A page offers only what your role allows. That is a courtesy: the
  server checks every call. Ben, a member, may not win, lose or delete a deal.
- **The outline.** `Api.outline` says what the API offers, and the page reads it from
  `/outline`. The API gives it to nobody by itself. [server.ts](server.ts) gives it to
  everybody, and says why.
- **Find** looks through the newest 250 records of each model. The API has no text search
  yet, so a list has filters and no search box.
- **Labels** come from the names in the model: `closesOn` reads "Closes on".
  [page/lib/words.ts](page/lib/words.ts) makes them.
- **Forms** send only what the person changed. What they may not see stays as it is, and a new
  record leaves a blank to the default of the model. A number or date that is not clear is
  marked, and never guessed.
- **Two people, one deal.** Who saves last is told that the deal changed, and keeps what they
  typed.

Not built yet: charts, a calendar, a board, restoring deleted records, changing your name or
password, and settings beyond Profile.
