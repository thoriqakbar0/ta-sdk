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

/** The input does not match the model. `issue` names the field and the rule. */
export class InvalidInput extends Schema.TaggedError<InvalidInput>()('InvalidInput', {
  model: Schema.String,
  issue: Schema.String,
}) {}
