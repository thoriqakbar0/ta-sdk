import type { CallTypes, PublicError } from '@ta-sdk/core'

/** Any API that `api` from `@ta-sdk/rpc/http` made. Pass its type, as in `client<typeof Api>`. */
interface Served {
  readonly '~calls'?: Readonly<Record<string, CallTypes>>
}

/**
 * Refusals that belong to no single operation. `UnknownOperation` can happen when
 * this code and the running app are not the same version.
 */
type CommonCode = 'UnknownOperation' | 'BodyTooLarge'

/**
 * The answer was no, and nothing changed unless `code` is missing. `message` and `next`
 * are safe to show. A value JSON cannot hold is refused here, before anything is sent.
 */
export class Refused<Code extends string = string> extends Error {
  override readonly name = 'Refused'
  /** The operation that was refused, such as `WinDeal`. */
  readonly operation: string
  readonly status: number
  /** Why, such as `Conflict`. `undefined` when the app itself is at fault, which only its log explains. */
  readonly code: Code | undefined
  /** What was wrong with this call, such as the field and the rule it broke. */
  readonly detail: string | undefined
  /** What the caller can do about it. */
  readonly next: string | undefined

  constructor(operation: string, status: number, reply: PublicError) {
    super(reply.message)
    this.operation = operation
    this.status = status
    this.code = reply.code as Code | undefined
    this.detail = reply.detail
    this.next = reply.next
  }
}

/**
 * No answer from the app could be read, so nobody knows whether the operation ran.
 * Read the record again before you repeat a change. `cause` says what went wrong.
 */
export class NoAnswer extends Error {
  override readonly name = 'NoAnswer'
  readonly operation: string

  constructor(operation: string, cause: unknown) {
    super('The app did not answer.', { cause })
    this.operation = operation
  }
}

const beforeDispatch = Symbol('beforeDispatch')

export interface CallOptions {
  readonly [beforeDispatch]?: () => void
  /**
   * Stops waiting, and sends nothing if nothing was sent yet. The promise then rejects
   * with the signal's own reason. An app that already has the call may still finish it.
   */
  readonly signal?: AbortSignal
}

/**
 * The app refuses what an operation does not take. TypeScript alone would let a whole
 * record through where only its `id` and `revision` fit, so this names what is too much.
 */
export type NothingElse<Sent, Input> = unknown extends Input
  ? unknown
  : Sent extends Date | ReadonlyArray<unknown>
    ? unknown
    : Sent extends object
      ? {
          readonly [K in keyof Sent]: K extends KeyOf<Input>
            ? NothingElse<Sent[K], ValueAt<Input, K>>
            : `${K & string} is not accepted here`
        }
      : unknown

/** The keys and values of every object an input can be. */
type KeyOf<Input> = Input extends object ? keyof Input : never
type ValueAt<Input, K> = Input extends object ? (K extends keyof Input ? Input[K] : never) : never

/** One operation of the app, called by its name. */
export interface Call<Input, Output, Code extends string> {
  /** Resolves with the result. Rejects with `Refused`, or with `NoAnswer`. */
  <const Sent extends Input>(
    ...call: {} extends Input
      ? [input?: Sent & NothingElse<Sent, Input>, options?: CallOptions]
      : [input: Sent & NothingElse<Sent, Input>, options?: CallOptions]
  ): Promise<Output>
  /** Whether this operation was refused. The type then knows every `code` it can have. */
  readonly refused: (error: unknown) => error is Refused<Code | CommonCode>
  /** Its name, such as `WinDeal`. */
  readonly operation: string
  /** Only for TypeScript: what this call takes and gives. */
  readonly '~types'?: CallTypes<Input, Output, Code>
}

/** Every operation of one API, under the name of its route. */
export type Client<Api extends Served> = {
  readonly [Name in keyof NonNullable<Api['~calls']>]: NonNullable<
    Api['~calls']
  >[Name] extends CallTypes<infer Input, infer Output, infer Code>
    ? Call<Input, Output, Code>
    : never
}

export interface ClientOptions {
  /** Sent with every call. A function is asked again each time, so it can give a fresh token. */
  readonly headers?: HeadersInit | (() => HeadersInit | Promise<HeadersInit>)
  /** Sends the request. Pass `Api.serve(App).fetch` to call an app in the same process. */
  readonly fetch?: (request: Request) => Promise<Response>
}

/** Whether the app wrote this. A proxy may also answer with a `message`, but not with a `code`. */
const isRefusal = (status: number, reply: unknown): reply is PublicError => {
  const { code, message } = Object(reply)
  return typeof message === 'string' && (typeof code === 'string' || (code === undefined && status === 500))
}

/**
 * Names each value that JSON would quietly turn into something else. A `NaN` would
 * arrive as `null` and empty the field, and a condition left `undefined` would be gone.
 */
const lostInJson = (value: unknown, path = ''): ReadonlyArray<string> => {
  if (typeof value === 'number' && !Number.isFinite(value)) return [`${path}: Expected a finite number`]
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? [`${path}: Expected a real date`] : []
  if (typeof value !== 'object' || value === null) return []
  return Object.entries(value).flatMap(([key, inner]) => {
    const at = path ? `${path}.${key}` : key
    // At the top, `undefined` reads as left out, so `after: undefined` asks for the first page.
    if (inner === undefined) return path ? [`${at}: Expected a value, or leave it out`] : []
    return lostInJson(inner, at)
  })
}

