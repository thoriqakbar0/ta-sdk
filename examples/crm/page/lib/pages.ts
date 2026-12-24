import type { Model } from '@ta-sdk/react'
import { pageAddress } from './address.ts'
import { capital, manyOf } from './words.ts'

/** What the page of a model is called, such as `Companies`. */
export const pageName = (model: Pick<Model, 'name'>) => capital(manyOf(model))

/** Where it is, such as `companies`. */
export const pageOf = (model: Pick<Model, 'name'>) => pageAddress(manyOf(model))
