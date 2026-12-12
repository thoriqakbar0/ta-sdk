import {spawn} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
const child=spawn(process.execPath,['start.mjs',process.argv[2]],{detached:true,stdio:['ignore','inherit','inherit']})
function kill(sig){try{process.kill(-child.pid,sig)}catch{}}
process.once('exit',()=>kill('SIGKILL'))
process.on('SIGTERM',()=>process.exit(1))
process.on('SIGINT',()=>process.exit(1))
const url='http://127.0.0.1:'+readFileSync('port','utf8').trim()
try{
  let ok=false
  for(let i=0;i<120&&child.exitCode==null;i++){
    await delay(160)
    try{
      const response=await fetch(url,{signal:AbortSignal.timeout(1500)})
      if(!response.headers.get('content-type')?.includes('text/html') && i<30)continue
      console.log('GET /',response.status,(await response.text()).slice(0,140))
      ok=response.ok
      break
    }catch{}
  }
  if(!ok)process.exitCode=1
}finally{
  kill('SIGTERM')
  await delay(350)
  kill('SIGKILL')
}
