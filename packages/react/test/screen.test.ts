import { describe, expect, it, vi } from 'vitest'
import type { Operation } from '../src/index.ts'
import { Runner } from '../src/run.ts'
import { Screen, type ScreenOptions } from '../src/screen.ts'
import { byHand, page, settle } from './crm.ts'

const conflict = { code: 'Conflict', message: 'The record changed since you read it.' }
const denied = { code: 'AccessDenied', message: 'You may not run this operation.' }
const deal = { id: 'deal_a', revision: 1 } as const

const open = (options?: ScreenOptions) => {
  const { crm, calls } = byHand()
  const screen = new Screen(options)
  /** What a component does: it watches while it is on the screen, and reads the newest state. */
  const show = (query: object = {}, operation: Operation = crm.ListDeal) => {
    const question = screen.question(operation, query)
    const leave = question.watch(() => {})
    const titles = () => question.get().items?.map(({ title }) => title)
    return { ...question, titles, leave }
  }
  const named = (operation: string) => calls.filter((call) => call.operation === operation)
  const win = new Runner(screen, crm.WinDeal)
  return { crm, calls, screen, show, named, win }
}

describe('a list', () => {
  it('sends one request for two components that ask the same', async () => {
    const { calls, show } = open()
    const one = show({ where: { stage: 'open' } })
    const two = show({ where: { stage: 'open' } })
    const other = show({ where: { stage: 'won' } })
    await settle()
    expect(calls.map(({ input }) => input.where.stage)).toEqual(['open', 'won'])
    await calls[0]!.give(page(['a']))
    expect([one.titles(), two.titles(), other.titles()]).toEqual([['a'], ['a'], undefined])
  })

  it('never mixes up questions that only JSON would write the same', async () => {
    const { screen, crm } = open()
    const text = (query: object) => screen.question(crm.ListDeal, query).text
    const values = [{}, null, undefined, NaN, Infinity, new Date('no'), new Date(0), 1, '1'].map((title) =>
      text({ where: { title } }),
    )
    expect(new Set([...values, text({ where: {} })]).size).toBe(values.length + 1)
    expect(text({ limit: 5 })).toBe(text({ limit: 5 }))
  })

  it('sends one request when strict mode starts, stops and starts it', async () => {
    const { calls, show } = open()
    show().leave()
    const list = show()
    await settle()
    expect(calls).toHaveLength(1)
    await calls[0]!.give(page(['a']))
    expect(list.titles()).toEqual(['a'])
  })

  it('is read anew after everybody left, also when an old answer is still out', async () => {
    const { calls, show } = open()
    show().leave()
    await settle()
    const back = show()
    await settle()
    expect(calls).toHaveLength(2)
    await calls[0]!.give(page(['old']))
    expect(back.titles()).toBeUndefined()
    await calls[1]!.give(page(['new']))
    expect(back.titles()).toEqual(['new'])
  })

  it('does not speak of a change when only a reading failed', async () => {
    const { calls, show, win } = open()
    const list = show()
    await settle()
    await calls[0]!.refuse(500, { message: 'Something went wrong.' })
    expect(list.get().problem).toEqual({
      code: undefined,
      message: 'Something went wrong.',
      next: 'If it keeps happening, tell whoever runs this app.',
      fields: {},
    })
    void win.run(deal)
    await settle()
    await calls[1]!.refuse(500, { message: 'Something went wrong.' })
    expect(win.state.get().problem?.next).toMatch(/may have gone through/)

    const other = open()
    const lost = other.show()
    await settle()
    await other.calls[0]!.fail(new TypeError('offline'))
    expect(lost.get().problem?.next).toBe('Check your connection.')
  })

  it('lets a late answer lose from a newer one', async () => {
    const { calls, screen, show } = open()
    const list = show()
    await settle()
    void screen.refresh()
    await settle()
    await calls[1]!.give(page(['new']))
    await calls[0]!.give(page(['old']))
    expect(list.titles()).toEqual(['new'])
    // Also when the old one ends badly.
    void screen.refresh()
    void screen.refresh()
    await settle()
    await calls[3]!.give(page(['newest']))
    await calls[2]!.refuse(409, conflict)
    expect(list.get()).toMatchObject({ problem: undefined, items: [{ title: 'newest' }] })
  })

  it('keeps what it shows when reading again fails, and says why', async () => {
    const { calls, screen, show } = open()
    const list = show()
    await settle()
    await calls[0]!.give(page(['a']))
    void screen.refresh()
    await settle()
    await calls[1]!.fail(new TypeError('offline'))
    expect(list.titles()).toEqual(['a'])
    expect(list.get().problem).toMatchObject({ code: 'NoAnswer' })
    void screen.refresh()
    await settle()
    await calls[2]!.give(page(['b']))
    expect(list.get()).toMatchObject({ problem: undefined, items: [{ title: 'b' }] })
  })

  it('hands an unknown error to the hook, which throws it', async () => {
    const mistake = new TypeError('x is not a function')
    const broken = Object.assign(() => Promise.reject(mistake), { operation: 'ListDeal' })
    const { show } = open()
    const list = show({}, broken)
    await settle()
    expect(list.get()).toMatchObject({ problem: undefined, thrown: { error: mistake } })
  })
})