/** Gives the result of `work`, or rejects as soon as the signal aborts. */
const unlessAborted = <T>(work: Promise<T>, signal: AbortSignal | undefined): Promise<T> =>
  signal
    ? new Promise((resolve, reject) => {
        const stop = () => reject(signal.reason)
        signal.addEventListener('abort', stop, { once: true })
        void work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop))
      })
    : work

/**
 * Calls an app's HTTP API as typed functions, one for each operation it exposes.
 * `address` is where the API starts, such as `/api`.
 *
 * Only the type of your API is used, so import it with `import type`. None of the
 * app's code then reaches the browser. Replies are not checked against that type.
 *
 * @experimental
 */
export const client = <Api extends Served>(
  address: string,
  { headers, fetch: deliver = (request) => fetch(request) }: ClientOptions = {},
): Client<Api> => {
  const base = address.replace(/\/$/, '')
  const callTo = (operation: string) => {
    const send = async (body: string, { signal, [beforeDispatch]: check }: CallOptions) => {
      const sent = new Headers(typeof headers === 'function' ? await headers() : headers)
      sent.set('content-type', 'application/json')
      signal?.throwIfAborted()
      check?.()
      const request = new Request(`${base}/${operation}`, {
        method: 'POST',
        headers: sent,
        body,
        ...(signal ? { signal } : {}),
      })
      let response: Response
      let reply: unknown
      try {
        response = await deliver(request)
        reply = await response.json()
      } catch (cause) {
        throw new NoAnswer(operation, cause)
      }
      if (response.ok) return reply
      if (isRefusal(response.status, reply)) throw new Refused(operation, response.status, reply)
      // Something between here and the app answered, such as a proxy.
      throw new NoAnswer(operation, new Error(`Status ${response.status}, not from the app.`))
    }

    const run = async (input: unknown = {}, options?: CallOptions) => {
      const signal = options?.signal
      signal?.throwIfAborted()
      const lost = lostInJson(input)
      if (lost.length > 0) {
        throw new Refused(operation, 400, {
          code: 'InvalidInput',
          message: 'The input does not fit this operation.',
          detail: lost.join('\n'),
          next: 'Fix what `detail` names, then call again.',
        })
      }
      return unlessAborted(send(JSON.stringify(input), options ?? {}), signal)
    }
    const refused = (error: unknown) => error instanceof Refused && error.operation === operation
    return Object.assign(run, { refused, operation })
  }

  const calls = new Map<string, ReturnType<typeof callTo>>()
  return new Proxy({} as Client<Api>, {
    get: (plain, name) => {
      // JavaScript itself asks values for these, as when they are awaited or printed.
      const isOperation = typeof name === 'string' && !['then', 'toJSON'].includes(name) && !(name in plain)
      if (!isOperation) return Reflect.get(plain, name)
      const known = calls.get(name) ?? callTo(name)
      calls.set(name, known)
      return known
    },
  })
}

type Version = { readonly id: string; readonly revision: number }
type Actions<Row extends Version> = Record<string, Call<any, Row, string>>
type InputOf<C extends Call<any, Version, string>> = NonNullable<C['~types']>['input']
type RecordActions<Calls extends Actions<Version>> = {
  [K in keyof Calls]: InputOf<Calls[K]> extends Version
    ? Exclude<keyof InputOf<Calls[K]>, keyof Version | 'input'> extends never
      ? Calls[K]
      : never
    : never
}
type Handle<Row extends Version, Calls extends Actions<Row>> = Row & {
  readonly [K in keyof Calls]: Call<
    InputOf<Calls[K]> extends { input?: infer Input } ? Input : {},
    Handle<Row, Calls>,
    NonNullable<Calls[K]['~types']>['code']
  >
}

export class WorkspaceChanged extends Error {
  override readonly name = 'WorkspaceChanged'
}

/** Read first, then bind only the named actions. Increment generation on every session change. */
export function records<Id extends string, Row extends Version & { id: Id }, Calls extends Actions<Row>>(
  find: (input: { id: Id }, options?: CallOptions) => Promise<Row>,
  actions: Calls & RecordActions<Calls>,
  generation: () => number,
) {
  return async (id: Id, options?: CallOptions) => {
    const opened = generation()
    const check = () => {
      if (opened !== generation()) throw new WorkspaceChanged('Reopen the record in this workspace.')
    }
    const guarded = (options?: CallOptions) => ({ ...options, [beforeDispatch]: check })
    const current = async (reply: Promise<Row>) => {
      try {
        const row = await reply
        if (row.id !== id) throw new Error('The action returned a different record.')
        return bind(row)
      } finally {
        check()
      }
    }
    const bind = (row: Row): Handle<Row, Calls> => {
      const handle = { ...row }
      for (const [key, call] of Object.entries(actions)) {
        if (key in handle || key === 'then' || key === 'toJSON') {
          throw new TypeError('Cannot bind an action named ' + key)
        }
        const send = async (input?: unknown, options?: CallOptions) => {
          check()
          const version = { id, revision: row.revision }
          return current(call(input === undefined ? version : { ...version, input }, guarded(options)))
        }
        Object.defineProperty(handle, key, {
          value: Object.assign(send, { refused: call.refused, operation: call.operation }),
        })
      }
      return handle as Handle<Row, Calls>
    }
    return current(find({ id }, guarded(options)))
  }
}
