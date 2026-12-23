import * as Schema from 'effect/Schema'

/** Another record in the same scope already holds a unique value. `fields` leaves out private ones. */
export class NotUnique extends Schema.TaggedError<NotUnique>()('NotUnique', {
  model: Schema.String,
  fields: Schema.Array(Schema.String),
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
