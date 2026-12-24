import { linkTo } from '../lib/address.ts'
import { nameOf, textOf } from '../lib/values.ts'
import { labelOf } from '../lib/words.ts'
import type { RecordsProps } from './record-table.tsx'
import { Value } from './value.tsx'
import './record-cards.css'

/** The same records where a row of columns does not fit, such as on a phone. */
export function RecordCards({ model, records, parts, place }: RecordsProps) {
  const { state, columns } = model
  return (
    <ul className="cards">
      {records.map((record) => (
        <li key={record.id}>
          <div className="cards-top">
            <a id={record.id} className="cards-open" href={linkTo({ ...place, opened: record.id })}>
              {nameOf(model, record)}
            </a>
            {state && <Value field={state} record={record} isState values={parts.values} />}
          </div>
          <dl>
            {columns
              .filter((field) => field !== state && textOf(record[field.name], field) !== '')
              .map((field) => (
                <div key={field.name}>
                  {/* The name of a company says by itself what it is. */}
                  <dt className={field.type === 'id' ? 'only-heard' : undefined}>{labelOf(field)}</dt>
                  <dd>
                    <Value field={field} record={record} values={parts.values} />
                  </dd>
                </div>
              ))}
          </dl>
        </li>
      ))}
    </ul>
  )
}
