import { type Change, type ItemOf, type Model, useList, useOffered } from '@ta-sdk/react'
import { Button } from 'example-page/components/button.tsx'
import { Dialog } from 'example-page/components/dialog.tsx'
import { Icon } from 'example-page/components/icon.tsx'
import { ByState, type Part, Total } from 'example-page/components/overview.tsx'
import { Page } from 'example-page/components/page.tsx'
import { RecordForm } from 'example-page/components/record-form.tsx'
import { RowActions } from 'example-page/components/row-actions.tsx'
import { State } from 'example-page/components/state.tsx'
import { linkTo, useAddress } from 'example-page/lib/address.ts'
import { useStateCounts } from 'example-page/lib/counts.ts'
import { today } from 'example-page/lib/days.ts'
import { useMe, useSeesAll } from 'example-page/lib/me.ts'
import { useModelOf } from 'example-page/lib/models.ts'
import { useTold } from 'example-page/lib/problems.ts'
import { oneOf } from 'example-page/lib/words.ts'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { organisation } from './api.ts'
import { sayEnd } from './ends.ts'
import { UnitTree } from './unit-tree.tsx'
import { type Unit, type Units, useUnits } from './units.ts'

type Project = ItemOf<typeof organisation.ListProject>

/** The IDs of the units in which this person has a role of their own. */
export const useBranches = (): ReadonlyArray<string> => {
  const session = useMe()
  return session.status === 'loggedIn' ? session.me.branches.map(({ within }) => within) : []
}

/** How many people work in a unit and below it. Somebody who may not see them would read here that there are none. */
export function PeopleTotal({ unit, units, only }: { unit: Unit; units: Units; only: Part<{ unitId: Unit['id'] }> }) {
  const session = useMe()
  const line: ReadonlyArray<string> = units.lineOf(unit.id).map(({ id }) => id)
  const { operation } = organisation.ListPerson
  const seesPeople =
    session.status !== 'loggedIn' ||
    session.me.grants.includes(operation) ||
    session.me.branches.some(({ within, grants }) => line.includes(within) && grants.includes(operation))
  return seesPeople && <Total of={organisation.ListPerson} only={only} />
}

/** The first page of somebody who manages a branch: what to do next, and then how the branch stands. */
export function BranchOverview({ unit, units }: { unit: Unit; units: Units }) {
  const only = { query: { unitId: unit.id }, name: `in ${unit.name}` }
  return (
    <div className="overview">
      <ToDo unit={unit} units={units} />
      <div className="overview-numbers">
        <Total of={organisation.ListProject} only={only} />
        <PeopleTotal unit={unit} units={units} only={only} />
      </div>
      <div className="overview-charts">
        <UnitTree unit={unit} units={units} />
        <ByState of={organisation.ListProject} only={only} />
      </div>
    </div>
  )
}

function ToDo(props: { unit: Unit; units: Units }) {
  const model = useModelOf(organisation.ListProject)
  return model && <UnfinishedProjects model={model} {...props} />
}

const shownAtFirst = 6

function UnfinishedProjects({ model, unit, units }: { model: Model; unit: Unit; units: Units }) {
  const inUnit = { unitId: { within: unit.id } }
  const { items, problem, hasMore, more } = useList(organisation.ListProject, {
    where: { ...inUnit, status: { oneOf: ['planned', 'active'] } },
    orderBy: { endsOn: 'asc' },
    limit: shownAtFirst,
  })
  const counts = useStateCounts(model, inUnit)
  useTold(problem)
  const [last, setLast] = useState<{ project: Project; action: Change }>()
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    // The button that was pressed is gone, so the keyboard goes on at the project, or at the top.
    if (last) (document.getElementById(last.project.id) ?? heading.current)?.focus()
  }, [last])
  const open = (counts.in('planned') ?? 0) + (counts.in('active') ?? 0)
  return (
    <section className="chart to-do">
      <h2 ref={heading} tabIndex={-1}>
        What needs doing
      </h2>
      {!items && <p className="quiet list-loading">{problem ? 'Not read' : 'Loading'}</p>}
      {items && <p className="quiet">{sayOpen(items.length === 0 ? 0 : Math.max(open, items.length), counts.all)}</p>}
      <p role="status">
        {last && (
          <>
            {last.project.title} is {last.action.key === 'finish' ? 'done' : 'started'}.{' '}
            {last.action.key === 'finish' && <a href={linkToProject(last.project)}>Open it</a>}
          </>
        )}
      </p>
      <ul>
        {items?.map((project) => (
          <li key={project.id}>
            <div>
              <a id={project.id} href={linkToProject(project)}>
                {project.title}
              </a>
              <span className="quiet">{units.get(project.unitId)?.name}</span>
            </div>
            <Ends project={project} />
            <State value={project.status} />
            <div className="to-do-next">
              <RowActions
                model={model}
                record={project}
                applies={isNext}
                onDone={(action) => setLast({ project, action })}
              />
            </div>
          </li>
        ))}
      </ul>
      {hasMore && <Button onClick={more}>Show more projects</Button>}
    </section>
  )
}

