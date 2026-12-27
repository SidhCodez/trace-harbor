import { readFile, writeFile } from 'node:fs/promises'
import { compile } from 'json-schema-to-typescript'
const schema = JSON.parse(await readFile(new URL('../packages/contracts/schema.json', import.meta.url), 'utf8'))
const output = await compile(schema, 'RepositorySnapshot', {
  bannerComment: '/* Generated from packages/contracts/schema.json. Run npm run contracts:generate. */',
  unreachableDefinitions: true,
  additionalProperties: false,
})
const target = new URL('../packages/contracts/src/generated.ts', import.meta.url)
if (process.argv.includes('--check')) {
  if (await readFile(target, 'utf8') !== output) throw new Error('Generated contracts are stale: run npm run contracts:generate')
} else await writeFile(target, output)

const healthTarget = new URL('../packages/contracts/health.schema.json', import.meta.url)
const health = JSON.stringify({ $schema: schema.$schema, title: 'HealthResponse', ...schema.$defs.HealthResponse }, null, 2) + '\n'
if (process.argv.includes('--check')) {
  if (await readFile(healthTarget, 'utf8') !== health) throw new Error('Health schema is stale')
} else await writeFile(healthTarget, health)

// The same admission rule is consumed by the API/worker and browser.
const urlRule = schema.$defs.AnalyzeRequest.properties.url
const validationTarget = new URL('../packages/contracts/src/validation.ts', import.meta.url)
const validation = `/* Generated from packages/contracts/schema.json. Do not edit. */
const repositoryPattern = new RegExp(${JSON.stringify(urlRule.pattern)})
export function isPublicRepositoryUrl(value: string): boolean {
  return value.length <= ${urlRule.maxLength} && repositoryPattern.test(value)
}
`
if (process.argv.includes('--check')) {
  if (await readFile(validationTarget, 'utf8') !== validation) throw new Error('URL validation is stale')
} else await writeFile(validationTarget, validation)
