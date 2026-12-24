import { type CallTypes, error, type ExposedOperation, type OperationOutline } from '@ta-sdk/core'
import * as Effect from 'effect/Effect'
import type * as Layer from 'effect/Layer'
import * as ManagedRuntime from 'effect/ManagedRuntime'
import {
  type ExposedReply,
  type Listed,
  namedOperations,
  type NeedsOf,
  type OneOf,
  refuse,
  runExposed,
  unexplained,
} from './run-exposed.ts'

/** What each operation takes and gives, by its name. */
type CallsOf<Operation> = {
  readonly [One in Operation as One extends ExposedOperation<any> ? One['name'] : never]: One extends {
    readonly '~call'?: infer Call
  }
    ? NonNullable<Call>
    : never
}

/** One route of an API, as facts a page can draw from. */
export interface OutlinedOperation extends Partial<OperationOutline> {
  /** Its route, such as `WinDeal`. */
  readonly name: string
  readonly kind: ExposedOperation['kind']
}

export interface HttpApi<R, Calls = Readonly<Record<string, CallTypes>>> {
  /** What `client` from `@ta-sdk/interop/client` reads. Only a type. It holds no value. */
  readonly '~calls'?: Calls
  /**
   * Every operation as plain JSON, with nothing private in it. No route gives it out:
   * put it in your page, or serve it yourself, to whoever may know what the API offers.
   */
  readonly outline: ReadonlyArray<OutlinedOperation>
  /**
   * Starts the app on the first request and answers with standard web objects,
   * so it fits any server that speaks `Request` and `Response`. `dispose` stops
   * the app, for example to close its database.
   */
  readonly serve: (app: Layer.Layer<R, unknown>) => {
    readonly fetch: (request: Request) => Promise<Response>
    readonly dispose: () => Promise<void>
  }
  /** Answers one request, for an Effect server that already runs the app. */
  readonly handle: (request: Request) => Effect.Effect<Response, never, R>
}

const maxBodyBytes = 1024 * 1024

const UnknownOperation = error('UnknownOperation', {
  message: 'No operation is offered at this path.',
  next: 'Check the path. It ends in the name of one operation, with nothing after it.',
})
const MethodNotAllowed = error('MethodNotAllowed', {
  message: 'Operations only answer POST.',
  next: 'Send the same request as POST, with the input as a JSON body.',
})
const UnsupportedContentType = error('UnsupportedContentType', {
  message: 'The body must be sent as JSON.',
  next: 'Set the header `Content-Type: application/json`.',
})
const BodyTooLarge = error('BodyTooLarge', {
  message: 'The body is larger than 1 MiB.',
  next: 'Send less in one request.',
})
const InvalidJson = error('InvalidJson', {
  message: 'The body is not valid JSON.',
  next: 'Send one JSON value in UTF-8. Send {} when the operation needs no input.',
})

/** Any other failure with a public code is a business rule that said no: 422. */
const statuses: ReadonlyMap<string, number> = new Map([
  ['InvalidInput', 400],
  ['InvalidJson', 400],
  ['AccessDenied', 403],
  ['NotFound', 404],
  ['UnknownOperation', 404],
  ['MethodNotAllowed', 405],
  ['Conflict', 409],
  ['BodyTooLarge', 413],
  ['UnsupportedContentType', 415],
])

const toResponse = ({ json, refusal }: ExposedReply) => {
  const { code } = refusal ?? {}
  const failed = code === undefined ? 500 : (statuses.get(code) ?? 422)
  return new Response(json, {
    status: refusal ? failed : 200,
    headers: {
      'content-type': 'application/json',
      ...(code === 'MethodNotAllowed' ? { allow: 'POST' } : {}),
    },
  })
}

/** `undefined` once the body passes the limit. The rest is then left unread. */
const readBody = async (body: Request['body']): Promise<Uint8Array | undefined> => {
  const chunks: Array<Uint8Array> = []
  let size = 0
  const reader = body?.getReader()
  for (let part = await reader?.read(); part && !part.done; part = await reader?.read()) {
    size += part.value.byteLength
    if (size > maxBodyBytes) return undefined
    chunks.push(part.value)
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}

const readJson = Effect.fnUntraced(function* (request: Request) {
  // A form on another site can post a body, but it cannot give it this type.
  const type = request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()
  if (type !== 'application/json') return yield* UnsupportedContentType()
  const bytes = yield* Effect.tryPromise(() => readBody(request.body)).pipe(
    Effect.tapError(({ cause }) => Effect.logWarning('A request body could not be read', cause)),
    Effect.catch(() => InvalidJson()),
  )
  if (bytes === undefined) return yield* BodyTooLarge()
  return yield* Effect.try((): unknown =>
    JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)),
  ).pipe(Effect.catch(() => InvalidJson()))
})

/**
 * An HTTP API for the operations you list, and no others. Each is one route,
 * such as `POST /WinDeal`. The JSON body is its input and the JSON reply is its
 * result. Listing one gives no permission: each request is checked for access
 * again, from its own headers.
 *
 * `path` goes before every route: `/api` gives `POST /api/WinDeal`. `name`
 * marks this API's lines in your log.
 *
 * @experimental
 */
export const api = <const Operations extends Listed>(
  name: string,
  operations: Operations,
  { path = '' }: { readonly path?: string } = {},
): HttpApi<NeedsOf<OneOf<Operations>>, CallsOf<OneOf<Operations>>> => {
  if (path !== '' && !/^(\/[A-Za-z0-9_-]+)+$/.test(path)) {
    throw new TypeError(`${path} cannot start a route. Write it like /api, with no slash at the end.`)
  }
  const named = namedOperations('route', operations)
  const routes = new Map(named.map((operation) => [`${path}/${operation.name}`, operation]))

  const handle = (request: Request): Effect.Effect<Response, never, any> =>
    Effect.gen(function* () {
      const operation = routes.get(new URL(request.url).pathname)
      if (!operation) return yield* UnknownOperation()
      if (request.method !== 'POST') return yield* MethodNotAllowed()
      const input = yield* readJson(request)
      return yield* runExposed(operation, input, Object.fromEntries(request.headers))
    }).pipe(
      Effect.catch((failure) => refuse(name, failure)),
      Effect.map(toResponse),
      Effect.annotateLogs({ api: name }),
    )

  return {
    outline: named.map(({ name, kind, outline }) => ({ name, kind, ...outline })),
    handle,
    serve: (app) => {
      const runtime = ManagedRuntime.make(app)
      return {
        // `handle` never fails, so a rejection means that the app is not running.
        fetch: (request) =>
          runtime.runPromise(handle(request)).catch((cause: unknown) =>
            Effect.runPromise(
              Effect.as(Effect.logError(`${name} is not running`, cause), toResponse(unexplained)),
            ),
          ),
        dispose: runtime.dispose,
      }
    },
  }
}
