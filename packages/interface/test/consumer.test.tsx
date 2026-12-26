import { ListResults, ListScreen, ModelsContext, RowActions, type ViewProps } from '@ta-sdk/interface'
import { OperationsProvider, readModels, useList, useRefresh } from '@ta-sdk/react'
import { NoAnswer, Refused } from '@ta-sdk/rpc/client'
import { expect, it, vi } from 'vitest'
import { mount } from './mount.ts'

const task = { id: 'task_1', title: 'Order lunch', revision: 3, createdAt: '2026-01-01T00:00:00Z' }
const page = { items: [task], nextCursor: null }
const title = { type: 'text', nullable: false }
const input = { title: { ...title, required: false } }
const outline = [
  { model: 'Task', key: 'list', name: 'ListTask', kind: 'read', fields: { title } },
  { model: 'Task', key: 'finish', name: 'FinishTask', kind: 'change', sets: { done: true } },
  { model: 'Task', key: 'update', name: 'UpdateTask', kind: 'change', input },
] as const

const app = () => {
  const ListTask = Object.assign(vi.fn(async () => page), { operation: 'ListTask' })
  const FinishTask = Object.assign(vi.fn(async (_input: object) => task), { operation: 'FinishTask' })
  const UpdateTask = Object.assign(async () => task, { operation: 'UpdateTask' })
  const models = readModels(outline, { ListTask, FinishTask, UpdateTask })
  return { ListTask, FinishTask, models }
}

it('writes once, refreshes manually on conflict and checks uncertain results', async () => {
  const { models, ListTask, FinishTask } = app()
  const onDone = vi.fn()
  const Actions = () => {
    const saved = useList(models[0]!.list).items?.[0]
    if (!saved) return null
    return <RowActions model={models[0]!} record={saved} label={() => 'Complete'} onDone={onDone} />
  }
  const screen = mount(
    <OperationsProvider>
      <Actions />
    </OperationsProvider>,
  )
  try {
    await vi.waitFor(() => expect(screen.text()).toBe('Complete'))

    const pending = Promise.withResolvers<typeof task>()
    FinishTask.mockReturnValueOnce(pending.promise)
    screen.click('Complete')
    screen.click('Complete')
    expect(FinishTask).toHaveBeenCalledExactlyOnceWith({ id: task.id, revision: 3 })

    pending.reject(new Refused('FinishTask', 409, { code: 'Conflict', message: 'Conflict' }))
    await vi.waitFor(() => expect(screen.text()).toContain('Show the latest'))
    expect(ListTask).toHaveBeenCalledTimes(1)
    screen.click('Show the latest')
    await vi.waitFor(() => expect(ListTask).toHaveBeenCalledTimes(2))

    FinishTask.mockRejectedValueOnce(new NoAnswer('FinishTask', new Error('offline')))
    screen.click('Complete')
    await vi.waitFor(() => expect(screen.text()).toContain('The app did not answer'))
    expect(ListTask).toHaveBeenCalledTimes(3)
    expect(FinishTask).toHaveBeenCalledTimes(2)
    expect(onDone).not.toHaveBeenCalled()

    screen.click('Complete')
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledExactlyOnceWith(models[0]!.actions[0]))
  } finally {
    screen.leave()
  }
})

function Small(props: ViewProps) {
  return <ListResults {...props}>{(tasks) => tasks.map((item) => String(item['title']))}</ListResults>
}

it.each([false, true])('drops drafts and ignores late replies, custom %s', async (custom) => {
  const { models, ListTask } = app()
  let grants = ['ListTask', 'UpdateTask']
  let refresh: () => Promise<void>
  function Screen() {
    refresh = useRefresh()
    const views = custom ? { list: Small } : {}
    return <ListScreen of={ListTask} views={views} Form={() => <p>Secret draft</p>} />
  }
  const screen = mount(
    <OperationsProvider whoAmI={async () => ({ grants })}>
      <ModelsContext value={models}><Screen /></ModelsContext>
    </OperationsProvider>,
    '#/tasks/task_1',
  )
  try {
    await vi.waitFor(() => expect(screen.text()).toContain('Edit'))
    screen.click('Edit')
    await vi.waitFor(() => expect(screen.text()).toContain('Secret draft'))
    expect(screen.text()).toContain(task.title)

    const late = Promise.withResolvers<typeof page>()
    ListTask.mockReturnValue(late.promise)
    grants = []
    const reading = refresh!()
    await vi.waitFor(() => expect(screen.text()).toContain('discarded'))
    expect(screen.text()).not.toMatch(/Secret draft|Order lunch/)

    late.resolve(page)
    await reading
    expect(screen.text()).not.toMatch(/Secret draft|Order lunch/)
  } finally {
    screen.leave()
  }
})
