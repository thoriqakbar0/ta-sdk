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

The components are plain files in [examples/page](../page/README.md). In your own app you copy
that folder, point the `example-page/…` imports to the copy, and every file is yours. Here two examples use one copy, so an edit shows in both.

Start in [page/app.tsx](page/app.tsx), where one list screen draws every model. Name a model there to change a part of its screen:

```tsx
const pages = {
  Deal: (
    <ListScreen
      of={crm.ListDeal}
      values={{ amount: (deal) => <Money amount={deal.amount} /> }}
      sum={worth}
      Form={DealForm}
      views={{ calendar: false }}
    />
  ),
}
```

| To change | Do this |
| --- | --- |
| How a value looks, in its column and in the record | `values` |
| What each column of the board adds up | `sum`: [see below](#say-what-deals-are-worth) |
| When an action such as Win is offered | `applies` |
| Where an action leads on the board | `leadsTo`, for actions with a `run` function: [see below](#look-at-records-another-way) |
| The list, board or calendar | `views`: your own component, or `false` to leave it out |
| What stands above the records | `top`, any component of yours |
| The form to add and edit | `Form`, a component that takes the props of [record-form.tsx](../page/components/record-form.tsx) |
| A whole page | Put your own component in `pages` instead of `<ListScreen>`, or `false` to leave it out, also of Find and of links. `Overview` and `Settings` are pages too |
| The charts on the first page | `Overview: <Overview>…</Overview>` in `pages`, with your own charts inside. `sums` adds what a number adds up to |
| Colors, the font and round corners, light and dark | [theme.css](../page/public/theme.css) |
| Everything else | The component's own file in [examples/page/components](../page/components) |

## Look at records another way

Every list page offers the views its model can fill. The address holds the view, so a link or
the Back button brings you to the same one.

- **Board**, for a model with a state. A column for each state, and one for records without
  any. Drag a card, or press its arrow, which also works by keyboard and touch. Both run an
  action of the model, such as `WinDeal`, never a plain update. When the server refuses, the
  card goes back and says why. An action that asks something opens its form first.
- **Calendar**, for a model with a date. A month on a laptop, a list of days on a phone. It
  goes by the first date of the model, and says how many records have none. For another date,
  put `views={{ calendar: (props) => <Calendar {...props} by="startsOn" /> }}`.
- **Overview**, the first page. How many there are of everything, and a chart for the state
  and one for each date. The server counts, so a chart is never one page of a list. It says what it
  covers. A model needs `aggregate` for these, and all its numbers come in as few calls as they fit in. `NumberChart`, `BarChart` and `LineChart` in
  [chart.tsx](../page/components/chart.tsx) take any numbers you have.

An action with `set` says by itself where it leads. One with `run` decides in its code, so the
app says it: `leadsTo={{ win: 'won' }}`, or `null` for no state. Leave one out, and no card can be moved by it.

## Say what deals are worth

The app names a number field once, in [page/money.tsx](page/money.tsx), and how to say its sum:

```tsx
export const worth: SumOf<typeof crm.ListDeal> = {
  field: 'amount',
  draw: (sum) => <Money amount={sum} unknown=", currency not known" />,
}
```

Then each place asks for it in one line, and a place that does not ask has none:

| Where | What to write |
| --- | --- |
| Beside each column of the board | `<ListScreen of={crm.ListDeal} sum={worth} />` |
| A chart by state on the first page | `<Overview sums={{ Deal: worth }} />` |
| In a page of your own | `<ByState of={crm.ListDeal} sum={worth} />`, or `<Total … sum={worth} />`, as below |

- **The database adds up**, so the sum covers every deal and not only those on the screen. The
  board follows its filters. Expose `aggregate` on the model, as `Deal` does in [crm.ts](crm.ts).
- **A sum comes with the count of its records, in one call.** So a column of the board counts just the
  deals that it adds up.
- **No total of all deals.** Won, open and lost deals added together mean nothing, so on the first
  page a model with a state gets a chart and no number. A model without a state gets a number.
- **Records without a number are in no sum**, and it says how many: "1 of 3 quotes, added up. 2 have
  no price". That can happen when the field is `.nullable()` or `.optional()`.
- **Who may not list deals sees no sum of them.** It needs the same grant as the list.
- **A sum that is refused or lost says "not added up"**, and never 0. The page says why.
- **Never add up different currencies.** Here a workspace has one. In the
  [example organisation](../organisation/README.md) each unit may have its own, so it shows no sums.

For what won deals are worth, put a number in a page of your own, and narrow it with `only`. It takes
what the address of a list takes, and its name goes into the words below the number:

```tsx
const Won = () => (
  <Total of={crm.ListDeal} sum={worth} only={{ query: { stage: 'won' }, name: 'at stage Won' }} />
)
```

It reads "All 6 deals at stage Won, added up". Without `sum` it counts them, and `ByState` and `ByWeek` take
`only` too. A filter that deals do not have, such as `stagee`, or a stage that is none of theirs is a type
error, and the page stops with an error that names it. Otherwise the number would cover more than its name
says. An address is different: a visitor may have typed it, so what does not fit is left out.
[unit-page.tsx](../organisation/page/unit-page.tsx) is such a page.

## Settings

A setting for the whole workspace is a model with one record, such as `Money` in
[crm.ts](crm.ts). Name the model under `settings` in [page/app.tsx](page/app.tsx), and its form stands
on the Settings page instead of a page of its own. Roles decide who may change it, as they do
for every model: Ben sees the currency, and only Ana may choose it. The currency is only how
amounts are shown. Choosing another one converts nothing.

## Good to know

- **Who may do what.** A page offers only what your role allows. That is a courtesy: the
  server checks every call. Ben, a member, may not win, lose or delete a deal.
- **The outline.** `Api.outline` says what the API offers, and the page reads it from
  `/outline`. The API gives it to nobody by itself. [server.ts](../page/server.ts) gives it to
  everybody, and says why.
- **Find** looks through the newest 250 records of each model. The pages do
  not use the API's `contains` filter yet, so a list has filters and no search box.
- **Labels** come from the names in the model: `closesOn` reads "Closes on".
  [words.ts](../page/lib/words.ts) makes them.
- **Forms** send only what the person changed. What they may not see stays as it is, and a new
  record leaves a blank to the default of the model. A number or date that is not clear is
  marked, and never guessed.
- **Two people, one deal.** Who saves last is told that the deal changed, and keeps what they
  typed.

Not built yet: restoring deleted records, saved views, and settings for one person. The API
cannot do these yet: change your name or password, rename a workspace, invite
people, and switch workspace.
