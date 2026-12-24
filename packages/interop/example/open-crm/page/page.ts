import { client, NoAnswer, Refused } from '@ta-sdk/interop/client'
import type { Api, people } from '../crm.ts'

/** Finds one element of the page. A missing one is a mistake in the page itself. */
const find = <T extends HTMLElement = HTMLElement>(selector: string, within: ParentNode = document) => {
  const found = within.querySelector<T>(selector)
  if (!found) throw new Error(`The page has no ${selector}.`)
  return found
}
const copyOf = (id: string) =>
  find<HTMLTemplateElement>(`template#${id}`).content.firstElementChild!.cloneNode(true) as HTMLElement

const dollars = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
})

// Each tab remembers its own person, so two tabs can be two people.
let person = sessionStorage.getItem('person') ?? 'ana'

// Every call is checked against the app: its name, its input and its result.
const crm = client<typeof Api>('/api', { headers: () => ({ 'demo-person': person }) })

/** Reads every page, because the headline adds up all deals. */
const readDeals = async () => {
  const query = { orderBy: { amount: 'desc' }, limit: 250 } as const
  let page = await crm.ListDeal(query)
  const found = [...page.items]
  while (page.nextCursor !== null) {
    page = await crm.ListDeal({ ...query, after: page.nextCursor })
    found.push(...page.items)
  }
  return found
}
type Deal = Awaited<ReturnType<typeof readDeals>>[number]
let deals: ReadonlyArray<Deal> = []

/** What the page shows when the app said no, or could not be reached. */
interface Reason {
  readonly message: string
  readonly next: string
  readonly source: string
}

/** Anything else that is thrown is a mistake in this page, so it is not hidden. */
const reasonFor = (error: unknown): Reason => {
  if (error instanceof Refused) {
    const { message, next = '', operation, status, code = '' } = error
    return { message, next, source: `${operation} answered ${status} ${code}`.trim() }
  }
  if (error instanceof NoAnswer) {
    const next =
      error.operation === 'ListDeal'
        ? 'Check that it is still running, then try again.'
        : 'It may have gone through. Reload the page before you try again.'
    return { message: error.message, next, source: error.operation }
  }
  throw error
}

/** Shows why something was refused, right where the person tried it. */
const showReason = (place: Element, { message, next, source }: Reason, button?: HTMLElement) => {
  const box = copyOf('refusal')
  find('.message', box).textContent = message
  find('.next', box).textContent = next
  find('.source', box).textContent = source
  if (button) box.append(button)
  place.replaceChildren(box)
}

const makeButton = (label: string, onClick: () => void) => {
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = label
  button.addEventListener('click', onClick)
  return button
}

let lastWork: Promise<void> = Promise.resolve()
let waiting = 0
const peopleChoice = find<HTMLFieldSetElement>('#people')

/**
 * Runs one piece of work at a time, in the order asked, so a late reply never
 * meets a page that has moved on. The person cannot change meanwhile. A button
 * cannot ask twice, but it stays focusable, so the keyboard keeps its place.
 */
const inTurn = async (button: HTMLElement | undefined, work: () => Promise<void>) => {
  if (button?.ariaDisabled === 'true') return
  if (button) button.ariaDisabled = 'true'
  waiting += 1
  peopleChoice.disabled = true
  const done = lastWork.then(work)
  lastWork = done.catch(() => {})
  try {
    await done
  } finally {
    waiting -= 1
    peopleChoice.disabled = waiting > 0
    if (button) button.ariaDisabled = 'false'
  }
}

const drawDeal = (deal: Deal, largest: number) => {
  const row = copyOf('deal')
  row.dataset['id'] = deal.id
  row.dataset['stage'] = deal.stage
  find('.title', row).textContent = deal.title
  find('.money', row).textContent = dollars.format(deal.amount)
  find('.bar', row).style.setProperty('--share', String(largest ? deal.amount / largest : 0))
  if (deal.stage === 'open') {
    const button = makeButton('Win', () => inTurn(button, () => win(deal)))
    button.setAttribute('aria-label', `Win ${deal.title}`)
    find('.end', row).append(button)
  }
  return row
}

type Deals = ReadonlyArray<Deal>
const count = (group: Deals) => `${group.length} ${group.length === 1 ? 'deal' : 'deals'}`
const worth = (group: Deals) => dollars.format(group.reduce((sum, { amount }) => sum + amount, 0))

const drawDeals = () => {
  const open = deals.filter(({ stage }) => stage === 'open')
  const won = deals.filter(({ stage }) => stage === 'won')
  const largest = Math.max(0, ...deals.map(({ amount }) => amount))
  const parts = [
    { name: 'Open', group: open, empty: 'Nothing is open. Add a deal above.' },
    { name: 'Won', group: won, empty: 'Nothing is won yet.' },
  ].flatMap(({ name, group, empty }) => {
    const heading = document.createElement('h2')
    heading.textContent = name
    const list = document.createElement(group.length ? 'ul' : 'p')
    if (group.length) list.append(...group.map((deal) => drawDeal(deal, largest)))
    else Object.assign(list, { className: 'quiet', textContent: empty })
    return [heading, list]
  })
  find('#deals').replaceChildren(...parts)
  const sentences = [
    `${count(open)} open, worth ${worth(open)}. `,
    `${count(won)} won, worth ${worth(won)}.`,
  ].map((text) => Object.assign(document.createElement('span'), { textContent: text }))
  find('#summary').replaceChildren(...sentences)
  find('#win-twice').hidden = won.length === 0
}

