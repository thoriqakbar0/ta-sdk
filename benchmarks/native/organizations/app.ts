import { inviteTargets } from './policy'

export const html = `
<main>
  <h1>Team</h1>
  <button id="accept" hidden>Accept invitation</button>
  <form id="create">
    <label>Workspace name <input name="workspace" required></label>
    <button>Create organization</button>
  </form>
  <section id="team" hidden>
    <label>Organization <select id="org"></select></label>
    <table>
      <thead><tr><th>Email</th><th>Role</th></tr></thead>
      <tbody id="members"></tbody>
    </table>
    <form id="invite" hidden>
      <label>Invite email <input name="email" type="email" required></label>
      <label>Role <select name="role"></select></label>
      <button>Send invitation</button>
    </form>
  </section>
  <p role="status"></p>
</main>
<script>
const targets = ${JSON.stringify(inviteTargets)}
const select = document.querySelector('#org')
const roster = document.querySelector('#members')
const invite = document.querySelector('#invite')
const accept = document.querySelector('#accept')
const message = document.querySelector('[role=status]')
const invitationId = () => new URLSearchParams(location.hash.slice(1)).get('invite')

async function auth(path, body) {
  const response = await fetch('/api/auth/' + path, body && {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)
  })
  if (!response.ok) throw new Error(response.status === 502 ? 'Delivery failed. Try again.' : 'Request denied')
  return response.json()
}

async function showTeam() {
  const id = select.value
  invite.hidden = true
  roster.replaceChildren()
  message.textContent = ''
  const [session, team] = await Promise.all([
    auth('get-session'), auth('organization/get-full-organization?organizationId=' + encodeURIComponent(id))
  ])
  if (id !== select.value) return
  for (const member of team.members) {
    const row = roster.insertRow()
    row.insertCell().textContent = member.user.email
    row.insertCell().textContent = member.role
  }
  const me = team.members.find(m => m.userId === session.user.id)
  const roles = targets[me?.role] || []
  invite.elements.role.replaceChildren(...roles.map(role => new Option(role, role)))
  invite.hidden = !roles.length
}

async function load(preferred) {
  const orgs = await auth('organization/list')
  select.replaceChildren(...orgs.map(org => new Option(org.name, org.id)))
  if (preferred) select.value = preferred
  document.querySelector('#team').hidden = !orgs.length
  if (orgs.length) await showTeam()
}

function on(element, event, handler) {
  element.addEventListener(event, async e => {
    e.preventDefault()
    message.textContent = ''
    try { await handler(e) }
    catch (error) { message.textContent = error.message }
  })
}

on(document.querySelector('#create'), 'submit', async e => {
  const name = e.target.elements.workspace.value
  const org = await auth('organization/create', {name, slug: crypto.randomUUID()})
  e.target.reset()
  await load(org.id)
})
on(select, 'change', showTeam)
on(invite, 'submit', async () => {
  await auth('organization/invite-member', {
    organizationId: select.value, email: invite.elements.email.value, role: invite.elements.role.value
  })
  invite.reset()
  message.textContent = 'Invitation sent'
})
function showInviteLink() { accept.hidden = !invitationId() }
window.addEventListener('hashchange', showInviteLink)
showInviteLink()
on(accept, 'click', async () => {
  const result = await auth('organization/accept-invitation', {invitationId: invitationId()})
  accept.hidden = true
  history.replaceState(null, '', '/')
  await load(result.member.organizationId)
})
load().catch(() => { message.textContent = 'Could not load team' })
</script>`
