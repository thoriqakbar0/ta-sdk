import { type Model, type Problem, useOperation, useRefresh } from '@ta-sdk/react'
import { account } from 'example-page/account.ts'
import { Button } from 'example-page/components/button.tsx'
import { Dialog } from 'example-page/components/dialog.tsx'
import { Field } from 'example-page/components/field.tsx'
import { Refusal } from 'example-page/components/refusal.tsx'
import { useCounts } from 'example-page/lib/counts.ts'
import { useModelOf } from 'example-page/lib/models.ts'
import { manyOf, oneOf } from 'example-page/lib/words.ts'
import { type FormEvent, type ReactNode, useState } from 'react'
import { organisation } from './api.ts'
import {
  allRoles,
  type Held,
  listed,
  mayHoldInUnit,
  type Member,
  nameOfRole,
  type Role,
  rolesOf,
  sayDoes,
  sayHeld,
  sayPlace,
} from './members.ts'
import { sayUnits } from './unit-tree.tsx'
import type { Unit, Units } from './units.ts'

interface DialogProps {
  units: Units | undefined
  onClose: () => void
  /** Gets what to say about it once it is done. */
  onDone: (said: string, member: Member) => void
}

/** In the choice of places. No unit has this ID. */
const wholeCompany = 'company'

const placeOf = (place: string): Pick<Held, 'within'> => (place === wholeCompany ? {} : { within: place })

const isSamePlace = (one: Held, other: Held) => one.within === other.within

interface GiveProps extends DialogProps {
  members: ReadonlyArray<Member>
  /** Whom it is for, when that is known already. */
  start?: Member | undefined
}

