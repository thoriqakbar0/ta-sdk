import type { ExposedOperation, OperationOutline, OutlinedField } from '@ta-sdk/core'
import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'
import { type ActionChanges, type ActionReference, nothing, strict } from './action.ts'
import type { ExposedModelOperation, RecoverableModel, RecoveryCalls } from './exposed-types.ts'
import { isMoment, isNumeric, isSearched, treeOf } from './fields.ts'
import { maxAggregates } from './aggregate.ts'
import { InvalidInput, invalidInput } from './errors.ts'
import { inspect, inspectFailure, type InspectedField, type InspectedInput, type InspectedOperation, jsonForm } from './inspect.ts'
import { type AnyModel, runAction } from './model.ts'
import type { Operations } from './operations.ts'
import { outlineSchema } from './outline-schema.ts'
import { CursorRequest, defaultPage } from './page.ts'

/** The operations of one model that can be exposed: the built-in ones and its actions. */
export type OperationName<M> =
  | 'create'
  | 'update'
  | 'delete'
  | 'find'
  | 'list'
  | 'first'
  | 'count'
  | 'exists'
  | 'aggregate'
  | (M extends RecoverableModel ? keyof RecoveryCalls<M> : never)
  | {
      [K in keyof M]: M[K] extends ActionReference ? K : never
    }[keyof M]

/** What JSON Schema alone does not say about a value. */
const formats: Partial<Record<InspectedInput['type'], string>> = {
  email: 'An email address.',
  url: 'A full http or https address.',
  date: 'A calendar day, as YYYY-MM-DD.',
  datetime: 'A moment in time, as ISO 8601 text with a zone, such as 2026-12-23T09:30:00Z.',
}

type Json = ExposedOperation['input']

/** Adds what each named field means to the JSON Schema that holds it. */
const describeInputs = (
  json: Json,
  inputs: Readonly<Record<string, InspectedInput>>,
  startOf: (key: string) => unknown = () => undefined,
): Json => {
  const properties = { ...(json['properties'] as Record<string, object> | undefined) }
  for (const [key, { type, of, required, min, max }] of Object.entries(inputs)) {
    if (isNumeric(type)) {
      const limits = {
        ...(min === undefined ? {} : { minimum: min }),
        ...(max === undefined ? {} : { maximum: max }),
      }
      properties[key] = { ...properties[key], ...limits }
    }
    const start = required ? undefined : startOf(key)
    const words = [
      of ? `The id of a ${of} record.` : formats[type],
      start === undefined ? undefined : `Starts as ${JSON.stringify(start)} when left out.`,
    ].filter((part) => part !== undefined)
    if (words.length > 0) properties[key] = { ...properties[key], description: words.join(' ') }
  }
  return { ...json, properties }
}

const version = {
  id: Schema.String.annotate({ description: 'The id of the record.' }),
  revision: Schema.Int.annotate({
    description: 'The revision you last read. The call is refused if the record changed since.',
  }),
}

/** Says what an action sets, without naming a field callers cannot read. */
const changesText = (
  changes: ActionChanges,
  fields: Readonly<Record<string, InspectedField>>,
): string => {
  if ('fromInput' in changes) return `Sets ${changes.fromInput.join(', ')} to what you give.`
  if ('decidedBy' in changes) {
    return "The app's own rule decides what changes, so read the record it returns."
  }
  const all = Object.entries(changes.to)
  const shown = all.filter(([key]) => fields[key]?.access !== 'private')
  const sets = shown.map(([key, value]) => `${key} to ${JSON.stringify(value)}`).join(', ')
  if (shown.length === all.length) return `Sets ${sets}.`
  return sets ? `Sets ${sets}, and changes data you cannot see.` : 'Changes data you cannot see.'
}

/** What a page needs to draw one value. It leaves out who may set it and what it starts as. */
const outlineField = ({ type, nullable, choices, of, min, max }: OutlinedField): OutlinedField => ({
  type,
  nullable,
  ...(choices === undefined ? {} : { choices }),
  ...(of === undefined ? {} : { of }),
  ...(min === undefined ? {} : { min }),
  ...(max === undefined ? {} : { max }),
})

const outlineEach = <F extends OutlinedField, T>(
  fields: Readonly<Record<string, F>>,
  each: (field: F) => T,
): Readonly<Record<string, T>> =>
  Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, each(field)]))

/** Where JSON text became a `Date` without being a full moment, as a path such as `changes.met`. */
const wrongMoments = (sent: unknown, decoded: unknown, path = ''): ReadonlyArray<string> => {
  if (decoded instanceof Date) return typeof sent === 'string' && isMoment(sent) ? [] : [path]
  if (typeof decoded !== 'object' || decoded === null) return []
  return Object.entries(decoded).flatMap(([key, value]) =>
    wrongMoments((sent as Record<string, unknown>)[key], value, path ? `${path}.${key}` : key),
  )
}

