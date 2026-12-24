import type { CallTypes, PublicError } from '@ta-sdk/core'

/** Any API that `api` from `@ta-sdk/interop/http` made. Pass its type, as in `client<typeof Api>`. */
interface Served {
  readonly '~calls'?: Readonly<Record<string, CallTypes>>
}

/**
 * Refusals that belong to no single operation. `UnknownOperation` can happen when
 * this code and the running app are not the same version.
 */
type CommonCode = 'UnknownOperation' | 'BodyTooLarge'

/** The app answered, and the answer was no. `message` and `next` are safe to show. */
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

export interface CallOptions {
  /** Stops waiting. The promise then rejects with the signal's own reason. The app may still finish. */
  readonly signal?: AbortSignal
}

/**
 * The app refuses what an operation does not take. TypeScript alone would let a whole
 * record through where only its `id` and `revision` fit, so this names what is too much.
 */
type NothingElse<Sent, Input> = unknown extends Input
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

const isRefusal = (reply: unknown): reply is PublicError =>
  typeof reply === 'object' && reply !== null && 'message' in reply && typeof reply.message === 'string'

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
  { headers, fetch: send = (request) => fetch(request) }: ClientOptions = {},
): Client<Api> => {
  const callTo = (operation: string) => {
    const run = async (input: unknown = {}, { signal }: CallOptions = {}) => {
      const sent = new Headers(typeof headers === 'function' ? await headers() : headers)
      sent.set('content-type', 'application/json')
      const request = new Request(`${address}/${operation}`, {
        method: 'POST',
        headers: sent,
        body: JSON.stringify(input),
        ...(signal ? { signal } : {}),
      })
      let response: Response
      let reply: unknown
      try {
        response = await send(request)
        reply = await response.json()
      } catch (cause) {
        signal?.throwIfAborted()
        throw new NoAnswer(operation, cause)
      }
      if (response.ok) return reply
      if (isRefusal(reply)) throw new Refused(operation, response.status, reply)
      // Something between here and the app answered, such as a proxy.
      throw new NoAnswer(operation, new Error(`Status ${response.status}, not from the app.`))
    }
    const refused = (error: unknown) => error instanceof Refused && error.operation === operation
    return Object.assign(run, { refused })
  }

  const calls = new Map<string, ReturnType<typeof callTo>>()
  return new Proxy({} as Client<Api>, {
    get: (_, name) => {
      // `await` asks any value for `then`. Answering would make this look like a promise.
      if (typeof name !== 'string' || name === 'then') return undefined
      const known = calls.get(name) ?? callTo(name)
      calls.set(name, known)
      return known
    },
  })
}