describe('the pages of a list', () => {
  const twoPages = async () => {
    const all = open()
    const list = all.show({ limit: 1 })
    await settle()
    await all.calls[0]!.give(page(['a'], 'after-a'))
    return { ...all, list }
  }

  it('come one at a time, also when asked twice', async () => {
    const { calls, list } = await twoPages()
    expect(list.get().hasMore).toBe(true)
    list.more()
    list.more()
    await settle()
    expect(calls).toHaveLength(2)
    expect(calls[1]!.input).toEqual({ limit: 1, after: 'after-a' })
    await calls[1]!.give(page(['b']))
    expect(list.titles()).toEqual(['a', 'b'])
    expect(list.get().hasMore).toBe(false)
    list.more()
    await settle()
    expect(calls).toHaveLength(2)
  })

  it('are all read again after a change', async () => {
    const { calls, list, screen } = await twoPages()
    list.more()
    await settle()
    await calls[1]!.give(page(['b'], 'after-b'))
    void screen.refresh()
    await settle()
    await calls[2]!.give(page(['A'], 'after-A'))
    expect(list.titles()).toEqual(['a', 'b'])
    expect(calls[3]!.input).toEqual({ limit: 1, after: 'after-A' })
    await calls[3]!.give(page(['B'], 'after-B'))
    expect(list.titles()).toEqual(['A', 'B'])
    expect(calls).toHaveLength(4)
  })

  it('still come when asked for in the middle of reading again, or the other way around', async () => {
    const { calls, list, screen } = await twoPages()
    void screen.refresh()
    list.more()
    await settle()
    expect(calls).toHaveLength(2)
    await calls[1]!.give(page(['A'], 'after-A'))
    await calls[2]!.give(page(['B'], 'after-B'))
    expect(list.titles()).toEqual(['A', 'B'])

    list.more()
    await settle()
    void screen.refresh()
    await settle()
    await calls[3]!.give(page(['late']))
    for (const [at, title] of ['1', '2', '3'].entries()) await calls[4 + at]!.give(page([title], `after-${title}`))
    expect(list.titles()).toEqual(['1', '2', '3'])
  })

  it('can be asked for again after one failed', async () => {
    const { calls, list } = await twoPages()
    list.more()
    await settle()
    await calls[1]!.fail(new TypeError('offline'))
    expect(list.get()).toMatchObject({ hasMore: true, problem: { code: 'NoAnswer' } })
    list.more()
    await settle()
    await calls[2]!.give(page(['b']))
    expect(list.titles()).toEqual(['a', 'b'])
    expect(list.get().problem).toBeUndefined()
  })

  it('start again at the first one when the app no longer takes the cursor', async () => {
    const { calls, list } = await twoPages()
    list.more()
    await settle()
    const unfit = { code: 'InvalidInput', message: 'The input does not match.', detail: 'after: Another query' }
    await calls[1]!.refuse(422, unfit)
    // What was read before may no longer be theirs, so it does not wait for the new answer.
    expect(list.get()).toMatchObject({ items: undefined, problem: undefined })
    expect(calls[2]!.input).toEqual({ limit: 1 })
    // A first page that does not fit is a mistake in the question, and asking again would not end.
    await calls[2]!.refuse(422, unfit)
    expect(list.get().problem?.code).toBe('InvalidInput')
    expect(calls).toHaveLength(3)
  })
})

