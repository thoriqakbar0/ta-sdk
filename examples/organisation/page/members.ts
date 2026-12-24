import type { ItemOf, Operation, OutputOf } from '@ta-sdk/react'
import { account } from 'example-page/account.ts'
import type { Auth } from '../organisation.ts'
import { sayUnits } from './unit-tree.tsx'
import type { Unit, Units } from './units.ts'

type Members = OutputOf<typeof account.ListMembers>['members']

/** Everybody in the company as a list of one page, so that `useList` reads it again after every change. */
export const listMembers: Operation<{}, { readonly items: Members; readonly nextCursor: null }> = Object.assign(
  async () => ({ items: (await account.ListMembers()).members, nextCursor: null }),
  { operation: account.ListMembers.operation },
)

export type Member = ItemOf<typeof listMembers>

/** One role of somebody. Without `within` it is for the whole company. */
export interface Held {
  readonly role: string
  readonly within?: string
}

export const rolesOf = ({ role, branches }: Member): ReadonlyArray<Held> => [
  ...(role === undefined ? [] : [{ role }]),
  ...branches,
]

/** Every role of the app. One that is missing here does not compile. */
export type Role = Parameters<typeof Auth.addMember>[0]['role']

interface Words {
  readonly name: string
  /** What it is called when it holds in one unit. */
  readonly inUnit?: string
  readonly does: string
}

const words: Readonly<Record<Role, Words>> = {
  owner: { name: 'Owner', does: 'Does everything, and decides who has which role.' },
  manager: {
    name: 'Manager',
    inUnit: 'Branch manager',
    does: 'Adds, changes and deletes units, projects and people.',
  },
  member: { name: 'Member', does: 'Adds and changes projects and people. Deletes nothing.' },
  guest: { name: 'Guest', does: 'Sees units and projects, but not people. Changes nothing.' },
}
export const allRoles = Object.keys(words) as ReadonlyArray<Role>

const wordsFor = (role: string): Words =>
  Object.hasOwn(words, role)
    ? words[role as Role]
    : { name: role, does: 'This app no longer has this role, so it allows nothing.' }

export const nameOfRole = ({ role, within }: Held): string => {
  const { name, inUnit = name } = wordsFor(role)
  return within === undefined ? name : inUnit
}
export const sayDoes = ({ role }: Pick<Held, 'role'>): string => wordsFor(role).does

/** An owner of one unit only would be a manager by another name. */
export const mayHoldInUnit = (role: string): boolean => role !== 'owner'

const unknownUnit = 'a unit that is not there any more'

/** Such as `Guest in the whole company` or `Branch manager in Berlin`, in the middle of a sentence. */
export const sayHeld = (held: Held, units: Units | undefined): string => {
  const { within } = held
  const place = within === undefined ? 'the whole company' : (units?.get(within)?.name ?? unknownUnit)
  return `${nameOfRole(held)} in ${place}`
}

/** Where a role holds, such as `Berlin and the 4 units below it`. */
export const sayPlace = ({ within }: Held, units: Units | undefined): string => {
  if (within === undefined) return 'The whole company'
  const unit = units?.get(within)
  return unit ? sayUnitAndBelow(unit, units!) : 'A unit that is not there any more'
}

const sayUnitAndBelow = ({ id, name }: Unit, units: Units) => {
  const below = units.below(id).length
  if (below === 0) return `${name}, with nothing below it`
  return `${name} and the ${sayUnits(below)} below it`
}

export const listed = new Intl.ListFormat('en-GB', { type: 'conjunction' })
