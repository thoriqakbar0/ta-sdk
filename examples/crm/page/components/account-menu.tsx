import { linkTo } from '../lib/address.ts'
import type { Me } from '../lib/me.ts'
import { capital } from '../lib/words.ts'
import { Icon } from './icon.tsx'
import { LogOut } from './log-out.tsx'
import { Mark } from './mark.tsx'
import { Menu } from './menu.tsx'
import './account-menu.css'

/** Who is logged in, at the foot of the sidebar. It opens their profile, and logs them out. */
export function AccountMenu({ me: { person, role } }: { me: Me }) {
  return (
    <Menu
      button={(menu) => (
        <button type="button" className="account-button" popoverTarget={menu}>
          <Mark name={person.name} />
          <span>{person.name}</span>
          <Icon name="more" />
        </button>
      )}
    >
      <p className="account-who">
        {person.email}
        <span className="quiet">{capital(role)}</span>
      </p>
      <a className="button" data-look="bare" href={linkTo({ page: 'profile' })}>
        <Icon name="person" />
        Profile
      </a>
      <LogOut />
    </Menu>
  )
}
