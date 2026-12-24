import type { Change, Field, Model } from '@ta-sdk/react'

/** Text with a capital in front. */
export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** A name from the code as people write it: `closesOn` is `closes on`. */
const spaced = (name: string) =>
  name
    .replaceAll(/([a-z\d])([A-Z])/g, '$1 $2')
    .replaceAll('_', ' ')
    .toLowerCase()

/** What a field is called: `closesOn` is `Closes on`, and a link such as `companyId` is `Company`. */
export const labelOf = ({ name, of }: Pick<Field, 'name' | 'of'>) =>
  capital(spaced(of === undefined ? name : name.replace(/Id$/, '')))

/** What one record is called, such as `deal`. */
export const oneOf = ({ name }: Pick<Model, 'name'>) => spaced(name)

/** Words whose plural follows no rule. Add yours here. */
const irregular: Readonly<Record<string, string>> = { person: 'people', child: 'children' }

const plural = (word: string) => {
  if (Object.hasOwn(irregular, word)) return irregular[word]!
  if (/[^aeiou]y$/.test(word)) return `${word.slice(0, -1)}ies`
  if (/(s|x|z|ch|sh)$/.test(word)) return `${word}es`
  return `${word}s`
}

/** What several are called, such as `companies` or `order lines`. */
export const manyOf = (model: Pick<Model, 'name'>) => {
  const words = oneOf(model).split(' ')
  const last = words.pop()!
  return [...words, plural(last)].join(' ')
}

interface Roles {
  readonly role?: string
  readonly branches: ReadonlyArray<{ readonly role: string }>
}

/** What somebody is here, such as `Guest, manager in one branch`. */
export const sayRoles = ({ role, branches }: Roles) => {
  const inBranches = [...Map.groupBy(branches, (one) => one.role)].map(
    ([name, { length }]) => `${name} in ${length === 1 ? 'one branch' : `${length} branches`}`,
  )
  return capital([...(role ? [role] : []), ...inBranches].join(', ') || 'no role')
}

/** What a button says, such as `Win`. */
export const verbOf = ({ key }: Pick<Change, 'key'>) => (key === 'update' ? 'Edit' : capital(spaced(key)))
