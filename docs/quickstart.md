# Create your first contact with SQLite

Save a contact, close the app, and read the contact back. You’ll use Tinker, an
interactive shell that runs your app’s code. You don’t need a cloud account.

## 1. Create an app

Use Node.js 24 or later and pnpm 12.30.1. Start in the SDK checkout that includes
`ta new`. The starter links to packages in this checkout, so keep the two together.

```sh setup
pnpm install --frozen-lockfile
```

```sh
pnpm ta new contacts
cd contacts
pnpm ta make:model Contact
```

Open `models/Contact.ts`. The generator wrote this model for you.

```ts
import { model, editableText } from '../fields.ts'

export const Contact = model('Contact', { name: editableText() })
```

Each contact needs a name. The `editableText()` helper in `fields.ts` lets callers
set it and rejects an empty string.

## 2. Save a contact

```sh
pnpm ta tinker
```

Check the workspace and database path in the welcome message. Tinker runs
trusted local code and writes to `local.sqlite`. Use sample data.

At the `ta>` prompt, enter these lines one at a time.

```js
await Contact.create({ name: 'Maya' })
await Contact.list()
.exit
```

The first call returns Maya’s record with an ID and revision 1. The list includes
the same ID. The last line closes Tinker.

## 3. Check the editor’s permissions

Open Tinker again.

```sh
pnpm ta tinker
```

```js
const [maya] = await Contact.list()
maya.name
await Contact.delete(maya)
.exit
```

You should see `Maya`, then `AccessDenied`. The local editor can create and list
contacts. The app refuses deletion because `ta.local.ts` grants no delete permission.
Maya stays in SQLite.

## Next steps

- [Save the first migration](reference/ta.md#ta-migrate---plan) and preview later changes.
- [Preview a Cloudflare deployment](reference/ta.md#ta-deploy---stage-name---plan) to review the resources a hosted app needs.
