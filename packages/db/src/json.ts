import { customType } from 'drizzle-orm/sqlite-core'
import * as Schema from 'effect/Schema'
import type { AST } from 'effect/SchemaAST'

// A codec can change a value even when its input and output types are the same.
const plain = (ast: AST, seen: Set<AST>): boolean => {
  if (ast.encoding) return false
  if (seen.has(ast)) return true
  seen.add(ast)
  const child = (type: AST) => plain(type, seen)
  switch (ast._tag) {
    case 'String': case 'Boolean': case 'Number': case 'Null': case 'Enum': case 'TemplateLiteral':
      return true
    case 'Literal':
      return typeof ast.literal !== 'bigint'
    case 'Objects':
      return ast.propertySignatures.every(({ name, type }) => typeof name !== 'symbol' && child(type)) &&
        ast.indexSignatures.every(({ parameter, type }) => child(parameter) && child(type))
    case 'Arrays':
      return ast.elements.every(child) && ast.rest.every(child)
    case 'Union':
      return ast.types.every(child)
    case 'Suspend':
      return child(ast.thunk())
    default:
      return ast === Schema.Json.ast
  }
}

const lossless = (value: Schema.Json): boolean =>
  typeof value === 'number' ? Number.isFinite(value) && !Object.is(value, -0)
    : typeof value === 'object' && value !== null ? Object.values(value).every(lossless)
    : true

export const checkedJson = (schema: Schema.Codec<NonNullable<Schema.Json>>) => {
  if (!plain(schema.ast, new Set()) || Schema.is(schema)(null)) {
    throw new TypeError('json needs a plain JSON schema without transformations. Use .nullable() for null.')
  }
  return schema.check(Schema.makeFilter(lossless, { expected: 'lossless JSON' }))
}

// Keep bad rows in the result so the regular record check can name every broken field.
const corrupt = Symbol('invalid JSON column')

export const jsonColumn = ({ type }: { type: Schema.Codec<any> }) => {
  const storage = Schema.fromJsonString(type)
  const encode = Schema.encodeSync(storage)
  const decode = Schema.decodeUnknownResult(storage, { onExcessProperty: 'error' })
  return customType<{ data: unknown; driverData: string }>({
    dataType: () => 'text',
    toDriver: encode,
    fromDriver: (text) => {
      const result = decode(text)
      return result._tag === 'Success' ? result.success : corrupt
    },
  })()
}
