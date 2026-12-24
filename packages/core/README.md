# @ta-sdk/core

The contracts every other package builds on. It imports no SDK package. It is
not published, and names marked `@experimental` may change.

- `Access` refuses a call with `AccessDenied` before its handler runs. List it
  in an operation's `middleware` and provide `AccessLive`.
- `AccessEvidence` is the service your app supplies: who is calling, and which
  operations they may run. It is asked on every call, so a revoked grant stops
  the next one.
- `SharedGrant` annotates an operation that needs another operation's grant, such as a
  list of deleted records that needs the grant to restore them.
- `InputGrants` annotates an operation whose input can ask for more than its own grant covers, such
  as a filter that reads another model. The caller then needs those grants too.
- `RequestHeaders` holds the headers `AccessEvidence` checks for this request.
- `CurrentActor` is the verified actor inside a handler.
- `optional` turns `NotFound` into `null` and keeps every other failure.
- `error` declares a business failure. `publicError` gives the view of any
  failure that is safe to send to a caller.
- `disclose` gives a tagged Effect error class a public message too. The SDK uses
  it for `AccessDenied`, `NotFound` and the failures in `@ta-sdk/db`.
- `ExposedOperation` describes one operation an app offers to outside callers,
  such as an AI agent. `@ta-sdk/interop` serves them.

```ts
const DealNotOpen = error('DealNotOpen', 'This deal is closed.')
const InsufficientStock = error('InsufficientStock', {
  message: 'Insufficient stock.',
  next: 'Order fewer.',
  fields: { available: Schema.Int, requested: Schema.Int },
})
const ProviderDown = error('ProviderDown')

yield* InsufficientStock({ available: 3, requested: 5 })
```

Declare each code once, and import it where you need it. A command tells failures
apart by their code.

List `InsufficientStock.schema` in a Domain command's `rejects`. Server code can
then catch the failure by its code and read its fields.

`publicError` keeps the code, the message and what to do `next`, and drops the
fields. Only a class passed to `disclose` can add a `detail`. A failure without
a message, such as `ProviderDown`, becomes a generic message with no code.
`@ta-sdk/interop` calls it for you. A Domain Api returns the whole failure, fields
included, so pass failures through `publicError` before they leave the server.

`Access` protects only operations that list it, and only calls made through a
Domain Api, including in-process ones. A command sent straight to an aggregate
skips it.

`test/access.test.ts` is a complete server-only example, and
`test/error.test.ts` shows failures passing through a command.
