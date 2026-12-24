import type { OperationOutline, OutlinedField } from '@ta-sdk/core'
import type * as Schema from 'effect/Schema'
import * as AST from 'effect/SchemaAST'

type Limits = Pick<OutlinedField, 'min' | 'max'>

/** What the checks of a schema say about its values, as Effect notes it for making examples. */
const rulesOf = ({ checks }: AST.AST): ReadonlyArray<Readonly<Record<string, unknown>>> => {
  const each = (check: AST.Check<any>): ReadonlyArray<AST.Filter<any>> =>
    check._tag === 'Filter' ? [check] : check.checks.flatMap(each)
  const all = (checks ?? []).flatMap(each)
  return all.map(({ annotations }) => ({ ...annotations?.arbitraryConstraint }))
}

const limitsOf = (ast: AST.AST): Limits => {
  const limits: { min?: number; max?: number } = {}
  for (const rule of rulesOf(ast)) {
    const min = rule['minimum'] ?? rule['minLength'] ?? rule['minCodePoints']
    const max = rule['maximum'] ?? rule['maxLength'] ?? rule['maxCodePoints']
    // `min` and `max` are allowed themselves, so a limit that is not cannot be said.
    if (typeof min === 'number' && !rule['exclusiveMinimum']) limits.min = Math.max(min, limits.min ?? min)
    if (typeof max === 'number' && !rule['exclusiveMaximum']) limits.max = Math.min(max, limits.max ?? max)
  }
  return limits
}

const isWhole = (ast: AST.AST) => rulesOf(ast).some((rule) => rule['number'] === 'integer')

const isDate = (ast: AST.AST) => {
  const known = ast.annotations?.['representation'] as { readonly id?: string } | undefined
  return AST.isDeclaration(ast) && known?.id === 'effect/schema/Date'
}

/** What one value may be, or `undefined` when an outline has no word for it. */
const outlineValue = (ast: AST.AST): Omit<OutlinedField, 'nullable'> | undefined => {
  if (AST.isString(ast)) return { type: 'text', ...limitsOf(ast) }
  if (AST.isNumber(ast)) return { type: isWhole(ast) ? 'integer' : 'number', ...limitsOf(ast) }
  if (AST.isBoolean(ast)) return { type: 'boolean' }
  return isDate(ast) ? { type: 'datetime' } : undefined
}

/** Every kind of value a union allows, with the unions inside it opened up. */
const kindsOf = (ast: AST.AST): ReadonlyArray<AST.AST> =>
  AST.isUnion(ast) ? ast.types.flatMap(kindsOf) : [ast]

const outlineInput = (ast: AST.AST) => {
  const kinds = kindsOf(ast)
  const isOptional = AST.isOptional(ast)
  const values = kinds.filter((kind) => !AST.isNull(kind) && !AST.isUndefined(kind))
  const choices = values.flatMap((kind) =>
    AST.isLiteral(kind) && typeof kind.literal === 'string' ? [kind.literal] : [],
  )
  const [only, ...others] = values
  const isChoice = choices.length > 0 && choices.length === values.length
  const value = others.length === 0 && only ? outlineValue(only) : undefined
  const outlined = isChoice ? { type: 'oneOf', choices } : value
  // JSON has no `undefined`. Who may not leave the value out sends `null` for it.
  const nullable = kinds.some((kind) => AST.isNull(kind) || (!isOptional && AST.isUndefined(kind)))
  return outlined && { ...outlined, nullable, required: !isOptional }
}

/** What a caller sends for an input that its author wrote as an Effect Schema. */
export const outlineSchema = (schema: Schema.Top): Pick<OperationOutline, 'input' | 'undescribed'> => {
  const ast = AST.toEncoded(schema.ast)
  if (!AST.isObjects(ast)) return { undescribed: true }
  const fields = ast.propertySignatures.map(({ name, type }) => [String(name), outlineInput(type)] as const)
  const known = fields.flatMap(([name, field]) => (field ? [[name, field] as const] : []))
  const isWholeInput = known.length === fields.length && ast.indexSignatures.length === 0
  return { input: Object.fromEntries(known), ...(isWholeInput ? {} : { undescribed: true }) }
}
