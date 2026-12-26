import { type ListOperation, type Model, useModels, useSession } from '@ta-sdk/react'
import { createContext, useContext, useState } from 'react'

/** Every model of the app, from `readModels(outline, client)`. */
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

/** Whether this person sees all records of a model, and not only those of their branches. */
export const useSeesAll = ({ list }: Pick<Model, 'list'>): boolean => {
  const session = useSession()
  return session.status !== 'loggedIn' || session.me.grants.includes(list.operation)
}

/** Remount open records and forms immediately when the provider changes sessions. */
export function useSessionKey() {
  const session = useSession()
  const [current, setCurrent] = useState({ session, key: 0, changed: false })
  if (current.session !== session) {
    setCurrent({ session, key: current.key + 1, changed: current.session.status === 'loggedIn' })
  }
  return current
}
