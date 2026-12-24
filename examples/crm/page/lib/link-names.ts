import { type Field, type Model, type Saved, useList } from '@ta-sdk/react'
import { createContext, useContext, useEffect, useState } from 'react'
import { nameOf } from './values.ts'

/** What the records that others point to are called, by their id. */
export type Names = ReadonlyMap<string, string>
export const NamesContext = createContext<Names>(new Map())

/** The name behind a link, such as the company of a deal. `undefined` while it is read. */
export const useLinkName = (id: string) => useContext(NamesContext).get(id)

const notThere = 'Not found'

/** Reads what the records are called that `field` points to. They come from `model`. */
export const useNamesOf = (model: Model, field: Field, records: ReadonlyArray<Saved>): Names => {
  const outer = useContext(NamesContext)
  const [known, setKnown] = useState<Names>(outer)
  const ids = [...new Set(records.flatMap((record) => (record[field.name] as string | null) ?? []))].sort()
  const { items, hasMore, more } = useList(model.list, { where: { id: { oneOf: ids } }, limit: 250 })
  const asked = ids.join()
  useEffect(() => {
    if (!items) return
    if (hasMore) return more()
    const found = new Map((items as ReadonlyArray<Saved>).map((item) => [item.id, nameOf(model, item)]))
    // The old names stay until the new ones are there, so nothing flickers.
    setKnown(new Map(asked.split(',').map((id) => [id, found.get(id) ?? notThere])))
  }, [items, hasMore, more, asked, model])
  return new Map([...outer, ...known])
}