const linkToProject = ({ id }: Project) => linkTo({ page: 'projects', opened: id })

const sayOpen = (open: number, all: number | undefined) => {
  if (open === 0) return all === 0 ? 'There are no projects here yet.' : 'Nothing. Every project here is done.'
  if (open === 1) return '1 project is not done yet.'
  return `${open.toLocaleString('en-US')} projects are not done yet. The first to end is on top.`
}

/** One step at a time: a planned project starts, and an active one finishes. */
const isNext = (action: string, { status }: Project) => action === (status === 'planned' ? 'start' : 'finish')

function Ends({ project }: { project: Project }) {
  const { urgent, rest } = sayEnd(project, today())
  return (
    <span className="to-do-end">
      {urgent && <strong>{urgent}</strong>}
      {rest}
    </span>
  )
}

/** Adds a record in one unit without leaving its page. It shows nothing to somebody who may not. */
export function AddHere({ of, unit, look }: { of: Model | undefined; unit: Unit; look?: 'strong' }) {
  return of && <AddOne model={of} unit={unit} look={look} />
}

function AddOne({ model, unit, look = 'plain' }: { model: Model; unit: Unit; look?: 'plain' | 'strong' | undefined }) {
  const { create } = useOffered(model, { unitId: unit.id })
  const [isOpen, setOpen] = useState(false)
  if (!create) return null
  const name = `Add ${oneOf(model)}`
  const close = () => setOpen(false)
  return (
    <>
      <Button look={look} onClick={() => setOpen(true)}>
        {look === 'strong' && <Icon name="plus" />}
        {name}
      </Button>
      {isOpen && (
        <Dialog title={name} onClose={close}>
          <RecordForm change={create} start={{ unitId: unit.id }} submit={name} onDone={close} />
        </Dialog>
      )}
    </>
  )
}

/** For an old link to a unit that is gone or outside the branch. Which of the two it is, nobody tells. */
export function CannotOpen({ units }: { units: Units }) {
  const [branch, ...others] = units.tops
  if (!branch) {
    return (
      <div className="list-empty">
        <h2>Your branch is not there</h2>
        <p>It may have been deleted. Ask the owner to give you another one.</p>
      </div>
    )
  }
  const several = others.length > 0
  return (
    <div className="list-empty">
      <h2>You can't open this page</h2>
      <p>It may have been deleted, or it may be outside your {several ? 'branches' : 'branch'}.</p>
      <a className="button" data-look="strong" href={linkTo({ page: 'units', opened: several ? undefined : branch.id })}>
        Go to {several ? 'your branches' : branch.name}
      </a>
    </div>
  )
}

/** Goes around a list. An address with a unit that a branch manager may not see gets no list at all. */
export function InBranch({ title, children }: { title: string; children: ReactNode }) {
  const model = useModelOf(organisation.ListUnit)
  if (!model) return children
  return (
    <OnlyVisible model={model} title={title}>
      {children}
    </OnlyVisible>
  )
}

function OnlyVisible({ model, title, children }: { model: Model; title: string; children: ReactNode }) {
  const { unitId } = useAddress().query
  const { units } = useUnits()
  const seesAll = useSeesAll(model)
  if (seesAll || !unitId || !units || units.get(unitId)) return children
  return (
    <Page title={title}>
      <CannotOpen units={units} />
    </Page>
  )
}
