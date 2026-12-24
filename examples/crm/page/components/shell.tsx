import type { Model } from '@ta-sdk/react'
import { type ReactNode, useEffect, useId, useState } from 'react'
import { linkTo, useAddress } from '../lib/address.ts'
import type { Me } from '../lib/me.ts'
import { useMyModels } from '../lib/models.ts'
import { pageName, pageOf } from '../lib/pages.ts'
import { useMedia } from '../lib/width.ts'
import { AccountMenu } from './account-menu.tsx'
import { Button } from './button.tsx'
import { Find } from './find.tsx'
import { Icon, iconOf } from './icon.tsx'
import { ListScreen } from './list-screen.tsx'
import { Mark } from './mark.tsx'
import { Profile } from './profile.tsx'
import './shell.css'

interface Props {
  me: Me
  /** Your own page for a model, by its name. Every other model gets a list screen. */
  pages: Readonly<Record<string, ReactNode>>
}

/** The frame of the app: a sidebar with every page this person may see, and the open page. */
export function Shell({ me, pages }: Props) {
  const models = useMyModels()
  const { page } = useAddress()
  const [isFinding, setFinding] = useState(false)
  const hasRoom = useMedia('(min-width: 64rem)')
  const open = models.find((model) => pageOf(model) === page) ?? models[0]
  const isProfile = page === 'profile' || !open

  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'k' || !(event.metaKey || event.ctrlKey)) return
      event.preventDefault()
      setFinding(true)
    }
    addEventListener('keydown', press)
    return () => removeEventListener('keydown', press)
  }, [])

  const menu = (
    <>
      <strong className="workspace">
        <Mark name={me.workspace.name} />
        <span>{me.workspace.name}</span>
      </strong>
      <button type="button" className="find-button" onClick={() => setFinding(true)}>
        <Icon name="search" />
        <span>Find</span>
        <kbd>{/Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘K' : 'Ctrl K'}</kbd>
      </button>
      <Pages models={models} open={isProfile ? undefined : open} />
      <AccountMenu me={me} />
    </>
  )
  return (
    <div className="shell">
      {hasRoom ? <aside className="sidebar">{menu}</aside> : <SlidingSidebar>{menu}</SlidingSidebar>}
      <main key={isProfile ? 'profile' : open.name}>
        {isProfile ? <Profile me={me} /> : (pages[open.name] ?? <ListScreen of={open.list} />)}
      </main>
      {isFinding && <Find models={models} onClose={() => setFinding(false)} />}
    </div>
  )
}

function Pages({ models, open }: { models: ReadonlyArray<Model>; open: Model | undefined }) {
  return (
    <nav className="pages" aria-label="Pages">
      {models.map((model) => (
        <a
          key={model.name}
          href={linkTo({ page: pageOf(model) })}
          aria-current={model.name === open?.name ? 'page' : undefined}
        >
          <Icon name={iconOf(model.name)} />
          {pageName(model)}
        </a>
      ))}
    </nav>
  )
}

/** On a small screen the sidebar is a button, and slides in over the page. */
function SlidingSidebar({ children }: { children: ReactNode }) {
  const id = useId()
  return (
    <div className="shell-bar">
      <Button look="bare" className="square" popoverTarget={id} aria-label="Menu">
        <Icon name="menu" />
      </Button>
      <aside
        id={id}
        popover="auto"
        className="sidebar"
        onClick={({ target, currentTarget }) => {
          // Whoever chose something wants to see it.
          if ((target as Element).closest('a, .find-button')) currentTarget.hidePopover()
        }}
      >
        {children}
      </aside>
    </div>
  )
}
