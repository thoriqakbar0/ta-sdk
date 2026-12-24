import { DemoPeople } from 'example-page/components/demo-people.tsx'
import { Entrance } from 'example-page/components/entrance.tsx'
import { ListScreen } from 'example-page/components/list-screen.tsx'
import { Overview } from 'example-page/components/overview.tsx'
import { crm } from './api.ts'
import { Money, worth } from './money.tsx'

/** Every model gets a list screen by itself. Name one here to change a part of it, or the whole page. */
const pages = {
  Overview: <Overview sums={{ Deal: worth }} />,
  Deal: (
    <ListScreen
      of={crm.ListDeal}
      // The model only knows that an amount is a whole number.
      values={{ amount: (deal) => <Money amount={deal.amount} /> }}
      // Each column of the board says what its deals are worth.
      sum={worth}
      // The app refuses to move a closed deal, and proposing twice changes nothing.
      applies={(action, deal) =>
        deal.stage === 'lead' || (deal.stage === 'proposal' && action !== 'propose')
      }
      // These are decided in the code of each action, so only the app can say where they lead.
      leadsTo={{ propose: 'proposal', win: 'won', lose: 'lost' }}
    />
  ),
}

/**
 * Models that hold one record for the whole workspace. Their forms stand on the Settings page,
 * with these words.
 */
const settings = {
  Money: 'The currency every amount is shown in. Changing it does not convert them.',
}

const note = 'Or try it as Ana, who owns the workspace, or Ben, who is a member.'

export const App = () => (
  <Entrance pages={pages} settings={settings} underLogIn={<DemoPeople note={note} />} />
)
