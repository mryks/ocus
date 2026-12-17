import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import worker from '../../server/supplemental-worker'
import { sqliteAdapter } from '../../server/sqlite'
import { questionsAtVersion } from '../../src/domain/content'
import type { Catalog } from '../../src/domain/content'

describe('Separate UAM review backend', () => {
  it('serves only owned threads, requires administrator auth and refuses cross-origin writes', async () => {
    const db = new DatabaseSync(':memory:')
    try {
      db.exec(readFileSync('drizzle/0001_complaints.sql', 'utf8'))
      db.exec(readFileSync('drizzle/0002_question_review.sql', 'utf8'))
      const env = { REPORTS_DB: sqliteAdapter(db), ADMIN_REPORT_TOKEN: 'test-only-'.repeat(5), REPORTING_ALLOWED_ORIGIN: 'https://mryks.github.io' }
      const req = (path: string, origin = 'https://mryks.github.io') => new Request('https://review.test' + path, { headers: { Origin: origin } })
      const response = await worker.fetch(req('/api/review'), env)
      expect(response.status).toBe(200)
      expect(response.headers.get('Access-Control-Allow-Origin')).toBe('https://mryks.github.io')
      const index = await response.json()
      expect(index.modules.map((m: { title: string }) => m.title)).toEqual(['Pedo UAM'])
      expect(index.modules[0].questions.length).toBeGreaterThan(100)
      expect(index.modules[0].questions.every((q: { active: boolean }) => !q.active)).toBe(true)
      const detail = await (await worker.fetch(req('/api/review/questions/pedo-uam-q0008'), env)).json()
      expect(detail.question).not.toHaveProperty('correctOptionId')
      expect(detail.question.source).not.toHaveProperty('originalKey')
      expect(detail.suggestions).toEqual([])
      expect((await worker.fetch(req('/api/review/questions/review-gsm-g004'), env)).status).toBe(404)
      expect((await worker.fetch(req('/api/admin/review'), env)).status).toBe(401)
      expect((await worker.fetch(req('/api/review', 'https://unrelated.test'), env)).status).toBe(403)
      const catalog = await (await worker.fetch(req('/api/catalog'), env)).json() as Catalog
      expect(catalog.modules[0].packages[0].questions).toHaveLength(168)
      expect(questionsAtVersion(catalog.modules[0].packages[0], '2864f507da5700836fc1b38961ab1e380c97d4aee593f862375786b1e3622822')).toHaveLength(165)
      expect(db.prepare('SELECT COUNT(*) AS n FROM question_activations').get()?.n).toBe(0)
      expect(db.prepare('SELECT COUNT(*) AS n FROM question_suggestions').get()?.n).toBe(0)
    } finally { db.close() }
  })
})
