import type { Field, Saved } from '@ta-sdk/react'
import type { ReactNode } from 'react'
import { linkTo } from '../lib/address.ts'
import { notVisible, useLinkName } from '../lib/link-names.ts'
import { useModel } from '../lib/models.ts'
import { textOf } from '../lib/values.ts'
import { pageOf, useHasPage } from '../lib/pages.ts'
import { State } from './state.tsx'
import './value.css'

/** Draws one value of a record your own way, by the name of its field. */
export type Values = Readonly<Record<string, ((record: any) => ReactNode) | undefined>>

interface Props {
  field: Field
  record: Saved
  isState?: boolean
  values?: Values | undefined
}

/** One value of a record, drawn for people. */
export function Value({ field, record, isState = false, values = {} }: Props) {
  const value = record[field.name]
  const text = textOf(value, field)
  if (text === '') return <span className="quiet">–</span>
  const drawn = values[field.name]?.(record)
  if (drawn !== undefined) return drawn
  if (isState) return <State value={String(value)} />
  if (field.type === 'id') return <LinkValue of={field.of} id={text} />
  if (field.type === 'url') return <a className="value-link" href={String(value)}>{text}</a>
  if (field.type === 'email') return <a className="value-link" href={`mailto:${text}`}>{text}</a>
  return text
}

/** The name of the record a link points to, which opens it. */
function LinkValue({ of, id }: { of: string | undefined; id: string }) {
  const model = useModel(of)
  const hasPage = useHasPage(model)
  const name = useLinkName(id)
  if (!model || name === notVisible) return <span className="quiet">{notVisible}</span>
  if (!hasPage) return name ?? '…'
  return (
    <a className="value-link" href={linkTo({ page: pageOf(model), opened: id })}>
      {name ?? '…'}
    </a>
  )
}
