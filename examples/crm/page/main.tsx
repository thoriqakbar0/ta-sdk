import { OperationsProvider } from '@ta-sdk/react'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { account } from './api.ts'
import { App } from './app.tsx'

createRoot(document.querySelector('#app')!).render(
  <StrictMode>
    <OperationsProvider
      whoAmI={account.WhoAmI}
      alwaysAllowed={[account.SignUp, account.LogIn, account.LogOut]}
    >
      <App />
    </OperationsProvider>
  </StrictMode>,
)
