import { type ReactNode, useContext } from 'react'
import { NoticeContext } from '../lib/pages.ts'
import './page.css'

interface Props {
  title: string
  /** Beside the title, such as how many there are. */
  note?: string | undefined
  /** What you can do here, on the right. */
  actions?: ReactNode
  /** Beside the page, such as one open record. */
  side?: ReactNode
  children: ReactNode
}

/** The frame every page shares: a strip with its name, and the page under it. */
export function Page({ title, note, actions, side, children }: Props) {
  const notice = useContext(NoticeContext)
  return (
    <div className="page">
      <title>{title}</title>
      <div className="page-main">
        <header className="page-strip">
          <h1>{title}</h1>
          <span className="quiet">{note}</span>
          <div className="page-actions">{actions}</div>
        </header>
        <div className="page-body">
          {notice && (
            <p className="page-notice" role="status">
              {notice}
            </p>
          )}
          {children}
        </div>
      </div>
      {side}
    </div>
  )
}
