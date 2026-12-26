import { expose, model, text } from '@ta-sdk/db'
import { api } from '@ta-sdk/rpc/http'

const Page = model('Page', { title: text.editable() }).actions({
  rename: { set: ['title'] },
  save: { set: ['title'] },
})

export const Api = api('Test', [expose(Page, ['find', 'rename', 'save', 'delete'])])
export const catalog = {
  outline: Api.outline,
  grants: new Set(['FindPage', 'RenamePage', 'SavePage']),
}
