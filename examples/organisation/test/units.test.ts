import { describe, expect, it } from 'vitest'
import { inForce } from '../page/in-force.ts'
import { treeFrom, unitToOpen } from '../page/tree.ts'

interface Settings {
  currency: string | null
  holidayDays: number | null
  remoteWork: boolean | null
}
const nothing: Settings = { currency: null, holidayDays: null, remoteWork: null }

const unit = (id: string, parentId: string | null, sets: Partial<Settings> = {}) => ({
  id,
  parentId,
  ...nothing,
  ...sets,
})
const group = unit('group', null, { currency: 'USD', holidayDays: 20, remoteWork: true })
const europe = unit('europe', 'group', { currency: 'EUR' })
const branch = unit('branch', 'europe', { remoteWork: false })
const team = unit('team', 'branch', { holidayDays: 0 })
const squad = unit('squad', 'team')
const americas = unit('americas', 'group')
const units = [squad, americas, team, group, branch, europe]
const tree = treeFrom(units)

describe('a setting', () => {
  it('follows the nearest level above that has set it, and says which', () => {
    expect(inForce(tree.lineOf('squad'), 'currency')).toEqual({ value: 'EUR', from: europe })
    expect(inForce(tree.lineOf('americas'), 'currency')).toEqual({ value: 'USD', from: group })
    expect(inForce(tree.lineOf('europe'), 'currency')).toEqual({ value: 'EUR', from: europe })
  })

  it('takes 0 and no for an answer', () => {
    expect(inForce(tree.lineOf('squad'), 'holidayDays')).toEqual({ value: 0, from: team })
    expect(inForce(tree.lineOf('squad'), 'remoteWork')).toEqual({ value: false, from: branch })
  })

  it('is nothing when nobody has set it', () => {
    expect(inForce([unit('new', null)], 'currency')).toBeUndefined()
    expect(inForce(tree.lineOf('deleted'), 'currency')).toBeUndefined()
  })
})

describe('the tree', () => {
  const ids = (found: ReadonlyArray<{ id: string }>) => found.map(({ id }) => id)

  it('goes up and down any number of levels, in the order of the list', () => {
    expect(ids(tree.tops)).toEqual(['group'])
    expect(ids(tree.childrenOf('group'))).toEqual(['americas', 'europe'])
    expect(ids(tree.lineOf('squad'))).toEqual(['squad', 'team', 'branch', 'europe', 'group'])
    expect(ids(tree.below('europe'))).toEqual(['branch', 'team', 'squad'])
    expect([tree.below('squad'), tree.lineOf('deleted'), tree.get(undefined)]).toEqual([[], [], undefined])
  })

  it('keeps a unit in sight when the one above it is not in the list', () => {
    expect(ids(treeFrom([squad, team]).tops)).toEqual(['team'])
  })

  it('opens the only unit at the top, and none of several', () => {
    const acme = unit('acme', null)
    const two = treeFrom([...units, acme])
    expect(unitToOpen(tree, undefined)).toBe(group)
    expect(unitToOpen(two, undefined)).toBeUndefined()
    expect([unitToOpen(two, 'acme'), unitToOpen(two, 'deleted')]).toEqual([acme, undefined])
  })

  it('ends also when a list read halfway through a move looks like a circle', () => {
    const circle = treeFrom([unit('a', 'b'), unit('b', 'a')])
    expect(ids(circle.lineOf('a'))).toEqual(['a', 'b'])
    expect(ids(circle.below('a'))).toEqual(['b'])
  })
})
