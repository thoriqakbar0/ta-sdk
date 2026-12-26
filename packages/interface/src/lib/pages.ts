import type { Model } from '@ta-sdk/react'
import { createContext, useContext, useMemo } from 'react'
import { pageAddress } from './address.ts'
import { useMyModels } from './models.ts'
import { capital, manyOf } from './words.ts'

/** What the page of a model is called, such as `Companies`. */
export const pageName = (model: Pick<Model, 'name'>) => capital(manyOf(model))

/** Where it is, such as `companies`. */
export const pageOf = (model: Pick<Model, 'name'>) => pageAddress(manyOf(model))

/** Where a page is that belongs to no model. */
export const overviewPage = 'overview'
export const settingsPage = 'settings'

/**
 * Models that hold one record for the whole workspace, and what to say about each. Its form
 * stands on the Settings page, and it has no page of its own. The app names them.
 */
export type SettingNotes = Readonly<Record<string, string>>
export const SettingsContext = createContext<SettingNotes>({})

/** The names of the pages the app left out, with `false` in `pages` of the shell. */
export const LeftOutContext = createContext<ReadonlySet<string>>(new Set())

/** What the next open page has to say first, such as that the page before it was closed. */
export const NoticeContext = createContext<string | undefined>(undefined)

/** The models this person has a page for, and the settings they may see, without what the app left out. */
export const usePageModels = () => {
  const models = useMyModels()
  const leftOut = useContext(LeftOutContext)
  const notes = useContext(SettingsContext)
  return useMemo(() => {
    const isSetting = ({ name }: Model) => Object.hasOwn(notes, name)
    const offered = models.filter(({ name }) => !leftOut.has(name))
    return {
      pages: offered.filter((model) => !isSetting(model)),
      settings: offered.filter(isSetting),
    }
  }, [models, leftOut, notes])
}

/** Whether a link to the records of a model leads anywhere. */
export const useHasPage = (model: Pick<Model, 'name'> | undefined) =>
  usePageModels().pages.some(({ name }) => name === model?.name)
