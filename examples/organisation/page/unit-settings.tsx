import type { Change, Field, Model } from '@ta-sdk/react'
import { ActionButton } from 'example-page/components/action-button.tsx'
import { Button } from 'example-page/components/button.tsx'
import { Dialog } from 'example-page/components/dialog.tsx'
import { RecordForm } from 'example-page/components/record-form.tsx'
import { linkTo } from 'example-page/lib/address.ts'
import { textOf } from 'example-page/lib/values.ts'
import { labelOf } from 'example-page/lib/words.ts'
import { useState } from 'react'
import { goesOnAbove, inForce } from './in-force.ts'
import type { Unit, Units } from './units.ts'

/** The settings of a unit, and what to say about each. */
const notes = {
  currency: 'What budgets are written in. Choosing another one converts nothing.',
  holidayDays: 'Paid days off in a year.',
  remoteWork: 'Whether people may work from home.',
} as const satisfies Partial<Record<keyof Unit, string>>
type SettingName = keyof typeof notes

interface Props {
  model: Model
  unit: Unit
  units: Units
}

/** What holds in this unit, who decided it, and a way to decide it here. */
export function UnitSettings({ model, unit, units }: Props) {
  // Only for a role that may set them. The others read them.
  const configure = model.forms.find(({ key }) => key === 'configure')
  const settings = model.fields.filter((field) => field.name in notes)
  return (
    <ul className="unit-settings">
      {settings.map((field) => (
        <li key={field.name}>
          <Setting
            field={field}
            name={field.name as SettingName}
            unit={unit}
            units={units}
            configure={configure}
          />
        </li>
      ))}
    </ul>
  )
}

interface SettingProps extends Omit<Props, 'model'> {
  field: Field
  name: SettingName
  configure: Change | undefined
}

function Setting({ field, name, unit, units, configure }: SettingProps) {
  const line = units.lineOf(unit.id)
  const now = inForce(line, name)
  const above = inForce(line.slice(1), name)
  const isOwn = unit[name] !== null
  const isAbove = !now && goesOnAbove(line)
  const say = (value: unknown) => textOf(value, field)
  return (
    <section className="unit-setting">
      <div>
        <h2>{labelOf(field)}</h2>
        <p className="quiet">{notes[name]}</p>
      </div>
      <div>
        <strong>{now ? say(now.value) : isAbove ? 'Set above your branch' : 'Not set'}</strong>
        <p className="quiet">
          {isOwn && 'Set here'}
          {isOwn && above && <>. {above.from.name} has {say(above.value)}</>}
          {!isOwn && now && <>Follows <UnitLink unit={now.from} /></>}
          {isAbove && 'You cannot see its value here'}
          {!now && !isAbove && line.length > 1 && 'No unit above has set it either'}
        </p>
        <SetBelow name={name} unit={unit} units={units} />
      </div>
      {configure && (
        <Decide
          configure={configure}
          name={name}
          label={labelOf(field)}
          unit={unit}
          value={now?.value}
          hasAbove={unit.parentId !== null}
        />
      )}
    </section>
  )
}

const UnitLink = ({ unit }: { unit: Unit }) => (
  <a href={linkTo({ page: 'units', opened: unit.id, query: { show: 'settings' } })}>{unit.name}</a>
)

const mostNamed = 3

/** Units below that do not follow, because a change here does not reach them. */
function SetBelow({ name, unit, units }: Pick<SettingProps, 'name' | 'unit' | 'units'>) {
  const others = units.below(unit.id).filter((one) => one[name] !== null)
  if (others.length === 0) return null
  const more = others.length - mostNamed
  return (
    <p className="quiet">
      Set apart below, in{' '}
      {others.slice(0, mostNamed).map((one, at) => (
        <span key={one.id}>
          {at > 0 && ', '}
          <UnitLink unit={one} />
        </span>
      ))}
      {more > 0 && ` and ${more} more`}
    </p>
  )
}

interface DecideProps {
  configure: Change
  name: SettingName
  label: string
  unit: Unit
  /** What is in force now, which the form starts from. */
  value: unknown
  hasAbove: boolean
}

function Decide({ configure, name, label, unit, value, hasAbove }: DecideProps) {
  const [isOpen, setOpen] = useState(false)
  const isOwn = unit[name] !== null
  // The action takes every setting. This form is about one, which has to be filled in.
  const setOne: Change = {
    ...configure,
    inputs: configure.inputs
      .filter((input) => input.name === name)
      .map((input) => ({ ...input, required: true, nullable: false })),
  }
  const follow: Change = {
    ...configure,
    inputFrom: (_values, record) => configure.inputFrom({ [name]: null }, record),
  }
  return (
    <div className="unit-decide">
      <Button aria-label={`${isOwn ? 'Change' : 'Set here'}: ${label}`} onClick={() => setOpen(true)}>
        {isOwn ? 'Change' : 'Set it here'}
      </Button>
      {isOwn && (
        <ActionButton action={follow} record={unit}>
          {hasAbove ? 'Follow again' : 'Clear it'}
        </ActionButton>
      )}
      {isOpen && (
        <Dialog title={`${label} in ${unit.name}`} onClose={() => setOpen(false)}>
          <RecordForm
            change={setOne}
            record={unit}
            start={{ [name]: value }}
            submit="Save"
            onDone={() => setOpen(false)}
          />
        </Dialog>
      )}
    </div>
  )
}
