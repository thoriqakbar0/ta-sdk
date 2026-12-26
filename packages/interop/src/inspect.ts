import type { OutlinedOperation } from '@ta-sdk/rpc/http'
import * as Effect from 'effect/Effect'

/** Server-selected developer grants. Only public operation outlines belong here. */
export interface Catalog {
  readonly outline: readonly OutlinedOperation[]
  readonly grants: ReadonlySet<string>
}

export const inspect = ({ outline, grants }: Catalog, model: string) =>
  Effect.sync(() => {
    const operations = outline.filter(
      (entry) => entry.model === model && grants.has(entry.name),
    )
    return { model, operations }
  })
