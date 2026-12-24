import type { ReactNode } from 'react'
import { useMe } from '../lib/me.ts'
import { Enter } from './enter.tsx'
import { Refusal, TryAgain } from './refusal.tsx'
import { Shell, type ShellProps } from './shell.tsx'

interface Props extends Omit<ShellProps, 'me'> {
  /** Stands under the form to log in. */
  underLogIn?: ReactNode
}

/** The whole app: the form to log in, and the pages for whoever did. */
export function Entrance({ underLogIn, ...shell }: Props) {
  const session = useMe()
  if (session.status === 'checking') return null
  if (session.status === 'loggedIn') {
    const { person, workspace, role, branches } = session.me
    // Somebody else gets new pages, and so does somebody whose roles changed. So nothing that was read
    // before is left on one.
    const key = JSON.stringify([person.id, workspace.id, role, branches])
    return <Shell key={key} me={session.me} {...shell} />
  }
  if (session.status === 'unknown') {
    return (
      <main className="enter">
        <Refusal problem={session.problem}>
          <TryAgain />
        </Refusal>
      </main>
    )
  }
  return <Enter>{underLogIn}</Enter>
}
