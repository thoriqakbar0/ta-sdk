import type { ExposedOperation } from '@ta-sdk/core'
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
import {
  type ExposedReply,
  type Listed,
  namedOperations,
  type NeedsOf,
  type OneOf,
  runExposed,
} from './run-exposed.ts'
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
  reversible: { readOnlyHint: false, destructiveHint: false },
  delete: { readOnlyHint: false, destructiveHint: true },
}

const describe = ({ description, failures }: ExposedOperation<any>) =>
  [
    description,
    ...(failures.length > 0 ? ['', 'It can refuse with:'] : []),
    ...failures.map(({ code, message }) => `- ${code}: ${message}`),
  ].join('\n')

/** Sends the same data twice, because some clients read only the text. */
const toolResult = ({ json, refusal }: ExposedReply) =>
  new McpSchema.CallToolResult({
    isError: refusal !== undefined,
    structuredContent: JSON.parse(json),
    content: [{ type: 'text', text: json }],
  })

/**
 * An MCP server that lets AI agents run the operations you list, and no others.
 * Listing one gives no permission: each call is checked for access again.
 *
 * @experimental
 */
export const mcp = <const Operations extends Listed>(
  name: string,
  operations: Operations,
): McpTools<NeedsOf<OneOf<Operations>>> => {
  const tools = namedOperations('tool', operations)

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
            handle: (input) => Effect.map(runExposed(tool, input ?? {}, caller), toolResult),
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
