import * as Schema from 'effect/Schema'

/** Another record in the same scope already holds a unique value. `fields` leaves out private ones. */
export class NotUnique extends Schema.TaggedError<NotUnique>()('NotUnique', {
  model: Schema.String,
  fields: Schema.Array(Schema.String),
}) {}

/**
 * A relationship points to a record that is not in the caller's workspace.
 * Nothing was written. `field` is left out when it is private.
 */
export class MissingReference extends Schema.TaggedError<MissingReference>()('MissingReference', {
  model: Schema.String,
  field: Schema.optionalKey(Schema.String),
}) {}

/**
 * Other records still point to this one, so it was not deleted. `by` names their models,
 * and leaves out any that this app does not list.
 */
export class StillReferenced extends Schema.TaggedError<StillReferenced>()('StillReferenced', {
  model: Schema.String,
  by: Schema.Array(Schema.String),
}) {}

/** The record changed since the caller read it. Nothing was written. Read it again to retry. */
export class Conflict extends Schema.TaggedError<Conflict>()('Conflict', {
  model: Schema.String,
}) {}

/** The caller's input does not match the model. `issue` names the field and the rule. */
export class InvalidInput extends Schema.TaggedError<InvalidInput>()('InvalidInput', {
  model: Schema.String,
  issue: Schema.String,
}) {}

/**
 * An action's own function gave values the model does not allow, and nothing was
 * written. The input was fine, so look at the function named by `action`.
 */
export class InvalidChange extends Schema.TaggedError<InvalidChange>()('InvalidChange', {
  model: Schema.String,
  action: Schema.String,
}) {}
