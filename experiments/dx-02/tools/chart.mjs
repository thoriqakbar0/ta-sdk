import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const root = fileURLToPath(new URL('../', import.meta.url))
const results = (path) => JSON.parse(readFileSync(root + path, 'utf8')).arms
const data = { ...results('evidence/summary.json'), ...results('../dx-01/evidence/summary.json') }
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>CRM build and change results</title>
<style>
*{box-sizing:border-box}body{margin:0;color:var(--foreground,#272a30);font:14px/1.45 var(--font-sans,system-ui,sans-serif);font-variant-numeric:tabular-nums}
main{max-width:860px;margin:auto}
nav,.toggle,.key,.legend{display:flex;align-items:center}
nav{justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:18px}
.toggle{padding:3px;border-radius:var(--radius,8px);background:var(--secondary,#f1f3f6);gap:2px}
button{background:none;cursor:pointer;color:var(--muted-foreground,#606771);border:0;padding:6px 10px;font:inherit;font-weight:500;font-size:13px;border-radius:calc(var(--radius,8px) - 2px)}
button[aria-pressed=true]{background:var(--background,#fff);color:var(--foreground,#192330);box-shadow:0 1px 3px #0002;font-weight:600}
button:focus-visible{outline:2px solid var(--ring,#24736f)}
.row{display:grid;grid-template-columns:142px 48px minmax(60px,1fr) 56px;gap:12px;align-items:center;min-height:46px}
.labels,.foot,.legend,.axis,.caption,.period{font-size:12px;color:var(--muted-foreground,#666e7a)}
.labels{min-height:24px}.row>*:last-child{text-align:right}.row>*:nth-child(2){text-align:center}
.period{margin-top:6px;padding:10px 0 2px;border-top:1px solid var(--border,#d7dde4);font-weight:500}
.stack{font-weight:500}.lead{color:var(--chart-2,#08786c);font-weight:650}
.track{height:26px;position:relative;display:flex;align-items:center;background:linear-gradient(to right,var(--border,#dedfe3) 1px,transparent 1px) 0 0 / calc(100% / 3) 100%;border-right:1px solid var(--border,#dedfe3)}
.track:before{position:absolute;content:"";width:100%;height:1px;background:var(--border,#dfe1e4)}
.band,.dot{display:inline-block;background:currentColor;border-radius:4px}
.band{height:5px;opacity:.42}.dot{height:11px;width:11px;border-radius:100%}
.track .band,.track .dot{position:absolute}.track .dot{transform:translateX(-50%);box-shadow:0 0 0 2px var(--background,#fff)}
.track{color:var(--muted-foreground,#737d89)}.lead .track{color:inherit}
.time{font-weight:600}.axis{min-height:20px}.scale{position:relative;height:18px}.scale span{position:absolute}
.scale span:first-child{left:0}.scale span:nth-child(2){left:33.33%;transform:translateX(-50%)}.scale span:nth-child(3){left:66.67%;transform:translateX(-50%)}.scale span:last-child{right:0}
.caption{margin:12px 0 0}.legend{gap:16px;flex-wrap:wrap;margin-top:12px}.key{gap:6px}.key .band{width:22px}.key .dot{width:9px;height:9px}
.foot{line-height:1.5;margin:6px 0 0}
@media(max-width:510px){.row{grid-template-columns:97px 37px minmax(58px,1fr) 48px;gap:6px;font-size:12px}.labels,.axis{font-size:11px}.toggle{flex:1}.toggle button{flex:1;white-space:nowrap;font-size:12px;padding:5px 6px}.legend{gap:10px}nav{gap:6px}}
</style></head><body><main>
<nav aria-label="Choose results">
<div class="toggle" role="group" aria-label="Task"><button data-phase="base" aria-pressed="true">Build</button><button data-phase="change" aria-pressed="false">Change</button></div>
<div class="toggle" role="group" aria-label="Viewer rule"><button data-rule="original" aria-pressed="false">Original</button><button data-rule="adjusted" aria-pressed="true">Workspace check</button></div></nav>
<div class="row labels"><span>Stack</span><span>Passed</span><span>Submission time</span><span>Median</span></div>
<section id="plot" aria-label="CRM benchmark" aria-live="polite"></section>
<div class="legend"><span class="key"><i class="dot"></i>Median</span><span class="key"><i class="band"></i>Fastest to slowest pass</span><span>Seconds, passing apps only</span></div>
<p id="caption" class="caption"></p>
<p class="foot">Five builders per stack. The Effect trial ran later. Times include optional testing.</p>
</main><script>
const results = ${JSON.stringify(data)}
const names = {effect:'ta-sdk Effect',native:'Native Alchemy',prototype:'ta-sdk prototype',convex:'Local Convex'}
let phase='base',rule='adjusted'
function draw(){
  const limit=phase==='base'?210:90
  const plot=document.querySelector('#plot')
  let html=''
  for(const [id,name] of Object.entries(names)){
    if(id==='native') html+='<div class="period">Earlier runs</div>'
    const entry=results[id][phase]
    const {min,max,median}=entry[rule==='original'?'secondsOriginal':'secondsAdjusted']
    const pct=n=>n/limit*100+'%'
    const label=min+' to '+max+' seconds'
    html+='<div class="row '+(id==='effect'?'lead':'')+'"><span class="stack">'+name+'</span>'+
      '<span>'+entry[rule]+'/'+results[id].n+'</span>'+
      '<span class="track" role="img" aria-label="'+label+'" title="'+label+'"><i class="band" style="left:'+pct(min)+';width:'+pct(max-min)+'"></i><i class="dot" style="left:'+pct(median)+'"></i></span>'+
      '<span class="time">'+median+'s</span></div>'
  }
  plot.innerHTML=html+'<div class="row axis"><span></span><span></span><span class="scale"><span>0</span><span>'+limit/3+'</span><span>'+limit*2/3+'</span><span>'+limit+'s</span></span><span></span></div>'
  const details=rule==='adjusted'?'An enabled Add button can pass if a test confirms it writes only to a private list.':'An enabled Add button on the viewer screen fails the original rule.'
  document.querySelector('#caption').textContent=(phase==='base'?'Eight browser checks. ':'Ten browser checks, including duplicate handling. ')+details
  for(const button of document.querySelectorAll('button')){
    button.setAttribute('aria-pressed', String(button.dataset.phase===phase || button.dataset.rule===rule))
  }
}
for(const button of document.querySelectorAll('button')){
  button.onclick=()=>{ phase=button.dataset.phase || phase; rule=button.dataset.rule || rule; draw() }
}
draw()
</script></body></html>\n`
const file = root + 'evidence/comparison.html'
if (process.argv[2] === '--check') assert.equal(readFileSync(file, 'utf8'), html, 'Chart and evidence differ')
else writeFileSync(file, html)
