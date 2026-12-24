import type { CSSProperties } from 'react'
import './mark.css'

/** The first letter of a name in its own colour. The same name always gets the same one. */
export function Mark({ name }: { name: string }) {
  const hue = [...name].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)!) % 360, 7)
  return (
    <span className="mark" style={{ '--hue': hue } as CSSProperties} aria-hidden="true">
      {[...name.trim()][0]?.toUpperCase()}
    </span>
  )
}
