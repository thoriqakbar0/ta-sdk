import { type Change, type Model, useOffered } from '@ta-sdk/react'
import { Button } from 'example-page/components/button.tsx'
import { Dialog } from 'example-page/components/dialog.tsx'
import { Icon } from 'example-page/components/icon.tsx'
import { ByState, ByWeek, Total } from 'example-page/components/overview.tsx'
import { Page } from 'example-page/components/page.tsx'
import { RecordForm } from 'example-page/components/record-form.tsx'
import { Changes } from 'example-page/components/record-panel.tsx'
import { Together, Told } from 'example-page/components/together.tsx'
import { goInstead, goTo, linkTo, useAddress } from 'example-page/lib/address.ts'
import { withValue } from 'example-page/lib/list-query.ts'
import { useSeesAll } from 'example-page/lib/me.ts'
import { useModelOf } from 'example-page/lib/models.ts'
import { useMedia } from 'example-page/lib/width.ts'
import { capital } from 'example-page/lib/words.ts'
import { useState } from 'react'
import { organisation } from './api.ts'
import { AddHere, BranchOverview, CannotOpen, PeopleTotal, useBranches } from './branch-page.tsx'
import { unitToOpen } from './tree.ts'
import { UnitPath } from './unit-path.tsx'
import { UnitSettings } from './unit-settings.tsx'
import { sayUnits, TopUnits, UnitTree } from './unit-tree.tsx'
import { type Unit, type Units, useUnits } from './units.ts'
import './unit.css'

const page = 'units'

/** One unit, with everything below it. Without one in the address, it opens the top, or lists them. */
export function UnitPage() {
  const model = useModelOf(organisation.ListUnit)
  return model && <OpenUnit model={model} />
}

function OpenUnit({ model }: { model: Model }) {
  const { opened, query } = useAddress()
  const { units, problem } = useUnits()
  const seesAll = useSeesAll(model)
  const branches = useBranches()
  const projects = useModelOf(organisation.ListProject)
  // On a phone the name needs the whole strip.
  const hasRoom = useMedia('(min-width: 40rem)')
  const isAdding = opened === 'new'
  const id = isAdding ? query['parentId'] : opened
  const unit = units && unitToOpen(units, id)
  const isChoosing = !id && units !== undefined && units.tops.length > 1
  const isMissing = units !== undefined && !unit && !isChoosing
  const below = useOffered(model, { parentId: unit?.id })
  const mayAddProject = useOffered(projects ?? model, { unitId: unit?.id }).create !== undefined
  const isInBranch = unit !== undefined && units!.lineOf(unit.id).some((one) => branches.includes(one.id))
  // A branch is there to get things done in, so there a new project comes first.
  const hasProjectFirst = isInBranch && projects !== undefined && mayAddProject
  const mayAddUnit = unit ? below.create !== undefined : model.create !== undefined && (seesAll || isChoosing)
  const note = unit && (branches.includes(unit.id) ? 'Your branch' : capital(unit.kind))
  return (
    <Page
      title={unit?.name ?? 'Units'}
      note={hasRoom ? note : undefined}
      actions={
        hasProjectFirst ? (
          <AddHere key={unit.id} of={projects} unit={unit} look="strong" />
        ) : (
          mayAddUnit && (
            <Button look="strong" onClick={() => goTo(placeToAdd(unit))}>
              <Icon name="plus" />
              Add unit
            </Button>
          )
        )
      }
    >
      <Together>
        <Told problem={problem} />
        {!units && !problem && <p className="list-note list-loading">Loading</p>}
        {isChoosing && <TopUnits units={units} />}
        {isMissing && !seesAll && <CannotOpen units={units} />}
        {isMissing && seesAll && (
          <NoUnit isEmpty={units.tops.length === 0} mayAdd={model.create !== undefined} />
        )}
        {units && unit && (
          <OneUnit
            key={unit.id}
            model={model}
            unit={unit}
            units={units}
            isInBranch={isInBranch}
            mayAddUnit={hasProjectFirst && mayAddUnit}
            isSettings={query['show'] === 'settings'}
          />
        )}
      </Together>
      {isAdding && model.create && units && !(isMissing && !seesAll) && (
        <Dialog title="Add unit" onClose={() => goInstead({ page, opened: unit?.id })}>
          <RecordForm
            // It begins below the open unit once it is known that this person may add there.
            key={String(mayAddUnit)}
            change={model.create}
            start={unit && mayAddUnit ? { parentId: unit.id } : undefined}
            submit="Add unit"
            onDone={({ id: added }) => goInstead({ page, opened: added })}
          />
        </Dialog>
      )}
    </Page>
  )
}

