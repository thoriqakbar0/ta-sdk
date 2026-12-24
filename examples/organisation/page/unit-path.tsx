import { useAddress, linkTo } from 'example-page/lib/address.ts'
import { withValue } from 'example-page/lib/list-query.ts'
import { type Unit, useUnits } from './units.ts'

interface Props {
  /** The unit itself, then each one above it. */
  line: ReadonlyArray<Unit>
  linkFor: (unit: Unit) => string
}

/** The way down to a unit, from the top. Each level above it is a link. */
export function UnitPath({ line, linkFor }: Props) {
  const [last, ...above] = line
  return (
    <nav className="unit-path" aria-label="Way down to this unit">
      <ol>
        {above.toReversed().map((unit) => (
          <li key={unit.id}>
            <a href={linkFor(unit)}>{unit.name}</a>
          </li>
        ))}
        <li aria-current="page">{last?.name}</li>
      </ol>
    </nav>
  )
}

/** Stands above a list, and says which branch it covers. A click on a level above widens it. */
export function BranchPath({ page }: { page: string }) {
  const { query } = useAddress()
  const { units } = useUnits()
  const { unitId } = query
  if (!unitId || !units) return null
  const line = units.lineOf(unitId)
  const [unit] = line
  if (!unit) return <p className="list-note">This unit is not there. Somebody may have deleted it.</p>
  return (
    <div className="branch">
      <UnitPath line={line} linkFor={({ id }) => linkTo({ page, query: withValue(query, 'unitId', id) })} />
      <p className="quiet">
        All of {unit.name}, with every unit below it.{' '}
        <a href={linkTo({ page: 'units', opened: unit.id })}>Open {unit.name}</a>
      </p>
    </div>
  )
}
