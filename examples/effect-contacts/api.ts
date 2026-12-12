import * as Schema from 'effect/Schema'
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from 'effect/http-api'
import { DatabaseError, Forbidden } from 'ta-sdk/effect'

export class DuplicateContact extends Schema.TaggedError<DuplicateContact>()(
  'DuplicateContact',
  {},
  { httpApiStatus: 409 },
) {}

export const Contact = Schema.Struct({
  name: Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(120)),
  email: Schema.Trim.check(Schema.isMaxLength(254), Schema.isPattern(/^[^\s@]+@[^\s@]+\.[^\s@]+$/)),
})
const params = { workspace: Schema.NonEmptyString }
const path = '/api/workspaces/:workspace/contacts'
export const api = HttpApi.make('contacts').add(
  HttpApiGroup.make('contacts').add(
    HttpApiEndpoint.get('me', '/api/me', { success: Schema.Struct({ id: Schema.String }) }),
    HttpApiEndpoint.get('workspace', '/api/workspaces/:workspace', {
      params,
      success: Schema.Struct({ role: Schema.String, canAdd: Schema.Boolean }),
      error: [Forbidden, DatabaseError],
    }),
    HttpApiEndpoint.get('list', path, {
      params,
      success: Schema.Array(Contact),
      error: [Forbidden, DatabaseError],
    }),
    HttpApiEndpoint.post('add', path, {
      params,
      payload: Contact,
      success: Contact,
      error: [Forbidden, DuplicateContact, DatabaseError],
    }),
  ),
)
