import type { ReactNode } from 'react'
import './icon.css'

/** Drawn on a 16 by 16 grid with one line weight. Add your own the same way. */
const icons = {
  company: (
    <path d="M3 13.5v-10a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v10M10 6.5h2a1 1 0 0 1 1 1v6M2 13.5h12M5.5 5.5h2M5.5 8h2M5.5 10.5h2" />
  ),
  people: (
    <path d="M6 7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM1.5 13.5c.3-2.4 2.1-3.8 4.5-3.8s4.2 1.4 4.5 3.8M10.7 2.8a2.4 2.4 0 0 1 0 4.4M12.2 10.2c1.3.6 2.1 1.7 2.3 3.3" />
  ),
  deal: <path d="M2.5 13.5v-3M6.2 13.5v-6M9.8 13.5V9M13.5 13.5v-11" />,
  task: <path d="M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12ZM5.5 8.2l1.8 1.8 3.3-3.8" />,
  tree: <path d="M6 2.5h4v3h-4zM1.8 10.5h4v3h-4zM10.2 10.5h4v3h-4zM8 5.5V8M3.8 10.5V8h8.400v2.5" />,
  records: (
    <path d="M3.5 2.5h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1ZM2.5 6.2h11M2.5 9.8h11" />
  ),
  person: (
    <path d="M8 7.5a2.7 2.7 0 1 0 0-5.4 2.7 2.7 0 0 0 0 5.4ZM2.8 14c.4-2.6 2.4-4.1 5.2-4.1s4.8 1.5 5.2 4.1" />
  ),
  key: (
    <path d="M5.2 13.5a2.7 2.7 0 1 0 0-5.4 2.7 2.7 0 0 0 0 5.4ZM7.2 8.9l6.3-6.3M10.6 5.5l2 2" />
  ),
  search: <path d="M7 11.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9ZM10.3 10.3l3.2 3.2" />,
  filter: <path d="M2 4h12M4.5 8h7M6.8 12h2.4" />,
  sort: <path d="M5 3v10M5 13l-2.5-2.5M5 13l2.5-2.5M11 13V3M11 3 8.5 5.5M11 3l2.5 2.5" />,
  plus: <path d="M8 3v10M3 8h10" />,
  close: <path d="m4 4 8 8M12 4l-8 8" />,
  menu: <path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" />,
  more: <path d="m5 6.5 3-3 3 3M5 9.5l3 3 3-3" />,
  overview: <path d="M2.5 2.5h4.5v4.5h-4.5zM9 2.5h4.5v4.5h-4.5zM2.5 9h4.5v4.5h-4.5zM9 9h4.5v4.5h-4.5z" />,
  settings: (
    <>
      <path d="M2.5 5h6.5M12.5 5h1M2.5 11h1M7 11h6.5" />
      <circle cx="10.8" cy="5" r="1.7" />
      <circle cx="5.2" cy="11" r="1.7" />
    </>
  ),
  list: <path d="M2.5 4h11M2.5 8h11M2.5 12h11" />,
  board: <path d="M2.5 3h3v10h-3zM6.600 3h3v6h-3zM10.700 3h3v8h-3z" />,
  calendar: (
    <>
      <rect x="2.5" y="3.5" width="11" height="10" rx="1" />
      <path d="M2.5 6.8h11M5.5 2v3M10.5 2v3" />
    </>
  ),
  move: <path d="M2.5 8h11M10 4.5 13.5 8 10 11.5" />,
  before: <path d="M10 3.5 5.5 8l4.5 4.5" />,
  after: <path d="M6 3.5 10.5 8 6 12.5" />,
} as const satisfies Record<string, ReactNode>
export type IconName = keyof typeof icons

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 16 16" aria-hidden="true">
      {icons[name]}
    </svg>
  )
}

/** The icon of each model. One that is not here gets a plain list. */
const ofModel: Readonly<Record<string, IconName>> = {
  Company: 'company',
  Person: 'people',
  Deal: 'deal',
  Task: 'task',
  Unit: 'tree',
  Project: 'deal',
}
export const iconOf = (model: string): IconName => ofModel[model] ?? 'records'
