import { existsSync } from 'node:fs'
import { createInterface } from 'node:readline/promises'
import type { StackPlan } from 'alchemy/Alchemist'
import { checkState, previewHistory, verify, verifyFiles } from './cloudflare/verify.ts'
import type { generate } from './cloudflare/generate.ts'

type Target = Awaited<ReturnType<typeof generate>>
type Preview = Pick<StackPlan, 'summary' | 'resources' | 'actions'>

export async function approve(
  target: Target,
  plan: Preview,
  preview: boolean,
  confirm: () => Promise<boolean>,
) {
  const { account, name, origin, stage } = target
  console.log(`Cloudflare account ${account} | ${stage} | Worker and D1 ${name}`)
  console.log(`Public API ${origin}/api | Open signup`)
  console.log('Workspace owners:', target.operations.join(', '))
  console.log('No local records or development roles.')
  for (const resource of plan.resources) {
    console.log(resource.action, resource.resourceType, resource.logicalId)
    for (const binding of resource.bindings) console.log('  binding', binding.action, binding.sid)
  }
  for (const action of plan.actions) console.log(action.action, action.logicalId)
  const summary = plan.summary
  if (summary.delete || summary.replace || summary.orphaned || summary.adopted ||
      plan.resources.some(resource => resource.bindings.some(b => b.action === 'delete'))) {
    throw new Error('Refusing a destructive change or adoption of existing infrastructure.')
  }
  if (preview || !(summary.create || summary.update || summary.run)) return false
  return confirm()
}

async function confirm() {
  if (!process.stdin.isTTY) throw new Error('Open a terminal to confirm deployment, or use --plan.')
  const prompt = createInterface({ input: process.stdin, output: process.stdout })
  try {
    const question = 'Publish this API and apply pending migrations? Type deploy to continue: '
    return await prompt.question(question) === 'deploy'
  } finally {
    prompt.close()
  }
}

export function links(target: Target, output: unknown) {
  const dash = 'https://dash.cloudflare.com/' + target.account
  const url = output && typeof output === 'object' && 'url' in output && typeof output.url === 'string'
    ? output.url
    : target.origin
  const lines = ['App ' + url, 'Worker ' + dash + '/workers/services/view/' + target.name + '/production']
  if (output && typeof output === 'object' && 'databaseId' in output &&
    typeof output.databaseId === 'string') {
    lines.push('D1 ' + dash + '/storage/d1/' + encodeURIComponent(output.databaseId))
  }
  return lines.join('\n')
}

export async function deploy([flag, stage, option, ...rest]: string[]) {
  if (flag !== '--stage' || !stage || (option !== undefined && option !== '--plan') || rest.length) {
    throw new Error('Use pnpm ta deploy --stage staging [--plan]. No default stage.')
  }
  if (!existsSync('ta.deploy.json')) throw new Error('Add ta.deploy.json in the starter app.')
  const { generate } = await import('./cloudflare/generate.ts')
  const target = await generate(stage)
  console.log('Generated Cloudflare stack:', target.path)
  await checkAccount(target)
  const verified = await verify(target)
  previewHistory(target, verified.applied)
  if (target.unsaved && !option) throw new Error('Save the initial migration before deploying.')

  const Alchemist = await import('alchemy/Alchemist')
  const { Effect } = await import('effect')
  const program = Effect.gen(function* () {
    const stack = yield* Alchemist.importStack(target.path)
    const plan = yield* Alchemist.plan({ stack, stage, operation: 'deploy' })
    const database = plan.resources.find(row => row.resourceType === 'Cloudflare.D1Database')
    if (option && verified.id && (database?.action === 'create' || database?.action === 'adopted')) {
      return 'D1 verified. Restore Alchemy state for the full plan. No changes applied.'
    }
    checkState(plan, verified, target)
    yield* Effect.promise(() => verifyFiles(target.path, target.migrations))
    const accepted = yield* Effect.promise(() => approve(target, plan, option === '--plan', confirm))
    if (!accepted) return 'No changes applied.'
    const latest = yield* Effect.promise(() => verify(target))
    if (verified.id !== latest.id || verified.applied !== latest.applied) {
      throw new Error('D1 changed during confirmation. Preview again.')
    }
    yield* Effect.promise(() => verifyFiles(target.path, target.migrations))
    const output = yield* Alchemist.apply(plan)
    return links(target, output)
  })
  return Effect.runPromise(program.pipe(Effect.provide(Alchemist.layer()), Effect.scoped))
}

async function checkAccount(target: Target) {
  if (process.env.CLOUDFLARE_ACCOUNT_ID !== target.account) {
    throw new Error('Set CLOUDFLARE_ACCOUNT_ID to the configured account.')
  }
  const token = process.env.CLOUDFLARE_API_TOKEN?.trim()
  if (!token) throw new Error('Set CLOUDFLARE_API_TOKEN before planning.')
  for (const key of ['BETTER_AUTH_SECRET', 'ALCHEMY_STATE_PASSPHRASE']) {
    const value = process.env[key]?.trim()
    if (!value || value.length < 32) throw new Error('Set ' + key + ' with at least 32 characters.')
  }

  const account = 'https://api.cloudflare.com/client/v4/accounts/' + target.account
  const response = await fetch(account + '/workers/subdomain', {
    method: 'GET',
    headers: { Authorization: 'Bearer ' + token },
    redirect: 'error',
  })
  if (!response.ok) throw new Error('Could not verify the workers.dev subdomain.')
  const { result } = await response.json() as { result?: { subdomain?: string } }
  if (!result?.subdomain || target.origin !== `https://${target.name}.${result.subdomain}.workers.dev`) {
    throw new Error('The workers.dev subdomain differs from ta.deploy.json.')
  }
}
