import { account } from 'example-page/account.ts'
import { DemoPeople } from 'example-page/components/demo-people.tsx'
import { Entrance } from 'example-page/components/entrance.tsx'
import { ListScreen } from 'example-page/components/list-screen.tsx'
import { organisation } from './api.ts'
import { InBranch } from './branch-page.tsx'
import { Budget, NoCurrency } from './budget.tsx'
import { RolesPage } from './roles-page.tsx'
import { UnitPage } from './unit-page.tsx'
import { BranchPath } from './unit-path.tsx'

const pages = {
  // The page of a unit says all there is to say, so the app opens there.
  Overview: false,
  Unit: <UnitPage />,
  Project: (
    <InBranch title="Projects">
      <ListScreen
        of={organisation.ListProject}
        top={
          <>
            <BranchPath page="projects" />
            <NoCurrency />
          </>
        }
        values={{ budget: (project) => <Budget project={project} /> }}
      />
    </InBranch>
  ),
  Person: (
    <InBranch title="People">
      <ListScreen of={organisation.ListPerson} top={<BranchPath page="people" />} />
    </InBranch>
  ),
}

const morePages = [
  { name: 'Roles', address: 'roles', icon: 'key', needs: account.ListMembers, content: <RolesPage /> },
] as const

const note =
  'Or try it as Ana, the owner, Ben, who may not change units, Cleo, who sees no people, or Greta, who manages only Berlin.'

export const App = () => <Entrance pages={pages} morePages={morePages} underLogIn={<DemoPeople note={note} />} />