describe('running an operation', () => {
  it('does nothing on a second click while it is busy', async () => {
    const { named, win } = open()
    const first = win.run(deal)
    const second = win.run(deal)
    await settle()
    expect(win.state.get().isBusy).toBe(true)
    expect(named('WinDeal')).toHaveLength(1)
    expect(await second).toBeUndefined()
    await named('WinDeal')[0]!.give({ id: 'deal_a', stage: 'won' })
    expect(await first).toEqual({ id: 'deal_a', stage: 'won' })
    expect(win.state.get()).toEqual({ isBusy: false, problem: undefined })
    void win.run(deal)
    await settle()
    expect(named('WinDeal')).toHaveLength(2)
  })

  it('reads every list on the screen again, and stays busy until they are there', async () => {
    const { named, show, win } = open()
    const open_ = show({ where: { stage: 'open' } })
    const won = show({ where: { stage: 'won' } })
    show({ limit: 1 }).leave()
    await settle()
    await named('ListDeal')[0]!.give(page(['a']))
    await named('ListDeal')[1]!.give(page([]))
    void win.run(deal)
    await settle()
    await named('WinDeal')[0]!.give({})
    const again = named('ListDeal').slice(3)
    expect(again.map(({ input }) => input.where.stage)).toEqual(['open', 'won'])
    await again[0]!.give(page([]))
    expect(win.state.get().isBusy).toBe(true)
    await again[1]!.give(page(['a']))
    expect(win.state.get().isBusy).toBe(false)
    expect([open_.titles(), won.titles()]).toEqual([[], ['a']])
  })

  it('says why it was refused, field by field, and reads nothing again', async () => {
    const { crm, screen, named, show } = open()
    show()
    const create = new Runner(screen, crm.CreateDeal)
    const added = create.run({ title: 'S' })
    await settle()
    const detail = 'title: Expected a string with at least 2 code points\namount: Missing key'
    await named('CreateDeal')[0]!.refuse(400, { code: 'InvalidInput', message: 'No.', detail })
    expect(await added).toBeUndefined()
    expect(create.state.get()).toMatchObject({
      isBusy: false,
      problem: { fields: { title: 'Use at least 2 characters.', amount: 'Fill this in.' } },
    })
    expect(named('ListDeal')).toHaveLength(1)
    create.clearProblem()
    expect(create.state.get().problem).toBeUndefined()
  })

  it('reads again when nobody knows whether the change went through', async () => {
    for (const lose of [
      (call: ReturnType<typeof byHand>['calls'][number]) => call.fail(new TypeError('offline')),
      (call: ReturnType<typeof byHand>['calls'][number]) => call.refuse(500, { message: 'Something went wrong.' }),
    ]) {
      const { named, show, win } = open()
      show()
      void win.run(deal)
      await settle()
      await lose(named('WinDeal')[0]!)
      expect(win.state.get().problem).toBeDefined()
      expect(named('ListDeal')).toHaveLength(2)
    }
  })

  it('rejects with an unknown error, and can run again', async () => {
    const mistake = new TypeError('x is not a function')
    const broken = Object.assign(() => Promise.reject(mistake), { operation: 'WinDeal' })
    const { screen } = open()
    const runner = new Runner(screen, broken)
    await expect(runner.run()).rejects.toBe(mistake)
    expect(runner.state.get()).toEqual({ isBusy: false, problem: undefined })
  })
})

describe('two buttons at once', () => {
  it('stay busy until the newest reading is on the screen', async () => {
    const { crm, screen, named, show, win } = open()
    const list = show()
    await settle()
    await named('ListDeal')[0]!.give(page(['old']))
    const other = new Runner(screen, crm.WinDeal)
    void win.run(deal)
    void other.run({ id: 'deal_b', revision: 1 })
    await settle()
    await named('WinDeal')[0]!.give({})
    await named('WinDeal')[1]!.give({})
    // The first reading was replaced by the second, so its answer is not on the screen.
    await named('ListDeal')[1]!.give(page(['late']))
    expect([win.state.get().isBusy, list.titles()]).toEqual([true, ['old']])
    await named('ListDeal')[2]!.give(page(['new']))
    expect([win, other].map(({ state }) => state.get().isBusy)).toEqual([false, false])
    expect(list.titles()).toEqual(['new'])
  })
})

