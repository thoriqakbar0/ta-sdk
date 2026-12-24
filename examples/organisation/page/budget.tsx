import type { ItemOf } from '@ta-sdk/react'
import { sayNumber } from 'example-page/lib/values.ts'
import type { organisation } from './api.ts'
import { goesOnAbove, inForce } from './in-force.ts'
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

/** Says why some budgets are bare numbers, to somebody who cannot see the unit that set their currency. */
export function NoCurrency() {
  const { units } = useUnits()
  const isAbove = units?.tops.some((unit) => goesOnAbove([unit]) && unit.currency === null)
  return isAbove && <p className="quiet no-currency">Budgets without a currency use the one set above your branch.</p>
}
