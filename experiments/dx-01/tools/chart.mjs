import { readFile, writeFile } from 'node:fs/promises'
const summary = JSON.parse(await readFile(new URL('../evidence/summary.json', import.meta.url), 'utf8'))
const data = summary.trials.map((t) => [
  t.arm,
  t.round,
  ...['base', 'change'].map((k) => [t[k].seconds, t[k].originalPass, t[k].adjustedPass]),
])
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>CRM trials · Time to submission</title>
<style>
*{box-sizing:border-box}body{margin:0;font:14px/1.4 var(--font-sans,system-ui,sans-serif);color:var(--foreground,#212832)}main{max-width:840px;margin:auto}p{margin:0}
header{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:12px}
strong{font-size:15px;font-weight:620;letter-spacing:-.02em}
.controls{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
button,select{color:inherit;background:transparent;font:inherit;font-size:12px;padding:6px 8px;border-radius:6px;border:1px solid var(--border,#c8d1d8);cursor:pointer}
button[aria-pressed=true]{background:var(--secondary,#e8edf2);border-color:var(--muted-foreground,#617488);font-weight:600}
button:focus-visible,select:focus-visible{outline:2px solid var(--ring,#036dce);outline-offset:2px}
select option{background:var(--background,#fff)}
.row{display:grid;grid-template-columns:124px 1fr 58px;align-items:center;gap:12px;min-height:63px}
small,.note,.axis{color:var(--muted-foreground,#576679);font-size:12px}
.label{font-weight:550;font-size:13px}.label small{display:block;font-weight:400}
.plot{position:relative;height:50px}.track{position:absolute;top:5px;height:40px;border-left:1px solid var(--border,#d2dbe0)}
.bar{position:absolute;top:17px;height:16px;border-radius:0 2px 2px 0;background:currentColor;opacity:.23}
.dot{position:absolute;width:9px;height:9px;background:currentColor;border-radius:50%;transform:translate(-50%,-50%);border:1px solid var(--background,#fff)}
.mark{position:absolute;top:13px;bottom:13px;background:currentColor;width:2px;transform:translateX(-1px)}
.value{font:600 15px var(--font-mono,monospace);text-align:right}
.axisline{min-height:23px}.axis{position:relative;height:20px;font-variant-numeric:tabular-nums}.axis span{position:absolute;transform:translateX(-50%);white-space:nowrap}
.axis span:first-child{transform:none}.axis span:last-child{transform:translateX(-100%)}
.note{margin-top:8px;border-top:1px solid var(--border,#d4dce4);padding-top:10px}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums;font-size:12px;margin-top:6px}
th,td{text-align:right;padding:4px 2px}th:first-child,td:first-child{text-align:left}
details{font-size:12px;margin-top:8px}summary{cursor:pointer}
@media(max-width:470px){.row{grid-template-columns:93px 1fr 46px;gap:9px}.label,.value{font-size:12px}.axis,.label small{font-size:11px}.controls{gap:5px}button,select{font-size:11px;padding:6px 5px}}
@media(prefers-color-scheme:dark){body{color:var(--foreground,#ddd)}small,.note,.axis{color:var(--muted-foreground,#aaa)}button[aria-pressed=true],select option{background:var(--secondary,#34404a)}}
</style></head>
<body><main>
<header><strong>Time to submit a passing CRM</strong>
<div class="controls"><button data-phase="2" aria-pressed="true">First build</button><button data-phase="3" aria-pressed="false">Change</button>
<select aria-label="Scoring rule" id="rule"><option value="1">Original checks</option><option value="2">Workspace check</option></select></div></header>
<div id="view" aria-live="polite"></div>
<p class="note">Each dot is a passing submission. Bars end at the median. Each stack had five independent builders. The workspace check credits a private editor only after confirming where its writes went.</p>
<details><summary>See all submission times</summary><div id="data"></div></details>
<script>
const runs=${JSON.stringify(data)}
const arms=[['native','Alchemy','var(--chart-1,#2563a5)'],['prototype','ta-sdk prototype','var(--chart-2,#158675)'],['convex','Convex','var(--chart-3,#a15c1b)']]
let phase=2
const rule=document.getElementById('rule')
const unit=(t)=>t+'s'
function render(){
const max=phase===2?210:90
const ticks=[0,max/3,max*2/3,max]
const choice=Number(rule.value)
const rows=[]
let table='<table><thead><tr><th>Submission</th>'+[1,2,3,4,5].map(i=>'<th>R'+i+'</th>').join('')+'</tr></thead><tbody>'
for(const [arm,name,color] of arms){
 const points=runs.filter(r=>r[0]===arm).map(r=>r[phase])
 const passed=points.filter(p=>p[choice]).map(p=>p[0]).sort((a,b)=>a-b)
 const n=passed.length
 const med=n?(passed[Math.floor((n-1)/2)]+passed[Math.floor(n/2)])/2:0
 const pos=t=>100*t/max+'%'
 const grid=ticks.map(t=>'<i class="track" style="left:'+pos(t)+'"></i>').join('')
 const dots=points.map((p,i)=>p[choice]?'<i class="dot" title="Round '+(i+1)+' · '+unit(p[0])+'" style="left:'+pos(p[0])+';top:'+(9+8*i)+'px"></i>':'').join('')
 rows.push('<div class="row"><div class="label">'+name+'<small>'+n+'/5 passed</small></div><div class="plot" style="color:'+color+'">'+grid+'<div class="bar" style="width:'+pos(med)+'"></div>'+dots+(n?'<i class="mark" style="left:'+pos(med)+'"></i>':'')+'</div><div class="value">'+(n?unit(med):'—')+'</div></div>')
 table+='<tr><td>'+name+'</td>'+points.map(p=>'<td>'+unit(p[0])+(p[choice]?'':' *')+'</td>').join('')+'</tr>'
}
document.getElementById('data').innerHTML=table+'</tbody></table><small>* Missed at least one check or the deadline. R denotes the round.</small>'
document.getElementById('view').innerHTML=rows.join('')+'<div class="row axisline"><div></div><div class="axis">'+ticks.map(t=>'<span style="left:'+100*t/max+'%">'+unit(t)+'</span>').join('')+'</div><div></div></div>'
}
document.querySelectorAll('button').forEach(btn=>btn.onclick=()=>{phase=Number(btn.dataset.phase);document.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b===btn)));render()})
rule.onchange=render;render()
</script></main></body></html>`
await writeFile(new URL('../evidence/comparison.html', import.meta.url), html)
