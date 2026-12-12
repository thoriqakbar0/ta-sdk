// A small browser client. Authorization and validation stay in the Worker.
const login = `
<h1>Sign in to Contacts</h1>
<form id="login">
  <label>Email<input type="email" name="email" required autocomplete="email"></label>
  <label>Password<input type="password" name="password" required minlength="8" autocomplete="current-password"></label>
  <div class="actions"><button>Sign in</button><button class="secondary" value="new">Register</button></div>
</form>`

const contacts = `
<nav><a href="/">My workspace</a><button id="logout" class="secondary">Sign out</button></nav>
<h1>Contacts</h1>
<p id="role">Loading workspace…</p>
<form id="new" hidden>
  <label>Contact name<input name="name" autocomplete="name" required maxlength="120"></label>
  <label>Contact email<input name="email" type="email" autocomplete="email" required maxlength="254"></label>
  <button>Add contact</button>
</form>
<ul></ul>`

export const page = (signedIn: boolean) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Contacts</title>
<style>
:root{font:16px/1.55 system-ui,sans-serif;color:#17312d;background:#f7f9f8}
*{box-sizing:border-box}
main{max-width:42rem;margin:clamp(2rem,10vh,7rem) auto;padding:0 1.25rem}
nav,.actions{display:flex;gap:.75rem;align-items:center}nav{justify-content:space-between}
h1{font-size:clamp(2rem,6vw,2.75rem);letter-spacing:-.04em;margin:.8em 0 .2em}
p,span{color:#506462}a{color:#145e52;text-underline-offset:.2em}
form{padding:1.25rem;background:white;border:1px solid #d5dedb;border-radius:1rem}
label{display:block;font-size:.9rem;font-weight:600;margin-bottom:1rem}
input,button{font:inherit;padding:.65rem .9rem;border-radius:.55rem;border:1px solid #bbc9c5}
input{font-size:1rem;display:block;margin-top:.3rem;width:100%;font-weight:400}
button{font-weight:600;background:#14604f;color:white;border-color:transparent;cursor:pointer}
button:hover{background:#0d483c}button:disabled{opacity:.6;cursor:wait}
.secondary{color:#125144;background:white;border-color:#bbc9c5}.secondary:hover{background:#e7f1ef}
ul{padding:0;list-style:none}li{display:grid;gap:.1rem;padding:1rem 0;border-bottom:1px solid #d5dedb;overflow-wrap:anywhere}
#status{color:#a02d22}
</style></head>
<body><main>${signedIn ? contacts : login}<p id="status" role="status"></p></main>
<script>
const get = selector => document.querySelector(selector)
const statusLine = get('#status')
async function api(path, data) {
  const response = await fetch(path, data === undefined ? {} : {
    method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(data)
  })
  if (response.status === 401 && !get('#login')) { location.reload(); return }
  if (response.status === 403) throw Error('You no longer have access to this workspace.')
  if (response.status === 409) throw Error('Duplicate contact')
  if (!response.ok) throw Error(get('#login') ? 'Check your email and password.' : 'Could not save or load contacts.')
  return response.json()
}
async function run(button, action) {
  statusLine.textContent = ''
  if (button) button.disabled = true
  try { await action() }
  catch (error) { statusLine.textContent = error.message }
  finally { if (button) button.disabled = false }
}
if (get('#login')) {
  get('#login').onsubmit = event => {
    event.preventDefault()
    const {email, password} = Object.fromEntries(new FormData(event.target))
    const register = event.submitter.value === 'new'
    run(event.submitter, async () => {
      if (register) await api('/api/auth/sign-up/email', {email, password, name:email.split('@')[0]})
      else await api('/api/auth/sign-in/email', {email, password})
      location.reload()
    })
  }
} else {
  const form = get('#new')
  const list = get('ul')
  get('#logout').onclick = event => run(event.target, async () => {
    await api('/api/auth/sign-out', {})
    location.replace('/')
  })
  run(null, async () => {
    const me = await api('/api/me')
    const id = new URL(location.href).searchParams.get('workspace') || me.id
    const path = '/api/workspaces/' + encodeURIComponent(id)
    async function refresh() {
      form.hidden = true
      list.replaceChildren()
      get('#role').textContent = ''
      const access = await api(path)
      const rows = await api(path + '/contacts')
      get('#role').textContent = access.role + ' · ' + rows.length + (rows.length === 1 ? ' contact' : ' contacts')
      form.hidden = !access.canAdd
      for (const row of rows) {
        const li = document.createElement('li')
        const title = document.createElement('strong')
        const email = document.createElement('span')
        title.textContent = row.name
        email.textContent = row.email
        li.append(title, email)
        list.append(li)
      }
    }
    form.onsubmit = event => {
      event.preventDefault()
      const data = Object.fromEntries(new FormData(form))
      run(event.submitter, async () => {
        try { await api(path + '/contacts', data) }
        catch (error) { await refresh(); throw error }
        form.reset()
        await refresh()
      })
    }
    await refresh()
  })
}
</script></body></html>`
