import { disclose } from '@ta-sdk/core'
import * as Schema from 'effect/Schema'
import * as SchemaIssue from 'effect/SchemaIssue'

/** For a private field, which the caller did not send and cannot fix. */
const privateRefusal = {
  message: 'The database refused data this app keeps private, so nothing changed.',
  next: 'Do not retry. Tell whoever runs this app.',
}

/** Another record in the same scope already holds a unique value. `fields` leaves out private ones. */
export class NotUnique extends Schema.TaggedError<NotUnique>()('NotUnique', {
  model: Schema.String,
  fields: Schema.Array(Schema.String),
}) {}
disclose(NotUnique, {
  message: 'Another record already has a value that must be unique.',
  detail: ({ fields }) => fields.join(', '),
  instead: ({ fields }) => (fields.length === 0 ? privateRefusal : undefined),
  next: 'Use a different value, or first change or remove the record that has it.',
})

/**
 * A relationship points to a record that is not in the caller's workspace or branches, or is deleted.
 * For a role in one branch, the link that decides may not be empty either. Nothing was written. `field` is left out when it is private.
 */
export class MissingReference extends Schema.TaggedError<MissingReference>()('MissingReference', {
  model: Schema.String,
  field: Schema.optionalKey(Schema.String),
}) {}
disclose(MissingReference, {
  message: 'The input points to a record that does not exist, or that you may not see.',
  detail: ({ field }) => field,
  instead: ({ field }) => (field === undefined ? privateRefusal : undefined),
  next: 'Find the record to point to, then use its id.',
})

/**
 * The new parent is the record itself or somewhere below it, and a record cannot be under
 * itself. Nothing was written. `field` is left out when it is private.
 */
export class UnderItself extends Schema.TaggedError<UnderItself>()('UnderItself', {
  model: Schema.String,
  field: Schema.optionalKey(Schema.String),
}) {}
disclose(UnderItself, {
  message: 'This would put the record under itself, directly or further down, so nothing changed.',
  detail: ({ field }) => field,
  instead: ({ field }) => (field === undefined ? privateRefusal : undefined),
  next: 'Choose a record that is not below this one, or first move that one out.',
})

/**
 * Other records still point to this one, so it was not deleted. Deleted records that can
 * still be restored count too. `by` names their models, for a role in one branch only those with
 * a record in the branches that allow the delete, whatever the caller may read. It leaves out any that this app does not
 * list, so it can be empty.
 */
export class StillReferenced extends Schema.TaggedError<StillReferenced>()('StillReferenced', {
  model: Schema.String,
  by: Schema.Array(Schema.String),
}) {}
disclose(StillReferenced, {
  message: 'Other records still point to this one, so it was not deleted.',
  detail: ({ by }) => by.join(', '),
  instead: ({ by }) =>
    by.length > 0
      ? undefined
      : {
          message: 'Something you may not see still points here, so it was not deleted.',
          next: 'Do not retry. Ask somebody who sees more to delete it or point it elsewhere.',
        },
  next:
    'Delete those records for good or point them elsewhere, then try again. ' +
    'Deleted records that can be restored count too.',
})

/** The record changed since the caller read it. Nothing was written. Read it again to retry. */
export class Conflict extends Schema.TaggedError<Conflict>()('Conflict', {
  model: Schema.String,
}) {}
disclose(Conflict, {
  message: 'The record changed since you read it.',
  next: 'Read it again, among the deleted ones if it was deleted, then retry with its new revision.',
})

/**
 * A field that callers read breaks its model's rules in a stored record, because the model changed
 * and its rows did not. An old private value outside the rules stops nothing.
 * Every read that meets it fails as a whole, and every command on it, and nothing was written.
 * `fields` names what does not fit, and never a value. The log names the records. Fix the rows,
 * or let the model allow them. It has no public form, so callers outside the app only learn
 * that something went wrong.
 */
export class InvalidRecord extends Schema.TaggedError<InvalidRecord>()('InvalidRecord', {
  model: Schema.String,
  fields: Schema.Array(Schema.String),
}) {}

/** The caller's input does not match the model. `issue` names the field and the rule. */
export class InvalidInput extends Schema.TaggedError<InvalidInput>()('InvalidInput', {
  model: Schema.String,
  issue: Schema.String,
}) {}
disclose(InvalidInput, {
  message: 'The input does not fit this operation.',
  detail: ({ issue }) => issue,
  next: 'Fix what `detail` names, then call again.',
})

/**
 * A sum is past what a JavaScript number holds, exactly for an `integer` field and at all for a
 * `number` field. The average of a `number` field needs that sum too. `field` is the field that
 * was added up.
 */
export class SumTooLarge extends Schema.TaggedError<SumTooLarge>()('SumTooLarge', {
  model: Schema.String,
  field: Schema.String,
}) {}
disclose(SumTooLarge, {
  message: 'These numbers add up to more than can be given correctly.',
  detail: ({ field }) => field,
  next: 'Ask for smaller parts with `where`.',
})

const issuesOf = SchemaIssue.makeFormatterStandardSchemaV1({
  leafHook: (issue) => {
    const unknown =
      issue._tag === 'UnexpectedKey' || (issue._tag === 'InvalidType' && issue.ast._tag === 'Never')
    return unknown ? 'Not accepted here' : SchemaIssue.defaultLeafHook(issue)
  },
})

/** The fields that are wrong, each once and without any value. */
export const fieldsOf = ({ issue }: Schema.SchemaError): ReadonlyArray<string> => [
  ...new Set(issuesOf(issue).issues.map(({ path = [] }) => String(path[0]))),
]

/** Names every field that is wrong and the rule it broke, one per line. */
export const invalidInput = (model: string, { issue }: Schema.SchemaError) =>
  new InvalidInput({
    model,
    issue: issuesOf(issue)
      .issues.map(({ path = [], message }) =>
        path.length === 0 ? message : `${path.map(String).join('.')}: ${message}`,
      )
      .join('\n'),
  })

/**
 * An action's own function gave values the model does not allow, and nothing was
 * written. The input was fine, so look at the function named by `action`.
 */
export class InvalidChange extends Schema.TaggedError<InvalidChange>()('InvalidChange', {
  model: Schema.String,
  action: Schema.String,
}) {}
disclose(InvalidChange, {
  message: "This app's own rule gave a value it does not allow, so nothing changed.",
  next: 'Try different input. If that fails too, tell whoever runs this app.',
})
