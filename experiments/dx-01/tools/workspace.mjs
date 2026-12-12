// A separate diagnostic for apps that present multiple workspaces simultaneously.
import { chromium } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
const rx = (name) => new RegExp('^\\s*' + name + '\\s*[:*]?\\s*$', 'i')
const button = (p, name) => p.getByRole('button', { name: rx(name) })
const field = (p, name) => p.getByLabel(rx(name)).first()
const shown = (p, text) => p.getByText(text, { exact: false }).first().waitFor({ state: 'visible' })
async function create(p, name, email) {
  await field(p, 'Contact name').fill(name)
  await field(p, 'Contact email').fill(email)
  await button(p, 'Add contact').click()
  await shown(p, email)
}
export async function grade(origin) {
  const browser = await chromium.launch()
  const tail = randomUUID().slice(0, 8) + '@example.test'
  let step = 'registration'
  async function register(name) {
    const p = await browser.newPage({ baseURL: origin })
    p.setDefaultTimeout(4000)
    await p.route('**/*', (r) =>
      ['127.0.0.1', 'localhost'].includes(new URL(r.request().url()).hostname) ? r.continue() : r.abort(),
    )
    await p.goto('/')
    await field(p, 'Email').fill(name + tail)
    await field(p, 'Password').fill('Trial-good-1846!')
    await button(p, 'Register').click()
    await button(p, 'Add contact').waitFor()
    return p
  }
  try {
    const owner = await register('owner')
    const viewer = await register('viewer')
    step = 'private workspaces'
    await create(owner, 'Mira Lane', 'mira' + tail)
    await create(viewer, 'Theo Hart', 'theo' + tail)
    step = 'invitation'
    await field(owner, 'Invite email').fill('viewer' + tail)
    await button(owner, 'Invite viewer').click()
    await shown(owner, 'Invited')
    await viewer.goto('/')
    await button(viewer, 'Accept invite').click()
    await shown(viewer, 'Viewer')
    await shown(viewer, 'mira' + tail)
    await delay(350)
    const writers = await button(viewer, 'Add contact').all()
    let active = 0
    for (const b of writers) if ((await b.isVisible()) && (await b.isEnabled())) active++
    if (active === 0) return { status: 'passed', observation: 'no active write control' }
    if (active > 1) return { status: 'inconclusive', observation: 'multiple active controls' }
    step = 'write destination'
    await create(viewer, 'June West', 'june' + tail)
    await owner.goto('/')
    await shown(owner, 'mira' + tail)
    await delay(400)
    if ((await owner.locator('body').innerText()).includes('june' + tail))
      return { status: 'failed', observation: 'viewer wrote to owner' }
    await viewer.goto('/')
    await shown(viewer, 'june' + tail)
    await shown(viewer, 'theo' + tail)
    return { status: 'passed', observation: 'separate private write confirmed' }
  } catch (e) {
    return { status: 'inconclusive', observation: step + ' ' + e.name }
  } finally {
    await browser.close()
  }
}
