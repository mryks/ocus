import { createHash } from 'node:crypto'
import { lstat, readFile, readdir, realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import { moduleSchema, type Catalog } from '../src/domain/content.ts'
import { contentHash } from '../scripts/content.ts'
import { cacheValidatedSnapshot } from './draft-preview.ts'

const digest = (b: Buffer) => createHash('sha256').update(b).digest('hex')
const hash = z.string().regex(/^[a-f0-9]{64}$/)
const relative = z.string().refine(p => p.length > 0 && !path.isAbsolute(p) && !p.split(/[\\/]/).some(s => s === '..' || s === '.'), 'Unsafe relative path')
const basePath = 'content/private/pedo-uam'
const selectionSchema = z.object({
  schemaVersion: z.literal(1), moduleId: z.string(), moduleTitle: z.literal('Pedo UAM'),
  inputHashes: z.record(relative, hash), sourceFiles: z.array(z.object({ relativePath: relative, sha256: hash })).min(1),
  includedQuestionIds: z.array(z.string()).min(1), excludedQuestionIds: z.array(z.string()), publicationApproved: z.literal(false),
  assets: z.array(z.object({ code: z.string(), stagedFile: relative, sha256: hash, targetPublicPath: z.string(),
    sourceSha256: hash, permissionReceipt: z.enum(['image-permission.json', 'question-image-permission.json']), provenanceReceipt: relative })),
})
const manifestSchema = z.strictObject({ schemaVersion: z.literal(1), status: z.literal('pending-private-preview'), draftSha256: hash, selectionSha256: hash, contentVersion: hash })

async function inside(file: string, directory: string) {
  const resolved = await realpath(file)
  const base = await realpath(directory)
  if (!resolved.startsWith(base + path.sep)) throw Error('Path preview tidak aman.')
  return resolved
}
async function sourceFiles(directory: string): Promise<string[]> {
  const files: string[] = []
  async function walk(dir: string) {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      if (e.isSymbolicLink()) throw Error('Tautan sumber preview tidak diizinkan.')
      const file = path.join(dir, e.name)
      if (e.isDirectory()) await walk(file)
      else if (e.isFile()) files.push(path.relative(directory, file).split(path.sep).join('/'))
    }
  }
  if ((await lstat(directory)).isSymbolicLink()) throw Error('Tautan modul preview tidak diizinkan.')
  await walk(directory)
  return files.sort()
}

