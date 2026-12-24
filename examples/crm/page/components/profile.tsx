import type { Me } from '../lib/me.ts'
import { capital } from '../lib/words.ts'
import { LogOut } from './log-out.tsx'
import { Mark } from './mark.tsx'
import { Page } from './page.tsx'
import './profile.css'

/** Who you are here. */
export function Profile({ me: { person, workspace, role } }: { me: Me }) {
  return (
    <Page title="Profile">
      <div className="profile">
        <div className="profile-who">
          <Mark name={person.name} />
          <h2>{person.name}</h2>
        </div>
        <dl>
          <div>
            <dt>Email</dt>
            <dd>{person.email}</dd>
          </div>
          <div>
            <dt>Workspace</dt>
            <dd>{workspace.name}</dd>
          </div>
          <div>
            <dt>Role</dt>
            <dd>{capital(role)}</dd>
          </div>
        </dl>
        <div>
          <LogOut />
        </div>
      </div>
    </Page>
  )
}
