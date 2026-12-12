import {mkdir,readFile,writeFile,cp,symlink} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
const root=fileURLToPath(new URL('../',import.meta.url))
const [name,stack,port,lab,workerModules,convexModules]=process.argv.slice(2)
if(!['native','convex','prototype'].includes(stack)||!name||!port||!lab)throw Error('Pass name stack port lab workerModules convexModules')
const dest=resolve(lab,'builders',name)
await mkdir(dest)
const isConvex=stack==='convex'
const mode=isConvex?'convex':'worker'
const lock=JSON.parse(await readFile(root+'runtime/'+mode+'-lock.json','utf8'))
const pkg={...lock.packages[''],private:true,type:'module',scripts:{start:'node start.mjs '+mode,smoke:'node smoke.mjs '+mode}}
await writeFile(dest+'/package.json',JSON.stringify(pkg,null,2)+'\n')
await writeFile(dest+'/package-lock.json',JSON.stringify(lock,null,2)+'\n')
await writeFile(dest+'/port',port+'\n')
for(const f of ['start.mjs','smoke.mjs'])await cp(root+'runtime/'+f,dest+'/'+f)
await writeFile(dest+'/BRIEF.md',await readFile(root+'protocol/brief.md','utf8')+'\n## Runtime\n\n'+await readFile(root+'protocol/'+stack+'.md','utf8'))
await mkdir(dest+(isConvex?'/convex':'/migrations'))
if(stack==='prototype'){
 await cp(root+'prototype',dest+'/ta-sdk',{recursive:true})
 await cp(root+'prototype/0000_auth.sql',dest+'/migrations/0000_auth.sql')
}
if(workerModules && convexModules)await symlink(resolve(isConvex?convexModules:workerModules),dest+'/node_modules','dir')
