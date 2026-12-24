import { OperationsProvider } from '@ta-sdk/react'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { account } from './api.ts'
import { App } from './app.tsx'
import { ReadModels } from './components/read-models.tsx'

createRoot(document.querySelector('#app')!).render(
  <StrictMode>
    <OperationsProvider
      whoAmI={account.WhoAmI}
      logOut={account.LogOut}
      alwaysAllowed={[account.SignUp, account.LogIn]}
    >
      <ReadModels>
        <App />
      </ReadModels>
    </OperationsProvider>
  </StrictMode>,
)
