import type { Change, Model, Saved } from '@ta-sdk/react'

/** An action that brings a record to another state, such as Win to won. */
export interface Move {
  readonly action: Change
  readonly to: string | null
}

/** Where an action leads, by its name, such as `{ win: 'won' }`. `null` is no state at all. */
export type LeadsTo = Readonly<Record<string, string | null>>

/**
 * The actions this person may use to move a record. The model says where `set` leads. What the
 * code of `run` decides it cannot say, so the app names those itself.
 */
export const movesOf = ({ state, actions, forms }: Model, leadsTo: LeadsTo): ReadonlyArray<Move> => {
  if (!state) return []
  return [...actions, ...forms]
    .filter(({ key }) => key !== 'update')
    .flatMap((action) => {
      const to = state.name in action.sets ? action.sets[state.name] : leadsTo[action.key]
      return to === undefined ? [] : [{ action, to: to as string | null }]
    })
}

/** Whether an action makes sense for a record now. The model does not say, so the app may. */
export type Applies = (action: string, record: any) => boolean

/** The moves that make sense for one record now. */
export const movesFor = (
  moves: ReadonlyArray<Move>,
  record: Saved,
  state: string,
  applies: Applies = () => true,
): ReadonlyArray<Move> =>
  moves.filter(({ action, to }) => to !== record[state] && applies(action.key, record))
