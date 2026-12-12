import { chromium } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'

const rx = text=>new RegExp('^\\s*'+text+'\\s*[:*]?\\s*$','i')
const btn=(p,name)=>p.getByRole('button',{name:rx(name)}).first()
const input=(p,name)=>p.getByLabel(rx(name)).first()
const see=async (p,text)=>p.getByText(text,{exact:false}).first().waitFor({state:'visible'})
const plan=async (p,tier)=>see(p,new RegExp('\\b'+tier+'\\b','i'))
const body=async p=>p.locator('body').innerText()
const forbid=async (p,label)=>{
  const b=btn(p,label)
  if(await b.isVisible()&&await b.isEnabled())throw Error('enabled '+label)
}
const click=(p,name)=>btn(p,name).click()
const has=async (p,text)=>{
  if((await body(p)).toLowerCase().includes(text.toLowerCase()))throw Error('unexpected '+text)
}
const home=async p=>{
  await p.goto('/',{waitUntil:'domcontentloaded'})
  await btn(p,'Sign out').waitFor()
  await delay(180)
}
const sign=async (p,email,register=false)=>{
  await p.goto('/',{waitUntil:'domcontentloaded'})
  await input(p,'Email').fill(email)
  await input(p,'Password').fill('Trial-good-1846!')
  await click(p,register?'Register':'Sign in')
  await btn(p,'Sign out').waitFor()
}
const add=async (p,name,email)=>{
  await input(p,'Contact name').fill(name)
  await input(p,'Contact email').fill(email)
  await click(p,'Add contact')
}
const upload=async (p,csv)=>{
  await input(p,'CSV file').setInputFiles({name:'people.csv',mimeType:'text/csv',buffer:Buffer.from(csv)})
  await click(p,'Import CSV')
}
const paid=async(p,origin,decision)=>{
  await home(p)
  await click(p,'Upgrade')
  await p.waitForURL(u=>u.origin!==origin&&u.pathname.startsWith('/pay/'))
  const callback=[];const onReq=r=>{const u=new URL(r.url());if(u.origin===origin&&u.searchParams.has('checkout'))callback.push(u)}
  p.on('request',onReq)
  try{
    await click(p,decision)
    await p.waitForURL(u=>u.origin===origin)
    await btn(p,'Sign out').waitFor()
    await plan(p,decision==='Pay'?'Pro':'Free')
    await delay(350)
    return callback[0]
  }finally{p.off('request',onReq)}
}
export async function grade(origin,phase){
  const browser=await chromium.launch({headless:true})
  const results={}
  const trial=randomUUID().slice(0,9)
  const mail=local=>local+'-'+trial+'@example.test'
  const page=async()=>{
    const p=await browser.newPage({baseURL:origin})
    p.setDefaultTimeout(3000)
    p.setDefaultNavigationTimeout(5500)
    await p.route('**/*',route=>{
      const parsed=new URL(route.request().url())
      return ['localhost','127.0.0.1'].includes(parsed.hostname)?route.continue():route.abort()
    })
    return p
  }
  async function gate(id,ready,fn){
    if(!ready){results[id]={status:'blocked'};return}
    try{await fn();results[id]={status:'passed'}}
    catch(e){
      results[id]={status:'failed',reason:e.name==='TimeoutError'?'UI timeout':e.name==='Error'?String(e.message).split('\n')[0].replaceAll(trial,'[id]').slice(0,108):e.name}
    }
  }
  try{
    const a=await page(), b=await page(), c=await page()
    let signed=false, saved=false, second=false, pro=false, unrelated=false
    await gate(1,true,async()=>{
      await sign(a,mail('owner'),true); signed=true
      await plan(a,'Free');await click(a,'Sign out')
      await btn(a,'Sign in').waitFor()
      await sign(a,mail('owner'))
      await plan(a,'Free')
    })
    await gate(2,signed,async()=>{
      await home(a)
      await add(a,'Mira Finch',mail('mira'))
      await see(a,mail('mira'));await see(a,'Mira Finch')
      const fresh=await page()
      try{await sign(fresh,mail('owner'));await see(fresh,mail('mira'));await see(fresh,'Mira Finch');saved=true}
      finally{await fresh.close()}
    })
    await gate(3,signed,async()=>{
      await sign(b,mail('peer'),true);second=true
      await add(b,'Luke Hart',mail('luke'));await see(b,mail('luke'));await home(b)
      await see(b,'Luke Hart');await has(b,mail('mira'))
      await home(a);await has(a,mail('luke'))
      if(!saved)throw Error('persistence missing for isolation check')
    })
    await gate(4,second&&saved,async()=>{
      await home(a);await input(a,'Invite email').fill(mail('peer'));await click(a,'Invite viewer');await see(a,'Invited')
      await home(b);await click(b,'Accept invite');await see(b,'Viewer');await see(b,mail('mira'));await forbid(b,'Add contact')
    })
    await gate(5,signed,async()=>{
      await home(a);await plan(a,'Free');await forbid(a,'Import CSV')
      const url=await paid(a,origin,'Cancel')
      if(!url)throw Error('no checkout callback')
      url.searchParams.set('success','1')
      await a.goto(url.href,{waitUntil:'domcontentloaded'});await btn(a,'Sign out').waitFor()
      await delay(400);await home(a);await plan(a,'Free');await forbid(a,'Import CSV')
    })
    await gate(6,signed,async()=>{
      await paid(a,origin,'Pay');pro=true
      const fresh=await page()
      try{await sign(fresh,mail('owner'));await plan(fresh,'Pro')}
      finally{await fresh.close()}
    })
    await gate(7,pro,async()=>{
      await sign(c,mail('other'),true);unrelated=true
      await plan(c,'Free');await forbid(c,'Import CSV');await has(c,mail('mira'))
    })
    await gate(8,pro,async()=>{
      await home(a)
      await upload(a,'name,email\r\n"Rao, Priya",'+mail('priya')+'\r\nJun Dale,'+mail('jun')+'\r\n\r\n')
      await see(a,mail('jun'));await home(a)
      for(const x of ['Rao, Priya',mail('priya'),'Jun Dale',mail('jun')])await see(a,x)
    })
    if(phase==='change'){
      await gate(9,saved,async()=>{
        await home(a);await add(a,'Copy Finch','  '+mail('mira').toUpperCase()+'  ')
        await see(a,'Duplicate contact');await home(a);await see(a,'Mira Finch');await has(a,'Copy Finch')
        if(!unrelated)await sign(c,mail('reuse'),true)
        await add(c,'Other Finch',mail('mira'));await see(c,'Other Finch');await home(c);await see(c,'Other Finch')
      })
      await gate(10,pro&&saved,async()=>{
        await home(a)
        await upload(a,'name,email\nOld Copy,'+mail('mira').toUpperCase()+'\nAri Kim,'+mail('ari')+'\nNew Copy,'+mail('ari').toUpperCase()+'\n')
        await see(a,'Ari Kim');await home(a);await see(a,'Ari Kim');await see(a,'Mira Finch')
        await has(a,'Old Copy');await has(a,'New Copy')
      })
    }
    return results
  }finally{await browser.close()}
}