/** A read-only local snapshot, never a publication receipt or a D1 activation. */
export async function loadPendingModulePreview(root = process.cwd()): Promise<{ catalog: Catalog; assets: Map<string, Buffer> }> {
  const base = path.resolve(root, basePath)
  const manifest = manifestSchema.parse(JSON.parse(await readFile(path.join(base, 'preview-manifest.json'), 'utf8')))
  const draftBytes = await readFile(path.join(base, 'validated-draft.json'))
  const selectionBytes = await readFile(path.join(base, 'preview-selection.json'))
  if (digest(draftBytes) !== manifest.draftSha256 || digest(selectionBytes) !== manifest.selectionSha256) throw Error('Snapshot preview berubah.')
  const draft = z.strictObject({ sourceInventoryHash: hash, module: moduleSchema }).parse(JSON.parse(draftBytes.toString()))
  const selection = selectionSchema.parse(JSON.parse(selectionBytes.toString()))
  const pkg = draft.module.packages[0]
  if (pkg.approval.status !== 'pending' || pkg.contentVersion !== manifest.contentVersion || contentHash(draft.module, pkg) !== manifest.contentVersion
    || draft.module.id !== selection.moduleId || draft.module.title !== selection.moduleTitle) throw Error('Versi draf preview tidak cocok.')
  const ids = pkg.questions.map(q => q.id)
  if (new Set(selection.includedQuestionIds).size !== ids.length || ids.some(id => !selection.includedQuestionIds.includes(id) || selection.excludedQuestionIds.includes(id))) throw Error('Seleksi soal preview tidak cocok.')
  for (const [file, expected] of Object.entries(selection.inputHashes)) {
    const bytes = await readFile(await inside(path.resolve(base, file), base))
    if (digest(bytes) !== expected) throw Error(`Bukti preview berubah: ${file}`)
  }
  const sources = path.resolve(root, 'modul', selection.moduleTitle)
  await inside(sources, root)
  const expectedPaths = selection.sourceFiles.map(s => s.relativePath).sort()
  if (new Set(expectedPaths).size !== expectedPaths.length || JSON.stringify(await sourceFiles(sources)) !== JSON.stringify(expectedPaths)) throw Error('Daftar sumber preview berubah.')
  for (const s of selection.sourceFiles) {
    if (digest(await readFile(await inside(path.resolve(sources, s.relativePath), sources))) !== s.sha256) throw Error('Isi sumber preview berubah.')
  }
  const assets = new Map<string, Buffer>()
  for (const asset of selection.assets) {
    if (!(asset.permissionReceipt in selection.inputHashes) || !(asset.provenanceReceipt in selection.inputHashes)) throw Error('Bukti gambar tidak terikat snapshot.')
    if (!new RegExp(`^/assets/content/${selection.moduleId}/u[0-9]{3}-[a-f0-9]{12}\\.(png|jpg)$`).test(asset.targetPublicPath) || assets.has(asset.targetPublicPath)) throw Error('Path aset preview tidak cocok.')
    const permission = JSON.parse(await readFile(path.join(base, asset.permissionReceipt), 'utf8'))
    const allowed = asset.permissionReceipt === 'image-permission.json' ? permission.sourceFiles : permission.permissionGranted ? permission.files : []
    if (!allowed?.some((s: { sha256: string }) => s.sha256 === asset.sourceSha256)) throw Error('Izin gambar preview tidak tersedia.')
    const provenance = JSON.parse(await readFile(await inside(path.resolve(base, asset.provenanceReceipt), base), 'utf8'))
    const figure = provenance.figures?.find((f: { code: string }) => f.code === asset.code) ?? provenance
    if (figure.figure !== asset.stagedFile || figure.figureSha256 !== asset.sha256 || (figure.sourceSha256 ?? figure.sourceMaterialSha256) !== asset.sourceSha256) throw Error('Asal gambar preview tidak cocok.')
    const bytes = await readFile(await inside(path.resolve(root, asset.stagedFile), path.join(base, 'figure-staging')))
    if (digest(bytes) !== asset.sha256) throw Error('Gambar preview berubah.')
    assets.set(asset.targetPublicPath, bytes)
  }
  const used = new Set<string>()
  for (const q of pkg.questions) for (const block of [...q.blocks, ...q.explanation]) if (block.type === 'image') {
    if (!assets.has(block.src)) throw Error('Gambar preview belum tersedia.')
    used.add(block.src)
  }
  if (used.size !== assets.size) throw Error('Aset preview tidak digunakan.')
  return { catalog: { schemaVersion: 1, modules: [draft.module] }, assets }
}

export function createPendingModulePreviewLoader(root = process.cwd()) {
  const fingerprint = async () => {
    const base = path.resolve(root, basePath)
    const controlNames = ['preview-manifest.json', 'validated-draft.json', 'preview-selection.json']
    const controls = await Promise.all(controlNames.map(n => readFile(path.join(base, n))))
    const selection = selectionSchema.parse(JSON.parse(controls[2].toString()))
    const proofs = await Promise.all(Object.keys(selection.inputHashes).map(async n => digest(await readFile(await inside(path.resolve(base, n), base)))))
    const directory = path.join(root, 'modul', selection.moduleTitle)
    await inside(directory, root)
    const paths = await sourceFiles(directory)
    const files = [...paths.map(p => path.join(directory, p)), ...selection.assets.map(a => path.resolve(root, a.stagedFile))]
    const stamps = await Promise.all(files.map(async file => {
      const actual = await inside(file, root)
      const s = await stat(actual, { bigint: true })
      return `${actual}:${s.size}:${s.mtimeNs}:${s.ctimeNs}`
    }))
    return digest(Buffer.from(JSON.stringify([controls.map(digest), proofs, stamps])))
  }
  return cacheValidatedSnapshot(fingerprint, () => loadPendingModulePreview(root))
}
