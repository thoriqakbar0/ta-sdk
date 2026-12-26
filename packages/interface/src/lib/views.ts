import type { Model } from '@ta-sdk/react'
import type { ComponentType } from 'react'
import type { ViewProps } from '../components/list-screen.tsx'
import { isDated } from './days.ts'
import { withValue } from './list-query.ts'

type Query = Readonly<Record<string, string>>

/** The ways to look at the records of a model, in the order they are offered. */
export const viewNames = ['list', 'board', 'calendar'] as const
export type ViewName = (typeof viewNames)[number]

/** Your own component for a view, or `false` to leave that view out. */
export type Views = { readonly [Name in ViewName]?: ComponentType<ViewProps> | false }

/** A board needs a state and a calendar needs a date, so a model without has no such view. */
export const viewsOf = ({ state, fields }: Model, views: Views): ReadonlyArray<ViewName> => {
  const fits = { list: true, board: state !== undefined, calendar: fields.some(isDated) }
  return viewNames.filter((name) => fits[name] && views[name] !== false)
}

const viewName = 'view'

/** The view the address asks for, or the first one. */
export const readView = (all: ReadonlyArray<ViewName>, query: Query): ViewName | undefined =>
  all.find((name) => name === query[viewName]) ?? all[0]

export const withView = (query: Query, name: ViewName, all: ReadonlyArray<ViewName>): Query =>
  withValue(query, viewName, name === all[0] ? undefined : name)
