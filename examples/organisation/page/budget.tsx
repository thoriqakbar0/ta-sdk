import type { ItemOf } from '@ta-sdk/react'
import { sayNumber } from 'example-page/lib/values.ts'
import type { organisation } from './api.ts'
import { inForce } from './in-force.ts'
import { useUnits } from './units.ts'

type Project = ItemOf<typeof organisation.ListProject>

/** A budget in the currency of its unit, which may come from any level above. */
export function Budget({ project: { budget, unitId } }: { project: Project }) {
  const { units } = useUnits()
  const currency = units && inForce(units.lineOf(unitId), 'currency')
  if (!currency) return sayNumber(budget)
  return budget.toLocaleString('en-US', {
    style: 'currency',
    currency: currency.value,
    maximumFractionDigits: 0,
  })
}
