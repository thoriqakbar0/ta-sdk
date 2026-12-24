import { useList } from '@ta-sdk/react'
import type { SumOf } from 'example-page/lib/sums.ts'
import { crm } from './api.ts'

/** What a workspace uses until somebody chooses in Settings. */
const usual = 'USD'

interface Props {
  amount: number
  /** Said after the amount when the currency cannot be read. */
  unknown?: string
}

/** An amount in the currency of the workspace. */
export function Money({ amount, unknown = '' }: Props) {
  const { items, problem } = useList(crm.ListMoney, { limit: 1 })
  // Without an answer the currency is not known, so the amount stands without one.
  // An older answer is still in `items` then, and the currency may have changed since.
  if (problem) return amount.toLocaleString('en-US') + unknown
  if (!items) return '…'
  const currency = items[0]?.currency ?? usual
  return amount.toLocaleString('en-US', { style: 'currency', currency, maximumFractionDigits: 0 })
}

/** What deals are worth. Nobody can tell what a sum means without its currency, so it says so. */
export const worth: SumOf<typeof crm.ListDeal> = {
  field: 'amount',
  draw: (sum) => <Money amount={sum} unknown=", currency not known" />,
}
