import { belongsTo, boolean, expose, integer, itself, model, oneOf, text } from '@ta-sdk/db'
import { client } from '@ta-sdk/interop/client'
import { api } from '@ta-sdk/interop/http'
import { Effect, Schema } from 'effect'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { expect, it } from 'vitest'
import { OperationsProvider, readModels, type Saved, useModels } from '../src/index.ts'
import { offeredSomewhere } from '../src/offered.ts'
import { Screen } from '../src/screen.ts'

const Company = model('Company', { name: text.editable() })
const dealFields = {
  code: integer.readonly().default(0),
  title: text.min(2).max(80).editable(),
  company: belongsTo(Company).editable(),
  source: oneOf('web', 'friend').editable(),
  notes: text.max(2000).nullable().editable(),
  stage: oneOf('open', 'won', 'lost').default('open').readonly(),
  margin: integer.default(1),
}
const Deal = model('Deal', dealFields).actions({
  win: { set: { stage: 'won', margin: 9 } },
  lose: { run: () => Effect.succeed({ stage: 'lost' as const }) },
  rename: { set: ['title'] },
})
const usual = ['list', 'count', 'create', 'update', 'delete'] as const
const Api = api('Crm', [expose(Company, ['create']), expose(Deal, [...usual, 'win', 'lose', 'rename'])])

const read = ({ outline }: { outline: typeof Api.outline }) =>
  // As a page gets it: through JSON.
  readModels(JSON.parse(JSON.stringify(outline)), client('http://crm.example'))
const names = (all: ReadonlyArray<{ name: string }>) => all.map(({ name }) => name)
const keys = (all: ReadonlyArray<{ key: string }>) => all.map(({ key }) => key)
const [deal, ...others] = read(Api)

it('reads what a model has to show, and leaves out a model without a list', () => {
  expect(others).toEqual([])
  expect(deal!.name).toBe('Deal')
  expect(names(deal!.fields)).toEqual(['code', 'title', 'companyId', 'source', 'notes', 'stage'])
  expect(deal!.title?.name).toBe('title')
  expect(deal!.state).toMatchObject({ name: 'stage', choices: ['open', 'won', 'lost'] })
  expect(names(deal!.columns)).toEqual(['code', 'companyId', 'source', 'stage'])
  expect(deal!.list.operation).toBe('ListDeal')
  expect(deal!.count?.operation).toBe('CountDeal')
})

it('finds what adds up only when the app exposes it, and never makes a button of it', () => {
  expect(deal!.aggregate).toBeUndefined()
  const [adding] = read(api('Crm', [expose(Deal, ['list', 'aggregate'])]))
  expect(adding!.aggregate?.operation).toBe('AggregateDeal')
  expect([adding!.actions, adding!.forms]).toEqual([[], []])
})

it('tells forms from one click', () => {
  expect(keys(deal!.forms)).toEqual(['update', 'rename'])
  expect(keys(deal!.actions)).toEqual(['win', 'lose'])
  expect(deal!.create!.inputs.map(({ name, required }) => [name, required])).toEqual([
    ['title', true],
    ['companyId', true],
    ['source', true],
    ['notes', true],
  ])
  expect(deal!.remove?.kind).toBe('delete')
})

it('builds the input each operation takes', () => {
  const saved: Saved = { id: 'deal_1', revision: 3, title: 'Shop', stage: 'open' }
  const version = { id: 'deal_1', revision: 3 }
  const values = { title: 'New shop' }
  const [update, rename] = deal!.forms
  expect(deal!.create!.inputFrom(values)).toEqual(values)
  expect(update!.inputFrom(values, saved)).toEqual({ ...version, changes: values })
  expect(rename!.inputFrom(values, saved)).toEqual({ ...version, input: values })
  expect(deal!.actions[0]!.inputFrom({}, saved)).toEqual(version)
  expect(deal!.remove!.inputFrom({}, saved)).toEqual(version)
})

