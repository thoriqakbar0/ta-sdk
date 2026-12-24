import type { Operation } from '@ta-sdk/react'
import { type ReactNode, useEffect, useId, useMemo, useState } from 'react'
import { linkTo, useAddress } from '../lib/address.ts'
import type { Me } from '../lib/me.ts'
import {
  LeftOutContext,
  NoticeContext,
  overviewPage,
  pageName,
  pageOf,
  type SettingNotes,
  SettingsContext,
  settingsPage,
  usePageModels,
} from '../lib/pages.ts'
import { useMedia } from '../lib/width.ts'
import { AccountMenu } from './account-menu.tsx'
import { Button } from './button.tsx'
import { Find } from './find.tsx'
import { Icon, type IconName, iconOf } from './icon.tsx'
import { ListScreen } from './list-screen.tsx'
import { Mark } from './mark.tsx'
import { Overview } from './overview.tsx'
import { Settings } from './settings.tsx'
import './shell.css'

export interface ShellProps {
  me: Me
  /**
   * Your own page, by the name of a model, or for `Overview` or `Settings`. `false` leaves that
   * page out, and nothing leads there any more. Every other model gets a list screen.
   */
  pages: Readonly<Record<string, ReactNode>>
  /** Pages that belong to no model. They stand before Settings. */
  morePages?: ReadonlyArray<OwnPage> | undefined
  /** What to say about each model that is a setting, by its name. */
  settings?: SettingNotes
}

type Props = Omit<ShellProps, 'settings'>

/** One page of the app, and its place in the sidebar. */
export interface AppPage {
  readonly name: string
  /** Where it is, such as `deals`. */
  readonly address: string
  readonly icon: IconName
  readonly content: ReactNode
}

/** A page that belongs to no model, such as one to give roles. */
export interface OwnPage extends AppPage {
  /** Only for somebody who may run this in the whole workspace. A role in a branch is not enough. */
  readonly needs: Pick<Operation, 'operation'>
}

const useAppPages = ({ me, pages, morePages = [] }: Props): ReadonlyArray<AppPage> => {
  const { pages: models } = usePageModels()
  const own = (name: string, usual: ReactNode) => (Object.hasOwn(pages, name) ? pages[name] : usual)
  // Somebody who may see no records has nothing to look over.
  const overview = own('Overview', models.length > 0 && <Overview />)
  const all: ReadonlyArray<AppPage> = [
    { name: 'Overview', address: overviewPage, icon: 'overview', content: overview },
    ...models.map((model) => ({
      name: pageName(model),
      address: pageOf(model),
      icon: iconOf(model.name),
      content: own(model.name, <ListScreen of={model.list} />),
    })),
    ...morePages.filter(({ needs }) => me.grants.includes(needs.operation)),
    {
      name: 'Settings',
      address: settingsPage,
      icon: 'settings',
      content: own('Settings', <Settings me={me} />),
    },
  ]
  return all.filter(({ content }) => content !== false)
}

const noSettings: SettingNotes = {}

/** The frame of the app: a sidebar with every page this person may see, and the open page. */
export function Shell({ me, pages, morePages, settings = noSettings }: ShellProps) {
  const leftOut = useMemo(
    () => new Set(Object.keys(pages).filter((name) => pages[name] === false)),
    [pages],
  )
  return (
    <LeftOutContext value={leftOut}>
      <SettingsContext value={settings}>
        <Frame me={me} pages={pages} morePages={morePages} />
      </SettingsContext>
    </LeftOutContext>
  )
}

function Frame({ me, pages, morePages }: Props) {
  const all = useAppPages({ me, pages, morePages })
  const { pages: models } = usePageModels()
  const { page } = useAddress()
  const [isFinding, setFinding] = useState(false)
  const hasRoom = useMedia('(min-width: 64rem)')
  const open = all.find(({ address }) => address === page) ?? all[0]
  const closed = open?.address === page ? undefined : morePages?.find(({ address }) => address === page)
  const notice = closed && `Your role doesn't open ${closed.name}. Anything you had not saved there is gone.`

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
      <Pages all={all} open={open} />
      <AccountMenu me={me} hasSettings={pages['Settings'] !== false} />
    </>
  )
  return (
    <div className="shell">
      {hasRoom ? <aside className="sidebar">{menu}</aside> : <SlidingSidebar>{menu}</SlidingSidebar>}
      <NoticeContext value={notice}>
        <main key={open?.address}>{open?.content}</main>
      </NoticeContext>
      {isFinding && <Find pages={all} models={models} onClose={() => setFinding(false)} />}
    </div>
  )
}

function Pages({ all, open }: { all: ReadonlyArray<AppPage>; open: AppPage | undefined }) {
  return (
    <nav className="pages" aria-label="Pages">
      {all.map(({ name, address, icon }) => (
        <a
          key={address}
          href={linkTo({ page: address })}
          aria-current={address === open?.address ? 'page' : undefined}
        >
          <Icon name={icon} />
          {name}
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
