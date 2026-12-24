import { type Change, type InputField, type Saved, useOperation, useRefresh } from '@ta-sdk/react'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { readTyped, typedFrom } from '../lib/form.ts'
import { textOf } from '../lib/values.ts'
import { Button } from './button.tsx'
import { FieldInput } from './field-input.tsx'
import { Refusal } from './refusal.tsx'
import './record-form.css'

export interface RecordFormProps {
  /** What to run, such as the `create` of a model. Its inputs are the form. */
  change: Change
  /** The record it changes. Leave it out for a new one. */
  record?: Saved | undefined
  submit: string
  /** Gets the record as it is now. */
  onDone: (saved: Saved) => void
}

/** A form for anything that needs something filled in, drawn from what the operation takes. */
export function RecordForm({ change, record, submit, onDone }: RecordFormProps) {
  const { run, isBusy, problem, clearProblem } = useOperation(change.operation)
  const refresh = useRefresh()
  const form = useRef<HTMLFormElement>(null)
  /** The record as this person saw it when they began to type. */
  const [opened] = useState(record)
  /** Whether they were shown what somebody else changed since. Until then, a save must be refused. */
  const [sawLatest, setSawLatest] = useState(false)
  const [missing, setMissing] = useState<Readonly<Record<string, string>>>({})
  /** What was typed in since the last try. Its old mistake no longer says anything true. */
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set())

  useEffect(() => {
    form.current?.querySelector<HTMLElement>('[aria-invalid=true]')?.focus()
  }, [missing, problem])

  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isBusy) return
    const typed = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>
    const { values, mistakes } = readTyped(change.inputs, typed, opened)
    setTouched(new Set())
    setMissing(mistakes)
    clearProblem()
    if (Object.keys(mistakes).length > 0) return
    if (opened && Object.keys(values).length === 0) return onDone(opened)
    const saved = await run(change.inputFrom(values, sawLatest ? record : opened))
    if (saved) onDone(saved)
  }
  const showLatest = async () => {
    await refresh()
    setSawLatest(true)
    clearProblem()
  }

  const mistakeIn = ({ name }: InputField) =>
    touched.has(name) ? undefined : (missing[name] ?? problem?.fields[name])
  const isAtFields = change.inputs.some(({ name }) => problem?.fields[name])
  return (
    <form
      ref={form}
      className="record-form"
      noValidate
      onSubmit={send}
      onChange={({ target }) => {
        const { name } = target as unknown as HTMLInputElement
        setTouched((names) => new Set(names).add(name))
      }}
    >
      {change.inputs.map((field) => (
        <div key={field.name} data-type={field.type}>
          <FieldInput
            field={field}
            value={opened?.[field.name]}
            isNew={!opened}
            mistake={mistakeIn(field)}
          />
          {sawLatest && <ChangedMeanwhile field={field} opened={opened} latest={record} />}
        </div>
      ))}
      {problem && !isAtFields && (
        <Refusal problem={problem}>
          {problem.code === 'Conflict' && <Button onClick={showLatest}>Show the latest</Button>}
        </Refusal>
      )}
      <Button type="submit" look="strong" isBusy={isBusy}>
        {submit}
      </Button>
    </form>
  )
}

interface ChangedProps {
  field: InputField
  opened: Saved | undefined
  latest: Saved | undefined
}

/** What somebody else wrote in this field while the form was open. */
function ChangedMeanwhile({ field, opened, latest }: ChangedProps) {
  const now = latest?.[field.name]
  if (typedFrom(field, now) === typedFrom(field, opened?.[field.name])) return null
  const newText = textOf(now, field) || 'nothing'
  const what = field.type === 'id' ? 'chose another one' : `changed this to “${newText}”`
  return (
    <p className="changed-meanwhile">
      Somebody {what} meanwhile. It stays that way unless you change it here.
    </p>
  )
}
