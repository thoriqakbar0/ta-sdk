import { type Change, type InputField, type Saved, useOperation, useRefresh } from '@ta-sdk/react'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { type FormContent, readForm, sayMeanwhile, type Typed } from '../lib/form.ts'
import { Button } from './button.tsx'
import { FieldInput } from './field-input.tsx'
import { Refusal } from './refusal.tsx'
import './record-form.css'

export interface RecordFormProps {
  /** What to run, such as the `create` of a model. Its inputs are the form. */
  change: Change
  /** The record it changes. Leave it out for a new one. */
  record?: Saved | undefined
  /** What it holds at first, where that is not what the record has. It is saved unless they change it. */
  start?: Readonly<Record<string, unknown>>
  submit: string
  /** Gets the record as it is now. */
  onDone: (saved: Saved) => void
}

const typedIn = (form: HTMLFormElement) => Object.fromEntries(new FormData(form)) as Typed

const contentOf = (form: HTMLFormElement, atFirst: Typed): FormContent => {
  const inputs = [...form.elements].filter((one) => one instanceof HTMLInputElement)
  const unfinished = inputs.filter(({ validity }) => validity.badInput).map(({ name }) => name)
  return { atFirst, now: typedIn(form), unfinished: new Set(unfinished) }
}

/** A form for anything that needs something filled in, drawn from what the operation takes. */
export function RecordForm({ change, record, start, submit, onDone }: RecordFormProps) {
  const { run, isBusy, problem, clearProblem } = useOperation(change.operation)
  const refresh = useRefresh()
  const isEdit = change.key === 'update'
  const form = useRef<HTMLFormElement>(null)
  /** The record as this person saw it when they began to type. */
  const [opened] = useState(record)
  /** Kept too. After a refresh `start` may be another one, and the inputs still show this. */
  const [started] = useState(start)
  const atFirst = useRef<Typed>({})
  /** Whether they were shown what somebody else changed since. Until then, a save must be refused. */
  const [sawLatest, setSawLatest] = useState(false)
  const [mistakes, setMistakes] = useState<Readonly<Record<string, string>>>({})
  /** What was typed in since the last try. Its old mistake no longer says anything true. */
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set())

  useEffect(() => {
    atFirst.current = typedIn(form.current!)
  }, [])
  useEffect(() => {
    form.current?.querySelector<HTMLElement>('[aria-invalid=true]')?.focus()
  }, [mistakes, problem])

  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isBusy) return
    const base = sawLatest ? record : opened
    const content = contentOf(event.currentTarget, atFirst.current)
    const filled = readForm(change.inputs, content, base, started)
    setTouched(new Set())
    setMistakes(filled.mistakes)
    clearProblem()
    if (Object.keys(filled.mistakes).length > 0) return
    // An edit of nothing is done. An action still runs when all it asks for is optional.
    if (base && isEdit && Object.keys(filled.values).length === 0) return onDone(base)
    const saved = await run(change.inputFrom(filled.values, base))
    if (saved) onDone(saved)
  }
  const showLatest = async () => {
    await refresh()
    setSawLatest(true)
    clearProblem()
  }

  const mistakeIn = ({ name }: InputField) =>
    touched.has(name) ? undefined : (mistakes[name] ?? problem?.fields[name])
  const isStart = ({ name }: InputField) => started !== undefined && name in started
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
            change={change}
            value={{ ...opened, ...started }[field.name]}
            isNew={!isEdit}
            mistake={mistakeIn(field)}
          />
          {sawLatest && <Meanwhile text={sayMeanwhile(field, opened, record, isStart(field))} />}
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

const Meanwhile = ({ text }: { text: string | undefined }) =>
  text && <p className="changed-meanwhile">{text}</p>
