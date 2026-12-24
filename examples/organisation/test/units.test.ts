import { describe, expect, it } from 'vitest'
import { sayEnd } from '../page/ends.ts'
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

describe('when a project ends', () => {
  const say = (status: string, endsOn: string) => {
    const { urgent, rest } = sayEnd({ status, endsOn }, '2026-12-24')
    return [urgent, rest]
  }

  it('is urgent in the last week, on the day itself and when it is late', () => {
    expect(say('active', '2026-12-29')).toEqual(['5 days left', ', ends Dec 29'])
    expect(say('active', '2026-12-25')).toEqual(['1 day left', ', ends Dec 25'])
    expect(say('active', '2026-12-24')).toEqual(['Ends today', ''])
    expect(say('active', '2026-12-21')).toEqual(['3 days late', ', was to end Dec 21'])
    expect(say('active', '2027-01-05')).toEqual(['', '12 days left, ends Jan 5'])
  })

  it('says first that nobody started', () => {
    expect(say('planned', '2027-01-19')).toEqual(['', 'Not started, ends Jan 19'])
    expect(say('planned', '2026-12-26')).toEqual(['Not started', ', ends Dec 26'])
    expect(say('planned', '2026-12-24')).toEqual(['Not started', ', ends today'])
    expect(say('planned', '2026-12-23')).toEqual(['Not started, 1 day late', ', was to end Dec 23'])
  })

  it('names the year when it is far away', () => {
    expect(say('planned', '2028-02-01')).toEqual(['', 'Not started, ends Feb 1, 2028'])
  })
})
