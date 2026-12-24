import { type Model, type Saved, useList, useRefresh } from '@ta-sdk/react'
import { type ReactNode, useContext, useEffect, useRef, useState } from 'react'
import type { Me } from '../lib/me.ts'
import { SettingsContext, usePageModels } from '../lib/pages.ts'
import { textOf } from '../lib/values.ts'
import { capital, labelOf, oneOf, sayRoles } from '../lib/words.ts'
import { Button } from './button.tsx'
import { LogOut } from './log-out.tsx'
import { Mark } from './mark.tsx'
import { Page } from './page.tsx'
import { RecordForm } from './record-form.tsx'
import { Refusal, TryAgain } from './refusal.tsx'
import './settings.css'

/** Every setting that works today, by whose it is: yours first, then the workspace's. */
export function Settings({ me }: { me: Me }) {
  const { person, workspace } = me
  const { settings } = usePageModels()
  return (
    <Page title="Settings">
      <div className="settings">
        {me.role === undefined && me.branches.length === 0 && <NoRole workspace={workspace.name} />}
        <Group name="You">
          <section>
            <h3>Profile</h3>
            <div className="settings-who">
              <Mark name={person.name} />
              <strong>{person.name}</strong>
            </div>
            <Facts all={[['Email', person.email], ['Role', sayRoles(me)]]} />
            <div>
              <LogOut />
            </div>
          </section>
        </Group>
        <Group name="Workspace">
          <section>
            <h3>General</h3>
            <Facts all={[['Name', workspace.name]]} />
          </section>
          {settings.map((model) => (
            <Setting key={model.name} model={model} />
          ))}
        </Group>
      </div>
    </Page>
  )
}

/** Somebody without a role gets no other page, so this one says why and what helps. */
function NoRole({ workspace }: { workspace: string }) {
  const refresh = useRefresh()
  return (
    <section className="settings-no-role">
      <h2>You have no role in {workspace}</h2>
      <p>So there is nothing to show you now. Ask the owner to give you a role, then check again.</p>
      <Button look="strong" onClick={refresh}>
        Check again
      </Button>
    </section>
  )
}

function Group({ name, children }: { name: string; children: ReactNode }) {
  return (
    <section className="settings-group" aria-label={name}>
      <h2>{name}</h2>
      <div>{children}</div>
    </section>
  )
}

function Facts({ all }: { all: ReadonlyArray<readonly [name: string, value: string]> }) {
  return (
    <dl>
      {all.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** A model that holds one record. Its form is the setting, and the first save adds the record. */
function Setting({ model }: { model: Model }) {
  const note = useContext(SettingsContext)[model.name]
  const { items, problem } = useList(model.list, { limit: 1 })
  const [saves, setSaves] = useState(0)
  const body = useRef<HTMLElement>(null)
  useEffect(() => {
    // The form is drawn anew after a save, and the keyboard stays where it was.
    if (saves > 0) body.current?.querySelector<HTMLElement>('[type=submit]')?.focus()
  }, [saves])
  const record: Saved | undefined = items?.[0]
  const change = record ? model.forms.find(({ key }) => key === 'update') : model.create
  return (
    <section ref={body}>
      <h3>{capital(oneOf(model))}</h3>
      <p className="quiet">{note}</p>
      {problem && (
        <Refusal problem={problem}>
          <TryAgain />
        </Refusal>
      )}
      {items && change && (
        <RecordForm
          key={`${record?.id} ${saves}`}
          change={change}
          record={record}
          submit="Save"
          onDone={() => setSaves((count) => count + 1)}
        />
      )}
      {items && !change && (
        <>
          <Facts
            all={model.fields.map((field) => [
              labelOf(field),
              textOf(record?.[field.name], field) || 'Not set',
            ])}
          />
          <p className="quiet">Your role may not change this.</p>
        </>
      )}
      <p role="status">{saves > 0 && 'Saved.'}</p>
    </section>
  )
}
