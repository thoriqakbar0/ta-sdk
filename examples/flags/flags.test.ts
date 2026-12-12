import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defineFlags } from 'ta-sdk/flags'
import { simulation } from 'ta-sdk/dst'
import config from './flags.json' with { type: 'json' }
import rollout from './rollout.ts'

test('target scope, overrides, disabled switch and stable bucket boundaries', () => {
  const flags = defineFlags(config)
  assert.equal(flags.explain('new-inbox', { userId: 'acme' }).reason, 'missing-target')
  assert.equal(flags.explain('new-inbox', { workspaceId: 'acme' }).reason, 'included')
  assert.equal(flags.enabled('new-inbox', { workspaceId: 'legacy', userId: 'acme' }), false)
  const target = { workspaceId: 'design' }
  assert.deepEqual(flags.explain('new-inbox', target), { enabled: false, reason: 'rollout', bucket: 49 })
  const check = (percent: number) => defineFlags({
    'new-inbox': { ...config['new-inbox'], rollout: percent },
  }).enabled('new-inbox', target)
  assert.equal(check(49), false)
  assert.equal(check(50), true)
  const rule = { scope: 'user', enabled: true, rollout: 0, include: ['me'] }
  const users = defineFlags({ active: rule, off: { ...rule, enabled: false } })
  assert.equal(users.enabled('active', { workspaceId: 'me' }), false)
  assert.equal(users.enabled('active', { userId: 'me' }), true)
  assert.equal(users.explain('off', { userId: 'me' }).reason, 'disabled')
  // @ts-expect-error Unknown keys are rejected in TypeScript and disabled in JavaScript.
  assert.equal(flags.enabled('misspelled', target), false)
})

test('malformed definitions fail before serving traffic', () => {
  const rule = { scope: 'workspace', enabled: true }
  for (const patch of [
    { scope: 'any' }, { enabled: 1 }, { enabled: 'false' }, { typo: 1 }, { rollout: 101 },
    { rollout: -1 }, { rollout: 0.5 }, { include: [''] }, { include: ['a'], exclude: ['a'] },
  ]) assert.throws(() => defineFlags({ test: { ...rule, ...patch } }))
  assert.throws(() => defineFlags({ 'invalid key': rule }))
})

test('seeded rollouts replay and do not share a clock', () => {
  const a = simulation(17)
  const b = simulation(17)
  const stages = rollout(a)
  assert.equal(a.now(), 3 * 86_400_000)
  assert.equal(b.now(), 0)
  assert.deepEqual(rollout(b), stages)
  assert.notEqual(simulation(17).random(), simulation(18).random())
  assert.throws(() => a.advance(-1))
  assert.throws(() => simulation(-1))
})
