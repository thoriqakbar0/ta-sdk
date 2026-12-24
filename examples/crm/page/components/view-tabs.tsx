import { linkTo } from '../lib/address.ts'
import { type ViewName, withView } from '../lib/views.ts'
import { capital } from '../lib/words.ts'
import { Icon } from './icon.tsx'
import type { ListPlace } from './list-screen.tsx'

interface Props {
  views: ReadonlyArray<ViewName>
  now: ViewName | undefined
  place: ListPlace
}

/** The same records another way, such as on a board. */
export function ViewTabs({ views, now, place }: Props) {
  if (views.length < 2) return null
  return (
    <nav className="tabs" aria-label="View">
      {views.map((name) => (
        <a
          key={name}
          href={linkTo({ page: place.page, query: withView(place.query, name, views) })}
          aria-current={name === now || undefined}
          aria-label={capital(name)}
          title={capital(name)}
        >
          <Icon name={name} />
        </a>
      ))}
    </nav>
  )
}
