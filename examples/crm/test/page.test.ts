import { client } from '@ta-sdk/interop/client'
import { type InputField, readModels, type Saved } from '@ta-sdk/react'
import { describe, expect, it } from 'vitest'
import { Api } from '../crm.ts'
import { linkTo, readAddress } from '../page/lib/address.ts'
import { matching, pagesAndActions } from '../page/lib/find.ts'
import { hintOf, readTyped } from '../page/lib/form.ts'
import { readQuery, withSort, withValue } from '../page/lib/list-query.ts'
import { nameOf, sayAgo, textOf } from '../page/lib/values.ts'
import { labelOf, manyOf, verbOf } from '../page/lib/words.ts'

const models = readModels(Api.outline, client('http://crm.example'))
const deal = models.find(({ name }) => name === 'Deal')!
const booking: Saved = { id: 'deal_1', revision: 1, title: 'Booking system', stage: 'proposal' }

describe('words', () => {
  it('never shows a name from the code', () => {
    expect(deal.fields.map(labelOf)).toEqual(['Title', 'Company', 'Amount', 'Closes on', 'Stage'])
    expect([...deal.forms, ...deal.actions].map(verbOf)).toEqual(['Edit', 'Propose', 'Win', 'Lose'])
    expect(labelOf({ name: 'paid_at' })).toBe('Paid at')
  })

  it('names several of anything', () => {
    expect(models.map(manyOf)).toEqual(['deals', 'companies', 'people', 'tasks'])
    const names = ['OrderLine', 'Branch', 'Day', 'SalesPerson']
    expect(names.map((name) => manyOf({ name }))).toEqual(['order lines', 'branches', 'days', 'sales people'])
  })
})

describe('values', () => {
  it('are written as people write them', () => {
    expect(textOf('2020-03-01', { type: 'date' })).toBe('Mar 1, 2020')
    expect(textOf(28500, { type: 'integer' })).toBe('28,500')
    expect(textOf(false, { type: 'boolean' })).toBe('No')
    expect(textOf('to do', { type: 'oneOf' })).toBe('To do')
    expect(textOf('https://www.oak.example/', { type: 'url' })).toBe('oak.example')
    expect([null, undefined, ''].map((value) => textOf(value, { type: 'integer' }))).toEqual(['', '', ''])
  })

  it('say a name for every record, also one without', () => {
    expect(nameOf(deal, booking)).toBe('Booking system')
    expect(nameOf({ ...deal, title: undefined }, booking)).toBe('This deal')
  })

  it('say how long ago something was', () => {
    const before = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
    expect([0, 5, 60 * 25].map(before).map(sayAgo)).toEqual(['Just now', '5 minutes ago', 'Yesterday'])
  })
})

describe('the address', () => {
  it('holds the page, the open record and the filters', () => {
    const address = { page: 'deals', opened: 'deal_1', query: { stage: 'to do' } }
    expect(readAddress(linkTo(address))).toEqual(address)
    expect(readAddress('')).toEqual({ page: '', opened: undefined, query: {} })
  })

  it('asks the app only what fits the model', () => {
    const typed = { stage: 'won', companyId: 'company_1', title: 'x', risk: 'high', sort: '-amount' }
    expect(readQuery(deal, typed)).toEqual({
      filters: { companyId: 'company_1' },
      state: { stage: 'won' },
      sort: { by: 'amount', direction: 'desc' },
    })
    const newest = { by: 'createdAt', direction: 'desc' }
    expect(readQuery(deal, { stage: 'sold', sort: 'risk' })).toEqual({ filters: {}, state: {}, sort: newest })
    expect(readQuery(deal, { sort: '-companyId' }).sort).toEqual(newest)
  })

  it('changes one thing and keeps the rest', () => {
    const query = { stage: 'won', companyId: 'company_1' }
    expect(withValue(query, 'stage', undefined)).toEqual({ companyId: 'company_1' })
    expect(withSort(query, { by: 'amount', direction: 'desc' })).toEqual({ ...query, sort: '-amount' })
  })
})

describe('a form', () => {
  const field = (name: string, type: string, rest: Partial<InputField> = {}): InputField => ({
    name,
    type,
    nullable: false,
    required: true,
    ...rest,
  })

  it('reads what was typed as the values the app takes', () => {
    const inputs = [
      field('title', 'text'),
      field('amount', 'integer'),
      field('isUrgent', 'boolean'),
      field('at', 'datetime'),
      field('website', 'url', { nullable: true }),
      field('source', 'oneOf', { required: false }),
    ]
    const typed = { title: ' Shop ', amount: '12,000', isUrgent: 'false', at: '2027-01-02T10:00', website: '' }
    expect(readTyped(inputs, typed)).toEqual({
      values: {
        title: 'Shop',
        amount: 12000,
        isUrgent: false,
        at: new Date('2027-01-02T10:00').toISOString(),
        website: null,
      },
      mistakes: {},
    })
    expect(readTyped([field('amount', 'integer')], { amount: 'ten' }).values).toEqual({ amount: NaN })
  })

  it('says what is missing', () => {
    const inputs = [field('title', 'text'), field('stage', 'oneOf')]
    const missing = 'Fill this in.'
    expect(readTyped(inputs, { title: '  ' }).mistakes).toEqual({ title: missing, stage: missing })
  })

  it('sends only what changed, and never drops a value in silence', () => {
    const edit = (name: string, type: string, rest = {}) => field(name, type, { required: false, ...rest })
    const inputs = [
      edit('title', 'text'),
      edit('at', 'datetime'),
      edit('source', 'text'),
      edit('site', 'url', { nullable: true }),
    ]
    // The browser shows no seconds, so an untouched moment must not be sent back without them.
    const at = '2027-01-02T10:00'
    const record: Saved = {
      id: 'x',
      revision: 1,
      title: 'Shop',
      at: new Date(`${at}:42`).toISOString(),
      source: 'web',
      site: 'https://a.example',
    }
    expect(readTyped(inputs, { title: 'Shop', at, source: '', site: '' }, record)).toEqual({
      values: { site: null },
      mistakes: { source: 'Fill this in.' },
    })
  })

  it('hints only at what helps before typing', () => {
    const title = field('title', 'text', { min: 2, max: 80 })
    expect(hintOf(title, true)).toBe('2 to 80 characters')
    expect(hintOf({ ...title, min: 1 }, true)).toBe('')
    expect(hintOf({ ...title, required: false }, true)).toBe('Optional')
    expect(hintOf({ ...title, required: false }, false)).toBe('2 to 80 characters')
    expect(hintOf(field('score', 'integer', { min: 0, max: 1000 }), true)).toBe('0 to 1,000')
  })
})

describe('find', () => {
  const all = pagesAndActions(models)

  it('finds pages and what may be added, and puts names that start with the text first', () => {
    expect(matching(all, 'deal').map(({ name }) => name)).toEqual(['Deals', 'Add deal'])
    expect(matching(all, 'PEOPLE')[0]?.link).toBe('#/people')
    expect(matching(all, 'zzz')).toEqual([])
  })

  it('offers nothing to add to somebody who may not', () => {
    const [reader] = pagesAndActions([{ ...deal, create: undefined }]).filter(({ kind }) => kind === 'action')
    expect(reader).toBeUndefined()
  })
})
