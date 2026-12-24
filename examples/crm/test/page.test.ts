import { date, expose, model, oneOf, text } from '@ta-sdk/db'
import { client } from '@ta-sdk/interop/client'
import { api } from '@ta-sdk/interop/http'
import { type InputField, type Model, OperationsProvider, readModels, type Saved } from '@ta-sdk/react'
import { Effect } from 'effect'
import { createElement, type ReactNode } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Api } from '../crm.ts'
import { linkTo, readAddress } from 'example-page/lib/address.ts'
import { statesWithin } from 'example-page/lib/counts.ts'
import { stateBars, ticksFor, weeksAround } from 'example-page/lib/chart.ts'
import { dayOf, daysOfMonth, moveMonth, rangeOf, readMonth } from 'example-page/lib/days.ts'
import { matching, pagesAndActions } from 'example-page/lib/find.ts'
import { hintOf, needsLines, readForm, type Typed } from 'example-page/lib/form.ts'
import { readFilters, readQuery, withSort, withValue } from 'example-page/lib/list-query.ts'
import { ModelsContext, treesIn } from 'example-page/lib/models.ts'
import { movesFor, movesOf } from 'example-page/lib/moves.ts'
import { LeftOutContext, pageName, pageOf, SettingsContext, usePageModels } from 'example-page/lib/pages.ts'
import { LinkNames } from 'example-page/components/link-names.tsx'
import { ByState, ByWeek, type Part, Overview, saySummed, Total } from 'example-page/components/overview.tsx'
import { ListScreen } from 'example-page/components/list-screen.tsx'
import { Value } from 'example-page/components/value.tsx'
import { type SumOf, summedField } from 'example-page/lib/sums.ts'
import { nameOf, sayAgo, textOf } from 'example-page/lib/values.ts'
import { readView, viewsOf, withView } from 'example-page/lib/views.ts'
import { labelOf, manyOf, verbOf } from 'example-page/lib/words.ts'

const models = readModels(Api.outline, client('http://crm.example'))
const crm = client<typeof Api>('http://crm.example')
const deal = models.find(({ name }) => name === 'Deal')!
/** What a page draws for somebody who may see these models, before any answer is in. */
const drawn = (shown: ReadonlyArray<Model>, children: ReactNode) =>
  renderToString(
    createElement(OperationsProvider, null, createElement(ModelsContext, { value: shown }, children)),
  )