describe('who is logged in', () => {
  const ana = { name: 'Ana', grants: ['ListDeal', 'WinDeal'] }
  const ben = { name: 'Ben', grants: ['ListDeal'] }
  const WinDeal = { operation: 'WinDeal' }
  const LogIn = { operation: 'LogIn' }

  it('decides what is offered, and only the server decides what runs', async () => {
    const { screen, named, win } = open({ whoAmI: async () => ben, alwaysAllowed: [LogIn] })
    expect(screen.isAllowed({ operation: 'ListDeal' })).toBe(false)
    screen.session.start()
    screen.session.start()
    await settle()
    expect(screen.session.state.get().session).toEqual({ status: 'loggedIn', me: ben })
    expect([{ operation: 'ListDeal' }, WinDeal, LogIn].map((one) => screen.isAllowed(one))).toEqual([true, false, true])
    void win.run(deal)
    await settle()
    await named('WinDeal')[0]!.refuse(403, denied)
    expect(win.state.get().problem).toMatchObject({ code: 'AccessDenied' })
  })

  it('offers everything in an app without log in', () => {
    const { screen } = open()
    screen.session.start()
    expect(screen.session.state.get().session).toEqual({ status: 'noLogin' })
    expect(screen.isAllowed(WinDeal)).toBe(true)
  })

  it('is nobody after null or NotLoggedIn, and unknown without an answer', async () => {
    const { crm, calls } = byHand()
    const ask = async (whoAmI: ScreenOptions['whoAmI'] = () => (crm as any).WhoAmI()) => {
      const { screen } = open({ whoAmI })
      screen.session.start()
      await settle()
      return screen.session.state
    }
    expect((await ask(async () => null)).get()).toEqual({ session: { status: 'loggedOut' } })
    const refused = await ask()
    await calls[0]!.refuse(401, { code: 'NotLoggedIn', message: 'You are not logged in.' })
    expect(refused.get()).toEqual({ session: { status: 'loggedOut' } })
    const lost = await ask()
    await calls[1]!.fail(new TypeError('offline'))
    expect(lost.get().session).toMatchObject({ status: 'unknown', problem: { code: 'NoAnswer' } })
    const mistake = new TypeError('x is not a function')
    expect((await ask(() => Promise.reject(mistake))).get()).toMatchObject({ thrown: { error: mistake } })
  })

  it('is asked again after a change, and a lost connection logs nobody out', async () => {
    const whoAmI = vi.fn<NonNullable<ScreenOptions['whoAmI']>>(async () => ana)
    const { screen, named, win } = open({ whoAmI })
    screen.session.start()
    await settle()
    const { crm, calls } = byHand()
    whoAmI.mockImplementationOnce(() => (crm as any).WhoAmI())
    void screen.refresh()
    await settle()
    await calls[0]!.fail(new TypeError('offline'))
    expect(screen.isAllowed(WinDeal)).toBe(true)

    whoAmI.mockResolvedValue(null)
    void win.run(deal)
    await settle()
    // The session ended, so the page finds out from the refusal.
    await named('WinDeal')[0]!.refuse(403, denied)
    expect(screen.session.state.get().session).toEqual({ status: 'loggedOut' })
    expect(whoAmI).toHaveBeenCalledTimes(3)
  })

  it('takes their records off the screen after a log out, also when the first answer was lost', async () => {
    const whoAmI = vi.fn<NonNullable<ScreenOptions['whoAmI']>>(async () => null)
    const { crm, calls } = byHand()
    whoAmI.mockImplementationOnce(() => (crm as any).WhoAmI())
    const { screen, named, show } = open({ whoAmI })
    screen.session.start()
    const list = show()
    await settle()
    await calls[0]!.fail(new TypeError('offline'))
    await named('ListDeal')[0]!.give(page(['for Ana']))
    expect([screen.session.state.get().session.status, list.titles()]).toEqual(['unknown', ['for Ana']])
    void screen.refresh()
    await settle()
    expect([screen.session.state.get().session.status, list.titles()]).toEqual(['loggedOut', undefined])
  })

  it('is nobody once the log out worked, whatever the connection does next', async () => {
    const whoAmI = vi.fn<NonNullable<ScreenOptions['whoAmI']>>(async () => ana)
    const LogOut = Object.assign(async () => ({ loggedOut: true }), { operation: 'LogOut' })
    const { screen, named, show } = open({ whoAmI, logOut: LogOut })
    screen.session.start()
    const list = show()
    await settle()
    await named('ListDeal')[0]!.give(page(['for Ana']))

    // Asked before the log out, answered after it.
    const { crm, calls } = byHand()
    whoAmI.mockImplementation(() => (crm as any).WhoAmI())
    void screen.refresh()
    await settle()
    expect(await new Runner(screen, LogOut as unknown as Operation).run()).toEqual({ loggedOut: true })
    expect([screen.session.state.get().session.status, list.titles()]).toEqual(['loggedOut', undefined])
    await calls[0]!.give(ana)
    for (const call of named('ListDeal').slice(1)) await call.fail(new TypeError('offline'))
    expect([screen.session.state.get().session.status, list.titles()]).toEqual(['loggedOut', undefined])
    expect(screen.isAllowed(LogOut)).toBe(true)
  })

  it('is asked again when a list is refused, which takes its records off the screen', async () => {
    const whoAmI = vi.fn<NonNullable<ScreenOptions['whoAmI']>>(async () => ana)
    const { screen, named, show } = open({ whoAmI })
    screen.session.start()
    const lists = [show(), show({ limit: 1 })]
    await settle()
    for (const call of named('ListDeal')) await call.give(page(['for Ana'], 'after-a'))
    // Nobody can tell who is logged in, but the refusal says enough.
    const { crm, calls } = byHand()
    whoAmI.mockImplementation(() => (crm as any).WhoAmI())
    void screen.refresh()
    await settle()
    await calls[0]!.fail(new TypeError('offline'))
    for (const call of named('ListDeal').slice(2)) await call.refuse(403, denied)
    // Both were refused, and one question is enough.
    expect(whoAmI).toHaveBeenCalledTimes(3)
    await calls[1]!.fail(new TypeError('offline'))
    expect(whoAmI).toHaveBeenCalledTimes(3)
    const refused = { items: undefined, hasMore: false, problem: { code: 'AccessDenied' } }
    expect(lists.map((list) => list.get())).toMatchObject([refused, refused])
    whoAmI.mockResolvedValue(null)
    void screen.refresh()
    await settle()
    expect(screen.session.state.get().session.status).toBe('loggedOut')
    // It is known that nobody is logged in, so there is nothing to ask.
    whoAmI.mockClear()
    await named('ListDeal').at(-1)!.refuse(401, { code: 'NotLoggedIn', message: 'You are not logged in.' })
    expect(whoAmI).not.toHaveBeenCalled()
  })

  it('takes the records off the screen when a role in a branch is taken back', async () => {
    const [berlin, london] = [{ within: 'berlin', grants: ['ListDeal'] }, { within: 'london', grants: ['ListDeal'] }]
    const whoAmI = vi.fn(async () => ({ grants: [], branches: [berlin, london] }))
    const { screen, named, show } = open({ whoAmI })
    screen.session.start()
    const list = show()
    await settle()
    await named('ListDeal')[0]!.give(page(['in London']))
    whoAmI.mockResolvedValue({ grants: [], branches: [berlin] })
    void screen.refresh()
    await settle()
    expect(list.titles()).toBeUndefined()
    await named('ListDeal').at(-1)!.give(page(['in Berlin']))
    expect(list.titles()).toEqual(['in Berlin'])
  })

  it('takes them off too when that role was taken back between two pages', async () => {
    const [berlin, london] = [{ within: 'berlin', grants: ['ListDeal'] }, { within: 'london', grants: ['ListDeal'] }]
    const whoAmI = vi.fn(async () => ({ grants: [], branches: [berlin, london] }))
    const { screen, named, show } = open({ whoAmI })
    screen.session.start()
    const list = show()
    await settle()
    await named('ListDeal')[0]!.give(page(['in London'], 'after-London'))
    whoAmI.mockResolvedValue({ grants: [], branches: [berlin] })
    list.more()
    await settle()
    await named('ListDeal')[1]!.refuse(422, { code: 'InvalidInput', message: 'The input does not match.' })
    await settle()
    expect(list.titles()).toBeUndefined()
    expect(screen.session.state.get().session).toMatchObject({ me: { branches: [berlin] } })
    await named('ListDeal').at(-1)!.give(page(['in Berlin']))
    expect(list.titles()).toEqual(['in Berlin'])
  })

  it('never shows one person what was read for another', async () => {
    let me: typeof ana | typeof ben = ana
    let answer = () => {}
    const whoAmI = vi.fn(async () => me)
    const { screen, named, show } = open({ whoAmI })
    screen.session.start()
    const list = show()
    await settle()
    await named('ListDeal')[0]!.give(page(['for Ana']))
    expect(list.titles()).toEqual(['for Ana'])

    me = ben
    whoAmI.mockImplementationOnce(() => new Promise((resolve) => (answer = () => resolve(ben))))
    void screen.refresh()
    await settle()
    // The list answers first, and waits until it is known who it is for.
    await named('ListDeal')[1]!.give(page(['for Ben']))
    expect(list.titles()).toEqual(['for Ana'])
    answer()
    await settle()
    expect(list.titles()).toBeUndefined()
    await named('ListDeal')[2]!.give(page(['for Ben']))
    expect(list.titles()).toEqual(['for Ben'])
  })
})
