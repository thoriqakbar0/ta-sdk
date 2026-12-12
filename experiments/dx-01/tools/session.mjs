// An independent follow-up for single-session apps. Keep testing on the last signed-in device.
import { chromium } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
const rx = (x) => new RegExp('^\\s*' + x + '\\s*[:*]?\\s*$', 'i')
const btn = (p, x) => p.getByRole('button', { name: rx(x) }).first()
const field = (p, x) => p.getByLabel(rx(x)).first()
const visible = (p, x) => p.getByText(x, { exact: false }).first().waitFor()
export async function grade(origin, phase) {
  const browser = await chromium.launch()
  const suffix = randomUUID().slice(0, 10) + '@example.test'
  const owner = 'owner' + suffix,
    contact = 'person' + suffix
  const checks = {}
  let last = 1
  async function sign(register) {
    const context = await browser.newContext({ baseURL: origin })
    const p = await context.newPage()
    p.setDefaultTimeout(6500)
    await context.route('**/*', (r) =>
      ['127.0.0.1', 'localhost'].includes(new URL(r.request().url()).hostname) ? r.continue() : r.abort(),
    )
    await p.goto('/')
    await field(p, 'Email').fill(owner)
    await field(p, 'Password').fill('Trial-good-1846!')
    await btn(p, register ? 'Register' : 'Sign in').click()
    await btn(p, 'Sign out').waitFor()
    return p
  }
  async function add(p, name, email) {
    await field(p, 'Contact name').fill(name)
    await field(p, 'Contact email').fill(email)
    await btn(p, 'Add contact').click()
  }
  async function checkout(p, choice) {
    await btn(p, 'Upgrade').click()
    await p.waitForURL((u) => u.origin !== origin && u.pathname.startsWith('/pay/'))
    await btn(p, choice).click()
    await p.waitForURL((u) => u.origin === origin)
    await btn(p, 'Sign out').waitFor()
    await visible(p, choice === 'Pay' ? /\bPro\b/i : /\bFree\b/i)
  }
  try {
    const first = await sign(true)
    await add(first, 'Mira Finch', contact)
    await visible(first, contact)
    const second = await sign(false)
    await visible(second, contact)
    await first.goto('/')
    await delay(650)
    checks[1] = { status: 'passed', oldSessionActive: await btn(first, 'Sign out').isVisible() }
    last = 2
    await checkout(second, 'Cancel')
    await second.goto('/')
    await visible(second, /\bFree\b/i)
    await checkout(second, 'Pay')
    const third = await sign(false)
    await visible(third, /\bPro\b/i)
    checks[2] = { status: 'passed' }
    last = 3
    const rows = 'name,email\r\n"Rao, Priya",one' + suffix + '\r\nJuno Brook,two' + suffix + '\r\n\r\n'
    await field(third, 'CSV file').setInputFiles({
      name: 'people.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(rows),
    })
    await btn(third, 'Import CSV').click()
    await visible(third, 'two' + suffix)
    await third.goto('/')
    for (const text of [contact, 'one' + suffix, 'two' + suffix, 'Rao, Priya', 'Juno Brook'])
      await visible(third, text)
    checks[3] = { status: 'passed' }
    if (phase === 'change') {
      last = 4
      await add(third, 'Overwritten', '  ' + contact.toUpperCase() + '  ')
      await visible(third, 'Duplicate contact')
      await third.goto('/')
      await visible(third, 'Mira Finch')
      const tab = await third.context().newPage()
      tab.setDefaultTimeout(6500)
      await tab.goto('/')
      const pages = [tab, third]
      const names = ['Sam Parker', 'Robyn Young']
      for (const [i, p] of pages.entries()) {
        await field(p, 'Contact name').fill(names[i])
        await field(p, 'Contact email').fill(i ? 'race' + suffix : ('race' + suffix).toUpperCase())
      }
      const responses = pages.map((p) =>
        p.waitForResponse((r) => r.request().method() === 'POST').catch(() => null),
      )
      await Promise.all(pages.map((p) => btn(p, 'Add contact').click()))
      const posts = await Promise.all(responses)
      await delay(550)
      const notices = await Promise.all(pages.map((p) => p.locator('body').innerText()))
      await third.goto('/')
      await visible(third, 'race' + suffix)
      const text = await third.locator('body').innerText()
      const count = names.filter((name) => text.includes(name)).length
      const duplicate = notices.some((t) => /Duplicate contact/i.test(t))
      checks[4] = {
        status: count === 1 && duplicate && posts.every(Boolean) ? 'passed' : 'failed',
        count,
        duplicate,
        bothPosted: posts.every(Boolean),
      }
    }
  } catch (e) {
    checks[last] = { status: 'failed', reason: e.name, step: last }
  } finally {
    await browser.close()
  }
  return checks
}