const booking: Saved = { id: 'deal_1', revision: 1, title: 'Booking system', stage: 'proposal' }

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('words', () => {
  it('never shows a name from the code', () => {
    expect(deal.fields.map(labelOf)).toEqual(['Title', 'Company', 'Amount', 'Closes on', 'Stage'])
    expect([...deal.forms, ...deal.actions].map(verbOf)).toEqual(['Edit', 'Propose', 'Win', 'Lose'])
    expect(labelOf({ name: 'paid_at' })).toBe('Paid at')
  })

  it('names several of anything', () => {
    expect(models.map(manyOf)).toEqual(['deals', 'companies', 'people', 'tasks', 'moneys'])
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
    expect([0, 5].map(before).map(sayAgo)).toEqual(['Just now', '5 minutes ago'])
  })

  it('count days by the calendar of the person, not by the one of the server', () => {
    vi.stubEnv('TZ', 'America/New_York')
    vi.useFakeTimers({ now: new Date('2026-05-10T00:30:00-04:00') })
    expect(sayAgo('2026-03-01T22:00:00-05:00')).toBe('Sun, Mar 1')
    expect(sayAgo('2026-05-08T23:00:00-04:00')).toBe('2 days ago')
    expect(sayAgo('2026-05-09T00:10:00-04:00')).toBe('Yesterday')
  })

  it('never round a number away', () => {
    const say = (value: number) => textOf(value, { type: 'number' })
    expect([0.0004, 1e-25, 1.1, 12345.6789].map(say)).toEqual([
      '0.0004',
      '0.0000000000000000000000001',
      '1.1',
      '12,345.6789',
    ])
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

  it('asks for a whole branch where the record it belongs to stands in a tree', () => {
    const company = models.find(({ name }) => name === 'Company')!
    const parent = { name: 'parentId', type: 'id', of: 'Company', nullable: true }
    const tree = { ...company, fields: [...company.fields, parent] }
    expect([...treesIn([deal, tree])]).toEqual(['Company'])
    const twoTrees = { ...tree, fields: [parent, { ...parent, name: 'ownerId' }] }
    expect(treesIn([deal, company, twoTrees]).size).toBe(0)
    const { filters } = readQuery(deal, { companyId: 'company_1' }, treesIn([deal, tree]))
    expect(filters).toEqual({ companyId: { within: 'company_1' } })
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

  const edit = (name: string, type: string, rest = {}) => field(name, type, { required: false, ...rest })
  const filled = (inputs: ReadonlyArray<InputField>, now: Typed, atFirst: Typed = {}, record?: Saved) =>
    readForm(inputs, { atFirst, now, unfinished: new Set() }, record)
  const typedAs = (type: string, text: string) => {
    const { values, mistakes } = filled([field('x', type)], { x: text })
    return values['x'] ?? mistakes['x']
  }

  it('reads what was typed as the values the app takes', () => {
    const inputs = [
      field('title', 'text'),
      field('amount', 'integer'),
      field('isUrgent', 'boolean'),
      field('at', 'datetime'),
      field('website', 'url', { nullable: true }),
    ]
    const now = {
      title: ' Shop ',
      amount: '12,000',
      isUrgent: 'false',
      at: '2027-01-02T10:00',
      website: '',
    }
    expect(filled(inputs, now)).toEqual({
      values: {
        title: 'Shop',
        amount: 12000,
        isUrgent: false,
        at: new Date('2027-01-02T10:00').toISOString(),
        website: null,
      },
      mistakes: {},
    })
  })

  it('reads a number as it was meant, or says what is wrong with it', () => {
    const numbers = ['1,500', '1 234 567.5', '-0.5', '.5', '1e3']
    expect(numbers.map((text) => typedAs('number', text))).toEqual([1500, 1234567.5, -0.5, 0.5, 1000])
    const wrong = 'Enter a number, such as 1,500 or 1.5.'
    for (const text of ['1,5', '1,50', '1,5000', '1 5', '12,34,567', '1.500,00', 'ten', 'Infinity']) {
      expect([text, typedAs('number', text)]).toEqual([text, wrong])
    }
    expect(typedAs('integer', '1.5')).toBe('Enter a whole number.')
    expect(typedAs('integer', '9007199254740993')).toBe('This number is too large.')
  })

  it('says at the field when a date is not real or not finished', () => {
    expect(typedAs('datetime', '12026-01-02T10:00')).toBe('Enter a real date and time.')
    expect(typedAs('date', '12026-01-02')).toBe('Enter a real date.')
    vi.stubEnv('TZ', 'America/New_York')
    // That night the clock went from 2:00 to 3:00.
    expect(typedAs('datetime', '2026-03-08T02:30')).toBe('Enter a real date and time.')
    const due = edit('due', 'date', { nullable: true })
    const record: Saved = { id: 'x', revision: 1, due: '2027-01-02' }
    const content = { atFirst: { due: '2027-01-02' }, now: { due: '' } }
    expect(readForm([due], { ...content, unfinished: new Set(['due']) }, record)).toEqual({
      values: {},
      mistakes: { due: 'Enter a real date.' },
    })
    expect(readForm([due], { ...content, unfinished: new Set() }, record).values).toEqual({ due: null })
  })

  it('says what is missing', () => {
    const inputs = [field('title', 'text'), field('stage', 'oneOf'), field('companyId', 'id')]
    expect(filled(inputs, { title: '  ' }).mistakes).toEqual({
      title: 'Fill this in.',
      stage: 'Fill this in.',
      companyId: 'Ask somebody who may see these to choose one.',
    })
  })

  it('sends only what the person changed, however the browser shows the rest', () => {
    const inputs = [
      edit('title', 'text'),
      edit('amount', 'integer'),
      edit('at', 'datetime'),
      edit('companyId', 'id', { nullable: true }),
    ]
    const record: Saved = {
      id: 'x',
      revision: 1,
      title: 'Winter\ncampaign ',
      amount: 5,
      at: '2027-01-02T10:00:42.000Z',
      companyId: 'company_1',
    }
    // One line shows no line break, a clock no seconds, and the company is not theirs to see.
    const atFirst = { title: 'Wintercampaign ', amount: '5', at: '2027-01-02T10:00' }
    expect(filled(inputs, { ...atFirst, amount: '6' }, atFirst, record).values).toEqual({ amount: 6 })
    expect(filled(inputs, { ...atFirst, amount: '5.0' }, atFirst, record).values).toEqual({})
    const emptied = filled(inputs, { ...atFirst, title: '' }, atFirst, record)
    expect(emptied.mistakes).toEqual({ title: 'Fill this in.' })
  })

  it('sends an untouched value as it is saved when the operation needs it', () => {
    const record: Saved = { id: 'x', revision: 1, title: 'Winter\ncampaign ' }
    const shown = { title: 'Wintercampaign ' }
    const { values } = filled([field('title', 'text')], shown, shown, record)
    expect(values).toEqual({ title: record['title'] })
  })

  it('leaves a blank to the app when it is new, and sends None when it was chosen', () => {
    const source = edit('source', 'oneOf', { nullable: true, choices: ['a', 'b'] })
    const note = edit('note', 'text', { nullable: true })
    const blank = { note: '' }
    expect(filled([source, note], blank, blank)).toEqual({ values: {}, mistakes: {} })
    expect(filled([source], { source: '' }).values).toEqual({ source: null })
  })

  it('keeps the lines of a text that has them', () => {
    const title = edit('title', 'text')
    expect([needsLines(title, 'one'), needsLines(title, 'one\ntwo')]).toEqual([false, true])
    expect(needsLines({ ...title, max: 2000 }, '')).toBe(true)
    expect(filled([title], { title: 'one\ntwo ' }).values).toEqual({ title: 'one\ntwo ' })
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
  const pages = [{ name: 'Settings', address: 'settings', icon: 'settings' }] as const
  const listed = models.map((model) => ({
    name: pageName(model),
    address: pageOf(model),
    icon: 'list' as const,
  }))
  const all = pagesAndActions([...listed, ...pages], models)

  it('finds pages and what may be added, and puts names that start with the text first', () => {
    expect(matching(all, 'deal').map(({ name }) => name)).toEqual(['Deals', 'Add deal'])
    expect(matching(all, 'PEOPLE')[0]?.link).toBe('#/people')
    expect(matching(all, 'zzz')).toEqual([])
  })

  it('offers nothing to add to somebody who may not', () => {
    const all = pagesAndActions([], [{ ...deal, create: undefined }])
    const [reader] = all.filter(({ kind }) => kind === 'action')
    expect(reader).toBeUndefined()
  })
})

describe('views', () => {
  const company = models.find(({ name }) => name === 'Company')!

  it('are those the model has a state or a date for, without the ones the app left out', () => {
    expect(viewsOf(deal, {})).toEqual(['list', 'board', 'calendar'])
    expect(viewsOf(company, {})).toEqual(['list'])
    expect(viewsOf(deal, { list: false, calendar: false })).toEqual(['board'])
  })

  it('stand in the address, and the first one needs no word there', () => {
    const all = viewsOf(deal, {})
    expect(withView({ stage: 'won' }, 'board', all)).toEqual({ stage: 'won', view: 'board' })
    expect(withView({ stage: 'won', view: 'board' }, 'list', all)).toEqual({ stage: 'won' })
    expect(readView(all, {})).toBe('list')
    expect(readView(all, { view: 'board' })).toBe('board')
    expect(readView(all, { view: 'map' })).toBe('list')
  })
})

describe('moves on the board', () => {
  it('come from the model, or from the app where the code of an action decides', () => {
    const task = models.find(({ name }) => name === 'Task')!
    const named = (moves: ReturnType<typeof movesOf>) => moves.map(({ action, to }) => [action.key, to])
    expect(named(movesOf(task, {}))).toEqual([['finish', 'done'], ['reopen', 'to do']])
    expect(movesOf(deal, {})).toEqual([])
    const moves = movesOf(deal, { propose: 'proposal', win: 'won' })
    expect(named(moves)).toEqual([['propose', 'proposal'], ['win', 'won']])
    expect(named(movesFor(moves, booking, 'stage'))).toEqual([['win', 'won']])
    expect(movesFor(moves, booking, 'stage', () => false)).toEqual([])
  })

  it('may lead to no state at all', () => {
    const priority = oneOf('low', 'high').nullable().default(null).readonly()
    const Ticket = model('Ticket', { title: text.editable(), priority }).actions({
      raise: { set: { priority: 'high' } },
      clear: { set: { priority: null } },
      forget: { run: () => Effect.succeed({ priority: null }) },
    })
    const tickets = api('Desk', [expose(Ticket, ['list', 'raise', 'clear', 'forget'])])
    const [ticket] = readModels(tickets.outline, client('http://desk.example'))
    const urgent: Saved = { id: 'ticket_1', revision: 1, priority: 'high' }
    const moves = movesFor(movesOf(ticket!, { forget: null }), urgent, 'priority')
    expect(moves.map(({ action, to }) => [action.key, to])).toEqual([['clear', null], ['forget', null]])
  })
})

describe('days', () => {
  it('find every day of a month, and the month beside it', () => {
    expect([daysOfMonth('2028-02').length, daysOfMonth('2027-12').at(-1)]).toEqual([29, '2027-12-31'])
    expect([moveMonth('2027-01', -1), moveMonth('2027-12', 1)]).toEqual(['2026-12', '2028-01'])
    vi.useFakeTimers({ now: new Date('2026-05-10T12:00:00Z') })
    expect(['2027-03', '2027-13', 'x', undefined].map(readMonth)).toEqual([
      '2027-03',
      '2026-05',
      '2026-05',
      '2026-05',
    ])
  })

  it('go by the clock of the person, also when it changes that day', () => {
    vi.stubEnv('TZ', 'America/New_York')
    const moment = { type: 'datetime' }
    expect(dayOf('2026-05-10T03:00:00.000Z', moment)).toBe('2026-05-09')
    expect(dayOf('2026-05-10', { type: 'date' })).toBe('2026-05-10')
    expect(dayOf(null, moment)).toBeUndefined()
    // That night the clock went forward, so the day has 23 hours.
    expect(rangeOf(moment, '2026-03-08', '2026-03-08')).toEqual({
      min: '2026-03-08T05:00:00.000Z',
      max: '2026-03-09T03:59:59.999Z',
    })
  })
})

describe('a chart', () => {
  it('has round numbers behind it that reach the highest value', () => {
    expect([0, 3, 7, 271].map((highest) => ticksFor(highest))).toEqual([
      [0, 1],
      [0, 1, 2, 3],
      [0, 2, 4, 6, 8],
      [0, 100, 200, 300],
    ])
  })

  it('counts weeks from Monday to Sunday', () => {
    const weeks = weeksAround(1, 1, '2027-01-03')
    expect(weeks.map(({ first, last }) => `${first} ${last}`)).toEqual([
      '2026-12-21 2026-12-27',
      '2026-12-28 2027-01-03',
      '2027-01-04 2027-01-10',
    ])
  })
})

describe('the overview', () => {
  it('has a chart for every date of a model', () => {
    const dates = { startsOn: date.editable(), endsOn: date.editable() }
    const Trip = model('Trip', { title: text.editable(), ...dates })
    const { outline } = api('Trips', [expose(Trip, ['list', 'aggregate'])])
    const trips = readModels(outline, client('http://trips.example'))
    const waiting = drawn(trips, createElement(Overview)).match(/class="chart overview-waiting"/g)
    expect(waiting).toHaveLength(2)
  })

  it('leads from a bar to its records, and from the bar of those without a state to nowhere', () => {
    const state = { ...deal.state!, nullable: true, choices: ['won'] }
    const bars = stateBars({ ...deal, state }, state, (value) => (value === null ? 2 : 1), true)
    expect(bars).toEqual([
      { name: 'Won', value: 1, link: '#/deals?stage=won' },
      { name: 'No stage', value: 2, link: undefined },
    ])
    const ofOne = stateBars(deal, state, () => 1, true, { companyId: 'company_1' })
    expect(ofOne[0]!.link).toContain('companyId=company_1&')
    expect(stateBars(deal, state, () => 1, false).map(({ link }) => link)).toEqual([undefined, undefined])
  })
})

describe('an app that does not offer `aggregate`', () => {
  const Trip = model('Trip', { title: text.editable(), startsOn: date.editable() })
  const { outline } = api('Trips', [expose(Trip, ['list', 'count'])])
  const trips = readModels(outline, client('http://trips.example'))

  it('has an overview without numbers', () => {
    const page = drawn(trips, createElement(Overview))
    expect(page).toContain('Overview')
    expect(page).not.toContain('overview-waiting')
  })

  it('hears what is missing where it asks for a number', () => {
    const missing = 'Expose `aggregate` on Trip'
    for (const Chart of [Total, ByState, ByWeek]) {
      expect(() => drawn(trips, createElement(Chart, { of: trips[0]!.list }))).toThrow(missing)
    }
  })
})

describe('a list with a sum', () => {
  it('stops in every view when its model cannot be added up', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
    const bare = models.map((model) => (model === deal ? { ...deal, aggregate: undefined } : model))
    const screen = (more: object) => () => drawn(bare, createElement(ListScreen, { of: deal.list, ...more }))
    for (const view of ['list', 'board', 'calendar']) {
      vi.stubGlobal('location', { hash: `#/deals?view=${view}` })
      expect(screen({ sum: { field: 'amount' } }), view).toThrow('Expose `aggregate` on Deal to add up its amount.')
      // Without a sum it goes on, up to what only a browser can give it.
      expect(screen({}), view).not.toThrow('Expose')
    }
  })
})

describe('the part of the records a number covers', () => {
  const draw = (query: Part['query']) => drawn(models, createElement(Total, { of: deal.list, only: { query, name: '' } }))

  it('is what the app asked for, or an error that names the filter', () => {
    expect(draw({ stage: 'won', companyId: 'company_1' })).toContain('overview-waiting')
    expect(() => draw({ stagee: 'won' })).toThrow('Deal cannot be filtered by stagee. It can be by: stage, companyId.')
    expect(() => draw({ stage: 'wonn' })).toThrow('The filter stage of Deal is “wonn”. It can be: lead, proposal, won, lost.')
    expect(() => draw({ companyId: '' })).toThrow('The filter companyId of Deal is “”')
    // These are in the address of a list too, but narrow nothing here.
    expect(() => draw({ sort: 'amount' })).toThrow('cannot be filtered by sort')
    expect(() => draw({ title: 'Booking' })).toThrow('cannot be filtered by title')
    // An address comes from a visitor, who may have typed anything.
    expect(readQuery(deal, { stagee: 'won', stage: 'wonn' })).toMatchObject({ filters: {}, state: {} })
  })

  it('is checked by the types of the model', () => {
    const name = 'at stage Won'
    const calls = [
      () => Total({ of: crm.ListDeal, only: { query: { stage: 'won', companyId: 'company_1' }, name } }),
      // @ts-expect-error No field is called that.
      () => Total({ of: crm.ListDeal, only: { query: { stagee: 'won' }, name } }),
      // @ts-expect-error No deal can have that stage.
      () => ByState({ of: crm.ListDeal, only: { query: { stage: 'wonn' }, name } }),
      // @ts-expect-error A list has no filter for a text.
      () => ByWeek({ of: crm.ListDeal, only: { query: { title: 'Booking' }, name } }),
    ]
    expect(calls).toHaveLength(4)
  })

  it('goes by a date that the model has', () => {
    const chart = (by: string) => () => drawn(models, createElement(ByWeek, { of: deal.list, by }))
    expect(chart('closesOn')()).toContain('overview-waiting')
    expect(chart('closeOn')).toThrow('Deal has no date called closeOn. It has: closesOn.')
  })
})

describe('a sum', () => {
  it('says how many records it leaves out because they hold no number', () => {
    const amount = deal.fields.find(({ name }) => name === 'amount')!
    const say = (all: number, empty: number, name = '') => saySummed({ all, empty }, deal, amount, { query: {}, name })
    expect(say(3, 0)).toBe('All 3 deals, added up')
    expect(say(3, 2)).toBe('1 of 3 deals, added up. 2 have no amount')
    expect(say(3, 1, 'in Nordics')).toBe('2 of 3 deals in Nordics, added up. 1 has no amount')
    expect(say(0, 0)).toBe('There are no deals yet')
  })

  it('of some states has only those', () => {
    const state = deal.state!
    expect(readFilters(deal, { stage: 'won', companyId: 'company_1' })).toEqual({ stage: 'won', companyId: 'company_1' })
    expect(statesWithin(state, {})).toEqual(['lead', 'proposal', 'won', 'lost'])
    expect(statesWithin(state, { stage: 'won', companyId: 'company_1' })).toEqual(['won'])
    const bars = stateBars(deal, state, (value) => (value === 'won' ? 5 : undefined), true)
    expect(bars.map(({ name }) => name)).toEqual(['Won'])
  })

  it('takes only a number of the model', () => {
    expect(summedField(deal, { field: 'amount' }).name).toBe('amount')
    expect(() => summedField(deal, { field: 'title' })).toThrow('Deal has no number called title')
    expect(() => summedField({ ...deal, aggregate: undefined }, { field: 'amount' })).toThrow(
      'Expose `aggregate` on Deal',
    )
    const right: SumOf<typeof crm.ListDeal> = { field: 'amount' }
    // @ts-expect-error A title holds no number.
    const wrong: SumOf<typeof crm.ListDeal> = { field: 'title' }
    expect([right, wrong]).toHaveLength(2)
  })

  it('has a place on the overview only where the app asks for it, and only for who may list', () => {
    const waiting = (shown: ReadonlyArray<Model>, sums?: Readonly<Record<string, { field: string }>>) =>
      drawn(shown, createElement(Overview, sums ? { sums } : {})).match(/overview-waiting/g)?.length ?? 0
    const sums = { Deal: { field: 'amount' } }
    expect(waiting(models, sums) - waiting(models)).toBe(1)
    // Without a state there is one number, and no chart.
    const stateless = models.map((model) => (model === deal ? { ...deal, state: undefined } : model))
    expect(waiting(stateless, sums) - waiting(stateless)).toBe(1)
    const others = models.filter(({ name }) => name !== 'Deal')
    expect(waiting(others, sums)).toBe(waiting(others))
  })
})

describe('a page the app left out', () => {
  const without = (name: string, children: ReactNode) =>
    drawn(
      models,
      createElement(
        SettingsContext,
        { value: { Money: 'The currency.' } },
        createElement(LeftOutContext, { value: new Set([name]) }, children),
      ),
    )

  it('is not among the pages, so nothing to add leads there', () => {
    const Names = () => {
      const { pages, settings } = usePageModels()
      return [...pagesAndActions([], pages), ...settings].map(({ name }) => name).join()
    }
    expect(without('Deal', createElement(Names))).toBe('Add company,Add person,Add task,Money')
    expect(without('Money', createElement(Names))).not.toContain('Money')
  })

  it('gets no link from a record that points there, which still says its name', () => {
    const company = deal.fields.find(({ of }) => of === 'Company')!
    const record = { ...booking, companyId: 'company_1' }
    const value = createElement(Value, { field: company, record })
    const names = createElement(LinkNames, { fields: [company], records: [record], children: value })
    expect(without('Task', names)).toContain('<a class="value-link"')
    expect(without('Company', names)).not.toContain('<a')
  })
})
