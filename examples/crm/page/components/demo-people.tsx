import { useOperation } from '@ta-sdk/react'
import { account } from '../api.ts'
import type { people as demoPeople } from '../../demo.ts'
import { Button } from './button.tsx'
import { Refusal } from './refusal.tsx'

const people: typeof demoPeople = await (await fetch('/demo-people')).json()

/** Two people to try the example as. Leave this out of a real app. */
export function DemoPeople() {
  const { run, isBusy, problem } = useOperation(account.LogIn)
  return (
    <section className="demo-people">
      <p className="quiet">Or try it as Ana, who owns the workspace, or Ben, who is a member.</p>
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
