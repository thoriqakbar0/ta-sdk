import type { Model } from '@ta-sdk/react'
import { type KeyboardEvent, useMemo, useState } from 'react'
import { type Findable, matching, newestOfEach, pagesAndActions, useFindable } from '../lib/find.ts'
import { Dialog } from './dialog.tsx'
import { Icon, type IconName, iconOf } from './icon.tsx'
import './find.css'

const iconFor = ({ kind, model }: Findable): IconName => {
  if (kind === 'action') return 'plus'
  return model === undefined ? 'person' : iconOf(model)
}

/** Finds a page, a record or something to add by its name. Ctrl K opens it from anywhere. */
export function Find({ models, onClose }: { models: ReadonlyArray<Model>; onClose: () => void }) {
  const [text, setText] = useState('')
  const [chosen, setChosen] = useState(0)
  const { records, hasMore, isReading, problem } = useFindable(models)
  const fixed = useMemo(() => pagesAndActions(models), [models])
  const found = matching([...fixed, ...records], text)

  const open = (one: Findable | undefined) => {
    if (!one) return
    location.hash = one.link
    onClose()
  }
  const press = (event: KeyboardEvent) => {
    if (event.key === 'Enter') {
      // Without this, the same key press also clicks the first button of the record that opens.
      event.preventDefault()
      return open(found[chosen])
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (!step || found.length === 0) return
    event.preventDefault()
    setChosen((now) => (now + step + found.length) % found.length)
  }
  return (
    <Dialog title="Find" look="find" onClose={onClose}>
      <input
        className="find-input"
        role="combobox"
        aria-expanded="true"
        aria-controls="found"
        aria-activedescendant={found[chosen] && `found-${chosen}`}
        aria-label="Find a page or a record"
        placeholder="Find a page or a record"
        autoComplete="off"
        value={text}
        onChange={({ target }) => {
          setText(target.value)
          setChosen(0)
        }}
        onKeyDown={press}
      />
      <ul id="found" className="found" role="listbox" aria-label="Found">
        {found.map((one, at) => (
          <li
            key={one.link}
            id={`found-${at}`}
            role="option"
            aria-selected={at === chosen}
            onPointerMove={() => setChosen(at)}
            onClick={() => open(one)}
          >
            <Icon name={iconFor(one)} />
            <span>{one.name}</span>
            <small>{one.kind}</small>
          </li>
        ))}
      </ul>
      {found.length === 0 && (
        <p className="find-note">{isReading ? 'Looking' : 'Nothing is called that.'}</p>
      )}
      {hasMore && <p className="find-note">It looks through the newest {newestOfEach} of each kind.</p>}
      {problem && <p className="find-note">The records could not be read. {problem.message}</p>}
    </Dialog>
  )
}
