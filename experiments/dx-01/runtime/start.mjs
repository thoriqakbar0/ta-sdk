import {createServer} from 'node:http'
import {randomBytes,randomUUID} from 'node:crypto'
import {readFile,readdir} from 'node:fs/promises'
import {spawn} from 'node:child_process'
import {once} from 'node:events'

const port=Number(process.env.PORT || (await readFile('port','utf8')).trim())
const origin='http://127.0.0.1:'+port
const secret=()=>randomBytes(32).toString('hex')
const key=secret(), orders=new Map()
const server=createServer(async (req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1')
  const send=(data,status=200)=>{
    res.writeHead(status,{'content-type':'application/json'})
    res.end(JSON.stringify(data))
  }
  try {
    if(url.pathname.startsWith('/checkouts')){
      if(req.headers.authorization!=='Bearer '+key) return send({},401)
      if(req.method==='POST' && url.pathname==='/checkouts'){
        let body=''
        for await(const chunk of req) body+=chunk
        const target=new URL(JSON.parse(body).returnUrl)
        if(target.origin!==origin) return send({error:'invalid return URL'},400)
        const id=randomUUID()
        orders.set(id,{target,status:'pending'})
        return send({id,url:billing+'/pay/'+id})
      }
      const id=url.pathname.split('/')[2]
      if(!orders.has(id))return send({},404)
      return send({id,status:orders.get(id).status})
    }
    const id=url.pathname.split('/')[2], order=orders.get(id)
    if(!order || !url.pathname.startsWith('/pay/'))return send({},404)
    if(req.method==='GET'){
      res.writeHead(200,{'content-type':'text/html'})
      return res.end('<h1>Local checkout</h1><form method="post"><button name="decision" value="pay">Pay</button><button name="decision" value="cancel">Cancel</button></form>')
    }
    let body=''
    for await(const chunk of req) body+=chunk
    if(order.status==='pending')order.status=new URLSearchParams(body).get('decision')==='pay'?'paid':'cancelled'
    const target=new URL(order.target)
    target.searchParams.set('checkout',id)
    target.searchParams.set('success',order.status==='paid'?'1':'0')
    res.writeHead(303,{location:target.href});res.end()
  }catch{send({},400)}
})
server.listen(port+3,'127.0.0.1')
await once(server,'listening')
const billing='http://127.0.0.1:'+(port+3)
const bindings={ORIGIN:origin,AUTH_SECRET:secret(),BILLING_URL:billing,BILLING_KEY:key}
if(process.argv[2]==='convex'){
  const env={...process.env,...bindings,PORT:String(port),CONVEX_URL:'http://127.0.0.1:'+(port+1),
    CONVEX_AGENT_MODE:'anonymous',CONVEX_DISABLE_METRICS:'1', HOME:process.env.DX_HOME||process.env.HOME}
  const child=spawn('node_modules/.bin/convex',['dev','--local-cloud-port',String(port+1),'--local-site-port',String(port+2),'--local-backend-version','precompiled-2026-11-30-e48d3c8','--typecheck','disable','--start','node front.mjs'],{env,stdio:['ignore','inherit','inherit']})
  child.once('exit',code=>process.exit(code??1))
}else{
  const {build}=await import('esbuild')
  const {Miniflare}=await import('miniflare')
  const {splitSqliteStatements}=await import('@alchemy.run/sql/SqlFile')
  const bundle=await build({entryPoints:['worker.ts'],bundle:true,write:false,format:'esm',platform:'neutral',conditions:['worker','browser'],external:['node:*','cloudflare:*'],mainFields:['module','main']})
  const mf=new Miniflare({host:'127.0.0.1',port,workers:[{name:'app',
    modules:[{type:'ESModule',path:'worker.mjs',contents:bundle.outputFiles[0].text}],
    compatibilityDate:'2026-07-01',compatibilityFlags:['nodejs_compat'],d1Databases:['DB'],bindings}]})
  const db=await mf.getD1Database('DB')
  for(const file of (await readdir('migrations')).filter(f=>f.endsWith('.sql')).sort()){
    const sql=await readFile('migrations/'+file,'utf8')
    const parts=splitSqliteStatements(sql)
    if(parts.length)await db.batch(parts.map(s=>db.prepare(s)))
  }
  console.log('DX runtime ready',origin)
  process.on('SIGTERM',async()=>{await mf.dispose();process.exit(0)})
}
