import { capital } from '../lib/words.ts'
import './state.css'

/** What a state means, by its word. The colour only repeats it, so an unknown word is simply grey. */
const tones: Readonly<Record<string, 'good' | 'bad' | 'now'>> = {
  won: 'good',
  done: 'good',
  paid: 'good',
  active: 'good',
  lost: 'bad',
  failed: 'bad',
  overdue: 'bad',
  proposal: 'now',
  open: 'now',
  'in progress': 'now',
}

export const toneOf = (value: unknown) => tones[String(value)]

/** Where a record stands, such as won. */
export function State({ value }: { value: string }) {
  return (
    <span className="state" data-tone={toneOf(value)}>
      {capital(value)}
    </span>
  )
}