const placeToAdd = (parent: Unit | undefined) => ({
  page,
  opened: 'new',
  query: withValue({}, 'parentId', parent?.id),
})

function NoUnit({ isEmpty, mayAdd }: { isEmpty: boolean; mayAdd: boolean }) {
  return (
    <div className="list-empty">
      <h2>{isEmpty ? 'No units yet' : 'This unit is not there'}</h2>
      {isEmpty && mayAdd && <p>Add the one at the top first, such as your company.</p>}
      {!isEmpty && <p>Somebody may have deleted it.</p>}
      {!isEmpty && <a href={linkTo({ page })}>Go to the top</a>}
    </div>
  )
}

interface OneUnitProps {
  model: Model
  unit: Unit
  units: Units
  /** Whether this person has a role in this unit or in one above it, and not only in the whole company. */
  isInBranch: boolean
  /** Whether to add a unit from here, when the strip above is taken. */
  mayAddUnit: boolean
  /** Whether its settings show, and not its numbers. */
  isSettings: boolean
}

function OneUnit({ model: seen, unit, units, isInBranch, mayAddUnit, isSettings }: OneUnitProps) {
  const model = useOffered(seen, unit)
  const people = useModelOf(organisation.ListPerson)
  const [editing, setEditing] = useState<Change>()
  const line = units.lineOf(unit.id)
  const query = withValue({}, 'show', isSettings ? 'settings' : undefined)
  // The settings have a form for each, on their own tab.
  const itself = { ...model, forms: model.forms.filter(({ key }) => key === 'update') }
  const goUp = () => goInstead({ page, opened: unit.parentId ?? undefined })
  return (
    <>
      {line.length > 1 && (
        <UnitPath line={line} linkFor={({ id }) => linkTo({ page, opened: id, query })} />
      )}
      <div className="list-tools">
        <nav className="tabs" aria-label={`About ${unit.name}`}>
          <a href={linkTo({ page, opened: unit.id })} aria-current={!isSettings || undefined}>
            Overview
          </a>
          <a
            href={linkTo({ page, opened: unit.id, query: { show: 'settings' } })}
            aria-current={isSettings || undefined}
          >
            Settings
          </a>
        </nav>
        <div className="list-menus">
          {isInBranch && <AddHere of={people} unit={unit} />}
          {mayAddUnit && <Button onClick={() => goTo(placeToAdd(unit))}>Add unit</Button>}
          <Changes model={itself} record={unit} applies={undefined} onFill={setEditing} onDeleted={goUp} />
        </div>
      </div>
      {isSettings && <UnitSettings model={model} unit={unit} units={units} />}
      {!isSettings && isInBranch && <BranchOverview unit={unit} units={units} />}
      {!isSettings && !isInBranch && <UnitNumbers unit={unit} units={units} />}
      {editing && (
        <Dialog title={`Edit ${unit.name}`} onClose={() => setEditing(undefined)}>
          <RecordForm change={editing} record={unit} submit="Save" onDone={() => setEditing(undefined)} />
        </Dialog>
      )}
    </>
  )
}

/** Every number covers the unit and all below it, and leads to the records behind it. */
function UnitNumbers({ unit, units }: { unit: Unit; units: Units }) {
  const below = units.below(unit.id).length
  const only = { query: { unitId: unit.id }, name: `in ${unit.name}` }
  const covered = below === 0 ? unit.name : `${unit.name} and the ${sayUnits(below)} below it`
  return (
    <div className="overview">
      <p className="quiet">These numbers cover {covered}.</p>
      <div className="overview-numbers">
        <Total of={organisation.ListProject} only={only} />
        <PeopleTotal unit={unit} units={units} only={only} />
      </div>
      <div className="overview-charts">
        <UnitTree unit={unit} units={units} />
        <ByState of={organisation.ListProject} only={only} />
        <ByWeek of={organisation.ListProject} only={only} />
      </div>
    </div>
  )
}
