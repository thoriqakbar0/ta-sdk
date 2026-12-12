import { test, expect, login, relogin } from './fixture.mjs'

const contacts = '/api/contacts'
const lead = {name:'Mira', email:'mira@example.test'}
const won = {data:{stage:'Won'}}

test('add, search, reject duplicates and persist the won stage', async ({page}) => {
  await login(page, 'a@example.test')
  async function add(name, email) {
    await page.getByLabel('Name').fill(name)
    await page.getByLabel('Email').fill(email)
    await page.getByText('Add contact').click()
  }
  const mira = page.getByRole('row').filter({hasText:lead.email})
  const jo = page.getByRole('row').filter({hasText:'Jo'})
  await add(lead.name,lead.email)
  await expect(mira).toContainText('Lead')
  await add('Jo','jo@sample.test')
  await expect(jo).toContainText('Lead')
  await add('Other','MIRA@example.test')
  await expect(page.getByText('Duplicate contact')).toBeVisible()
  await page.getByLabel('Search').fill('iRa')
  await expect(mira).toBeVisible()
  await expect(jo).toHaveCount(0)
  await page.getByLabel('Search').fill('@SAMPLE')
  await expect(jo).toBeVisible()
  await expect(mira).toHaveCount(0)
  await page.getByLabel('Search').fill('')
  await mira.getByText('Mark won').click()
  await expect(mira.getByRole('cell',{name:'Won',exact:true})).toBeVisible()
  await relogin(page,'a@example.test')
  await expect(mira.getByRole('cell',{name:'Won',exact:true})).toBeVisible()
  await expect(jo).toContainText('Lead')
})

test('seller isolation survives direct writes and the same email across accounts', async ({page,browser,baseURL}) => {
  const other = await browser.newPage({baseURL})
  await login(page,'a@example.test')
  await login(other,'b@example.test')
  const create = await page.request.post(contacts,{data:{...lead,ownerId:'forged'}})
  expect(create.ok()).toBeTruthy()
  const rows = await (await page.request.get(contacts)).json()
  expect(rows).toEqual([expect.objectContaining({...lead,stage:'Lead',id:expect.anything()})])
  expect(await (await other.request.get(contacts)).json()).toEqual([])
  expect([403,404]).toContain((await other.request.patch(contacts+'/'+rows[0].id,won)).status())
  expect((await other.request.post(contacts,{data:lead})).ok()).toBeTruthy()
  expect((await page.request.post(contacts,{data:{...lead,email:' MIRA@example.test '}})).status()).toBe(409)
  expect(await (await page.request.get(contacts)).json()).toEqual(rows)
  await other.close()
})

test('anonymous visitors cannot read or change contacts', async ({request}) => {
  expect((await request.get(contacts)).status()).toBe(401)
  expect((await request.post(contacts,{data:lead})).status()).toBe(401)
  expect((await request.patch(contacts+'/unknown',won)).status()).toBe(401)
})
