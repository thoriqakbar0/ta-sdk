import { ListScreen, ModelsContext } from '@ta-sdk/interface'
import { OperationsProvider, readModels } from '@ta-sdk/react'
import { NoAnswer } from '@ta-sdk/rpc/client'
import { expect, it, vi } from 'vitest'
import { mount } from './mount.ts'
import { belongsTo, date, expose, integer, model, oneOf, text } from '@ta-sdk/db'
import { api } from '@ta-sdk/rpc/http'
import { CompactDeals } from './compact-deals.tsx'

const Company = model('Company', { name: text.editable() })
const Deal = model('Deal', {
  title: text.editable(),
  company: belongsTo(Company).editable(),
  amount: integer.editable(),
  closesOn: date.editable(),
  stage: oneOf('lead', 'proposal', 'won', 'lost').default('lead').readonly(),
}).actions({ win: { set: { stage: 'won' } } })
const Api = api('Test', [expose(Company, ['list']), expose(Deal, ['list', 'win', 'update'])])

const company = { id: 'company_1', name: 'Bookshop', revision: 1 }
const deal = {
  id: 'deal_1', revision: 2, title: 'Summer books', companyId: company.id,
  amount: 1500, stage: 'won', closesOn: '2026-08-01', createdAt: '2026-03-01T00:00:00Z',
}
const empty = { items: [], nextCursor: null }
const first = { items: [deal], nextCursor: 'next' }
const address = '#/deals?companyId=company_1&stage=won&sort=-amount'

type Deals = { items: typeof deal[]; nextCursor: string | null }

function show(custom: boolean, hash = address) {
  const read = vi.fn(async (_query: object): Promise<Deals> => empty)
  const ListDeal = Object.assign(read, { operation: 'ListDeal' })
  const companies = async () => ({ items: [company], nextCursor: null })
  const ListCompany = Object.assign(companies, { operation: 'ListCompany' })
  const WinDeal = Object.assign(async () => deal, { operation: 'WinDeal' })
  const UpdateDeal = Object.assign(async () => deal, { operation: 'UpdateDeal' })
  const models = readModels(Api.outline, { ListDeal, ListCompany, WinDeal, UpdateDeal })
  const deals = models.find(({ name }) => name === 'Deal')!
  const views = custom ? { list: CompactDeals } : {}

  const screen = mount(
    <OperationsProvider>
      <ModelsContext value={models}>
        <ListScreen of={deals.list} views={views} applies={() => false} />
      </ModelsContext>
    </OperationsProvider>,
    hash,
  )
  return { screen, read }
}

it.each([false, true])('keeps names, queries and visible deals, compact %s', async (custom) => {
  const { screen, read } = show(custom)
  const loading = Promise.withResolvers<typeof first>()
  read.mockReturnValueOnce(loading.promise)
  try {
    await vi.waitFor(() => expect(screen.text()).toContain('Loading'))
    loading.resolve(first)
    await vi.waitFor(() => expect(screen.find('a', company.name)).toBeDefined())
    expect(screen.text()).not.toContain('Win')

    const winter = { ...deal, id: 'deal_2', title: 'Winter books' }
    read.mockResolvedValueOnce({ items: [winter], nextCursor: null })
    screen.click('Show more deals')
    await vi.waitFor(() => expect(screen.text()).toContain('Winter books'))

    const query = { where: { companyId: company.id, stage: 'won' }, orderBy: { amount: 'desc' } }
    expect(read.mock.calls).toEqual([[query], [{ ...query, after: 'next' }]])

    const link = screen.find('a', deal.title)!.attributes.get('href')!
    expect(link).toBe(address.replace('deals?', 'deals/deal_1?'))
    const detail = Promise.withResolvers<typeof first>()
    read.mockReturnValueOnce(detail.promise)
    screen.go(link)
    await vi.waitFor(() => expect(screen.find('h2', deal.title)).toBeDefined())
    detail.resolve(first)
    screen.click('Close')
    expect(location.hash).toBe(address)
  } finally {
    screen.leave()
  }
})

it.each([false, true])('shows an empty result and a failed read, compact %s', async (custom) => {
  const { screen, read } = show(custom)
  try {
    await vi.waitFor(() => expect(screen.text()).toContain('No deals match'))
    read.mockRejectedValueOnce(new NoAnswer('ListDeal', 'offline'))
    screen.go('#/deals')
    await vi.waitFor(() => expect(screen.text()).toContain('The app did not answer'))
    expect(screen.text()).not.toContain('No deals')
  } finally {
    screen.leave()
  }
})

it('keeps independent board columns and the calendar date range with a replacement list', async () => {
  const { screen, read } = show(true, '#/deals?view=board')
  try {
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(4))
    expect(read.mock.calls).toEqual(['lead', 'proposal', 'won', 'lost'].map((stage) => [
      { where: { stage }, orderBy: { createdAt: 'desc' }, limit: 25 },
    ]))
    screen.go('#/deals?view=calendar&month=2026-08')
    await vi.waitFor(() => expect(read).toHaveBeenLastCalledWith({
      where: { closesOn: { min: '2026-08-01', max: '2026-08-31' } },
      orderBy: { closesOn: 'asc' },
      limit: 250,
    }))
  } finally {
    screen.leave()
  }
})
