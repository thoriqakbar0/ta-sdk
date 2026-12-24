import { type ListOperation, type Operation, useList } from '@ta-sdk/react'

type Read<Query> = (query: Query) => Promise<ReadonlyArray<unknown>>

const nothing: ListOperation = Object.assign(async () => ({ items: [], nextCursor: null }), {
  operation: 'Nothing',
})

/** One for each operation, so that everything on the screen that asks the same shares the answer. */
const lists = new WeakMap<Operation, ListOperation>()

const asList = <Query>(operation: Operation, read: Read<Query>): ListOperation => {
  const known = lists.get(operation)
  if (known) return known
  const page = async (query: Query) => ({ items: await read(query), nextCursor: null })
  const list: ListOperation = Object.assign(page, { operation: operation.operation })
  lists.set(operation, list)
  return list
}

/**
 * Reads something that is no list, such as a count, as a list of one page. So it is read again
 * after every change, as lists are. Without an operation it asks nothing and gives nothing. An
 * operation always goes with the same `read`.
 */
export const useReading = <Query extends object>(
  operation: Operation | undefined,
  read: (operation: Operation) => Read<Query>,
  query: Query,
) => {
  const list = operation ? asList(operation, read(operation)) : nothing
  const { items, problem } = useList(list, query as object)
  return { items: operation && items, problem }
}