it('draws a form for an Effect Schema, and offers nothing it could not run', () => {
  const Visit = model('Visit', { note: text.editable() }).actions({
    move: { input: Schema.Struct({ why: Schema.optionalKey(Schema.String) }), set: () => ({ note: 'x' }) },
    invite: { input: Schema.Struct({ names: Schema.Array(Schema.String) }), set: () => ({ note: 'x' }) },
  })
  const [visit] = read(api('Crm', [expose(Visit, ['list', 'move', 'invite'])]))
  expect([keys(visit!.forms), keys(visit!.actions)]).toEqual([['move'], []])
  const saved: Saved = { id: 'visit_1', revision: 2 }
  expect(visit!.forms[0]!.inputFrom({ why: 'Rain' }, saved)).toEqual({ ...saved, input: { why: 'Rain' } })
})

it('knows when an action would change nothing, but only when it always sets the same', () => {
  expect(deal!.actions.map(({ sets }) => sets)).toEqual([{ stage: 'won' }, {}])
  const won: Saved = { id: 'deal_1', revision: 1, stage: 'won' }
  expect(deal!.actions.map(({ isDone }) => isDone(won))).toEqual([true, false])
  expect(deal!.actions.map(({ isDone }) => isDone({ ...won, stage: 'lost' }))).toEqual([false, false])
})

it('finds no state when nothing in the outline says so', () => {
  const [onlyRead] = read(api('Crm', [expose(Deal, ['list', 'lose'])]))
  expect(onlyRead!.state).toBeUndefined()
  const Note = model('Note', { body: text.editable(), kind: oneOf('call', 'visit').editable() })
  expect(read(api('Crm', [expose(Note, usual)]))[0]!.state).toBeUndefined()
})

it('shows a new field in the columns, the record and the form', () => {
  const Wider = model('Deal', { ...dealFields, isUrgent: boolean.default(false).editable() })
  const [wider] = read(api('Crm', [expose(Wider, usual)]))
  for (const place of [wider!.columns, wider!.fields, wider!.create!.inputs, wider!.forms[0]!.inputs]) {
    expect(names(place)).toContain('isUrgent')
  }
})

const seenBy = async (
  grants: ReadonlyArray<string>,
  branches: ReadonlyArray<ReadonlyArray<string>> = [],
  seen = deal!,
) => {
  const inEach = branches.map((grants, at) => ({ within: `unit_${at}`, grants }))
  const screen = new Screen({ whoAmI: async () => ({ grants, branches: inEach }) })
  await screen.session.read()
  return offeredSomewhere(seen, screen)
}

it('offers only what this person may do, and a count to whoever may list', async () => {
  const member = await seenBy(['ListDeal', 'CreateDeal', 'WinDeal'])
  expect(member!.count?.operation).toBe('CountDeal')
  expect(member!.create?.key).toBe('create')
  expect([keys(member!.forms), keys(member!.actions), member!.remove]).toEqual([[], ['win'], undefined])
  // What a record shows does not depend on what this person may change.
  expect(member!.state).toEqual(deal!.state)
  expect(await seenBy(['CountDeal', 'WinDeal'])).toBeUndefined()
})

it('offers what a role in one branch may do, beside the role for the whole workspace', async () => {
  const Unit = model('Unit', { name: text.editable(), parent: belongsTo(itself).nullable().editable() }).access({ within: 'parent' })
  const Marked = model('Deal', { ...dealFields, unit: belongsTo(Unit).editable() })
    .access({ within: 'unit' })
    .actions({ win: { set: { stage: 'won' } } })
  const [marked] = read(api('Crm', [expose(Marked, [...usual, 'win'])]))
  const manager = await seenBy([], [['ListDeal', 'WinDeal']], marked)
  expect([manager!.create, keys(manager!.actions), manager!.remove]).toEqual([undefined, ['win'], undefined])
  expect((await seenBy(['ListDeal'], [['WinDeal'], ['CreateDeal']], marked))!.create?.key).toBe('create')
  expect(await seenBy([], [[]], marked)).toBeUndefined()
  // The server closes a model without `.access` to every role in a branch.
  expect(await seenBy([], [['ListDeal', 'WinDeal']])).toBeUndefined()
  expect(keys((await seenBy(['ListDeal'], [['WinDeal']]))!.actions)).toEqual([])
})

it('offers everything in an app without log in, and nothing before anybody is known', () => {
  const Names = () => names(useModels([deal!])).join()
  const draw = (props: object) => {
    const page = createElement(OperationsProvider, props, createElement(Names))
    return renderToString(page)
  }
  expect(draw({})).toBe('Deal')
  expect(draw({ whoAmI: async () => null })).toBe('')
})
