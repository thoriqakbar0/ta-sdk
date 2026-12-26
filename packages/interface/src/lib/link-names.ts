import { type Field, type Model, type Saved, useList } from '@ta-sdk/react'
import { createContext, useContext, useEffect, useState } from 'react'
import { useSeesAll } from './models.ts'
import { nameOf } from './values.ts'

/** What the records that others point to are called, by their id. */
export type Names = ReadonlyMap<string, string>
export const NamesContext = createContext<Names>(new Map())

/** The name behind a link, such as the company of a deal. `undefined` while it is read. */
export const useLinkName = (id: string) => useContext(NamesContext).get(id)

const notThere = 'Not found'
/** For somebody who sees one branch, a record outside it is not there either. */
export const notVisible = 'Not visible to you'
const notRead = 'Name not read'

/** Reads what the records are called that `field` points to, or says why it could not. They come from `model`. */
export const useNamesOf = (model: Model, field: Field, records: ReadonlyArray<Saved>) => {
  const outer = useContext(NamesContext)
  const without = useSeesAll(model) ? notThere : notVisible
  const [known, setKnown] = useState<Names>(outer)
  const ids = [...new Set(records.flatMap((record) => (record[field.name] as string | null) ?? []))].sort()
  const { items, hasMore, more, problem } = useList(model.list, { where: { id: { oneOf: ids } }, limit: 250 })
  const asked = ids.join()
  useEffect(() => {
    if (!items) return
    if (hasMore) return more()
    const found = new Map((items as ReadonlyArray<Saved>).map((item) => [item.id, nameOf(model, item)]))
    // The old names stay until the new ones are there, so nothing flickers.
    setKnown(new Map(asked.split(',').map((id) => [id, found.get(id) ?? without])))
  }, [items, hasMore, more, asked, model, without])
  // A name that did not come is not on its way any more, and has to look different.
  const failed = problem ? ids.filter((id) => !known.has(id)) : []
  const names: Names = new Map([...outer, ...known, ...failed.map((id) => [id, notRead] as const)])
  return { names, problem }
}
