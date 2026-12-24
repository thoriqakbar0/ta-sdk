import { type ListOperation, type Model, useModels } from '@ta-sdk/react'
import { createContext, useContext } from 'react'

/** Every model of the app, as `ReadModels` read them. */
export const ModelsContext = createContext<ReadonlyArray<Model>>([])

/** The models this person may see, each with only what they may do. */
export const useMyModels = () => useModels(useContext(ModelsContext))

/** One of them by its name, or nothing when this person may not see it. */
export const useModel = (name: string | undefined): Model | undefined =>
  useMyModels().find((model) => model.name === name)

/**
 * The names of the models whose records stand in a tree, such as units in units: those with one
 * link to themselves. With two there is no telling which tree is meant.
 */
export const treesIn = (models: ReadonlyArray<Model>): ReadonlySet<string> => {
  const isTree = ({ name, fields }: Model) => fields.filter(({ of }) => of === name).length === 1
  return new Set(models.filter(isTree).map(({ name }) => name))
}

/** The model a list belongs to, such as `crm.ListDeal`. */
export const useModelOf = ({ operation }: Pick<ListOperation, 'operation'>): Model | undefined =>
  useMyModels().find(({ list }) => list.operation === operation)
