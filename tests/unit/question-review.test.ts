import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { fixtureReviewCatalog, fixtureReviewPracticeCatalog } from '../../src/dev/review-fixture'
import { applyDecisions, createRuntimeCatalogLoader } from '../../server/runtime-catalog'
import { handleQuestionReview } from '../../server/question-review'
import { sqliteAdapter } from '../../server/sqlite'
import { handleComplaints, type ReportingEnv } from '../../server/complaints'
import { createApiHandler } from '../../server/site-handler'
import { compatible, createSession, score, transition } from '../../src/domain/session'
import { complaintInput } from '../../src/domain/complaints'
import { questionForSession } from '../../src/domain/content'
import type { ActivationInput, SuggestionInput } from '../../src/domain/question-review'

const databases: DatabaseSync[] = []
afterEach(() => { for (const database of databases.splice(0)) database.close() })
function context() {
  const database = new DatabaseSync(':memory:'); databases.push(database)
  database.exec(readFileSync('migrations/0001_complaints.sql', 'utf8'))
  database.exec(readFileSync('drizzle/0002_question_review.sql', 'utf8'))
  const env: ReportingEnv = { REPORTS_DB: sqliteAdapter(database), ADMIN_REPORT_TOKEN: 'test-review-key-'.repeat(4), REPORTING_ALLOWED_ORIGIN: 'https://mryks.github.io' }
  const base = structuredClone(fixtureReviewPracticeCatalog), manifest = structuredClone(fixtureReviewCatalog)
  const load = createRuntimeCatalogLoader(base)
  const module = manifest.modules[0], question = module.questions[0]
  const request = (path: string, body?: unknown, admin = false) => new Request('https://ocus.test' + path, { method: body === undefined ? 'GET' : 'POST', headers: { ...(admin ? { Authorization: `Bearer ${env.ADMIN_REPORT_TOKEN}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  const call = (path: string, body?: unknown, admin = false) => handleQuestionReview(request(path, body, admin), env, manifest, load, 'test-address')
  const path = `/api/review/questions/${question.id}`
  const adminPath = `/api/admin/review/questions/${question.id}`
  const activation = (overrides: Partial<ActivationInput> = {}): ActivationInput => ({ submissionId: crypto.randomUUID(), questionVersion: question.version, expectedRevision: 0, questionText: question.blocks.filter(b => b.type === 'paragraph').map(b => b.text).join(' '), options: question.options,
    correctOptionId: question.options[0].id, explanation: 'Red is the name of a color.', suggestionId: null, ...overrides })
  const suggestion = (overrides: Partial<SuggestionInput> = {}): SuggestionInput => ({ submissionId: crypto.randomUUID(), questionVersion: question.version, optionId: null, answer: 'Blue', reason: 'A color term.', senderName: '', website: '', ...overrides })
  return { database, env, base, manifest, load, module, question, request, call, path, adminPath, activation, suggestion }
}

describe('Question review: public suggestions and owner decisions', () => {
  it('publishes suggestions without activating a question; supports anonymous text, retries and moderation', async () => {
    const c = context(), input = c.suggestion({ answer: '<script>not executable</script>' })
    const sent = await c.call(c.path + '/suggestions', input)
    expect(sent.status).toBe(201)
    const receipt = await sent.json()
    expect((await c.call(c.path + '/suggestions', input)).status).toBe(200)
    const publicThread = await (await c.call(c.path)).json()
    expect(publicThread.suggestions).toHaveLength(1)
    expect(publicThread.suggestions[0]).toMatchObject({ answer: input.answer, senderName: '' })
    expect(publicThread.suggestions[0]).not.toHaveProperty('client_hash')
    expect(publicThread.decision).toBeNull()
    expect((await c.load(c.env.REPORTS_DB)).catalog).toEqual(c.base)
    expect((await c.call(`/api/admin/review/suggestions/${receipt.id}/moderate`, { hidden: true })).status).toBe(401)
    expect((await c.call(`/api/admin/review/suggestions/${receipt.id}/moderate`, { hidden: true }, true)).status).toBe(200)
    expect((await (await c.call(c.path)).json()).suggestions).toHaveLength(0)
    expect((await (await c.call(c.adminPath, undefined, true)).json()).suggestions[0].hidden).toBe(true)
    expect((await c.call(`/api/admin/review/suggestions/${receipt.id}/moderate`, { hidden: false }, true)).status).toBe(200)
    expect((await (await c.call(c.path)).json()).suggestions).toHaveLength(1)
    expect((await c.call(c.path + '/suggestions', { ...input, answer: 'changed' })).status).toBe(409)
  })

  it('requires owner authorization, complete choices, a known option and an explanation before activation', async () => {
    const c = context(), input = c.activation()
    expect((await c.call(c.adminPath + '/activate', input)).status).toBe(401)
    expect((await c.call(c.adminPath + '/activate', { ...input, options: [] }, true)).status).toBe(400)
    expect((await c.call(c.adminPath + '/activate', { ...input, correctOptionId: 'unknown' }, true)).status).toBe(400)
    expect((await c.call(c.adminPath + '/activate', { ...input, explanation: '' }, true)).status).toBe(400)
    expect((await c.call(c.adminPath + '/activate', { ...input, questionVersion: '0'.repeat(64) }, true)).status).toBe(409)
    const withLetterReferences = { ...input, options: [{ id: 'choice-a', text: 'Red' }, { id: 'choice-b', text: 'Desk' }, { id: 'choice-c', text: 'A dan B benar' }], correctOptionId: 'choice-c' }
    expect((await c.call(c.adminPath + '/activate', withLetterReferences, true)).status).toBe(400)
    c.question.issue = 'wording-review'
    expect((await c.call(c.adminPath + '/activate', input, true)).status).toBe(400)
    expect(c.database.prepare('SELECT COUNT(*) AS count FROM question_activations').get()?.count).toBe(0)
  })

  it('activates immediately and keeps old sessions, scoring and complaint snapshots correct after a key correction', async () => {
    const c = context()
    const firstInput = c.activation()
    const firstResponse = await c.call(c.adminPath + '/activate', firstInput, true)
    expect(firstResponse.status).toBe(201)
    const first = (await firstResponse.json()).decision
    const oldCatalog = (await c.load(c.env.REPORTS_DB)).catalog
    const oldModule = oldCatalog.modules.find(m => m.id === c.module.id)!, oldPkg = oldModule.packages[0]
    expect(oldPkg.questions).toHaveLength(2)
    expect(oldPkg.questions[1].verification).toBe('ambiguous')
    expect(oldPkg.approval.sourceKeyDecisions).toContainEqual(expect.objectContaining({ questionId: first.question.id }))
    let oldSession = createSession(c.module.id, oldPkg, { timed: false, minutes: 1, shuffleQuestions: true, shuffleOptions: true })
    for (const q of oldPkg.questions) oldSession = transition(oldSession, oldPkg, { type: 'answer', questionId: q.id, optionId: q.correctOptionId })
    const thread = await (await c.call(c.path)).json()
    const secondInput = c.activation({ submissionId: crypto.randomUUID(), questionVersion: thread.question.version, expectedRevision: first.revision, questionText: 'Which of these names a piece of furniture?', correctOptionId: c.question.options[1].id, explanation: 'A desk is a piece of furniture.' })
    const corrected = await c.call(c.adminPath + '/activate', secondInput, true)
    expect(corrected.status).toBe(201)
    const second = (await corrected.json()).decision
    const currentCatalog = (await c.load(c.env.REPORTS_DB)).catalog
    const currentPkg = currentCatalog.modules.find(m => m.id === c.module.id)!.packages[0]
    expect(currentPkg.questions).toHaveLength(2)
    expect(currentPkg.questions.some(q => q.id === first.question.id)).toBe(false)
    expect(questionForSession(currentPkg, first.question.id)?.correctOptionId).toBe(c.question.options[0].id)
    expect(compatible(oldSession, c.module.id, currentPkg)).toBe(true)
    expect(score(oldSession, currentPkg).correct).toBe(2)
    expect(currentPkg.questions[1].correctOptionId).toBe(c.question.options[1].id)
    expect(currentPkg.questions[1].id).toBe(second.question.id)
    expect(c.base.modules.find(m => m.id === c.module.id)!.packages[0].questions).toHaveLength(1)
    expect((await c.call(c.adminPath + '/activate', firstInput, true)).status).toBe(200)
    expect((await c.call(c.adminPath + '/activate', secondInput, true)).status).toBe(200)
    expect((await c.call(c.adminPath + '/activate', { ...secondInput, explanation: 'changed' }, true)).status).toBe(409)
    const report = complaintInput(oldModule, currentPkg, first.question, oldSession, { submissionId: crypto.randomUUID(), reason: 'Test old revision', proposedOptionId: null })
    const sent = await handleComplaints(c.request('/api/complaints', report), c.env, currentCatalog)
    expect(sent.status).toBe(201)
    const saved = JSON.parse(String(c.database.prepare('SELECT snapshot_json FROM complaint_reports').get()?.snapshot_json))
    expect(saved.contentVersion).toBe(oldPkg.contentVersion)
    expect(saved.correctOptionId).toBe(first.question.correctOptionId)
    expect((await handleComplaints(c.request('/api/complaints', { ...report, submissionId: crypto.randomUUID(), contentVersion: c.base.modules.find(m => m.id === c.module.id)!.packages[0].contentVersion }), c.env, currentCatalog)).status).toBe(409)
  })

  it('acknowledges an already saved suggestion after the question wording changes; rejects UUID reuse across questions', async () => {
    const c = context(), suggestion = c.suggestion()
    expect((await c.call(c.path + '/suggestions', suggestion)).status).toBe(201)
    expect((await c.call(c.adminPath + '/activate', c.activation({ questionText: 'Choose a color name from these two words.' }), true)).status).toBe(201)
    expect((await c.call(c.path + '/suggestions', suggestion)).status).toBe(200)
    const other = structuredClone(c.question); other.id = 'other-review'; c.manifest.modules[0].questions.push(other)
    expect((await c.call(`/api/review/questions/${other.id}/suggestions`, suggestion)).status).toBe(409)
  })

  it('serializes conflicting simultaneous activations and prevents duplicate questions from breaking the catalog', async () => {
    const c = context(), other = structuredClone(c.question); other.id = 'second-source'; c.manifest.modules[0].questions.push(other)
    const initialState = { catalog: c.base, decisions: [] }
    const initial = async () => initialState
    const paths = [c.question.id, other.id]
    const responses = await Promise.all(paths.map(id => handleQuestionReview(c.request(`/api/admin/review/questions/${id}/activate`, c.activation(), true), c.env, c.manifest, initial)))
    expect(responses.map(r => r.status).sort()).toEqual([201, 409])
    const rows = c.database.prepare('SELECT seq, decision_json FROM question_activations ORDER BY seq').all() as { seq: number; decision_json: string }[]
    expect(rows).toHaveLength(1)
    await expect(applyDecisions(c.base, rows)).resolves.toHaveProperty('catalog')
  })

  it('guards CORS, public honeypots, payload size and administrative mutation methods', async () => {
    const c = context(), api = createApiHandler(c.base, c.manifest)
    const allowed = await api(new Request('https://ocus.test' + c.adminPath + '/activate', { method: 'OPTIONS', headers: { Origin: 'https://mryks.github.io', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type' } }), c.env)
    expect(allowed.status).toBe(204)
    expect(allowed.headers.get('Access-Control-Allow-Origin')).toBe('https://mryks.github.io')
    const denied = await api(new Request('https://ocus.test/api/catalog', { headers: { Origin: 'https://other.test' } }), c.env)
    expect(denied.status).toBe(403)
    expect((await c.call(c.path + '/suggestions', { ...c.suggestion(), website: 'spam' })).status).toBe(400)
    expect((await c.call(c.path + '/suggestions', c.suggestion({ answer: 'x'.repeat(40000) }))).status).toBe(400)
    expect((await c.call(c.adminPath + '/activate')).status).toBe(405)
    expect(c.database.prepare('SELECT COUNT(*) AS count FROM question_suggestions').get()?.count).toBe(0)
  })
})
