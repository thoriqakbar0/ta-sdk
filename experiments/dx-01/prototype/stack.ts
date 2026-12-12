import * as Alchemy from "alchemy"
import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"

export function appStack(name: string) {
  return Alchemy.Stack(name, {providers:Cloudflare.providers(), state:Cloudflare.state()},
    Effect.gen(function* () {
      const DB = yield* Cloudflare.D1.Database("database", {migrations:"./migrations"})
      const worker = yield* Cloudflare.Worker("app", {
        main:"./worker.ts", compatibility:{date:"2026-07-01",flags:["nodejs_compat"]},
        env:{ DB, ORIGIN:Config.String("ORIGIN"), AUTH_SECRET:Config.Redacted("AUTH_SECRET"),
          BILLING_URL:Config.String("BILLING_URL"), BILLING_KEY:Config.Redacted("BILLING_KEY") },
      })
      return { url:worker.url }
    }))
}
