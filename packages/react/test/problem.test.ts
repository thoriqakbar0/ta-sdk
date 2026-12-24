import { afterEach, describe, expect, it } from 'vitest'
import { createTables, expose, integer, model, models, text } from '@ta-sdk/db'
import { SQLite } from '@ta-sdk/db/sqlite'
import { client } from '@ta-sdk/interop/client'
import { api } from '@ta-sdk/interop/http'
import { AccessEvidence } from '@ta-sdk/core'
import { Effect, Layer, Schema } from 'effect'
import { type Problem, problemFrom } from '../src/index.ts'
import { type Api, start } from './crm.ts'

const running: Array<() => Promise<void>> = []
afterEach(async () => {
  await Promise.all(running.splice(0).map((stop) => stop()))
})
const open = () => {
  const { crm, stop } = start()
  running.push(stop)
  return crm
}

const problemOf = (call: Promise<unknown>): Promise<Problem> =>
  call.then(() => {
    throw new Error('It should have failed.')
  }, problemFrom)

describe('problemFrom, with what the real app answers', () => {
  it('does not ask a person to choose another record for a private field', async () => {
    const crm = open()
    const { id, revision } = await crm.CreateDeal({ title: 'Bakery', amount: 1 })
    expect(await problemOf(crm.BillDeal({ id, revision }))).toMatchObject({
      code: 'MissingReference',
      next: 'Do not retry. Tell whoever runs this app.',
      fields: {},
    })
  })

  it('says once at each field what is wrong, in words for a person', async () => {
    const crm: any = open()
    const wrong = { title: 'S', amount: 'x', companyId: 'nope', closesOn: '2026-02-30', source: 'tv', stage: 'won' }
    expect(await problemOf(crm.CreateDeal(wrong))).toEqual({
      code: 'InvalidInput',
      message: 'Some of this does not fit.',
      next: 'Fix what is marked, then try again.',
      fields: {
        title: 'Use at least 2 characters.',
        amount: 'Enter a number.',
        companyId: 'This does not have the right form.',
        closesOn: 'Enter a real date.',
        source: 'Choose one of: web, friend.',
        stage: 'This cannot be set here.',
      },
    })
    expect((await problemOf(crm.CreateDeal({ title: 'x'.repeat(21), amount: 1.5 }))).fields).toEqual({
      title: 'Use at most 20 characters.',
      amount: 'Enter a whole number.',
    })
    expect((await problemOf(crm.CreateDeal({ title: 'Site', amount: -1 }))).fields).toEqual({ amount: 'Use 0 or more.' })
    expect((await problemOf(crm.CreateDeal({}))).fields).toEqual({ title: 'Fill this in.', amount: 'Fill this in.' })
  })

  it('says of a read that did not fit neither a path nor a pattern', async () => {
    const crm: any = open()
    // The second one is a line that names no field.
    for (const where of [{ companyId: 'junk' }, { 'no field': 'junk' }]) {
      const error = await crm.ListDeal({ where }).catch((error: unknown) => error)
      expect(error).toMatchObject({ code: 'InvalidInput' })
      const { message, next } = problemFrom(error, 'read')
      expect([message, next]).toEqual(['This cannot be looked up.', 'Take a filter away, then try again.'])
    }
  })

  it('names a field the same way for a create, an update and an action', async () => {
    const crm = open()
    const { id } = await crm.CreateDeal({ title: 'Site', amount: 5 })
    const title = 'Use at least 2 characters.'
    expect((await problemOf(crm.UpdateDeal({ id, revision: 1, changes: { title: 'S' } }))).fields).toEqual({ title })
    expect((await problemOf(crm.RenameDeal({ id, revision: 1, input: { title: 'S' } }))).fields).toEqual({ title })
    // The client refuses this one itself, before anything is sent.
    expect((await problemOf(crm.UpdateDeal({ id, revision: 1, changes: { amount: NaN } }))).fields).toEqual({
      amount: 'Enter a number.',
    })
  })

  it('speaks of characters only where it knows that a text is meant', async () => {
    const some = Schema.Array(Schema.String).check(Schema.isMinLength(2), Schema.isMaxLength(3))
    const input = Schema.Struct({ names: some })
    const actions = { invite: { input, set: () => ({ note: 'x' }) } }
    const Visit = model('Visit', { note: text.min(2).editable() }).actions(actions)
    const Visits = api('Visits', [expose(Visit, ['create', 'invite'])])
    const grants = new Set(['CreateVisit', 'InviteVisit'])
    const resolve = () => Effect.succeed({ actor: { id: 'ana' }, grants })
    const { fetch, dispose } = Visits.serve(
      models('Visits', [Visit]).pipe(
        Layer.provide(Layer.succeed(AccessEvidence, { resolve })),
        Layer.provideMerge(Layer.effectDiscard(createTables([Visit]))),
        Layer.provide(SQLite.layer({ filename: ':memory:' })),
      ),
    )
    running.push(dispose)
    const visits = client<typeof Visits>('http://visits.example', { fetch })
    const { id, revision } = await visits.CreateVisit({ note: 'Tea' })
    const invite = async (names: ReadonlyArray<string>) =>
      (await problemOf(visits.InviteVisit({ id, revision, input: { names } }))).fields
    expect(await invite(['Ana'])).toEqual({ names: 'This is too short. The least is 2.' })
    expect(await invite(['Ana', 'Ben', 'Cy', 'Di'])).toEqual({ names: 'This is too long. The most is 3.' })
    const { fields } = await problemOf(visits.CreateVisit({ note: 'x' }))
    expect(fields).toEqual({ note: 'Use at least 2 characters.' })
  })

  it('says of a sum that is too large what a person can do, and not what code can', async () => {
    const Bill = model('Bill', { amount: integer.editable() })
    const Bills = api('Bills', [expose(Bill, ['create', 'list', 'aggregate'])])
    const grants = new Set(['CreateBill', 'ListBill'])
    const resolve = () => Effect.succeed({ actor: { id: 'ana' }, grants })
    const { fetch, dispose } = Bills.serve(
      models('Bills', [Bill]).pipe(
        Layer.provide(Layer.succeed(AccessEvidence, { resolve })),
        Layer.provideMerge(Layer.effectDiscard(createTables([Bill]))),
        Layer.provide(SQLite.layer({ filename: ':memory:' })),
      ),
    )
    running.push(dispose)
    const bills = client<typeof Bills>('http://bills.example', { fetch })
    await bills.CreateBill({ amount: Number.MAX_SAFE_INTEGER })
    await bills.CreateBill({ amount: 1 })
    const sum = bills.AggregateBill({ aggregates: { all: { kind: 'sum', field: 'amount' } } })
    expect(await problemOf(sum)).toEqual({
      code: 'SumTooLarge',
      message: 'These numbers add up to more than the app can say exactly.',
      next: 'Look at fewer of them at once.',
      fields: {},
    })
  })

  it('marks the field that is taken, or that points to nothing', async () => {
    const crm = open()
    await crm.CreateCompany({ name: 'Acme' })
    expect(await problemOf(crm.CreateCompany({ name: 'Acme' }))).toMatchObject({
      code: 'NotUnique',
      fields: { name: 'This is already taken.' },
    })
    const lost = crm.CreateDeal({ title: 'Site', amount: 5, companyId: 'company_1' })
    expect((await problemOf(lost)).fields).toEqual({ companyId: 'Choose another one.' })
  })

  it("keeps the app's own words for its own errors, and explains a conflict", async () => {
    const crm = open()
    const { id } = await crm.CreateDeal({ title: 'Site', amount: 5 })
    await crm.WinDeal({ id, revision: 1 })
    expect(await problemOf(crm.WinDeal({ id, revision: 2 }))).toEqual({
      code: 'DealNotOpen',
      message: 'This deal is already closed.',
      next: 'Leave it as it is.',
      fields: {},
    })
    expect(await problemOf(crm.WinDeal({ id, revision: 1 }))).toMatchObject({
      code: 'Conflict',
      message: 'This changed since you opened it.',
    })
  })

  it('keeps the first message when a field broke two rules', async () => {
    const detail = 'title: Missing key\ntitle: Expected an integer'
    const reply = { code: 'InvalidInput', message: 'No.', detail }
    const crm = client<typeof Api>('http://crm.example', { fetch: async () => Response.json(reply, { status: 400 }) })
    expect((await problemOf(crm.ListDeal())).fields).toEqual({ title: 'Fill this in.' })
  })

  it('gives the reason itself when no field is to blame', async () => {
    const reply = { code: 'InvalidInput', message: 'No.', detail: 'Give after or page, not both' }
    const crm = client<typeof Api>('http://crm.example', { fetch: async () => Response.json(reply, { status: 400 }) })
    expect(await problemOf(crm.ListDeal())).toMatchObject({ next: 'Give after or page, not both', fields: {} })
  })

  it('does not promise that nothing changed when nobody knows', async () => {
    const crm = open()
    const { id } = await crm.CreateDeal({ title: 'Site', amount: 5 })
    const crash = await problemOf(crm.CrashDeal({ id, revision: 1 }))
    expect(crash).toMatchObject({ code: undefined, message: 'Something went wrong.' })
    expect(crash.next).toMatch(/may have gone through/)
    const offline = client<typeof Api>('http://crm.example', { fetch: () => Promise.reject(new TypeError('offline')) })
    expect(await problemOf(offline.ListDeal())).toMatchObject({ code: 'NoAnswer' })
  })

  it('throws an error it does not know', () => {
    const mistake = new TypeError('x is not a function')
    expect(() => problemFrom(mistake)).toThrow(mistake)
  })
})
