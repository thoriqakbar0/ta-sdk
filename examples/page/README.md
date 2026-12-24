# What the example pages share

The components, the styles, the log in and the small server that
[examples/crm](../crm/README.md) and [examples/organisation](../organisation/README.md) both use. It is not a
package to install, and nothing here is published.

**In your own app, copy this folder into it.** Then every file is yours, and you change it like any
other. In your own files, `example-page/…` must then point to the copy: write `../page/start.tsx`, for
instance, instead of `example-page/start.tsx`. Here two examples use one copy, so an edit shows in both.

| Where | What |
| --- | --- |
| [components](components) | Everything you see, one file for each part, with its styles beside it |
| [lib](lib) | What the components work out: addresses, words, dates, what a form sends |
| [public/theme.css](public/theme.css) | Colors, the font and round corners. An example can change them in a file of its own |
| [start.tsx](start.tsx) | Draws an app on its page |
| [server.ts](server.ts) | Serves the pages from their source, with the API and the log in beside them |
| [demo.ts](demo.ts) | People to try an example as |

`Entrance` shows the log in, and then the app. `pages` names what is different from the usual
list screen, by the name of a model:

```tsx
<Entrance pages={{ Overview: false, Project: <ListScreen of={api.ListProject} top={<Branch />} /> }} />
```

A page that belongs to no model goes in `morePages`. It stands before Settings, and only for somebody who may run what
it `needs` in the whole workspace, as the [Roles page](../organisation/README.md#give-and-take-back-a-role) does:

```tsx
<Entrance pages={pages} morePages={[{ name: 'Roles', address: 'roles', icon: 'key', needs: account.ListMembers, content: <RolesPage /> }]} />
```

Somebody whose role doesn't open such a page, or no longer does, lands on their first page, and that says why.

The pages draw what the API exposes. A model needs `list` to have a page at all, and `aggregate` for
every number: the overview, the counts on the tabs and the board, and the sums. With only `count`,
the pages work and show no numbers, but asking there for a number of your own or a `sum` is an error that
says what to expose. A chart with more parts than one call takes is read in several calls, so its
halves can be from different moments.

`sum` and `sums` add up a number of the records, on the board, in a chart or as one number. See
[how the example CRM does it](../crm/README.md#say-what-deals-are-worth).
