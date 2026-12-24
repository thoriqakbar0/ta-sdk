import { linkTo } from '../lib/address.ts'
import type { Me } from '../lib/me.ts'
import { settingsPage } from '../lib/pages.ts'
import { sayRoles } from '../lib/words.ts'
import { Icon } from './icon.tsx'
import { LogOut } from './log-out.tsx'
import { Mark } from './mark.tsx'
import { Menu } from './menu.tsx'
import './account-menu.css'

interface Props {
  me: Me
  /** Whether the app has the Settings page. */
  hasSettings: boolean
}

/** Who is logged in, at the foot of the sidebar. It opens their settings, and logs them out. */
export function AccountMenu({ me, hasSettings }: Props) {
  const { person } = me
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
        <span className="quiet">{sayRoles(me)}</span>
      </p>
      {hasSettings && (
        <a className="button" data-look="bare" href={linkTo({ page: settingsPage })}>
          <Icon name="settings" />
          Settings
        </a>
      )}
      <LogOut />
    </Menu>
  )
}
