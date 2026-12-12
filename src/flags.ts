import * as Schema from 'effect/Schema'

const identity = Schema.NonEmptyString.check(Schema.isTrimmed())
const rule = Schema.Struct({
  scope: Schema.Literals(['user', 'workspace']),
  enabled: Schema.Boolean,
  rollout: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 100 }))),
  include: Schema.optionalKey(Schema.Array(identity)),
  exclude: Schema.optionalKey(Schema.Array(identity)),
})

export type FlagRule = typeof rule.Type
export type FlagTarget = { workspaceId?: string; userId?: string }
export type FlagDecision = {
  enabled: boolean
  reason: 'unknown' | 'disabled' | 'missing-target' | 'excluded' | 'included' | 'rollout'
  bucket?: number
}

const decode = Schema.decodeUnknownSync(rule, { onExcessProperty: 'error' })
const utf8 = new TextEncoder()

// Bucket contract v1. Only changing name, scope or target should reshuffle a rollout.
function bucket(name: string, scope: string, id: string) {
  let hash = 2166136261
  for (const byte of utf8.encode(JSON.stringify([name, scope, id]))) {
    hash = Math.imul(hash ^ byte, 16777619)
  }
  return (hash >>> 0) % 100
}

export function defineFlags<const K extends string>(config: Record<K, unknown>) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) throw Error('Expected a flag map')
  const rules = new Map<string, FlagRule>()
  for (const [key, value] of Object.entries(config)) {
    if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(key)) throw Error('Invalid flag name: ' + key)
    const parsed = decode(value)
    const excluded = new Set(parsed.exclude)
    if (parsed.include?.some(id => excluded.has(id))) throw Error('Conflicting targets for ' + key)
    rules.set(key, parsed)
  }

  function explain(name: K, target: FlagTarget): FlagDecision {
    const flag = rules.get(name)
    if (!flag) return { enabled: false, reason: 'unknown' }
    if (!flag.enabled) return { enabled: false, reason: 'disabled' }
    const id = flag.scope === 'workspace' ? target.workspaceId : target.userId
    if (typeof id !== 'string' || !id || id.trim() !== id) return { enabled: false, reason: 'missing-target' }
    if (flag.exclude?.includes(id)) return { enabled: false, reason: 'excluded' }
    if (flag.include?.includes(id)) return { enabled: true, reason: 'included' }
    const slot = bucket(name, flag.scope, id)
    return { enabled: slot < (flag.rollout ?? 100), reason: 'rollout', bucket: slot }
  }

  return {
    explain,
    enabled: (name: K, target: FlagTarget) => explain(name, target).enabled,
  }
}
