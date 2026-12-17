import { afterEach, describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fixtureCatalog } from '../../src/dev/fixture'
import { contentHash } from '../../scripts/content'
import { createPendingModulePreviewLoader, loadPendingModulePreview } from '../../server/pending-module-preview'

const roots: string[] = []
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex')
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }) })

async function fixture(withImage = false) {
  const root = await mkdtemp(path.join(tmpdir(), 'ocus-pending-preview-')); roots.push(root)
  const base = path.join(root, 'content/private/pedo-uam')
  const sources = path.join(root, 'modul/Pedo UAM')
  await mkdir(path.join(base, 'figure-staging'), { recursive: true }); await mkdir(sources, { recursive: true })
  await writeFile(path.join(sources, 'source.txt'), 'Nonmedical fixture source')
  const module = structuredClone(fixtureCatalog.modules[0])
  module.title = 'Pedo UAM'; module.packages[0].approval = { status: 'pending' }
  const pkg = module.packages[0]
  const assets = []
  const inputHashes: Record<string, string> = { 'proof.json': sha('{}') }
  await writeFile(path.join(base, 'proof.json'), '{}')
  const assetPath = `/assets/content/${module.id}/u001-${sha('fixture-image').slice(0, 12)}.png`
  if (withImage) {
    const asset = { code: 'U001', stagedFile: 'content/private/pedo-uam/figure-staging/fixture.png', sha256: sha('fixture-image'),
      targetPublicPath: assetPath, sourceSha256: sha('Nonmedical fixture source'), permissionReceipt: 'question-image-permission.json', provenanceReceipt: 'provenance.json' }
    assets.push(asset)
    await writeFile(path.join(root, asset.stagedFile), 'fixture-image')
    pkg.questions[0].blocks.push({ type: 'image', src: assetPath, alt: 'Nonmedical fixture', width: 1, height: 1 })
    const provenance = JSON.stringify({ figures: [{ code: asset.code, figure: asset.stagedFile, figureSha256: asset.sha256, sourceSha256: asset.sourceSha256 }] })
    const permission = JSON.stringify({ permissionGranted: true, files: [{ sha256: asset.sourceSha256 }] })
    await writeFile(path.join(base, 'provenance.json'), provenance); await writeFile(path.join(base, 'question-image-permission.json'), permission)
    inputHashes['provenance.json'] = sha(provenance); inputHashes['question-image-permission.json'] = sha(permission)
  }
  pkg.contentVersion = contentHash(module, pkg)
  const draft = { sourceInventoryHash: sha('source inventory fixture'), module }
  const selection = { schemaVersion: 1, moduleId: module.id, moduleTitle: module.title, publicationApproved: false, inputHashes,
    sourceFiles: [{ relativePath: 'source.txt', sha256: sha('Nonmedical fixture source') }],
    includedQuestionIds: pkg.questions.map(q => q.id), excludedQuestionIds: ['withheld-fixture'], assets }
  const save = async () => {
    const bytes = JSON.stringify(draft); const proof = JSON.stringify(selection)
    await writeFile(path.join(base, 'validated-draft.json'), bytes); await writeFile(path.join(base, 'preview-selection.json'), proof)
    await writeFile(path.join(base, 'preview-manifest.json'), JSON.stringify({ schemaVersion: 1, status: 'pending-private-preview', draftSha256: sha(bytes), selectionSha256: sha(proof), contentVersion: pkg.contentVersion }))
  }
  await save()
  return { root, base, sources, draft, selection, save, assetPath }
}

describe('Pending module preview stays private and source-bound', () => {
  it('loads a pending snapshot without approving it and uses only bound assets', async () => {
    const f = await fixture(true)
    const result = await loadPendingModulePreview(f.root)
    expect(result.catalog.modules[0].packages[0].approval.status).toBe('pending')
    expect([...result.assets.keys()]).toEqual([f.assetPath])
  })
  it('rejects changed key/content even when file digests were refreshed', async () => {
    const f = await fixture()
    const q = f.draft.module.packages[0].questions[0]
    q.correctOptionId = q.options.find(o => o.id !== q.correctOptionId)!.id
    await f.save()
    await expect(loadPendingModulePreview(f.root)).rejects.toThrow('Versi')
  })
  it('excludes withheld questions and requires the whole selected set', async () => {
    const f = await fixture()
    f.selection.excludedQuestionIds.push(f.selection.includedQuestionIds[0]); await f.save()
    await expect(loadPendingModulePreview(f.root)).rejects.toThrow('Seleksi')
  })
  it('invalidates cached snapshots for source edits and new uploads', async () => {
    const f = await fixture(); const load = createPendingModulePreviewLoader(f.root)
    const first = await load(); expect(await load()).toBe(first)
    await writeFile(path.join(f.sources, 'source.txt'), 'Changed nonmedical source')
    await expect(load()).rejects.toThrow('Isi sumber')
    await writeFile(path.join(f.sources, 'source.txt'), 'Nonmedical fixture source')
    await writeFile(path.join(f.sources, 'new.txt'), 'New upload')
    await expect(load()).rejects.toThrow('Daftar sumber')
  })
  it('rejects changed private proof and image bytes after a cache hit', async () => {
    const f = await fixture(true); const load = createPendingModulePreviewLoader(f.root)
    await load()
    await writeFile(path.join(f.base, 'proof.json'), '{"changed":true}')
    await expect(load()).rejects.toThrow('Bukti preview')
    await writeFile(path.join(f.base, 'proof.json'), '{}')
    await writeFile(path.join(f.root, f.selection.assets[0].stagedFile), 'different image')
    await expect(load()).rejects.toThrow('Gambar preview berubah')
  })
  it('rejects missing permission rather than treating publication rights as automatic', async () => {
    const f = await fixture(true)
    const filename = path.join(f.base, 'question-image-permission.json')
    await writeFile(filename, JSON.stringify({ permissionGranted: false, files: [] }))
    f.selection.inputHashes['question-image-permission.json'] = sha(await readFile(filename)); await f.save()
    await expect(loadPendingModulePreview(f.root)).rejects.toThrow('Izin gambar')
  })
  it('rejects traversal in source and staged asset paths', async () => {
    const f = await fixture(true)
    f.selection.assets[0].stagedFile = 'content/private/pedo-uam/proof.json'; await f.save()
    await expect(loadPendingModulePreview(f.root)).rejects.toThrow('Asal gambar')
    f.selection.sourceFiles[0].relativePath = '../outside.txt'; await f.save()
    await expect(loadPendingModulePreview(f.root)).rejects.toThrow('Unsafe relative path')
  })
})
