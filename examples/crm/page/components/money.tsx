import { useList } from '@ta-sdk/react'
import { crm } from '../api.ts'

/** What a workspace uses until somebody chooses in Settings. */
const usual = 'USD'

/** An amount in the currency of the workspace. */
export function Money({ amount }: { amount: number }) {
  const { items, problem } = useList(crm.ListMoney, { limit: 1 })
  // Without an answer the currency is not known, so the amount stands without one.
  if (!items) return problem ? amount.toLocaleString('en-US') : '…'
  const currency = items[0]?.currency ?? usual
  return amount.toLocaleString('en-US', { style: 'currency', currency, maximumFractionDigits: 0 })
}