/** Gives somebody a role: who, which one, and where. */
export function GiveRole({ members, start, units, onClose, onDone }: GiveProps) {
  const { run, isBusy, problem } = useOperation(account.AddMember)
  const [personId, setPersonId] = useState(start?.person.id ?? '')
  const [role, setRole] = useState<Role | ''>('')
  const [chosenPlace, setPlace] = useState('')
  const [wasTried, setTried] = useState(false)
  const isOnlyWhole = role !== '' && !mayHoldInUnit(role)
  const place = isOnlyWhole ? wholeCompany : chosenPlace
  const places = isOnlyWhole ? [] : placesIn(units)

  const member = members.find(({ person }) => person.id === personId)
  const held = role !== '' && place !== '' ? { role, ...placeOf(place) } : undefined
  const before = held && member && rolesOf(member).find((one) => isSamePlace(one, held))
  const mistakes = {
    person: member ? undefined : 'Choose who gets the role.',
    role: role === '' ? 'Choose a role.' : before?.role === role ? 'This is their role there already.' : undefined,
    place: place === '' ? 'Choose where it holds.' : undefined,
  }
  const mistakeIn = (name: keyof typeof mistakes) => (wasTried ? mistakes[name] : undefined)

  const give = async (event: FormEvent) => {
    event.preventDefault()
    setTried(true)
    if (!member || !held || Object.values(mistakes).some(Boolean)) return
    if (await run({ personId, ...held })) onDone(`${member.person.name} is now ${sayHeld(held, units)}.`, member)
  }
  return (
    <Dialog title="Give a role" onClose={onClose}>
      <form className="record-form" noValidate onSubmit={give}>
        <Field name="person" label="Person" mistake={mistakeIn('person')}>
          {(input) => (
            <select {...input} value={personId} onChange={({ target }) => setPersonId(target.value)}>
              <option value="">Choose</option>
              {members.map(({ person }) => (
                <option key={person.id} value={person.id}>
                  {person.name} ({person.email})
                </option>
              ))}
            </select>
          )}
        </Field>
        <RoleField
          roles={allRoles}
          role={role}
          within={placeOf(place).within || undefined}
          mistake={mistakeIn('role')}
          onChoose={setRole}
        />
        <Field name="place" label="Where" mistake={mistakeIn('place')}>
          {(input) => (
            <select {...input} value={place} onChange={({ target }) => setPlace(target.value)}>
              <option value="">Choose</option>
              <option value={wholeCompany}>The whole company</option>
              {places.map((unit) => (
                <option key={unit.id} value={unit.id}>
                  {unit.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        {held && <Effect held={held} member={member} units={units} />}
        <NotDone problem={problem} onClose={onClose} />
        <Button type="submit" look="strong" isBusy={isBusy}>
          Give role
        </Button>
      </form>
    </Dialog>
  )
}

/** Every unit to choose from. The only one at the top covers what the whole company does, so it is left out. */
const placesIn = (units: Units | undefined): ReadonlyArray<Unit> => {
  if (!units) return []
  const all = units.tops.flatMap((top) => [top, ...units.below(top.id)])
  const places = units.tops.length === 1 ? all.slice(1) : all
  return places.toSorted((one, other) => one.name.localeCompare(other.name))
}

interface RoleFieldProps {
  roles: ReadonlyArray<Role>
  role: Role | ''
  /** Where it holds, when that is fixed. A role can have another name there. */
  within?: string | undefined
  mistake?: string | undefined
  onChoose: (role: Role) => void
}

function RoleField({ roles, role, within, mistake, onChoose }: RoleFieldProps) {
  const place = within === undefined ? {} : { within }
  const hint = role === '' ? undefined : sayDoes({ role })
  return (
    <Field name="role" label="Role" mistake={mistake} hint={hint}>
      {(input) => (
        <select {...input} value={role} onChange={({ target }) => onChoose(target.value as Role)}>
          {role === '' && <option value="">Choose</option>}
          {roles.map((one) => (
            <option key={one} value={one}>
              {nameOfRole({ role: one, ...place })}
            </option>
          ))}
        </select>
      )}
    </Field>
  )
}

interface OneRoleProps extends DialogProps {
  member: Member
  held: Held
}

const changedMeanwhile: Problem = {
  code: 'ChangedMeanwhile',
  message: 'Somebody else changed this role meanwhile, so nothing was saved.',
  next: 'Look at the list as it is now, then change it there.',
  fields: {},
}

const hasStill = (members: ReadonlyArray<Member>, { person }: Member, held: Held) => {
  const now = members.find((one) => one.person.id === person.id)
  return now !== undefined && rolesOf(now).some((one) => isSamePlace(one, held) && one.role === held.role)
}

/** Another role for the same person in the same place. */
export function ChangeRole({ member, held, units, onClose, onDone }: OneRoleProps) {
  const { run, isBusy, problem } = useOperation(account.AddMember)
  const latest = useOperation(account.ListMembers)
  const [isOutdated, setOutdated] = useState(false)
  const { person } = member
  const { within } = held
  const roles = allRoles.filter((one) => within === undefined || mayHoldInUnit(one))
  const [role, setRole] = useState<Role | ''>(() => roles.find((one) => one === held.role) ?? '')
  const next: Held | undefined = role === '' ? undefined : { ...held, role }

  const change = async (event: FormEvent) => {
    event.preventDefault()
    if (!next || role === '') return
    setOutdated(false)
    // Saving would give the role anew if somebody else took it back while this was open.
    const now = await latest.run()
    if (!now) return
    if (!hasStill(now.members, member, held)) return setOutdated(true)
    if (role === held.role) return onClose()
    const place = within === undefined ? {} : { within }
    if (await run({ personId: person.id, role, ...place })) onDone(`${person.name} is now ${sayHeld(next, units)}.`, member)
  }
  return (
    <Dialog title={`Change the role of ${person.name}`} onClose={onClose}>
      <form className="record-form" noValidate onSubmit={change}>
        <dl className="roles-where">
          <dt>Where</dt>
          <dd>{sayPlace(held, units)}</dd>
        </dl>
        <RoleField roles={roles} role={role} within={within} onChoose={setRole} />
        {next && role !== held.role && <Effect held={next} member={member} units={units} />}
        <NotDone problem={latest.problem ?? problem ?? (isOutdated ? changedMeanwhile : undefined)} onClose={onClose} />
        <Button type="submit" look="strong" isBusy={isBusy || latest.isBusy}>
          Save
        </Button>
      </form>
    </Dialog>
  )
}

/** Asks once before a role is gone, and says what else goes with it. */
export function TakeBack({ member, held, units, onClose, onDone }: OneRoleProps) {
  const { run, isBusy, problem } = useOperation(account.RemoveMember)
  const { person } = member
  const { name } = person
  const { within } = held
  const others = rolesOf(member).filter((one) => !isSamePlace(one, held))
  const rest = listed.format(others.map((one) => sayHeld(one, units)))
  const isLeaving = within === undefined
  const takeBack = async () => {
    const isDone = await run({ personId: person.id, ...(within === undefined ? {} : { within }) })
    if (!isDone) return
    onDone(isLeaving ? `${name} is no longer in the company.` : `${name} is no longer ${sayHeld(held, units)}.`, member)
  }
  return (
    <Dialog title={isLeaving ? `Remove ${name} from the company?` : 'Take back this role?'} onClose={onClose}>
      <div className="roles-ask">
        {isLeaving ? (
          <>
            <p>
              {name} loses the role {nameOfRole(held)}, and can no longer open this company.
            </p>
            {others.length > 0 && <p>{name} also loses this: {rest}.</p>}
            <p>
              You can't bring {name} back on this page. To give another role instead, choose Change.
            </p>
          </>
        ) : (
          <>
            <p>
              {name} will no longer be <strong>{sayHeld(held, units)}</strong>.
            </p>
            <p>
              {others.length > 0
                ? `${name} keeps this: ${rest}.`
                : `${name} then has no role, and sees nothing until you give one again.`}
            </p>
          </>
        )}
        <NotDone problem={problem} onClose={onClose} />
        <div className="roles-answers">
          <Button onClick={onClose}>{isLeaving ? `Keep ${name}` : 'Keep it'}</Button>
          <Button look="danger" isBusy={isBusy} onClick={takeBack}>
            {isLeaving ? `Remove ${name}` : 'Take back'}
          </Button>
        </div>
      </div>
    </Dialog>
  )
}

/** Why it was refused. Somebody else may have changed the list meanwhile, so it leads back to a fresh one. */
function NotDone({ problem, onClose }: { problem: Problem | undefined; onClose: () => void }) {
  const refresh = useRefresh()
  const showList = () => {
    onClose()
    void refresh()
  }
  return (
    problem && (
      <Refusal problem={problem}>
        <Button onClick={showList}>Show the list as it is now</Button>
      </Refusal>
    )
  )
}

interface EffectProps {
  held: Held
  member: Member | undefined
  units: Units | undefined
}

/** What somebody gets with a role, before it is given. */
function Effect({ held, member, units }: EffectProps) {
  const { within } = held
  const unit = units?.get(within)
  const roles = member ? rolesOf(member) : []
  const before = roles.find((one) => isSamePlace(one, held))
  const others = roles.filter((one) => !isSamePlace(one, held))
  const rest = listed.format(others.map((one) => sayHeld(one, units)))
  const name = member?.person.name ?? 'This person'
  return (
    <section className="roles-effect" aria-live="polite">
      {unit && units ? (
        <Covered unit={unit} units={units} isGuest={held.role === 'guest'} />
      ) : (
        <h3>Covers the whole company</h3>
      )}
      {held.role === 'owner' && <p>An owner can change or take back anybody's role, including yours.</p>}
      {before && before.role !== held.role && <p>This replaces {nameOfRole(before)}.</p>}
      {others.length > 0 && <p>{name} also keeps this: {rest}.</p>}
      {unit && others.length === 0 && <p>{name} sees nothing else of the company.</p>}
      {unit && held.role === 'manager' && <p>This role alone doesn't allow moving or deleting {unit.name} itself.</p>}
    </section>
  )
}

const namesShown = 6

function Covered({ unit, units, isGuest }: { unit: Unit; units: Units; isGuest: boolean }) {
  const projects = useModelOf(organisation.ListProject)
  const people = useModelOf(organisation.ListPerson)
  const all = [unit, ...units.below(unit.id)].map(({ name }) => name)
  const more = all.length - namesShown
  // One more would take as much room as its name does.
  const names = more > 1 ? [...all.slice(0, namesShown), `${more} more`] : all
  return (
    <>
      <h3>Covers {sayUnits(all.length)}</h3>
      <p>
        {listed.format(names)}
        {projects && (
          <Counted model={projects} unit={unit}>
            {(count) => `, with ${count}`}
          </Counted>
        )}
        {people && !isGuest && (
          <Counted model={people} unit={unit}>
            {(count) => ` and ${count}`}
          </Counted>
        )}
        .
      </p>
    </>
  )
}

/** How many records there are in a unit and below it, such as `6 projects`. Nothing until that is known. */
function Counted({ model, unit, children }: { model: Model; unit: Unit; children: (count: string) => ReactNode }) {
  const { counts } = useCounts(model, [{ unitId: { within: unit.id } }])
  const [count] = counts ?? []
  if (count === undefined) return null
  return children(`${count.toLocaleString('en-US')} ${count === 1 ? oneOf(model) : manyOf(model)}`)
}
