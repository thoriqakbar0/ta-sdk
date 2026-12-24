import { type Problem, problemFrom, type Saved, useRefresh } from '@ta-sdk/react'
import { useState } from 'react'
import type { Move } from './moves.ts'

type ById<T> = Readonly<Record<string, T>>

const without = <T>(all: ById<T>, id: string): ById<T> => {
  const { [id]: _, ...others } = all
  return others
}

/** A record on its way to another state, before the app has said yes. */
interface Moving {
  readonly record: Saved
  readonly to: string | null
}

interface Refused {
  readonly record: Saved
  readonly problem: Problem
}

/** Runs moves, each record by itself, and keeps what was refused until somebody closes it. */
export const useMoving = (onMoved: (saved: Saved) => void) => {
  const refresh = useRefresh()
  const [moving, setMoving] = useState<ById<Moving>>({})
  const [refused, setRefused] = useState<ById<Refused>>({})
  const forgive = (id: string) => setRefused((all) => without(all, id))

  const move = async (record: Saved, { action, to }: Move) => {
    const { id } = record
    forgive(id)
    setMoving((all) => ({ ...all, [id]: { record, to } }))
    try {
      const saved = (await action.operation(action.inputFrom({}, record))) as Saved
      // It stays where it was put until the lists say the same.
      await refresh()
      onMoved(saved)
    } catch (error) {
      const problem = problemFrom(error)
      setRefused((all) => ({ ...all, [id]: { record, problem } }))
      // What is on the screen may be old, or the change went through and only the answer got lost.
      void refresh()
    } finally {
      setMoving((all) => without(all, id))
    }
  }

  /** The records of one state, as they are once every move on its way has worked. */
  const placed = (records: ReadonlyArray<Saved>, state: string | null) => {
    const staying = records.filter(({ id }) => !moving[id] || moving[id].to === state)
    const here = new Set(staying.map(({ id }) => id))
    const arriving = Object.values(moving).filter(({ to, record }) => to === state && !here.has(record.id))
    return [...arriving.map(({ record }) => record), ...staying]
  }
  return { move, placed, isMoving: (id: string) => id in moving, refused, forgive }
}
