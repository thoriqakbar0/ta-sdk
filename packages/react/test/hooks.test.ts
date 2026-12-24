import type { auth } from '@ta-sdk/auth'
import { client } from '@ta-sdk/interop/client'
import { createElement, type FunctionComponent } from 'react'
import { renderToString } from 'react-dom/server'
import { describe, expect, expectTypeOf, it } from 'vitest'
import {
  type ItemOf,
  OperationsProvider,
  type OutputOf,
  type Problem,
  useList,
  useOperation,
  useSession,
} from '../src/index.ts'
import type { Api } from './crm.ts'

const crm = client<typeof Api>('http://crm.example')
const account = client<ReturnType<typeof auth>>('http://crm.example/api/auth')

describe('the types', () => {
  it('of useOperation come from the operation', () => {
    const Page = async () => {
      const win = useOperation(crm.WinDeal)
      const { items = [] } = useList(crm.ListDeal)
      const deal = items[0]!
      const won = await win.run({ id: deal.id, revision: deal.revision })
      expectTypeOf(won).toEqualTypeOf<OutputOf<typeof crm.WinDeal> | undefined>()
      expectTypeOf(won!.stage).toEqualTypeOf<'open' | 'won'>()
      expectTypeOf(win.problem).toEqualTypeOf<Problem | undefined>()
      // @ts-expect-error A change needs the revision that was read.
      await win.run({ id: deal.id })
      // @ts-expect-error A whole record is more than it takes. Pass its id and revision.
      await win.run(deal)
      // @ts-expect-error It needs an input.
      await win.run()
      const logOut = useOperation(account.LogOut)
      await logOut.run()
      // @ts-expect-error LogOut takes nothing, so a click event does not fit either.
      await logOut.run({ why: 'late' })
    }
    expect(Page).toBeTypeOf('function')
  })

  it('of useList come from the operation', () => {
    const Page = () => {
      const { items } = useList(crm.ListDeal, { where: { stage: 'open' }, orderBy: { amount: 'desc' }, limit: 5 })
      expectTypeOf(items).toEqualTypeOf<ReadonlyArray<ItemOf<typeof crm.ListDeal>> | undefined>()
      expectTypeOf(items![0]!.title).toEqualTypeOf<string>()
      // @ts-expect-error No deal has this stage.
      useList(crm.ListDeal, { where: { stage: 'lost' } })
      // @ts-expect-error No deal has this field.
      useList(crm.ListDeal, { where: { stage: 'open', risk: 'high' } })
      // @ts-expect-error `more` moves through the pages.
      useList(crm.ListDeal, { after: 'x' })
      // @ts-expect-error It gives one deal, not a list.
      useList(crm.WinDeal, {})
    }
    expect(Page).toBeTypeOf('function')
  })

  it('let whoAmI be any function that gives grants, and useSession name the rest', () => {
    const Page = () => {
      OperationsProvider({
        whoAmI: account.WhoAmI,
        logOut: account.LogOut,
        alwaysAllowed: [account.LogIn],
      })
      OperationsProvider({ whoAmI: async () => ({ grants: ['WinDeal'] }) })
      // @ts-expect-error Without grants nobody could tell what to offer.
      OperationsProvider({ whoAmI: async () => ({ name: 'Ana' }) })
      const session = useSession<OutputOf<typeof account.WhoAmI>>()
      if (session.status === 'loggedIn') expectTypeOf(session.me.person.name).toEqualTypeOf<string>()
    }
    expect(Page).toBeTypeOf('function')
  })
})

describe('the hooks', () => {
  const Deals: FunctionComponent = () => {
    const { items, hasMore } = useList(crm.ListDeal)
    const { isBusy, isAllowed } = useOperation(crm.WinDeal)
    return JSON.stringify([useSession().status, items ?? 'none', hasMore, isBusy, isAllowed])
  }
  const draw = (props: object) =>
    renderToString(createElement(OperationsProvider, props, createElement(Deals))).replaceAll('&quot;', '"')

  it('draw on a server too, before anything is read', () => {
    expect(draw({})).toBe('["noLogin","none",false,false,true]')
    expect(draw({ whoAmI: async () => null })).toBe('["checking","none",false,false,false]')
  })

  it('say what is missing without the provider', () => {
    expect(() => renderToString(createElement(Deals))).toThrow('Put your pages inside <OperationsProvider>.')
  })
})
