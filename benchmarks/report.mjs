const labels = {
  crm: 'CRM',
  booking: 'Booking',
  organizations: 'Organizations',
  billing: 'Billing',
  ai: 'AI usage',
  jobs: 'Jobs',
}
const html = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
const elapsed = (ms) => (ms / 1000).toFixed(1) + 's'
const count = (rows) => rows.filter((c) => c.status === 'passed').length
const duration = (rows) => rows.reduce((total, c) => total + (c.durationMs || 0), 0)

// The self-contained report contains the same sanitized fields as summary.json.
// Never interpolate the application's HTML, raw error messages or HTTP traces.
export function reportPage(run) {
  const groups = Object.entries(run.services).map(([name, service]) => {
    const rows = run.checks.filter((c) => c.app === name)
    const scenarios = Object.entries(Object.groupBy(rows, (c) => c.scenario))
    return { name, service, rows, scenarios }
  })
  const max = Math.max(1, ...groups.map((g) => duration(g.rows)))
  const total = groups.reduce((n, group) => n + group.scenarios.length, 0)
  const groupHTML = groups
    .map(({ name, service, rows, scenarios }) => {
      const resource = run.resources?.[name]
      const good = count(rows) === rows.length && rows.length > 0
      const results = scenarios.map(([title, attempts]) => {
        const passed = count(attempts) === attempts.length
        const text = passed
          ? 'Passed'
          : attempts
              .filter((c) => c.status !== 'passed')
              .map((c) => 'Run ' + c.repetition + ' ' + c.status)
              .join(', ')
        return {
          bar: `<i class="${passed ? 'ok' : 'bad'}" title="${html(title)} · ${elapsed(duration(attempts))}"
          style="flex-grow:${duration(attempts)}"></i>`,
          row: `<li><span>${html(title)}</span><strong class="${passed ? 'ok' : 'bad'}">${html(text)}</strong><span>${elapsed(duration(attempts))}</span></li>`,
        }
      })
      return `<details${good ? '' : ' open'}>
      <summary class="grid"><b>${html(labels[name] || name)}</b>
        <span class="bar" aria-hidden="true" style="width:${(duration(rows) / max) * 100}%">${results.map((r) => r.bar).join('')}</span>
        <strong class="${good ? 'ok' : 'bad'}">${rows.length ? count(rows) + '/' + rows.length : '—'}</strong>
        <span>${elapsed(duration(rows))}</span>
      </summary>
      <section>
        <p>Local service · ${html(service)}</p>
        ${resource ? '<p>Alchemy · ' + [resource.worker, resource.database, resource.queue, resource.consumer].filter(Boolean).map(html).join(' · ') + '</p>' : ''}
        <ul>${results.map((r) => r.row).join('')}</ul>
        <code>npm run bench -- verify --variant ${html(run.variant)} --app ${html(name)} --repeat ${run.repeats}</code>
      </section>
    </details>`
    })
    .join('')
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ta-sdk · ${html(run.variant)} verification</title>
<style>
:root{color-scheme:light dark;--ink:var(--foreground,light-dark(#192b3a,#e3eaf1));--dim:color-mix(in srgb,var(--ink) 77%,transparent);--line:var(--border,light-dark(#d0dae2,#344756));--good:var(--success,light-dark(#087868,#65cbb7));--bad:var(--destructive,light-dark(#b73535,#ff8f85))}
body{color:var(--ink);font:14px/1.45 var(--font-sans,system-ui,sans-serif);font-variant-numeric:tabular-nums}
main{max-width:48rem;margin:0 auto}
h1{font-size:1.25rem;letter-spacing:-.025em;line-height:1.25;margin:.4rem 0}
p{margin:.3rem 0;color:var(--dim);font-size:.82rem}
.grid{display:grid;grid-template-columns:9rem minmax(0,1fr) 3.6rem 3.9rem;gap:.65rem;align-items:center;text-align:right}
.grid>:nth-child(-n+2){text-align:left}
.head{margin-top:1.2rem;font-size:.77rem;color:var(--dim);padding:0 0 .45rem}
details,footer{border-top:1px solid var(--line)}
summary{cursor:pointer;list-style:none;min-height:2.85rem}
summary::-webkit-details-marker{display:none}
summary:hover b{text-decoration:underline;text-underline-offset:3px}
summary:focus-visible{outline:2px solid var(--ring,var(--good));outline-offset:2px}
summary b{font-weight:550}
summary b:before{content:'›';display:inline-block;width:1rem;font-size:1.14rem;text-align:center;margin-right:.24rem;color:var(--dim)}
details[open] summary b:before{transform:rotate(90deg)}
.ok{color:var(--good)}strong.ok{color:color-mix(in srgb,var(--good) 68%,var(--ink))}
.bad{color:var(--bad)}
.bar{display:flex;gap:2px;height:13px}
.bar i{display:block;min-width:1px;background:currentColor;border-radius:2px}
section{padding:0 0 1rem 1.2rem}
ul{list-style:none;padding:0;margin:.6rem 0}
li{display:grid;grid-template-columns:minmax(0,1fr) auto 3.9rem;gap:.45rem;padding:.3rem 0;font-size:.82rem}
li span:last-child{text-align:right;color:var(--dim)}
code{font: .76rem/1.5 var(--font-mono,monospace);overflow-wrap:anywhere}
footer{padding:.75rem 0}
@media(max-width:540px){.grid{grid-template-columns:7.6rem minmax(0,1fr) 2.8rem 3.3rem;gap:.25rem}body{font-size:13px}.head{font-size:.7rem}section{padding-left:0}li{grid-template-columns:minmax(0,1fr) auto}li span:first-child{grid-column:1/-1}p{font-size:.77rem}}
</style></head>
<body><main>
<h1>${run.passed ? 'Verification passed' : 'Verification failed'}</h1>
<p>${html(run.variant)} · ${total} scenarios · ${count(run.checks)} of ${run.checks.length} runs passed · TypeScript ${run.typecheck === undefined ? 'unavailable' : run.typecheck ? 'passed' : 'failed'}</p>
${run.problems.map((p) => '<p class="bad">' + html(p) + '</p>').join('')}
<div class="grid head"><span>Application</span><span>Test time</span><span>Passed</span><span>Total</span></div>
${groupHTML}
<footer><p>Each segment shows one scenario’s test time${run.repeats > 1 ? ' across ' + run.repeats + ' runs' : ''}. Expand any row for details and its rerun command.</p>
<p>${html(run.environment)} · ${html(run.started.slice(0, 16).replace('T', ' '))} UTC · ${html(run.sourceSha256?.slice(0, 12) ?? 'no source hash')}</p>
${run.resources ? '<p>Alchemy declarations verified offline. No cloud resources deployed.</p>' : ''}
<code>${html(run.rerun)}</code></footer>
</main></body></html>`
}
