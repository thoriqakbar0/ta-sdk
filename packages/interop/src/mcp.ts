import { type ExposedOperation, publicError, RequestHeaders } from '@ta-sdk/core'
import * as McpProtocol from 'effect/ai/McpProtocol'
import * as McpSchema from 'effect/ai/McpSchema'
import * as McpServer from 'effect/ai/McpServer'
import * as Cause from 'effect/Cause'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Fiber from 'effect/Fiber'
import * as Layer from 'effect/Layer'
import * as Logger from 'effect/Logger'
import * as Predicate from 'effect/Predicate'
import { nodeStdio } from './stdio.ts'

export interface Caller {
  /**
   * What your `AccessEvidence` reads to learn who is calling, such as a token.
   * Every client of this server acts as this caller. Nothing the client sends
   * can change it.
   */
  readonly headers: Readonly<Record<string, string>>
}

export interface McpTools<R> {
  /**
   * Serves the tools over standard input and output until the client goes away.
   * Log to standard error, because standard output carries the protocol.
   */
  readonly stdio: (caller: Caller) => Effect.Effect<void, never, R>
  /** Registers the tools on an Effect `McpServer` that you run yourself. */
  readonly layer: (caller: Caller) => Layer.Layer<never, never, R | McpServer.McpServer>
}

/** MCP assumes a tool may destroy data unless told otherwise, which is right for a `change`. */
const hints: Record<ExposedOperation['kind'], Partial<typeof McpSchema.ToolAnnotations.Type>> = {
  read: { readOnlyHint: true, destructiveHint: false },
  create: { readOnlyHint: false, destructiveHint: false },
  change: { readOnlyHint: false },
  delete: { readOnlyHint: false, destructiveHint: true },
}

const describe = ({ description, failures }: ExposedOperation<any>) =>
  [
    description,
    ...(failures.length > 0 ? ['', 'It can refuse with:'] : []),
    ...failures.map(({ code, message }) => `- ${code}: ${message}`),
  ].join('\n')

/** Sends the same data twice, because some clients read only the text. */
const reply = (value: object, isError: boolean) => {
  const text = JSON.stringify(value)
  return new McpSchema.CallToolResult({
    isError,
    structuredContent: JSON.parse(text),
    content: [{ type: 'text', text }],
  })
}

const refuse = Effect.fnUntraced(function* (name: string, failure: unknown) {
  const shown = publicError(failure)
  if (shown.code === undefined) {
    // The client learns nothing from this failure, so the log says which one it was.
    const code = Predicate.hasProperty(failure, '_tag') ? String(failure._tag) : 'an unknown failure'
    yield* Effect.logWarning(`${name} failed with ${code}, which has no public message`)
  }
  return reply(shown, true)
})

/**
 * An MCP server that lets AI agents run the operations you list, and no others.
 * Listing one gives no permission: each call is checked for access again.
 *
 * @experimental
 */
export const mcp = <Exposed extends ExposedOperation<any>>(
  name: string,
  operations: ReadonlyArray<Exposed | ReadonlyArray<Exposed>>,
): McpTools<Exposed extends ExposedOperation<infer R> ? R : never> => {
  const tools = operations.flat() as ReadonlyArray<ExposedOperation<any>>
  const seen = new Set<string>()
  for (const tool of tools) {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(tool.name)) {
      throw new TypeError(
        `${tool.name} cannot name a tool. Use up to 64 letters, digits, underscores and hyphens.`,
      )
    }
    if (seen.has(tool.name)) throw new TypeError(`Two tools are named ${tool.name}. Rename one.`)
    seen.add(tool.name)
  }

  const layer = ({ headers }: Caller) => {
    const caller = { ...headers }
    return Layer.effectDiscard(
      Effect.gen(function* () {
        const server = yield* McpServer.McpServer
        const services = yield* Effect.context<never>()
        for (const tool of tools) {
          yield* server.addTool({
            tool: new McpSchema.Tool({
              name: tool.name,
              description: describe(tool),
              inputSchema: tool.input,
              annotations: hints[tool.kind],
            }),
            annotations: Context.empty(),
            services,
            handle: (input) =>
              Effect.suspend(() => tool.run(input ?? {})).pipe(
                Effect.map((result) => reply(result, false)),
                Effect.catch((failure) => refuse(tool.name, failure)),
                // A defect may hold anything, so the client never sees even its class.
                Effect.catchDefect((defect) =>
                  Effect.as(
                    Effect.logError(`${tool.name} stopped on an unexpected error`, defect),
                    reply(publicError(undefined), true),
                  ),
                ),
                Effect.provideService(RequestHeaders, caller),
              ),
          })
        }
      }),
    )
  }

  const stdio = Effect.fnUntraced(function* (caller: Caller) {
    const server = yield* McpServer.layerStdio({
      name,
      version: '0.0.0',
      protocols: [
        McpProtocol.v2026_07_28,
        McpProtocol.v2025_11_25,
        McpProtocol.v2025_06_18,
        McpProtocol.v2025_03_26,
      ],
      registrations: layer(caller),
    }).pipe(
      Layer.provide(nodeStdio),
      Layer.launch,
      Effect.provideService(Logger.LogToStderr, true),
      Effect.forkChild,
    )
    const exit = yield* Fiber.await(server)
    // Effect stops the server by interrupting it once the client closes its side.
    if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
      return yield* Effect.orDie(Effect.failCause(exit.cause))
    }
  })

  return { stdio, layer }
}
