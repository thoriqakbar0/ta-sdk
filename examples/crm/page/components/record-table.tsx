import type { Field, Model, Saved } from '@ta-sdk/react'
import type { CSSProperties } from 'react'
import { linkTo } from '../lib/address.ts'
import { canSortBy, type Sort, withSort } from '../lib/list-query.ts'
import { nameOf } from '../lib/values.ts'
import { labelOf } from '../lib/words.ts'
import type { ListParts } from './list-screen.tsx'
import { RowActions } from './row-actions.tsx'
import { Value } from './value.tsx'
import './record-table.css'

export interface RecordsProps {
  model: Model
  records: ReadonlyArray<Saved>
  parts: ListParts
  /** Where this list is, and how it is filtered. An open record keeps both. */
  place: { readonly page: string; readonly query: Readonly<Record<string, string>> }
  opened: string | undefined
}

interface Props extends RecordsProps {
  sort: Sort
  /** The columns that fit. The record itself shows every field. */
  columns: ReadonlyArray<Field>
  /** How many buttons a row has room for. Without any, the record itself has them. */
  buttons: number
}

/** The records as rows. A click on a row opens it, and its buttons show up under the pointer. */
export function RecordTable({ model, records, parts, place, opened, sort, columns, buttons }: Props) {
  const shown = model.title ? [model.title, ...columns] : columns
  return (
    <table className="records" style={{ '--buttons': buttons } as CSSProperties}>
      <thead>
        <tr>
          {!model.title && <th scope="col">Record</th>}
          {shown.map((field) => (
            <ColumnHead key={field.name} field={field} sort={sort} place={place} />
          ))}
          {buttons > 0 && (
            <th className="records-actions">
              <span className="only-heard">Actions</span>
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {records.map((record) => (
          <tr key={record.id} data-open={record.id === opened || undefined}>
            <th scope="row">
              <a
                id={record.id}
                className="records-open"
                href={linkTo({ ...place, opened: record.id })}
                title={nameOf(model, record)}
              >
                {nameOf(model, record)}
              </a>
            </th>
            {columns.map((field) => (
              <td key={field.name} data-type={field.type}>
                <Value
                  field={field}
                  record={record}
                  isState={field === model.state}
                  values={parts.values}
                />
              </td>
            ))}
            {buttons > 0 && (
              <td className="records-actions">
                <div>
                  <RowActions model={model} record={record} applies={parts.applies} />
                </div>
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function ColumnHead({ field, sort, place }: Pick<Props, 'sort' | 'place'> & { field: Field }) {
  const label = labelOf(field)
  if (!canSortBy(field)) return <th scope="col">{label}</th>
  const isSorted = sort.by === field.name
  const direction = isSorted && sort.direction === 'asc' ? 'desc' : 'asc'
  const now = sort.direction === 'asc' ? 'ascending' : 'descending'
  const query = withSort(place.query, { by: field.name, direction })
  return (
    <th scope="col" data-type={field.type} aria-sort={isSorted ? now : undefined}>
      <a href={linkTo({ ...place, query })}>{label}</a>
    </th>
  )
}
