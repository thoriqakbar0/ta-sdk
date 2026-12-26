import { linkTo, ListResults, nameOf, RowActions, Value, type ViewProps } from '@ta-sdk/interface'

/** A replacement for the list only. The screen still owns filters and the record panel. */
export function CompactDeals(props: ViewProps) {
  const { model, place, parts } = props
  const company = model.fields.find((field) => field.of === 'Company')
  return (
    <ListResults {...props}>
      {(records) => (
        <ul>
          {records.map((record) => (
            <li key={record.id}>
              <a id={record.id} href={linkTo({ ...place, opened: record.id })}>{nameOf(model, record)}</a>
              {company && <Value field={company} record={record} />}
              <RowActions model={model} record={record} applies={parts.applies} />
            </li>
          ))}
        </ul>
      )}
    </ListResults>
  )
}
