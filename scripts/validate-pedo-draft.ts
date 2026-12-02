import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { moduleSchema } from '../src/domain/content.ts'
import { contentHash, inventory } from './content.ts'

// Private output only. This command never issues a publication approval.
const root = process.cwd()
const base = path.join(root, 'content/private/pedo-utm')
const state = JSON.parse(await readFile(path.join(base, 'draft-state.json'), 'utf8'))
for (const [name, expected] of Object.entries(state.inputHashes)) {
  const actual = createHash('sha256').update(await readFile(path.join(base, name))).digest('hex')
  if (actual !== expected) throw new Error(`Stale draft input: ${name}`)
}
const proposalDigest = createHash('sha256').update(await readFile(path.join(base, 'draft-proposal.json'))).digest('hex')
if (proposalDigest !== state.proposalSha256) throw new Error('Proposal changed after preparation')
const proposal = JSON.parse(await readFile(path.join(base, 'draft-proposal.json'), 'utf8'))
const module = moduleSchema.parse(proposal.module)
const inv = await inventory(root)
const source = inv.modules.find(item => item.id === module.id)
if (!source || source.sourceHash !== proposal.sourceInventoryHash) throw new Error('Source inventory differs')
const publicBytes = await readFile(path.join(root, 'src/content/catalog.json'))
if (!['public-catalog-before.json', 'public-catalog-baseline-current.json'].includes(state.baselineFile)) throw new Error('Unknown release baseline')
const baseline = await readFile(path.join(base, state.baselineFile))
if (!publicBytes.equals(baseline)) throw new Error('Public catalog changed; review the baseline explicitly')
const pkg = module.packages[0]
if (pkg.approval.status !== 'pending') throw new Error('Expected a pending draft')
pkg.contentVersion = contentHash(module, pkg)
moduleSchema.parse(module)
const output = { sourceInventoryHash: proposal.sourceInventoryHash, module }
const serialized = JSON.stringify(output, null, 2) + '\n'
await writeFile(path.join(base, 'validated-draft.json'), serialized)
await writeFile(path.join(root, 'content/private/drafts/pedo-utm.json'), serialized)
const result = { questionCount: pkg.questions.length, contentVersion: pkg.contentVersion, approval: 'pending',
  sourceMatches: true, publicCatalogUnchanged: true,
  publicCatalogSha256: createHash('sha256').update(publicBytes).digest('hex') }
await writeFile(path.join(base, 'validation-summary.json'), JSON.stringify(result, null, 2) + '\n')
console.log(JSON.stringify(result))
