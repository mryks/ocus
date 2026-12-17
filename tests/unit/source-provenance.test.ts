import { describe, expect, it } from 'vitest'
import { resolveInventorySource } from '../../scripts/content'

describe('Unambiguous source file names preserve approved content hashes', () => {
  it('resolves exact module-relative paths and unique original names including Unicode', () => {
    const file = { relativePath: 'soal/UTM 🎸.pdf' }
    expect(resolveInventorySource('soal/UTM 🎸.pdf', [file])).toBe(file)
    expect(resolveInventorySource('UTM 🎸.pdf', [file])).toBe(file)
  })
  it('requires an explicit relative path when two subfolders contain the same name', () => {
    const files = [{ relativePath: 'soal/a.pdf' }, { relativePath: 'materi/a.pdf' }]
    expect(resolveInventorySource('a.pdf', files)).toBeUndefined()
    expect(resolveInventorySource('soal/a.pdf', files)).toBe(files[0])
  })
  it('does not turn a traversal, wrong directory or missing file into a basename match', () => {
    const files = [{ relativePath: 'soal/a.pdf' }]
    for (const name of ['../a.pdf', '..\\a.pdf', 'missing/a.pdf', 'missing.pdf']) expect(resolveInventorySource(name, files)).toBeUndefined()
  })
})
