import { type Model, type Problem, problemFrom, type Saved } from '@ta-sdk/react'
import { useEffect, useState } from 'react'
import { type IconName, iconOf } from '../components/icon.tsx'
import type { AppPage } from '../components/shell.tsx'
import { linkTo } from './address.ts'
import { pageOf } from './pages.ts'
import { nameOf } from './values.ts'
import { oneOf } from './words.ts'

export interface Findable {
  readonly name: string
  readonly link: string
  /** What it is, such as `deal`. */
  readonly kind: string
  readonly icon: IconName
}

/** Every page, and everything this person may add. */
export const pagesAndActions = (
  pages: ReadonlyArray<Pick<AppPage, 'name' | 'address' | 'icon'>>,
  models: ReadonlyArray<Model>,
): ReadonlyArray<Findable> => [
  ...pages.map(({ name, address, icon }) => ({ name, link: linkTo({ page: address }), kind: 'page', icon })),
  ...models
    .filter(({ create }) => create)
    .map((model) => ({
      name: `Add ${oneOf(model)}`,
      link: linkTo({ page: pageOf(model), opened: 'new' }),
      kind: 'action',
      icon: 'plus' as const,
    })),
]

const mostFound = 9

/** What has the text in its name. Names that start with it come first. */
export const matching = (all: ReadonlyArray<Findable>, text: string): ReadonlyArray<Findable> => {
  const wanted = text.trim().toLowerCase()
  const placeOf = ({ name }: Findable) => name.toLowerCase().indexOf(wanted)
  return all
    .filter((one) => placeOf(one) >= 0)
    .sort((one, other) => Math.min(placeOf(one), 1) - Math.min(placeOf(other), 1))
    .slice(0, mostFound)
}

/** The API cannot search a text yet, so this reads the newest records of each model and looks in those. */
export const newestOfEach = 250

const readRecords = async (model: Model) => {
  const { items, nextCursor } = await model.list({ limit: newestOfEach, orderBy: { createdAt: 'desc' } })
  const records = (items as ReadonlyArray<Saved>).map(
    (record): Findable => ({
      name: nameOf(model, record),
      link: linkTo({ page: pageOf(model), opened: record.id }),
      kind: oneOf(model),
      icon: iconOf(model.name),
    }),
  )
  return { records, hasMore: nextCursor !== null }
}

/** The records that can be found, and whether there are more than were read. */
export const useFindable = (models: ReadonlyArray<Model>) => {
  const [found, setFound] = useState<{ records: ReadonlyArray<Findable>; hasMore: boolean }>()
  const [problem, setProblem] = useState<Problem>()
  useEffect(() => {
    let isLatest = true
    Promise.all(models.map(readRecords)).then(
      (all) => {
        if (!isLatest) return
        setFound({
          records: all.flatMap(({ records }) => records),
          hasMore: all.some(({ hasMore }) => hasMore),
        })
      },
      (error: unknown) => {
        const known = problemFrom(error, 'read')
        if (isLatest) setProblem(known)
      },
    )
    return () => {
      isLatest = false
    }
  }, [models])
  const { records, hasMore } = found ?? { records: [], hasMore: false }
  return { records, hasMore, isReading: !found && !problem, problem }
}
