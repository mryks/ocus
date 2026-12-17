import { describe, expect, it } from 'vitest'
import { fixtureCatalog } from '../../src/dev/fixture'
import type { Catalog } from '../../src/domain/content'
import { mergePublishedCatalog, mergeServiceCatalogs, supportsAnswerReports } from '../../src/domain/published-catalog'
import { compatible, createSession } from '../../src/domain/session'

function releases() {
  const old = structuredClone(fixtureCatalog.modules[0])
  const added = structuredClone(old); added.id = 'new-module'; added.title = 'New module'; added.packages[0].id = 'new-bank'
  return { old, added, released: { schemaVersion: 1, modules: [old, added] } as Catalog }
}
describe('Independent frontend releases retain online owner decisions', () => {
  it('keeps decisions from the other storage service in an offline cache during partial outages', () => {
    const { old, added } = releases()
    const previous: Catalog = { schemaVersion: 1, modules: [old, added] }
    const corrected = structuredClone(added)
    corrected.packages[0].contentVersion = 'd'.repeat(64)
    const partial: Catalog = { schemaVersion: 1, modules: [corrected] }
    const next = mergeServiceCatalogs(previous, partial)
    expect(next.modules).toEqual([old, corrected])
    expect(JSON.parse(JSON.stringify(next)).modules[0].packages[0]).toEqual(old.packages[0])
    expect(previous.modules[1]).toBe(added)
    expect(mergeServiceCatalogs(null, partial)).toEqual(partial)
  })
  it('keeps the newly released module visible with an older two-system deployment or cache', () => {
    const { old, added, released } = releases()
    const remote: Catalog = { schemaVersion: 1, modules: [structuredClone(old)] }
    const before = JSON.stringify(remote)
    const merged = mergePublishedCatalog(released, remote)
    expect(merged.modules.map(m => m.id)).toEqual([old.id, added.id])
    expect(merged.modules[1]).toBe(added)
    expect(supportsAnswerReports(remote, added, added.packages[0])).toBe(false)
    expect(supportsAnswerReports(remote, old, old.packages[0])).toBe(true)
    expect(JSON.stringify(remote)).toBe(before)
  })
  it('preserves corrected question variants and restores sessions on the original version', () => {
    const { old, released } = releases(); const current = structuredClone(old)
    const pkg = current.packages[0], original = structuredClone(pkg.questions[0])
    const session = createSession(old.id, old.packages[0], { timed: false, minutes: 60, shuffleQuestions: true, shuffleOptions: true })
    pkg.questions[0] = { ...original, id: 'owner-correction', blocks: [{ type: 'paragraph', text: 'Updated nonmedical fixture' }] }
    pkg.runtimeHistory = { versions: [{ contentVersion: old.packages[0].contentVersion, revision: 0, questionCount: old.packages[0].questions.length, questionIds: old.packages[0].questions.map(q => q.id) }], variants: [], archivedQuestions: [original] }
    pkg.contentVersion = 'b'.repeat(64)
    const remote: Catalog = { schemaVersion: 1, modules: [current] }
    const merged = mergePublishedCatalog(released, remote)
    expect(merged.modules[0]).toBe(current)
    expect(compatible(session, old.id, merged.modules[0].packages[0])).toBe(true)
    expect(supportsAnswerReports(remote, old, pkg, session.contentVersion)).toBe(true)
  })
  it('does not replace a new static release with a runtime based on an unrelated older version', () => {
    const { old, released } = releases(); const stale = structuredClone(old)
    stale.packages[0].contentVersion = 'c'.repeat(64)
    const remote: Catalog = { schemaVersion: 1, modules: [stale] }
    expect(mergePublishedCatalog(released, remote).modules[0]).toBe(old)
    expect(supportsAnswerReports(remote, old, old.packages[0])).toBe(false)
  })
})