/** One operation before it is named: what it takes, and how the model runs that. */
interface Prepared {
  /** Its name in `inspect`, when that is another one. */
  readonly inspectedAs?: string
  readonly kind: ExposedOperation['kind']
  readonly description: string
  readonly schema: Schema.Top
  readonly describe?: (json: Json) => Json
  /** `sent` is the same input as the caller wrote it, with its keys in their order. */
  readonly run: (input: any, sent: any) => Effect.Effect<any, unknown, Operations>
}

/**
 * Offers the named operations of a model to outside callers, such as an MCP
 * server from `@ta-sdk/rpc/agent`. Nothing else of the model is offered. It
 * gives no permission: every call still needs the operation's grant.
 *
 * Each is named like its grant, such as `ArchiveContact`. `FirstContact`,
 * `CountContact`, `ExistsContact` and `AggregateContact` need the grant `ListContact`,
 * and `ListDeletedContact` needs `RestoreContact`. Each is described from the same
 * definition the app runs.
 *
 * @experimental
 */
export const expose = <const M extends AnyModel, const K extends OperationName<M>>(
  model: M,
  names: ReadonlyArray<K>,
): ReadonlyArray<ExposedModelOperation<M, K>> => {
  const { definition } = model
  const { name, actions, recoverable, deleted } = definition
  const { fields, operations } = inspect(model)
  const members = model as any

  const startOf = (key: string) => fields[key]?.default
  const editable = Object.values(fields).some(({ access }) => access === 'editable')
  const readable = Object.keys(fields).filter((key) => fields[key]?.access !== 'private')
  const system = ['id', 'revision', 'createdAt', 'updatedAt', ...(recoverable ? ['deletedAt'] : [])]
  const record = [...system, ...readable].join(', ')
  /** Describes the fields inside one property, such as `changes`. */
  const within =
    (property: string, inputs: Readonly<Record<string, InspectedInput>> = {}) =>
    (json: Json): Json => {
      const properties = json['properties'] as Record<string, Json>
      return {
        ...json,
        properties: { ...properties, [property]: describeInputs(properties[property]!, inputs) },
      }
    }

  const compared = readable.filter((key) => fields[key]!.type !== 'json').map((key) => {
    // A filter may go past a field's limits, so they are left out.
    const { type, nullable, of } = fields[key]!
    return [key, { type, nullable, required: true, ...(of === undefined ? {} : { of }) }] as const
  })
  const filtersOf = ({ where, orderBy }: typeof definition.query) => {
    const describe = within('where', Object.fromEntries(compared))
    const filter = { where: Schema.optionalKey(where) }
    const sort = { ...filter, orderBy: Schema.optionalKey(orderBy) }
    return {
      filtered: { schema: Schema.Struct(filter), describe },
      sorted: { schema: Schema.Struct(sort), describe },
      paged: { schema: Schema.Struct({ ...sort, ...CursorRequest.fields }), describe },
    }
  }
  const { filtered, sorted, paged } = filtersOf(definition.query)
  const below = readable
    .flatMap((key) => {
      const tree = treeOf(key, definition.fields[key]!, definition)
      if (!tree) return []
      if (!tree.of) return [` \`${key}: { within: id }\` finds everything below that record, however deep.`]
      return [
        ` \`${key}: { within: id }\` finds what points to that ${tree.of} or to any below it, ` +
          `and also needs the grant List${tree.of}.`,
      ]
    })
    .join('')
  const { sum: numbers, min: ordered } = definition.aggregates.fields
  const searched = readable.filter((key) => isSearched(definition.fields[key]!.settings.type))
  const inside =
    searched.length === 0
      ? ''
      : ` \`contains\` finds a text of 1 to 100 characters anywhere in ${searched.join(', ')}. ` +
        'It treats A to Z like a to z, and takes every other character exactly as it is.'
  const matching =
    'Every condition in `where` must hold, and without it all match. ' +
    `In a condition \`null\` means empty, and \`min\` and \`max\` include both ends.${below}${inside}`
  const sorting = 'Oldest first, unless `orderBy` says otherwise.'
  // The order of the keys in `orderBy` decides, and only what was sent still has it.
  const chosen = (
    { where = {} }: { where?: object },
    { orderBy = {} }: { orderBy?: object } = {},
    from = members,
  ) => from.where(where).orderBy(orderBy)
  const pages = (what: string) =>
    `Lists the ${what} you may see that match, ${defaultPage} at a time unless you give a \`limit\`. ` +
    `${matching} ${sorting} Returns them as \`items\`, each with ${record}. When \`hasMore\` is true, ` +
    'call again with the same `where` and `orderBy`, and `nextCursor` as `after`.'

  const prepared: Record<string, Prepared> = {
    create: {
      kind: 'create',
      description: `Creates a ${name} record. Returns it: ${record}.`,
      schema: editable ? definition.input : nothing,
      describe: (json) => describeInputs(json, operations['create']?.input ?? {}, startOf),
      run: (input) => members.create(input),
    },
    update: {
      kind: 'change',
      description:
        `Changes the fields you give on one ${name} record and leaves the rest. ` +
        `Returns the record: ${record}.`,
      schema: Schema.Struct({ ...version, changes: editable ? definition.changes : nothing }),
      describe: within('changes', operations['update']?.input),
      run: ({ id, revision, changes }) => members.update(id, changes, { revision }),
    },
    delete: {
      kind: recoverable ? 'reversible' : 'delete',
      schema: Schema.Struct(version),
      description: recoverable
        ? `Deletes one ${name} record, which can be restored later. Returns its id as \`deleted\`.`
        : `Deletes one ${name} record for good. Returns its id as \`deleted\`.`,
      run: ({ id, revision }) => Effect.as(members.delete(id, { revision }), { deleted: id }),
    },
    find: {
      kind: 'read',
      description: `Finds one ${name} record by its id. Returns it: ${record}.`,
      schema: Schema.Struct({ id: version.id }),
      run: ({ id }) => members.find(id),
    },
    list: {
      kind: 'read',
      description: pages(`${name} records`),
      ...paged,
      run: ({ where, orderBy, ...page }, sent) => chosen({ where }, sent).paginate(page),
    },
    first: {
      kind: 'read',
      description:
        `Finds the first ${name} record that matches. ${matching} ${sorting} Returns it: ${record}.`,
      ...sorted,
      run: (input, sent) => chosen(input, sent).first(),
    },
    count: {
      kind: 'read',
      description: `Counts the ${name} records that match, with no limit. ${matching} Returns \`count\`.`,
      ...filtered,
      run: (input) => Effect.map(chosen(input).count(), (count) => ({ count })),
    },
    exists: {
      kind: 'read',
      description: `Tells whether any ${name} record matches. ${matching} Returns \`exists\`.`,
      ...filtered,
      run: (input) => Effect.map(chosen(input).exists(), (exists) => ({ exists })),
    },
    aggregate: {
      kind: 'read',
      description:
        `Calculates numbers from all ${name} records that match, with no limit, so never add up a list yourself. ` +
        `Under \`aggregates\`, give each result a name and say how to calculate it, 1 to ${maxAggregates} in one call: ` +
        '`{ "won": { "kind": "sum", "field": "…", "where": { … } }, "all": { "kind": "count" } }`. ' +
        `\`count\` counts records. \`sum\` and \`avg\` take ${numbers.join(', ')}. ` +
        `\`min\` and \`max\` take ${ordered.join(', ')}. ` +
        'The outer `where` holds for all of them, and the `where` of one narrows only that one. ' +
        `${matching} Empty fields are left out. Of nothing, \`count\` and \`sum\` give 0 and the others \`null\`. ` +
        'Returns each result under its name.',
      schema: Schema.Struct({
        where: Schema.optionalKey(definition.query.where),
        aggregates: definition.aggregates.named,
      }),
      describe: (json) => {
        const described = filtered.describe(json)
        const properties = described['properties'] as Record<string, Json>
        // JSON Schema has no word for the rule on names, and would then say nothing at all.
        const aggregates = {
          type: 'object',
          description: 'What to calculate, under the names you choose.',
          minProperties: 1,
          maxProperties: maxAggregates,
          additionalProperties: jsonForm(definition.aggregates.asked),
        }
        return { ...described, properties: { ...properties, aggregates } }
      },
      run: ({ where, aggregates }) => chosen({ where }).aggregate(aggregates),
    },
  }
  if (deleted) {
    prepared['restore'] = {
      kind: 'reversible',
      description:
        `Brings back one deleted ${name} record, given the id and revision it has among the deleted ones. ` +
        `Returns the record: ${record}.`,
      schema: Schema.Struct(version),
      run: ({ id, revision }) => members.restore(id, { revision }),
    }
    prepared['forceDelete'] = {
      kind: 'delete',
      schema: Schema.Struct(version),
      description:
        `Deletes one ${name} record for good, whether it was deleted before or not. ` +
        'It cannot be restored. Returns its id as `deleted`.',
      run: ({ id, revision }) => Effect.as(members.forceDelete(id, { revision }), { deleted: id }),
    }
    const { paged } = filtersOf(deleted.query)
    prepared['listDeleted'] = {
      kind: 'read',
      inspectedAs: 'deleted.paginate',
      description: pages(`deleted ${name} records`),
      ...paged,
      run: ({ where, orderBy, ...page }, sent) => chosen({ where }, sent, members.deleted).paginate(page),
    }
  }
  for (const action of actions) {
    const { key, input, changes } = action
    const run = runAction(action)
    const inspected = operations[key]
    const inputs = inspected?.input
    const takesNothing = input === nothing
    const whole: Partial<Json> = inspected?.inputAsJson ?? {}
    const needed = inputs
      ? Object.values(inputs).some(({ required }) => required)
      : whole.type !== 'object' || 'required' in whole
    const given = needed ? input : Schema.optionalKey(input)
    prepared[key] = {
      kind: 'change',
      description: [
        `Runs \`${key}\` on one ${name} record.`,
        changesText(inspected?.changes ?? changes, fields),
        `Returns the record: ${record}.`,
      ].join(' '),
      schema: Schema.Struct({
        ...version,
        ...(takesNothing ? {} : { input: given }),
      }),
      ...(takesNothing ? {} : { describe: within('input', inputs) }),
      run: ({ id, revision, input: sent }) => run({ id, revision }, sent),
    }
  }

  const outlined = outlineEach(
    Object.fromEntries(readable.map((key) => [key, fields[key]!])),
    outlineField,
  )
  /** The same facts as the description, with the same private fields left out. */
  const outlineOf = (key: string, { input = {}, changes }: InspectedOperation): OperationOutline => {
    const action = actions.find((one) => one.key === key)
    const isFilledIn = key === 'create' || key === 'update' || action
    const hasJson = Object.values(input).some(({ type }) => type === 'json')
    const sets = changes && 'to' in changes ? Object.entries(changes.to) : []
    const shown = sets.filter(([field]) => field in outlined)
    return {
      model: name,
      key,
      ...(definition.access ? { within: definition.access.link } : {}),
      fields: outlined,
      ...(isFilledIn && Object.keys(input).length > 0
        ? { input: outlineEach(input, (field) => ({ ...outlineField(field), required: field.required })) }
        : {}),
      ...(isFilledIn && hasJson ? { undescribed: true } : {}),
      ...(action && Schema.isSchema(action.takes) ? outlineSchema(action.takes) : {}),
      ...(shown.length > 0 ? { sets: Object.fromEntries(shown) } : {}),
    }
  }

  const exposed = names.map((key, index): ExposedOperation<Operations> => {
    const at = `${name}.${String(key)}`
    const operation = Object.hasOwn(prepared, key) ? prepared[key as string] : undefined
    const inspected = operations[operation?.inspectedAs ?? (key as string)]
    if (!operation || !inspected) {
      const known = Object.keys(prepared).join(', ')
      throw new TypeError(`${at} cannot be exposed, because ${name} has no such operation. It has ${known}.`)
    }
    if (names.indexOf(key) !== index) throw new TypeError(`${at} is exposed twice.`)
    const { kind, description, schema, describe = (json) => json, run } = operation
    // Any caller can send bad JSON, also to a read that no typed code can call wrongly.
    const failures = new Map(
      [...inspected.failures, inspectFailure(InvalidInput)].flatMap(({ code, message }) =>
        message === undefined ? [] : [[code, { code, message }]],
      ),
    )
    // Callers send JSON, so a date arrives as text. The model then checks what this gives.
    const decode = Schema.decodeUnknownEffect(
      Schema.toCodecJson(Schema.toEncoded(schema)) as Schema.Codec<unknown>,
      strict,
    )
    return {
      // The grant's name, except that some reads share the grant of another operation.
      name: `${String(key).charAt(0).toUpperCase()}${String(key).slice(1)}${name}`,
      description,
      kind,
      input: describe(jsonForm(schema) as Json),
      failures: [...failures.values()],
      outline: outlineOf(String(key), inspected),
      run: (input) =>
        decode(input).pipe(
          Effect.mapError((error) => invalidInput(name, error)),
          Effect.flatMap((valid) => {
            const wrong = wrongMoments(input, valid)
            if (wrong.length === 0) return run(valid, input)
            const issue = wrong.map((path) => `${path}: Expected ISO 8601 text with a zone and a real day`)
            return Effect.fail(new InvalidInput({ model: name, issue: issue.join('\n') }))
          }),
        ),
    }
  })
  // The names and schemas above are made from the same model as these types.
  return exposed as ReadonlyArray<any>
}
