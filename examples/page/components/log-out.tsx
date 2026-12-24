import { useOperation } from '@ta-sdk/react'
import { account } from '../account.ts'
import { goTo } from '../lib/address.ts'
import { Button } from './button.tsx'
import { Refusal } from './refusal.tsx'

/** Ends the session. When that fails it says so, because the person may walk away from this computer. */
export function LogOut() {
  const { run, isBusy, problem } = useOperation(account.LogOut)
  const leave = async () => {
    // The next person does not start on the record this one had open.
    if (await run()) goTo({ page: '' })
  }
  return (
    <>
      <Button isBusy={isBusy} onClick={leave}>
        Log out
      </Button>
      {problem && <Refusal problem={{ ...problem, next: 'You may still be logged in. Try again.' }} />}
    </>
  )
}
