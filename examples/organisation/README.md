# The example organisation

Run `pnpm install`, then `pnpm organisation`, from the root of this repository. Open the address
it prints. Every start is a fresh one.

Now guess: Europe sets the currency EUR. Berlin, below it, has set none, and neither has Berlin
Shop. Then Berlin sets USD. What do the budgets of Berlin Shop show, and those of London?

Berlin Shop shows dollars, because it follows the nearest unit above it that has set one. London
stays in pounds, because it set its own.

## One model for every level

A company, a region, a branch, a team and a squad are all a `Unit`, which links to itself. One
level more changes no code. See [organisation.ts](organisation.ts):

```ts
const Unit = model('Unit', {
  name: text.min(1).max(80).editable(),
  kind: oneOf('company', 'region', 'branch', 'team', 'squad').editable(),
  parent: belongsTo(itself).nullable().default(null).editable(),
  // …
})
```

- **A whole branch.** Every number, chart and list covers the unit that is open and all below it.
  One filter does that: `Project.where({ unitId: { within: europe.id } })`. The address of a list
  holds the unit, as in `#/projects?unitId=…`.
- **Moving.** Edit a unit and choose another parent. Everything below it comes along, and
  what it has not set itself now follows the units above its new place. The app refuses a place
  below the unit itself, and says so.
- **More than one top.** A unit without a parent stands at the top, and there may be several. Then
  Units lists them all, with what is below each, and you choose one. With one top, it opens at once.
- **Deleting.** A unit with a project, a person or another unit in it cannot be deleted. So nothing
  is ever left without a place in the tree.
- **`kind` is only a name.** Nothing stops you from putting a region under a squad.

## Settings that follow the level above

A setting is a field of `Unit` that may be `null`, and `null` means: as in the unit above. The rule
is one function, [page/in-force.ts](page/in-force.ts). It gives the value in force and the unit that set it. The
Settings tab shows both, and the budgets use the same function for their currency.

- **Set it here** starts with the value in force. From then on, a change above no longer reaches this unit.
- **Follow again** puts `null` back.
- 0 and No are values like any other. Only `null` follows.
- Settings change through the action `configure`, not through `update`. So a role can edit units
  without deciding their settings.
- The currency is only how budgets are shown. Choosing another one converts nothing.

No page adds up budgets. Berlin may count in dollars and London in pounds, and pounds plus dollars is
no amount of anything. Every number here counts records instead. The example CRM has one currency, so
it [does add up](../crm/README.md#say-what-deals-are-worth).

To add a setting, add it to `settings`, to the fields and to `configure` in `organisation.ts`, and
write a note for it in [page/unit-settings.tsx](page/unit-settings.tsx).

The page reads all units once, and each part of it looks up the levels above in that one list. That
suits hundreds of units, up to a few thousand. The server cannot find the value in force yet: an action that needs
it would have to read the levels above one by one.

## Who sees what

| | Ana, owner | Ben, member | Cleo, guest |
| --- | --- | --- | --- |
| Units and their settings | changes them | sees them | sees them |
| Projects | all | adds and changes them, never deletes | sees them |
| People | all | adds and changes them, never deletes | does not see them |

Units are records with a grant of their own. Somebody who may list projects but not units would see no
branch and no currency: the unit reads "Not visible to you", and a budget is a bare number.

A role holds for the whole workspace. There is no role for one branch yet, so Ben cannot be
somebody who manages only Berlin. The models are ready for one: `.access({ within: 'unit' })` says
that a project is seen from its unit. [@ta-sdk/db](../../packages/db/README.md#work-in-one-branch) can keep
reading and changing to one branch. `@ta-sdk/auth` cannot give such a role yet.

## Where the pages come from

The lists, forms, charts and the frame are in [examples/page](../page/README.md), which the
[example CRM](../crm/README.md) uses too. Only what is about units is here, in [page](page), with
its own colors in [page/look.css](page/look.css).
