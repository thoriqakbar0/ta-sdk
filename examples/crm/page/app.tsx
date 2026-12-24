import { crm } from './api.ts'
import { DemoPeople } from './components/demo-people.tsx'
import { Enter } from './components/enter.tsx'
import { ListScreen } from './components/list-screen.tsx'
import { Money } from './components/money.tsx'
import { Refusal, TryAgain } from './components/refusal.tsx'
import { Shell } from './components/shell.tsx'
import { useMe } from './lib/me.ts'

/** Every model gets a list screen by itself. Name one here to change a part of it, or the whole page. */
const pages = {
  Deal: (
    <ListScreen
      of={crm.ListDeal}
      // The model only knows that an amount is a whole number.
      values={{ amount: (deal) => <Money amount={deal.amount} /> }}
      // The app refuses to move a closed deal, and proposing twice changes nothing.
      applies={(action, deal) =>
        deal.stage === 'lead' || (deal.stage === 'proposal' && action !== 'propose')
      }
      // These are decided in the code of each action, so only the app can say where they lead.
      leadsTo={{ propose: 'proposal', win: 'won', lose: 'lost' }}
    />
  ),
}

export function App() {
  const session = useMe()
  if (session.status === 'checking') return null
  if (session.status === 'loggedIn') {
    const { person, workspace, role } = session.me
    // Somebody else gets new pages, so nothing the person before them read is left on one.
    return <Shell key={`${person.id} ${workspace.id} ${role}`} me={session.me} pages={pages} />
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
  return (
    <Enter>
      <DemoPeople />
    </Enter>
  )
}