/** Reads the list again. */
const load = async () => {
  const area = find('#deals')
  area.ariaBusy = 'true'
  try {
    deals = await readDeals()
    drawDeals()
  } catch (error) {
    const reason = reasonFor(error)
    find('#summary').textContent = 'Deals'
    const retry = makeButton('Try again', () => inTurn(retry, load))
    showReason(area, reason, retry)
  } finally {
    area.ariaBusy = 'false'
  }
}

const rowOf = ({ id }: Pick<Deal, 'id'>) => document.querySelector<HTMLElement>(`[data-id="${id}"]`)

/** Says what happened, then shows the deals as the app has them now. */
const settle = async (deal: Deal, news: string) => {
  find('#news').textContent = news
  await load()
  rowOf(deal)?.classList.add('changed')
}

const win = async ({ id, revision }: Deal) => {
  try {
    // The revision says which version this page saw. The app refuses if the deal changed since.
    const won = await crm.WinDeal({ id, revision })
    await settle(won, `Won: ${won.title}`)
    rowOf(won)?.focus({ preventScroll: true })
  } catch (error) {
    const reason = reasonFor(error)
    // The list may have been read again since the click, so the row is found now.
    const row = rowOf({ id })
    if (!row) return
    const place = find('.answer', row)
    if (!crm.WinDeal.refused(error) || error.code !== 'Conflict') return showReason(place, reason)
    // The app's own advice is for code that calls it. Here a button does the same.
    const changed = {
      ...reason,
      message: 'This deal changed since you loaded it.',
      next: 'Nothing was overwritten. See what changed before you decide.',
    }
    const reload = makeButton('Load the latest deals', () =>
      inTurn(reload, async () => {
        await load()
        find('#summary').focus()
      }),
    )
    showReason(place, changed, reload)
  }
}

const form = find<HTMLFormElement>('#add')
const titleInput = find<HTMLInputElement>('#title')
const amountInput = find<HTMLInputElement>('#amount')

/** Marks the fields the app named, such as `title: Expected …`. */
const markFields = (detail: string) => {
  const named = detail.split('\n').map((line) => line.split(':')[0])
  const inputs = [titleInput, amountInput]
  for (const input of inputs) input.ariaInvalid = String(named.includes(input.name))
  inputs.find(({ ariaInvalid }) => ariaInvalid === 'true')?.focus()
}

form.addEventListener('submit', (event) => {
  event.preventDefault()
  void inTurn(find('button', form), async () => {
    const title = titleInput.value.trim()
    const amount = amountInput.value.replaceAll(/[\s,$]/g, '')
    try {
      // The app checks the values, so its rules live in one place.
      // NaN is not a number the app takes, so it says what is wrong with the amount.
      const deal = await crm.CreateDeal({ title, amount: amount === '' ? NaN : Number(amount) })
      form.reset()
      markFields('')
      find('.answer', form).replaceChildren()
      await settle(deal, `Added: ${deal.title}`)
      titleInput.focus()
    } catch (error) {
      const reason = reasonFor(error)
      const isInvalid = crm.CreateDeal.refused(error) && error.code === 'InvalidInput'
      const shown = isInvalid
        ? { message: 'This deal was not added.', next: 'Fix what is marked, then add it again.' }
        : {}
      showReason(find('.answer', form), { ...reason, ...shown })
      markFields(error instanceof Refused ? (error.detail ?? '') : '')
    }
  })
})

const winTwice = find('#win-twice')
winTwice.addEventListener('click', () =>
  inTurn(winTwice, async () => {
    const won = deals.find(({ stage }) => stage === 'won')
    if (!won) return
    try {
      await crm.WinDeal({ id: won.id, revision: won.revision })
    } catch (error) {
      showReason(winTwice.nextElementSibling!, reasonFor(error))
    }
  }),
)

const showPeople = async () => {
  const known: typeof people = await (await fetch('/people')).json()
  const showGrants = () => {
    find('#grants').textContent = `Grants: ${known.find(({ id }) => id === person)?.grants.join(', ')}`
  }
  for (const { id, name } of known) {
    const label = document.createElement('label')
    const input = Object.assign(document.createElement('input'), {
      type: 'radio',
      name: 'person',
      value: id,
      checked: id === person,
    })
    input.addEventListener('change', () => {
      person = id
      sessionStorage.setItem('person', id)
      for (const answer of document.querySelectorAll('.answer')) answer.replaceChildren()
      showGrants()
    })
    label.append(input, name)
    peopleChoice.append(label)
  }
  showGrants()
}

await Promise.all([showPeople(), inTurn(undefined, load)])
