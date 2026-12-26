import { mcp as register } from '@ta-sdk/rpc/agent'
import { Effect, Schema } from 'effect'
import { type Catalog, inspect } from './inspect.ts'

const query = Schema.Struct({ model: Schema.String })
const valid = Schema.is(query)

/** Install a single metadata reader. The server supplies the catalog, never the client. */
export const mcp = (name: string, catalog: Catalog) =>
  register(name, [
    {
      name: 'InspectModel',
      kind: 'read',
      description: 'Describe the public fields and operations available for one model.',
      failures: [],
      input: {
        type: 'object',
        properties: { model: { type: 'string' } },
        required: ['model'],
        additionalProperties: false,
      },
      run: (input: unknown) =>
        valid(input) && Object.keys(input).length === 1
          ? inspect(catalog, input.model)
          : Effect.fail({ _tag: 'InvalidInput' }),
    },
  ])
