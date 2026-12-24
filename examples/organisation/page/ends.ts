import { sayDate } from 'example-page/lib/days.ts'

const dayLong = 86_400_000
const lastWeek = 7
const sayDays = (count: number) => (count === 1 ? '1 day' : `${count} days`)

/** When a project that is not done has to end. `urgent` stands out, and `rest` goes on after it. */
export const sayEnd = (
  { status, endsOn }: { readonly status: string; readonly endsOn: string },
  today: string,
): { readonly urgent: string; readonly rest: string } => {
  const left = (Date.parse(endsOn) - Date.parse(today)) / dayLong
  const isFar = Math.abs(left) > 180
  const day = sayDate(endsOn, { month: 'short', day: 'numeric', ...(isFar ? { year: 'numeric' } : {}) })
  const isPlanned = status === 'planned'
  if (left < 0) {
    const late = `${sayDays(-left)} late`
    return { urgent: isPlanned ? `Not started, ${late}` : late, rest: `, was to end ${day}` }
  }
  if (left === 0) return isPlanned ? { urgent: 'Not started', rest: ', ends today' } : { urgent: 'Ends today', rest: '' }
  const first = isPlanned ? 'Not started' : `${sayDays(left)} left`
  return left <= lastWeek ? { urgent: first, rest: `, ends ${day}` } : { urgent: '', rest: `${first}, ends ${day}` }
}
