// Shared by the local runner and the Alchemy stack. Each app owns a separate D1 database.
export const apps = ['crm', 'booking', 'organizations', 'billing', 'ai', 'jobs'] as const
export type App = (typeof apps)[number]
export const compatibilityDate = '2026-07-01'
export const queueRetries = 2
export const usesService = (app: App) => app !== 'crm' && app !== 'booking'
