import { expect, it } from 'vitest'
import { sayRoles } from '../lib/words.ts'

it('says which roles somebody has, and that some hold only in a branch', () => {
  const manager = { role: 'manager' }
  expect(sayRoles({ role: 'owner', branches: [] })).toBe('Owner')
  expect(sayRoles({ branches: [manager] })).toBe('Manager in one branch')
  expect(sayRoles({ role: 'guest', branches: [manager, { role: 'member' }, manager] })).toBe(
    'Guest, manager in 2 branches, member in one branch',
  )
  expect(sayRoles({ branches: [] })).toBe('No role')
})
