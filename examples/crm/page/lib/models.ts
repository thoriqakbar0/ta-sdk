import { type ListOperation, type Model, useModels } from '@ta-sdk/react'
import { models } from '../api.ts'

/** The models this person may see, each with only what they may do. */
export const useMyModels = () => useModels(models)

/** One of them by its name, or nothing when this person may not see it. */
export const useModel = (name: string | undefined): Model | undefined =>
  useMyModels().find((model) => model.name === name)

/** The model a list belongs to, such as `crm.ListDeal`. */
export const useModelOf = ({ operation }: Pick<ListOperation, 'operation'>): Model | undefined =>
  useMyModels().find(({ list }) => list.operation === operation)
