import { toSay } from '@ta-sdk/interface/parts'
import type { Problem } from '@ta-sdk/react'
import { expect, it } from 'vitest'

const offline = (): Problem => ({
  code: 'NoAnswer',
  message: 'The app did not answer.',
  next: 'Check your connection.',
  fields: {},
})

it('says a problem once, however many parts of a page have it', () => {
  const eight = Array.from({ length: 8 }, offline)
  expect(toSay(eight)).toEqual([offline()])
  const denied: Problem = { ...offline(), code: 'AccessDenied', message: 'You may not run this operation.' }
  expect(toSay([undefined, ...eight, denied, undefined])).toEqual([offline(), denied])
  expect(toSay([undefined])).toEqual([])
})
