# React screens and actions

This private workspace package uses React 19. Pick the smallest part your app needs.
`ListScreen` draws a complete page. `ListResults` gives a custom list the same queries,
linked names and pagination. `RowActions` works on its own inside an operations provider.
Apps that only need hooks can import [@ta-sdk/react](../react/README.md) directly.

## Open a list

Create the browser client with `client<typeof Api>('/api')` from `@ta-sdk/rpc/client`.
Give `readModels` the outline the server makes available to this session and that same client.
The example below uses a client named `crm`, an account client named `account` and the
outline for the CRM. Your app owns sign-in and navigation.

```tsx
import { ListScreen, ModelsContext } from '@ta-sdk/interface'
import { OperationsProvider, readModels } from '@ta-sdk/react'
import '@ta-sdk/interface/styles.css'

const models = readModels(outline, crm)

function Deals() {
  return (
    <OperationsProvider whoAmI={account.WhoAmI} logOut={account.LogOut}>
      <ModelsContext value={models}>
        <div className="ta-interface">
          <ListScreen of={crm.ListDeal} />
        </div>
      </ModelsContext>
    </OperationsProvider>
  )
}
```

Use one provider per client and workspace. If available metadata changes, replace the
outline too. The provider reads session changes on refresh or after a denied operation.
The screen clears old records and drafts when the session changes. Keep private details
out of the outline. The server checks each request, even when someone keeps an old button.

`of` is required. Use `values` for field formatting, `sum` for a numeric board total,
`applies` for additional action restrictions, `leadsTo` for transitions decided by code,
`top` for content above the results and `Form` for a custom editor taking `RecordFormProps`.
See the [screen API](src/components/list-screen.tsx).

## Replace a layout

Pass `views={{ list: CompactDeals, calendar: false }}` to replace the list and hide the
calendar. A board needs a state and a calendar needs a date. Each has its own query.

```tsx
import { linkTo, ListResults, nameOf, RowActions, type ViewProps } from '@ta-sdk/interface'

function CompactDeals(props: ViewProps) {
  const { model, parts, place } = props
  return (
    <ListResults {...props}>
      {(records) => records.map((record) => (
        <div key={record.id}>
          <a id={record.id} href={linkTo({ ...place, opened: record.id })}>
            {nameOf(model, record)}
          </a>
          <RowActions model={model} record={record} applies={parts.applies} />
        </div>
      ))}
    </ListResults>
  )
}
```

Keep the link ID for keyboard focus and spread `place` to preserve the URL on return.
`ListResults` calls `onShown` for the detail panel and handles loading, empty results,
failures and **Show more**. Use `Value` for linked names as in the
[compact layout fixture](test/compact-deals.tsx).
A view that fetches its own records must call `onShown` with the visible records
and clear them with `undefined` when they disappear.

For buttons alone, pass a model from `useModels(models)` and a visible saved record.
`RowActions` narrows actions to the record's branch and omits completed actions.
Use `label={(action) => …}` for custom wording and `onDone` for focus after success.
Conflicts offer a manual refresh. A lost response triggers a read without repeating the write.

## Theme and upgrades

Import the stylesheet once and put `ta-interface` on the containing element.
Styles use CSS `@scope` and `light-dark()`. Controls outside the container keep their styling.
Set `--paper`, `--ink`, `--accent`, `--font`, `--tap` or `--round` on that element.
See [all theme variables](src/styles.css).

The package is experimental. Check the root exports and stylesheet when upgrading.
Additional controls are available through `@ta-sdk/interface/parts`.
Run the package checks from the repository root.

```sh
pnpm typecheck
pnpm --filter @ta-sdk/interface --filter @ta-sdk/react test
```
