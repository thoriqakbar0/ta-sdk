import { useOperation } from '@ta-sdk/react'
import { account } from '../account.ts'
import type { DemoPerson } from '../demo.ts'
import { Button } from './button.tsx'
import { Refusal } from './refusal.tsx'

const people: ReadonlyArray<DemoPerson> = await (await fetch('/demo-people')).json()

/** People to try the example as. `note` says who they are. Leave this out of a real app. */
export function DemoPeople({ note }: { note: string }) {
  const { run, isBusy, problem } = useOperation(account.LogIn)
  return (
    <section className="demo-people">
      <p className="quiet">{note}</p>
      <div>
        {people.map(({ name, email, password }) => (
          <Button key={name} isBusy={isBusy} onClick={() => run({ email, password })}>
            Log in as {name}
          </Button>
        ))}
      </div>
      {problem && <Refusal problem={problem} />}
    </section>
  )
}
