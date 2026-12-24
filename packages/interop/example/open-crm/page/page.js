const byId = (id) => document.getElementById(id)
const copyOf = (id) => byId(id).content.firstElementChild.cloneNode(true)

const dollars = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
})

// Each tab remembers its own person, so two tabs can be two people.
let person = sessionStorage.getItem('person') ?? 'ana'
let deals = []

/** The app said no, or could not be reached. Holds what the page shows about it. */
class Refusal extends Error {
  constructor({ code, message, detail = '', next = '' }, source) {
    super(message)
    Object.assign(this, { code, detail, next, source })
  }
}

/** Runs one operation of the app, such as `WinDeal`, as the chosen person. */
const run = async (operation, input) => {
  let response
  let reply
  try {
    response = await fetch(`/api/${operation}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'demo-person': person },
      body: JSON.stringify(input),
    })
    reply = await response.json()
  } catch {
    const next =
      operation === 'ListDeal'
        ? 'Check that it is still running, then try again.'
        : 'It may have gone through. Reload the page before you try again.'
    throw new Refusal({ message: 'The app did not answer.', next }, operation)
  }
  if (response.ok) return reply
  throw new Refusal(reply, `${operation} answered ${response.status} ${reply.code ?? ''}`.trim())
}

/** Reads every page, because the headline adds up all deals. */
const readDeals = async () => {
  const query = { orderBy: { amount: 'desc' }, limit: 250 }
  const found = []
  let after
  do {
    const page = await run('ListDeal', { ...query, after })
    found.push(...page.items)
    after = page.nextCursor
  } while (after)
  return found
}

/** Shows why something was refused, right where the person tried it. */
const showRefusal = (place, refusal, button) => {
  if (!(refusal instanceof Refusal)) throw refusal
  const box = copyOf('refusal')
  box.querySelector('.message').textContent = refusal.message
  box.querySelector('.next').textContent = refusal.next
  box.querySelector('.source').textContent = refusal.source
  if (button) box.append(button)
  place.replaceChildren(box)
}

const makeButton = (label, onClick) => {
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = label
  button.addEventListener('click', onClick)
  return button
}

let lastWork = Promise.resolve()
let waiting = 0

/**
 * Runs one piece of work at a time, in the order asked, so a late reply never
 * meets a page that has moved on. The person cannot change meanwhile. A button
 * cannot ask twice, but it stays focusable, so the keyboard keeps its place.
 */
const inTurn = async (button, work) => {
  if (button?.ariaDisabled === 'true') return
  if (button) button.ariaDisabled = 'true'
  waiting += 1
  byId('people').disabled = true
  const done = lastWork.then(work)
  lastWork = done.catch(() => {})
  try {
    await done
  } finally {
    waiting -= 1
    byId('people').disabled = waiting > 0
    if (button) button.ariaDisabled = 'false'
  }
}

const drawDeal = (deal, largest) => {
  const row = copyOf('deal')
  row.dataset.id = deal.id
  row.dataset.stage = deal.stage
  row.querySelector('.title').textContent = deal.title
  row.querySelector('.money').textContent = dollars.format(deal.amount)
  row.querySelector('.bar').style.setProperty('--share', largest ? deal.amount / largest : 0)
  if (deal.stage === 'open') {
    const button = makeButton('Win', () => inTurn(button, () => win(deal)))
    button.setAttribute('aria-label', `Win ${deal.title}`)
    row.querySelector('.end').append(button)
  }
  return row
}

const count = (group) => `${group.length} ${group.length === 1 ? 'deal' : 'deals'}`
const worth = (group) => dollars.format(group.reduce((sum, { amount }) => sum + amount, 0))

const drawDeals = () => {
  const open = deals.filter(({ stage }) => stage === 'open')
  const won = deals.filter(({ stage }) => stage === 'won')
  const largest = Math.max(0, ...deals.map(({ amount }) => amount))
  const parts = [
    ['Open', open, 'Nothing is open. Add a deal above.'],
    ['Won', won, 'Nothing is won yet.'],
  ].flatMap(([name, group, empty]) => {
    const heading = document.createElement('h2')
    heading.textContent = name
    const list = document.createElement(group.length ? 'ul' : 'p')
    if (group.length) list.append(...group.map((deal) => drawDeal(deal, largest)))
    else Object.assign(list, { className: 'quiet', textContent: empty })
    return [heading, list]
  })
  byId('deals').replaceChildren(...parts)
  const sentences = [
    `${count(open)} open, worth ${worth(open)}. `,
    `${count(won)} won, worth ${worth(won)}.`,
  ].map((text) => Object.assign(document.createElement('span'), { textContent: text }))
  byId('summary').replaceChildren(...sentences)
  byId('win-twice').hidden = won.length === 0
}

/** Reads the list again. */
const load = async () => {
  const area = byId('deals')
  area.ariaBusy = 'true'
  try {
    deals = await readDeals()
    drawDeals()
  } catch (refusal) {
    byId('summary').textContent = 'Deals'
    const retry = makeButton('Try again', () => inTurn(retry, load))
    showRefusal(area, refusal, retry)
  } finally {
    area.ariaBusy = 'false'
  }
}

const rowOf = ({ id }) => document.querySelector(`[data-id="${id}"]`)

/** Says what happened, then shows the deals as the app has them now. */
const settle = async (deal, news) => {
  byId('news').textContent = news
  await load()
  rowOf(deal)?.classList.add('changed')
}

const win = async (deal) => {
  try {
    // The revision says which version this page saw. The app refuses if the deal changed since.
    const won = await run('WinDeal', { id: deal.id, revision: deal.revision })
    await settle(won, `Won: ${won.title}`)
    rowOf(won)?.focus({ preventScroll: true })
  } catch (refusal) {
    // The list may have been read again since the click, so the row is found now.
    const place = rowOf(deal).querySelector('.answer')
    if (refusal.code !== 'Conflict') return showRefusal(place, refusal)
    // The app's own advice is for code that calls it. Here a button does the same.
    refusal.message = 'This deal changed since you loaded it.'
    refusal.next = 'Nothing was overwritten. See what changed before you decide.'
    const reload = makeButton('Load the latest deals', () =>
      inTurn(reload, async () => {
        await load()
        byId('summary').focus()
      }),
    )
    showRefusal(place, refusal, reload)
  }
}

const form = byId('add')
const formAnswer = form.querySelector('.answer')

/** Marks the fields the app named, such as `title: Expected …`. */
const markFields = (detail) => {
  const named = detail.split('\n').map((line) => line.split(':')[0])
  for (const input of form.querySelectorAll('input')) {
    input.ariaInvalid = String(named.includes(input.name))
  }
  form.querySelector('[aria-invalid="true"]')?.focus()
}

form.addEventListener('submit', (event) => {
  event.preventDefault()
  inTurn(form.querySelector('button'), async () => {
    const title = form.elements.title.value.trim()
    const amount = form.elements.amount.value.replaceAll(/[\s,$]/g, '')
    try {
      // The app checks the values, so its rules live in one place.
      const deal = await run('CreateDeal', {
        title,
        amount: amount === '' ? undefined : Number(amount),
      })
      form.reset()
      markFields('')
      formAnswer.replaceChildren()
      await settle(deal, `Added: ${deal.title}`)
      form.elements.title.focus()
    } catch (refusal) {
      if (refusal.code === 'InvalidInput') {
        refusal.message = 'This deal was not added.'
        refusal.next = 'Fix what is marked, then add it again.'
      }
      showRefusal(formAnswer, refusal)
      markFields(refusal.detail)
    }
  })
})

byId('win-twice').addEventListener('click', ({ currentTarget: button }) =>
  inTurn(button, async () => {
    const { id, revision } = deals.find(({ stage }) => stage === 'won')
    try {
      await run('WinDeal', { id, revision })
    } catch (refusal) {
      showRefusal(button.nextElementSibling, refusal)
    }
  }),
)

const showPeople = async () => {
  const people = await (await fetch('/people')).json()
  const showGrants = () => {
    byId('grants').textContent = `Grants: ${people.find(({ id }) => id === person).grants.join(', ')}`
  }
  for (const { id, name } of people) {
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
    byId('people').append(label)
  }
  showGrants()
}

await Promise.all([showPeople(), inTurn(undefined, load)])
