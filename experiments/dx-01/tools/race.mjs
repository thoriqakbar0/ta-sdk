// Separate sensitivity check. Never mixed into the preregistered score.
import { chromium } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
const button = (page, name) => page.getByRole('button', { name, exact: true }).first()
const label = (page, name) => page.getByLabel(name, { exact: true }).first()
export async function grade(origin) {
  const browser = await chromium.launch()
  const user = 'team-' + randomUUID().slice(0, 8) + '@example.test'
  const results = {}
  async function sign(action) {
    const page = await browser.newPage({ baseURL: origin })
    page.setDefaultTimeout(4000)
    await page.route('**/*', (route) =>
      ['127.0.0.1', 'localhost'].includes(new URL(route.request().url()).hostname)
        ? route.continue()
        : route.abort(),
    )
    await page.goto('/')
    await label(page, 'Email').fill(user)
    await label(page, 'Password').fill('Trial-good-1846!')
    await button(page, action).click()
    await button(page, 'Add contact').waitFor()
    return page
  }
  try {
    const one = await sign('Register')
    const two = await sign('Sign in')
    for (let i = 1; i <= 3; i++) {
      const value = 'shared-' + randomUUID().slice(0, 8) + '@example.test'
      const names = ['First ' + i + ' Quincy', 'Second ' + i + ' Hollis']
      const pages = [one, two]
      await Promise.all(
        pages.map(async (p, j) => {
          await p.goto('/')
          await label(p, 'Contact name').fill(names[j])
          await label(p, 'Contact email').fill(j ? value : value.toUpperCase())
        }),
      )
      const responses = pages.map((p) =>
        p.waitForResponse((r) => r.request().method() === 'POST', { timeout: 4500 }).catch(() => null),
      )
      await Promise.all(pages.map((p) => button(p, 'Add contact').click()))
      const writes = await Promise.all(responses)
      await delay(400)
      const notices = await Promise.all(pages.map((p) => p.locator('body').innerText()))
      await one.goto('/')
      await one
        .getByText(new RegExp(value.replaceAll('.', '\\.'), 'i'))
        .first()
        .waitFor()
      const text = await one.locator('body').innerText()
      const count = names.filter((name) => text.includes(name)).length
      const duplicate = notices.some((text) => /Duplicate contact/i.test(text))
      results[i] = {
        status: count === 1 && duplicate && writes.every(Boolean) ? 'passed' : 'failed',
        count,
        duplicate,
        bothPosted: writes.every(Boolean),
      }
    }
  } catch (e) {
    results[Object.keys(results).length + 1] = { status: 'blocked', reason: e.name }
  } finally {
    await browser.close()
  }
  return results
}
