import type { Model } from '@ta-sdk/react'
import { useMemo } from 'react'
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
 * stands on the Settings page, and it has no page of its own. Add yours here.
 */
const settings: Readonly<Record<string, string>> = {
  Money: 'The currency every amount is shown in. Changing it does not convert them.',
}

export const settingNote = ({ name }: Pick<Model, 'name'>) => settings[name]
const isSetting = ({ name }: Model) => Object.hasOwn(settings, name)

/** The models this person has a page for, and the settings they may see. */
export const usePageModels = () => {
  const models = useMyModels()
  return useMemo(
    () => ({
      pages: models.filter((model) => !isSetting(model)),
      settings: models.filter(isSetting),
    }),
    [models],
  )
}
