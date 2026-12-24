import { client } from '@ta-sdk/interop/client'
import { addPeople, dayInDays, type DemoPerson } from 'example-page/demo.ts'
import { type Api, Auth } from './organisation.ts'

/**
 * Four people to try the app as. Ana owns the workspace, Ben is a member, and Cleo is a guest. Greta manages
 * Berlin and nothing else. She gets that role below, once there is a Berlin.
 */
export const people: ReadonlyArray<DemoPerson> = [
  { name: 'Ana', email: 'ana@example.com', password: 'ana-demo-only' },
  { name: 'Ben', email: 'ben@example.com', password: 'ben-demo-only', role: 'member' },
  { name: 'Cleo', email: 'cleo@example.com', password: 'cleo-demo-only', role: 'guest' },
  { name: 'Greta', email: 'greta@example.com', password: 'greta-demo-only' },
]

interface Settings {
  readonly currency?: 'USD' | 'EUR' | 'GBP'
  readonly holidayDays?: number
  readonly remoteWork?: boolean
}

interface DemoUnit {
  readonly name: string
  readonly sets?: Settings
  readonly people?: ReadonlyArray<readonly [name: string, job: string]>
  readonly projects?: ReadonlyArray<
    readonly [title: string, budget: number, endsInDays: number, status: 'planned' | 'active' | 'done']
  >
  readonly below?: ReadonlyArray<DemoUnit>
}

/** What each level is called, from the top down. */
const kinds = ['company', 'region', 'branch', 'team', 'squad'] as const

const company: DemoUnit = {
  name: 'Aster Group',
  sets: { currency: 'USD', holidayDays: 20, remoteWork: true },
  people: [['Nora Whitfield', 'Chief executive']],
  projects: [['New brand', 240_000, 60, 'active']],
  below: [
    {
      name: 'Europe',
      sets: { currency: 'EUR', holidayDays: 25 },
      people: [['Matteo Ricci', 'Regional director']],
      projects: [['One supplier list', 35_000, 21, 'active']],
      below: [
        {
          name: 'Berlin',
          sets: { holidayDays: 28 },
          people: [['Greta Vogel', 'Branch manager']],
          projects: [['Bigger office', 180_000, 45, 'planned']],
          below: [
            {
              name: 'Berlin Shop',
              people: [['Emre Aydin', 'Shop lead']],
              projects: [['Summer range', 42_000, 12, 'active']],
              below: [
                {
                  name: 'Window Display',
                  people: [['Ida Brandt', 'Designer'], ['Tomas Novak', 'Carpenter']],
                  projects: [
                    ['Autumn windows', 6_500, 5, 'active'],
                    ['Spring windows', 5_900, -20, 'done'],
                  ],
                },
                {
                  name: 'Checkout',
                  sets: { remoteWork: false },
                  people: [['Lea Hoffmann', 'Cashier']],
                  projects: [['Faster queue', 9_000, 26, 'planned']],
                },
              ],
            },
            {
              name: 'Berlin Repairs',
              people: [['Pavel Orlov', 'Workshop lead'], ['Sofie Lang', 'Mechanic']],
              projects: [['Spare parts shelf', 3_200, -8, 'done']],
            },
          ],
        },
        {
          name: 'London',
          sets: { currency: 'GBP' },
          people: [['Harriet Cole', 'Branch manager']],
          projects: [['Evening opening', 14_000, 16, 'planned']],
          below: [
            {
              name: 'London Shop',
              people: [['Dev Patel', 'Shop lead'], ['Amy Foster', 'Sales']],
              projects: [['Gift wrapping', 2_400, 3, 'active'], ['Winter sale', 11_000, -13, 'done']],
            },
            { name: 'London Events' },
          ],
        },
        { name: 'Lisbon', people: [['Rui Tavares', 'Branch manager']] },
      ],
    },
    {
      name: 'Americas',
      people: [['Camila Torres', 'Regional director']],
      projects: [['Shared warehouse', 310_000, 40, 'planned']],
      below: [
        {
          name: 'Boston',
          people: [['Walter Hughes', 'Branch manager']],
          projects: [['Harbor market stall', 18_000, 9, 'active']],
          below: [
            {
              name: 'Boston Shop',
              people: [['Grace Kim', 'Shop lead'], ['Luis Ortega', 'Sales']],
              projects: [['Loyalty card', 27_000, 33, 'active']],
              below: [
                {
                  name: 'Online Orders',
                  people: [['Maya Reed', 'Packer']],
                  projects: [
                    ['Same-day delivery', 52_000, 18, 'planned'],
                    ['Smaller boxes', 7_800, -3, 'done'],
                  ],
                },
              ],
            },
          ],
        },
        {
          name: 'Toronto',
          sets: { holidayDays: 22 },
          people: [['Owen Clarke', 'Branch manager']],
          projects: [['French website', 24_000, 28, 'active']],
        },
      ],
    },
  ],
}

const emailOf = (name: string) => `${name.toLowerCase().replaceAll(' ', '.')}@example.com`

/** Fills the demo through the same two APIs the page uses, without a network between. */
export const addDemo = async (fetch: (request: Request) => Promise<Response>) => {
  const { cookie, placeOf } = await addPeople(Auth, people)
  const app = client<typeof Api>('http://localhost/api', { fetch, headers: () => ({ cookie }) })
  type UnitId = Awaited<ReturnType<typeof app.CreateUnit>>['id']

  const add = async (unit: DemoUnit, depth: number, parentId: UnitId | null) => {
    const { name, sets, people: workers = [], projects = [], below = [] } = unit
    const { id, revision } = await app.CreateUnit({ name, kind: kinds[depth]!, parentId })
    if (sets) await app.ConfigureUnit({ id, revision, input: sets })
    for (const [worker, job] of workers) {
      await app.CreatePerson({ name: worker, job, email: emailOf(worker), unitId: id })
    }
    for (const [title, budget, endsInDays, status] of projects) {
      const project = await app.CreateProject({ title, budget, endsOn: dayInDays(endsInDays), unitId: id })
      if (status === 'planned') continue
      const started = await app.StartProject({ id: project.id, revision: project.revision })
      if (status === 'done') await app.FinishProject({ id: started.id, revision: started.revision })
    }
    for (const one of below) await add(one, depth + 1, id)
  }
  await add(company, 0, null)

  const { items } = await app.ListUnit({ where: { name: 'Berlin' } })
  await Auth.addMember({ ...placeOf('Greta'), role: 'manager', within: items[0]!.id })
}
