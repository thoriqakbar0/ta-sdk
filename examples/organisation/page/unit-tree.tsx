import { Icon } from 'example-page/components/icon.tsx'
import { linkTo } from 'example-page/lib/address.ts'
import { useState } from 'react'
import { goesOnAbove } from './in-force.ts'
import type { Unit, Units } from './units.ts'

export const sayUnits = (count: number) =>
  count === 1 ? '1 unit' : `${count.toLocaleString('en-US')} units`

/** What is below a unit. Each level opens on its own, and a name goes to that unit. */
export function UnitTree({ unit, units }: { unit: Unit; units: Units }) {
  const below = units.below(unit.id).length
  return (
    <section className="chart">
      <h2>Below {unit.name}</h2>
      <p className="quiet">{below === 0 ? 'Nothing is below it yet' : sayUnits(below)}</p>
      <Level of={units.childrenOf(unit.id)} units={units} />
    </section>
  )
}

/** Several units may have nothing above them, such as the companies of one owner, or the branches of a manager. */
export function TopUnits({ units }: { units: Units }) {
  return (
    <section className="chart unit-tops">
      <h2>{units.tops.some((unit) => goesOnAbove([unit])) ? 'Your branches' : 'At the top'}</h2>
      <p className="quiet">Choose one to see its numbers and settings</p>
      <Level of={units.tops} units={units} />
    </section>
  )
}

function Level({ of, units }: { of: ReadonlyArray<Unit>; units: Units }) {
  if (of.length === 0) return null
  return (
    <ul className="unit-tree">
      {of.map((unit) => (
        <Row key={unit.id} unit={unit} units={units} />
      ))}
    </ul>
  )
}

function Row({ unit, units }: { unit: Unit; units: Units }) {
  const [isOpen, setOpen] = useState(false)
  const children = units.childrenOf(unit.id)
  const below = units.below(unit.id).length
  return (
    <li>
      <div className="unit-row">
        {children.length > 0 && (
          <button
            type="button"
            aria-expanded={isOpen}
            aria-label={`Show what is below ${unit.name}`}
            onClick={() => setOpen(!isOpen)}
          >
            <Icon name="after" />
          </button>
        )}
        <a href={linkTo({ page: 'units', opened: unit.id })}>{unit.name}</a>
        <span className="quiet">
          {unit.kind}
          {below > 0 && <span className="unit-count">, {sayUnits(below)} below</span>}
        </span>
      </div>
      {isOpen && <Level of={children} units={units} />}
    </li>
  )
}
