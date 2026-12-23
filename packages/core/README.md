# @ta-sdk/core

The contracts every other package builds on. It imports no SDK package. It is
not published, and names marked `@experimental` may change.

- `Access` refuses a call with `AccessDenied` before its handler runs. List it
  in an operation's `middleware` and provide `AccessLive`.
- `AccessEvidence` is the service your app supplies: who is calling, and which
  operations they may run. It is asked on every call, so a revoked grant stops
  the next one.
- `CurrentActor` is the verified actor inside a handler.
- `optional` turns `NotFound` into `null` and keeps every other failure.

`Access` protects only operations that list it, and only calls made through a
Domain Api, including in-process ones. A command sent straight to an aggregate
skips it.

`test/access.test.ts` is a complete server-only example.
