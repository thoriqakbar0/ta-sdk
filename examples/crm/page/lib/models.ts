import { type ListOperation, type Model, useModels } from '@ta-sdk/react'
import { createContext, useContext } from 'react'

/** Every model of the app, as `ReadModels` read them. */
export const ModelsContext = createContext<ReadonlyArray<Model>>([])

/** The models this person may see, each with only what they may do. */
export const useMyModels = () => useModels(useContext(ModelsContext))

/** One of them by its name, or nothing when this person may not see it. */
export const useModel = (name: string | undefined): Model | undefined =>
  useMyModels().find((model) => model.name === name)

/** The model a list belongs to, such as `crm.ListDeal`. */
export const useModelOf = ({ operation }: Pick<ListOperation, 'operation'>): Model | undefined =>
  useMyModels().find(({ list }) => list.operation === operation)
