import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { moduleSchema } from '../src/domain/content.ts'
import { contentHash, inventory } from './content.ts'
import { loadPendingModulePreview } from '../server/pending-module-preview.ts'

// Produces only private pending artifacts. Approval and integration are separate.
const root = process.cwd()
const base = path.join(root, 'content/private/pedo-uam')
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')
const json = async (n: string) => JSON.parse(await readFile(path.join(base, n), 'utf8'))
const proposal = await json('draft-proposal.json')
const selectionBytes = await readFile(path.join(base, 'preview-selection.json'))
const selection = JSON.parse(selectionBytes.toString())
const module = moduleSchema.parse(proposal.module)
const source = (await inventory(root)).modules.find(m => m.id === module.id && m.title === module.title)
if (!source || source.files.some(f => f.error)) throw Error('Inventaris sumber tidak tersedia.')
const expected = new Map(selection.sourceFiles.map((f: { relativePath: string; sha256: string }) => [f.relativePath, f.sha256]))
if (source.files.length !== expected.size || source.files.some(f => expected.get(f.relativePath) !== f.hash)) throw Error('Sumber berubah setelah kurasi.')
const pkg = module.packages[0]
if (pkg.approval.status !== 'pending') throw Error('Tidak boleh membuat persetujuan otomatis.')
pkg.contentVersion = contentHash(module, pkg)
const draft = { sourceInventoryHash: source.sourceHash, module: moduleSchema.parse(module) }
const bytes = Buffer.from(JSON.stringify(draft, null, 2) + '\n')
const baseline = await json('public-content-baseline.json')
for (const [file, hash] of Object.entries(baseline)) if (sha(await readFile(path.join(root, file))) !== hash) throw Error('Konten publik berubah.')
await writeFile(path.join(base, 'validated-draft.json'), bytes)
await writeFile(path.join(base, 'preview-manifest.json'), JSON.stringify({ schemaVersion: 1, status: 'pending-private-preview', draftSha256: sha(bytes), selectionSha256: sha(selectionBytes), contentVersion: pkg.contentVersion }, null, 2) + '\n')
const preview = await loadPendingModulePreview(root)
const result = { questions: pkg.questions.length, images: preview.assets.size, contentVersion: pkg.contentVersion, sourceInventoryHash: source.sourceHash,
  sourceFiles: source.files.length, approval: 'pending', publicContentUnchanged: true, publicationApproved: false }
await writeFile(path.join(base, 'validation-summary.json'), JSON.stringify(result, null, 2) + '\n')
console.log(JSON.stringify(result))
