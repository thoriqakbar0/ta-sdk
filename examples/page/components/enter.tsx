import { type Operation, useOperation } from '@ta-sdk/react'
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { account } from '../account.ts'
import { Button } from './button.tsx'
import { Field } from './field.tsx'
import { Refusal } from './refusal.tsx'
import './enter.css'

interface EntryField {
  readonly name: string
  readonly label: string
  readonly type: string
  readonly autoComplete: string
  readonly hint?: string
}

const email: EntryField = { name: 'email', label: 'Email', type: 'email', autoComplete: 'email' }

const logIn: ReadonlyArray<EntryField> = [
  email,
  { name: 'password', label: 'Password', type: 'password', autoComplete: 'current-password' },
]
const signUp: ReadonlyArray<EntryField> = [
  { name: 'name', label: 'Your name', type: 'text', autoComplete: 'name' },
  email,
  {
    name: 'password',
    label: 'Password',
    type: 'password',
    autoComplete: 'new-password',
    hint: '8 to 128 characters',
  },
]

/** Log in, or sign up for a workspace of your own. `children` stands under the form. */
export function Enter({ children }: { children?: ReactNode }) {
  const [isNew, setNew] = useState(false)
  return (
    <main className="enter">
      <title>{isNew ? 'Sign up' : 'Log in'}</title>
      <h1>{isNew ? 'Sign up' : 'Log in'}</h1>
      {isNew ? (
        <EntryForm key="new" operation={account.SignUp} fields={signUp} submit="Sign up" />
      ) : (
        <EntryForm key="known" operation={account.LogIn} fields={logIn} submit="Log in" />
      )}
      <p>
        {isNew ? 'Signed up before?' : 'New here?'}{' '}
        <button type="button" className="enter-other" onClick={() => setNew(!isNew)}>
          {isNew ? 'Log in' : 'Sign up'}
        </button>
      </p>
      {children}
    </main>
  )
}

interface EntryFormProps {
  operation: Operation
  fields: ReadonlyArray<EntryField>
  submit: string
}

function EntryForm({ operation, fields, submit }: EntryFormProps) {
  const { run, isBusy, problem } = useOperation(operation)
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    form.current?.querySelector<HTMLElement>(problem ? '[aria-invalid=true]' : 'input')?.focus()
  }, [problem])
  const send = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    // Once it works, the app shows the person's pages by itself.
    void run(Object.fromEntries(new FormData(event.currentTarget)))
  }
  const isAtFields = Object.keys(problem?.fields ?? {}).length > 0
  return (
    <form ref={form} noValidate onSubmit={send}>
      {fields.map(({ name, label, hint, ...input }) => (
        <Field key={name} name={name} label={label} hint={hint} mistake={problem?.fields[name]}>
          {(shared) => <input {...shared} {...input} />}
        </Field>
      ))}
      {problem && !isAtFields && <Refusal problem={problem} />}
      <Button type="submit" look="strong" isBusy={isBusy}>
        {submit}
      </Button>
    </form>
  )
}
