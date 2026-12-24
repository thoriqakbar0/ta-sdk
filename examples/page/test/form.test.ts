import type { InputField, Model, Saved } from '@ta-sdk/react'
import { expect, it } from 'vitest'
import { readForm, sayMeanwhile } from '../lib/form.ts'
import { linksToFill } from '../lib/list-query.ts'

const currency: InputField = {
  name: 'currency',
  type: 'oneOf',
  choices: ['USD', 'EUR', 'GBP'],
  nullable: false,
  required: true,
}
const unitId: InputField = { name: 'unitId', type: 'id', of: 'Unit', nullable: false, required: true }
const london = (currency: string | null): Saved => ({ id: 'unit_1', revision: 2, currency })
const shows = (now: Record<string, string>, atFirst = now) => ({
  atFirst,
  now,
  unfinished: new Set<string>(),
})

it('saves what it started with, whatever the record says by now', () => {
  const start = { currency: 'EUR' }
  for (const now of [null, 'USD', 'EUR']) {
    const { values } = readForm([currency], shows({ currency: 'EUR' }), london(now), start)
    expect(values).toEqual({ currency: 'EUR' })
  }
  // A choice counts also when the record has the same by now.
  const chosen = readForm([currency], shows({ currency: 'GBP' }, { currency: 'EUR' }), london('GBP'), start)
  expect(chosen.values).toEqual({ currency: 'GBP' })
})

it('does not save a start it cannot show', () => {
  const { values, mistakes } = readForm([unitId], shows({}), undefined, { unitId: 'unit_1' })
  expect(values).toEqual({})
  expect(mistakes['unitId']).toBe('Ask somebody who may see these to choose one.')
})

it('says of a value it started with that saving replaces the one of somebody else', () => {
  const said = (isStart: boolean) => sayMeanwhile(currency, london('GBP'), london(null), isStart)
  const what = 'Somebody changed this to “nothing” meanwhile.'
  expect(said(true)).toBe(`${what} Saving puts what is shown here in its place.`)
  expect(said(false)).toBe(`${what} It stays that way unless you change it here.`)
  expect(sayMeanwhile(currency, london('GBP'), london('GBP'), true)).toBeUndefined()
})

it('fills in only the links that a new record takes', () => {
  const owner = { ...unitId, name: 'ownerId' }
  const create = { inputs: [unitId, currency] }
  const project = { name: 'Project', fields: [unitId, owner, currency], create } as unknown as Model
  const query = { unitId: 'unit_1', ownerId: 'person_1', currency: 'EUR', sort: '-title' }
  expect(linksToFill(project, query)).toEqual({ unitId: 'unit_1' })
})
