import { useList } from '@ta-sdk/react'
import { account } from 'example-page/account.ts'
import { Button } from 'example-page/components/button.tsx'
import { Icon } from 'example-page/components/icon.tsx'
import { Mark } from 'example-page/components/mark.tsx'
import { Page } from 'example-page/components/page.tsx'
import { Together, Told } from 'example-page/components/together.tsx'
import { type Me, useMe } from 'example-page/lib/me.ts'
import { useEffect, useRef, useState } from 'react'
import { ChangeRole, GiveRole, TakeBack } from './role-dialogs.tsx'
import { type Held, listMembers, type Member, nameOfRole, rolesOf, sayDoes, sayPlace } from './members.ts'
import { type Units, useUnits } from './units.ts'
import './roles.css'

/** What is open over the list. */
type Open =
  | { readonly what: 'give'; readonly member?: Member }
  | { readonly what: 'change' | 'takeBack'; readonly member: Member; readonly held: Held }

const may = (me: Me, { operation }: { readonly operation: string }) => me.grants.includes(operation)

/** Who may do what, and where. Only somebody who may see it for the whole company gets this page. */
export function RolesPage() {
  const session = useMe()
  return session.status === 'loggedIn' && <Roles me={session.me} />
}

function Roles({ me }: { me: Me }) {
  const { items: members, problem } = useList(listMembers)
  const { units, problem: unitsProblem } = useUnits()
  const [open, setOpen] = useState<Open>()
  const [done, setDone] = useState<{ readonly said: string; readonly personId: string }>()
  const status = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    // The button that was pressed may be gone, so the keyboard goes on at the person, or at what is said.
    if (done) (document.getElementById(done.personId) ?? status.current)?.focus()
  }, [done])

  // Without the names of the units, the list could not say where anything holds.
  const isReady = members !== undefined && (units !== undefined || unitsProblem !== undefined)
  const others = members?.filter(({ person }) => person.id !== me.person.id) ?? []
  const close = () => setOpen(undefined)
  const finish = (said: string, { person }: Member) => {
    close()
    setDone({ said, personId: person.id })
  }
  return (
    <Page
      title="Roles"
      actions={
        may(me, account.AddMember) &&
        others.length > 0 && (
          <Button look="strong" onClick={() => setOpen({ what: 'give' })}>
            <Icon name="plus" />
            Give a role
          </Button>
        )
      }
    >
      <Together>
        <Told problem={problem} />
        <Told problem={unitsProblem} />
        <p className="roles-about quiet">Who may do what, and in which part of the company.</p>
        <p className="roles-done" role="status" ref={status} tabIndex={-1}>
          {done?.said}
        </p>
        {!isReady && !problem && <p className="list-note list-loading">Loading</p>}
        {isReady && (
          <ul className="roles">
            {members.map((member) => (
              <Person key={member.person.id} me={me} member={member} units={units} onOpen={setOpen} />
            ))}
          </ul>
        )}
        {isReady && others.length === 0 && (
          <p className="roles-alone quiet">
            You are the only one here. Once somebody else is in the company, you can give them a role.
          </p>
        )}
      </Together>
      {open?.what === 'give' && (
        <GiveRole members={others} start={open.member} units={units} onClose={close} onDone={finish} />
      )}
      {open?.what === 'change' && <ChangeRole {...open} units={units} onClose={close} onDone={finish} />}
      {open?.what === 'takeBack' && <TakeBack {...open} units={units} onClose={close} onDone={finish} />}
    </Page>
  )
}

interface PersonProps {
  me: Me
  member: Member
  units: Units | undefined
  onOpen: (open: Open) => void
}

function Person({ me, member, units, onOpen }: PersonProps) {
  const { person } = member
  const isMe = person.id === me.person.id
  const roles = rolesOf(member)
  return (
    <li>
      <div className="roles-who">
        <Mark name={person.name} />
        <div>
          <h2 id={person.id} tabIndex={-1}>
            {person.name}
            {isMe && <span className="quiet"> (you)</span>}
          </h2>
          <span className="quiet">{person.email}</span>
        </div>
      </div>
      <ul>
        {roles.map((held) => (
          <OneRole key={held.within ?? 'company'} me={me} member={member} held={held} units={units} onOpen={onOpen} />
        ))}
        {roles.length === 0 && (
          <li>
            <div>
              <strong>No role</strong>
              <span className="quiet">Can log in, and sees nothing.</span>
            </div>
            {!isMe && may(me, account.AddMember) && (
              <div className="roles-buttons">
                <Button
                  aria-label={`Give ${person.name} a role`}
                  onClick={() => onOpen({ what: 'give', member })}
                >
                  Give a role
                </Button>
              </div>
            )}
          </li>
        )}
      </ul>
    </li>
  )
}

interface OneRoleProps extends PersonProps {
  held: Held
}

function OneRole({ me, member, held, units, onOpen }: OneRoleProps) {
  const { person } = member
  const { within } = held
  const isWhole = within === undefined
  const isOwn = isWhole && person.id === me.person.id
  const isGone = !isWhole && units !== undefined && !units.get(within)
  const place = sayPlace(held, units)
  const which = `${nameOfRole(held)}, ${place}`
  return (
    <li>
      <div>
        <strong>{nameOfRole(held)}</strong>
        <span>{place}</span>
        <span className="quiet">{isGone ? 'It covers nothing now.' : sayDoes(held)}</span>
        {isOwn && <span className="quiet">Nobody can change their own role.</span>}
      </div>
      {!isOwn && (
        <div className="roles-buttons">
          {!isGone && may(me, account.AddMember) && (
            <Button
              aria-label={`Change the role of ${person.name}: ${which}`}
              onClick={() => onOpen({ what: 'change', member, held })}
            >
              Change
            </Button>
          )}
          {may(me, account.RemoveMember) && (
            <Button
              aria-label={isWhole ? `Remove ${person.name} from the company` : `Take back from ${person.name}: ${which}`}
              onClick={() => onOpen({ what: 'takeBack', member, held })}
            >
              {isWhole ? 'Remove' : 'Take back'}
            </Button>
          )}
        </div>
      )}
    </li>
  )
}
