import * as Context from 'effect/Context'
import { withBindings, type WorkerBindings } from 'ta-sdk/effect'
export * from 'ta-sdk/effect'

type PaymentBindings = { ORIGIN: string; BILLING_URL: string; BILLING_KEY: string }
export class Billing extends Context.Service<Billing, PaymentBindings>()('trial/Billing') {}

export const createApp = withBindings((env: WorkerBindings & PaymentBindings) =>
  Context.make(Billing, { ORIGIN: env.ORIGIN, BILLING_URL: env.BILLING_URL, BILLING_KEY: env.BILLING_KEY }),
)
