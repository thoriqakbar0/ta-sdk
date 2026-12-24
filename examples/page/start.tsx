import { OperationsProvider } from '@ta-sdk/react'
import { type ReactNode, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { account } from './account.ts'
import { ReadModels } from './components/read-models.tsx'

/** Draws an app on its page. `api` is the typed client of the app, and every page is drawn from it. */
export const start = (api: object, app: ReactNode) =>
  createRoot(document.querySelector('#app')!).render(
    <StrictMode>
      <OperationsProvider
        whoAmI={account.WhoAmI}
        logOut={account.LogOut}
        alwaysAllowed={[account.SignUp, account.LogIn]}
      >
        <ReadModels api={api}>{app}</ReadModels>
      </OperationsProvider>
    </StrictMode>,
  )
