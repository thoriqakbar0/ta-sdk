import type { Field, Model, Saved } from '@ta-sdk/react'
import type { ReactNode } from 'react'
import { NamesContext, useNamesOf } from '../lib/link-names.ts'
import { useModel } from '../lib/models.ts'
import { manyOf } from '../lib/words.ts'
import { Refusal, TryAgain } from './refusal.tsx'

interface Props {
  fields: ReadonlyArray<Field>
  records: ReadonlyArray<Saved>
  children: ReactNode
}

/**
 * Reads the names behind every link in these records, such as the companies of the deals. It
 * asks once for each field, not once for each record.
 */
export function LinkNames({ fields, records, children }: Props) {
  const [field, ...others] = fields.filter(({ of }) => of !== undefined)
  const model = useModel(field?.of)
  if (!field) return children
  const inner = (
    <LinkNames fields={others} records={records}>
      {children}
    </LinkNames>
  )
  if (!model || !records.some((record) => record[field.name])) return inner
  return (
    <NamesOf model={model} field={field} records={records}>
      {inner}
    </NamesOf>
  )
}

interface NamesOfProps extends Pick<Props, 'records' | 'children'> {
  model: Model
  field: Field
}

function NamesOf({ model, field, records, children }: NamesOfProps) {
  const { names, problem } = useNamesOf(model, field, records)
  return (
    <NamesContext value={names}>
      {problem && (
        <Refusal problem={{ ...problem, message: `The names of the ${manyOf(model)} could not be read.` }}>
          <TryAgain />
        </Refusal>
      )}
      {children}
    </NamesContext>
  )
}
