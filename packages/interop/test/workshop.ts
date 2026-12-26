import { error } from '@ta-sdk/core'
import { expose, integer, model, text } from '@ta-sdk/db'
import { api } from '@ta-sdk/rpc/http'
import { mcp } from '@ta-sdk/rpc/agent'

const Full = error('Full', {
  message: 'No seats left.',
  next: 'Choose another workshop.',
})

export const Workshop = model('Workshop', {
  title: text.min(1).editable(),
  seatsLeft: integer.min(0).default(1).readonly(),
}).actions({
  book: {
    errors: [Full],
    *run(workshop) {
      if (workshop.seatsLeft === 0) return yield* Full()
      return { seatsLeft: workshop.seatsLeft - 1 }
    },
  },
})

export const Api = api('Classes', [
  expose(Workshop, ['list', 'find', 'book', 'create', 'update', 'delete']),
], { path: '/api' })

export const Tools = mcp('Classes', [expose(Workshop, ['list', 'find', 'book'])])
