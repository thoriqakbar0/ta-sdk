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

| | Ana, owner | Ben, member | Cleo, guest | Greta, manager of Berlin |
| --- | --- | --- | --- | --- |
| Units and their settings | changes them | sees them | sees them | changes Berlin and those below it |
| Projects | all | adds and changes them, never deletes | sees them | all of Berlin and below |
| People | all | adds and changes them, never deletes | does not see them | all of Berlin and below |

Units are records with a grant of their own. Somebody who may list projects but not units would see no
branch and no currency: the unit reads "Not visible to you", and a budget is a bare number.

Greta has the same list of rights as Ana. What differs is one word where she gets them, in [demo.ts](demo.ts):

```ts
await Auth.addMember({ personId, workspaceId, role: 'manager', within: berlin.id })
```

Now guess: how many projects does Greta count, and what does a link to London show her?

She counts 6, where Ana counts 17. The link says "You can't open this page", as for a unit that never existed. Lists,
numbers, choices in a form and changes all keep to Berlin, because the server does, and the models say how:
`.access({ within: 'unit' })` means that a project is seen from its unit. If Ana moves Berlin Shop under London,
Greta no longer has it from her next click on.

She can rename Berlin and set its holidays, but not move or delete it. Its place belongs to whoever has the level above.

She lands on Berlin, with **What needs doing** on top: the projects that are not done, the first to end above the
others, each with the button for its next step. She sees only buttons that work:

- Berlin has no Delete button and no parent to choose. Berlin Shop has both, and offers only her own units.
- A setting that Berlin follows says "Set above your branch", without the value. She cannot see Europe, so
  the page can't tell her more, not even whether anybody above did set it. Budgets that follow it show no currency.
- Give Cleo the same role, and she still sees the whole company. Berlin Shop gets buttons, and London none.
- When her last role is taken back, Settings says that she has no role, and who can give her one.

## Give and take back a role

Ana, the owner, has a page **Roles**. It lists everybody with their role, where it holds and what it lets them do. She gives a
role for the whole company or for one unit, changes it, and takes it back. Before she gives one, it names the units it covers,
and counts the projects and people in them.

Now guess: Ana gives Greta the role of branch manager in Berlin Shop. What happens to her role in Berlin?

Nothing. A person can have a role in several places, so Greta keeps Berlin until Ana takes that one back. From her next click on she
then has only Berlin Shop.

- **Only for the owner.** The page needs `memberOperations`, which `organisation.ts` gives to nobody else. Ben, Cleo and Greta
  don't see it, and the server refuses them too.
- **Nobody can change their own role**, so the company always has an owner. To step down, make somebody else an owner and
  ask them.
- **Remove** stands at a role for the whole company, because taking that back ends the membership. The person loses every role, and
  can't be brought back on this page: only code can let somebody in, as [demo.ts](demo.ts) does. **Change** gives another role instead.
- So one thing still needs code: to turn Ben, a member of the whole company, into a manager of only Berlin.
- **A deleted unit** takes nothing with it from this list. The role says "A unit that is not there any more", covers nothing, and
  can be taken back.

The words for each role are in [page/members.ts](page/members.ts). A role without words there does not compile.

## Where the pages come from

The lists, forms, charts and the frame are in [examples/page](../page/README.md), which the
[example CRM](../crm/README.md) uses too. Only what is about units is here, in [page](page), with
its own colors in [page/look.css](page/look.css).
