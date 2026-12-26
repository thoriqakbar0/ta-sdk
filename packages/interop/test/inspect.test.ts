import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it, expect } from '@effect/vitest'
import { mcp } from '@ta-sdk/interop/mcp'
import { Effect } from 'effect'
import * as McpProtocol from 'effect/ai/McpProtocol'
import * as McpTest from 'effect/ai/McpTest'
import { Api } from './catalog.ts'

it.effect(
  'shares only granted descriptions with the CLI and refuses write tools',
  () =>
    Effect.gen(function* () {
      const cwd = mkdtempSync(join(tmpdir(), 'ta-catalog-'))
      const cli = (...args: string[]) =>
        execFileSync(
          process.execPath,
          [join(import.meta.dirname, '../../cli/src/ta.ts'), ...args],
          { cwd, encoding: 'utf8', stdio: 'pipe' },
        )
      try {
        const grants = new Set(['RenamePage'])
        const catalog = { outline: Api.outline, grants }
        const outline = JSON.stringify(Api.outline)
        const config = `export const catalog = { outline: ${outline}, grants: new Set(["RenamePage"]) }`
        writeFileSync(join(cwd, 'ta.config.ts'), config)
        const client = yield* McpTest.makeClient(
          mcp('Developer', catalog).layer({ headers: {} }),
          {
            protocols: [McpProtocol.v2025_11_25],
          },
        )
        expect((yield* client.listTools()).tools.map((tool) => tool.name)).toEqual([
          'InspectModel',
        ])
        const result = yield* client.callTool({
          name: 'InspectModel',
          arguments: { model: 'Page' },
        })
        expect(result.structuredContent).toMatchObject({
          model: 'Page',
          operations: [{ name: 'RenamePage' }],
        })
        expect(result.structuredContent).toEqual(JSON.parse(cli('inspect', 'Page')))
        grants.clear()
        const revoked = yield* client.callTool({ name: 'InspectModel', arguments: { model: 'Page' } })
        expect(revoked.structuredContent).toEqual({ model: 'Page', operations: [] })
        for (const name of ['RenamePage', 'CreateSite', 'make:model', 'ta']) {
          yield* Effect.flip(client.callTool({ name, arguments: {} }))
        }
        expect(readdirSync(cwd)).toEqual(['ta.config.ts'])
        expect(cli('--help')).toContain('ta make:model Page')
        expect(cli('check')).toContain('checked')
        cli('make:model', 'Article')
        const source = () => readFileSync(join(cwd, 'Article.ts'), 'utf8')
        expect(source()).toContain("model('Article'")
        writeFileSync(join(cwd, 'Article.ts'), 'mine')
        expect(() => cli('make:model', 'Article')).toThrow()
        expect(source()).toBe('mine')
        expect(() => cli('make:model', '../Outside')).toThrow()
      } finally {
        rmSync(cwd, { recursive: true, force: true })
      }
    }),
  30_000,
)
