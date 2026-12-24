import type { Model } from '@ta-sdk/react'
import { type ReactNode, useCallback, useEffect, useState } from 'react'
import { loadModels } from '../api.ts'
import { ModelsContext } from '../lib/models.ts'
import { Button } from './button.tsx'
import { Refusal } from './refusal.tsx'
import './enter.css'

const problem = {
  code: undefined,
  message: 'The app could not be loaded.',
  next: 'Check your connection, then try again.',
  fields: {},
}

/** Reads what the app has to show, once, before anything is drawn from it. */
export function ReadModels({ children }: { children: ReactNode }) {
  const [models, setModels] = useState<ReadonlyArray<Model>>()
  const [hasFailed, setFailed] = useState(false)
  const read = useCallback(async () => {
    setFailed(false)
    try {
      setModels(await loadModels())
    } catch (cause) {
      // The person gets words, and whoever looks into it gets the reason.
      console.error(cause)
      setFailed(true)
    }
  }, [])
  useEffect(() => void read(), [read])

  if (models) return <ModelsContext value={models}>{children}</ModelsContext>
  if (!hasFailed) return null
  return (
    <main className="enter">
      <Refusal problem={problem}>
        <Button onClick={read}>Try again</Button>
      </Refusal>
    </main>
  )
}
