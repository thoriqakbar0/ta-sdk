import { client } from '@ta-sdk/interop/client'
import { type Api, Auth } from './crm.ts'

/** Two people to try the app as. Ana owns the workspace, and Ben is a member of it. */
export const people = [
  { name: 'Ana', email: 'ana@example.com', password: 'ana-demo-only' },
  { name: 'Ben', email: 'ben@example.com', password: 'ben-demo-only' },
] as const

const companies = [
  { name: 'Harbor Bakery', industry: 'food', city: 'Bergen' },
  { name: 'Northside Clinic', industry: 'health', city: 'Oslo' },
  { name: 'Oak & Pine', industry: 'retail', city: 'Malmö' },
  { name: 'Tide Surf School', industry: 'travel', city: 'Lisbon' },
  { name: 'Fern Florist', industry: 'retail', city: 'Utrecht' },
  { name: 'Lumen Academy', industry: 'education', city: 'Dublin' },
  { name: 'Salt & Ember', industry: 'food', city: 'Porto' },
  { name: 'Alder Dental', industry: 'health', city: 'Aarhus' },
] as const
type CompanyName = (typeof companies)[number]['name']

const contacts: ReadonlyArray<readonly [name: string, job: string, company: CompanyName]> = [
  ['Maya Lindqvist', 'Owner', 'Harbor Bakery'],
  ['Tom Okafor', 'Practice manager', 'Northside Clinic'],
  ['Ines Duarte', 'Head of sales', 'Oak & Pine'],
  ['Kenji Mori', 'Founder', 'Tide Surf School'],
  ['Lina Haddad', 'Owner', 'Fern Florist'],
  ['Oscar Byrne', 'Principal', 'Lumen Academy'],
  ['Rita Campos', 'Chef', 'Salt & Ember'],
  ['Jonas Vestergaard', 'Dentist', 'Alder Dental'],
  ['Priya Shah', 'Marketing lead', 'Oak & Pine'],
]

type Stage = 'lead' | 'proposal' | 'won' | 'lost'

/** The newest is last, and the list shows it first. */
const deals: ReadonlyArray<
  readonly [title: string, company: CompanyName, amount: number, closesInDays: number, stage: Stage]
> = [
  ['Winter campaign', 'Tide Surf School', 5_600, -21, 'lost'],
  ['Yearly support', 'Oak & Pine', 6_400, -9, 'won'],
  ['New website', 'Harbor Bakery', 12_000, -18, 'won'],
  ['Accessibility review', 'Alder Dental', 5_900, -26, 'won'],
  ['Online shop', 'Fern Florist', 9_200, -5, 'won'],
  ['Reminder messages', 'Northside Clinic', 3_700, -14, 'won'],
  ['Menu and ordering', 'Salt & Ember', 7_600, -2, 'won'],
  ['Booking system', 'Northside Clinic', 28_500, 12, 'proposal'],
  ['Course platform', 'Lumen Academy', 41_000, 26, 'proposal'],
  ['Photo library', 'Fern Florist', 3_100, 15, 'lead'],
  ['Staff training', 'Lumen Academy', 6_700, 22, 'proposal'],
  ['Patient portal', 'Alder Dental', 33_500, 40, 'lead'],
  ['Gift vouchers', 'Harbor Bakery', 2_100, 3, 'proposal'],
  ['Shop redesign', 'Oak & Pine', 14_800, 33, 'lead'],
  ['Logo refresh', 'Tide Surf School', 1_800, 5, 'lead'],
  ['Second location site', 'Salt & Ember', 8_900, 47, 'lead'],
]

const tasks: ReadonlyArray<
  readonly [title: string, deal: string, dueInDays: number, status: 'to do' | 'done']
> = [
  ['Send the first invoice', 'New website', -10, 'done'],
  ['Collect product photos', 'Online shop', -6, 'done'],
  ['Write the proposal', 'Staff training', 7, 'to do'],
  ['Check the price with finance', 'Patient portal', 6, 'to do'],
  ['Book the kick-off', 'Gift vouchers', 3, 'to do'],
  ['Call about the start date', 'Course platform', 2, 'to do'],
  ['Send the signed contract', 'Booking system', 1, 'to do'],
  ['Ask for the brand colours', 'Logo refresh', 0, 'to do'],
]

const dayInDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)
const websiteOf = (name: string) => `https://${name.toLowerCase().replaceAll(/[^a-z]+/g, '-')}.example/`

/** Signs both up, and gives Ana's cookie. */
const addPeople = async () => {
  await Auth.createTables()
  let cookie = ''
  const account = client<typeof Auth>('http://localhost:1/api/auth', {
    fetch: async (request) => {
      const reply = await Auth.fetch(request)
      cookie = reply.headers.getSetCookie().map((one) => one.split(';')[0]).join('; ')
      return reply
    },
  })
  const [ana, ben] = people
  const { person } = await account.SignUp(ben)
  const { workspace } = await account.SignUp(ana)
  await Auth.addMember({ personId: person.id, workspaceId: workspace.id, role: 'member' })
  return cookie
}

/** Finds what was added under a name. A wrong name is a mistake in the lists above. */
const idIn = <Id>(added: ReadonlyMap<string, Id>, name: string): Id => {
  const id = added.get(name)
  if (id === undefined) throw new Error(`The demo has no ${name}.`)
  return id
}

/** Fills the demo through the same two APIs the page uses, without a network between. */
export const addDemo = async (fetch: (request: Request) => Promise<Response>) => {
  const cookie = await addPeople()
  const crm = client<typeof Api>('http://localhost/api', { fetch, headers: () => ({ cookie }) })

  await crm.CreateMoney({ currency: 'USD' })
  const companyIds = new Map<string, Awaited<ReturnType<typeof crm.CreateCompany>>['id']>()
  for (const company of companies) {
    const { id } = await crm.CreateCompany({ ...company, website: websiteOf(company.name) })
    companyIds.set(company.name, id)
  }
  for (const [name, job, company] of contacts) {
    const email = `${name.split(' ')[0]!.toLowerCase()}@example.com`
    await crm.CreatePerson({ name, job, email, companyId: idIn(companyIds, company) })
  }

  const move = { proposal: crm.ProposeDeal, won: crm.WinDeal, lost: crm.LoseDeal }
  const dealIds = new Map<string, Awaited<ReturnType<typeof crm.CreateDeal>>['id']>()
  for (const [title, company, amount, closesInDays, stage] of deals) {
    const { id, revision } = await crm.CreateDeal({
      title,
      amount,
      companyId: idIn(companyIds, company),
      closesOn: dayInDays(closesInDays),
    })
    if (stage !== 'lead') await move[stage]({ id, revision })
    dealIds.set(title, id)
  }
  for (const [title, deal, dueInDays, status] of tasks) {
    const { id, revision } = await crm.CreateTask({
      title,
      dealId: idIn(dealIds, deal),
      due: dayInDays(dueInDays),
    })
    if (status === 'done') await crm.FinishTask({ id, revision })
  }
}
