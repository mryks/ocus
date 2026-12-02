import { canonicalJson, questionSchema } from '../src/domain/content.ts'
import { activationInputSchema, decisionSchema, suggestionInputSchema, suggestionSchema, type ReviewCatalog, type ReviewDecision, type Suggestion } from '../src/domain/question-review.ts'
import { authorized, json, readBody, type ReportingEnv } from './complaints.ts'
import { sha256, type RuntimeState } from './runtime-catalog.ts'

type Loader = (db: ReportingEnv['REPORTS_DB']) => Promise<RuntimeState>
type SuggestionRow = { id: string; snapshot_json: string; hidden: number; body_hash?: string }
type DecisionRow = { seq: number; decision_json: string; body_hash: string }
const decisionFrom = (row: DecisionRow) => decisionSchema.parse({ ...JSON.parse(row.decision_json), revision: row.seq })
const plainSignature = (blocks: unknown, options: { text: string }[]) => canonicalJson({ blocks, options: options.map(o => o.text.normalize('NFKC').toLowerCase()).sort() }).normalize('NFKC').toLowerCase()

export function reviewMethod(pathname: string): 'GET' | 'POST' | null {
  if (['/api/catalog', '/api/review', '/api/admin/review'].includes(pathname)) return 'GET'
  if (/^\/api\/(?:admin\/)?review\/questions\/[a-z0-9_-]+$/.test(pathname)) return 'GET'
  if (/^\/api\/review\/questions\/[a-z0-9_-]+\/suggestions$/.test(pathname) || /^\/api\/admin\/review\/questions\/[a-z0-9_-]+\/activate$/.test(pathname) || /^\/api\/admin\/review\/suggestions\/[a-f0-9-]+\/moderate$/.test(pathname)) return 'POST'
  return null
}

export async function handleQuestionReview(request: Request, env: ReportingEnv, manifest: ReviewCatalog, load: Loader, clientAddress = 'unknown'): Promise<Response> {
  try {
    const url = new URL(request.url)
    const admin = url.pathname.startsWith('/api/admin/')
    const method = reviewMethod(url.pathname)
    if (!method) return json({ error: 'Endpoint unavailable.' }, 404)
    if (request.method !== method) return json({ error: 'Method not allowed.' }, 405, { Allow: method })
    if (admin && (!env.ADMIN_REPORT_TOKEN || env.ADMIN_REPORT_TOKEN.length < 32)) return json({ error: 'Administrator access is not configured.' }, 503)
    if (admin && !await authorized(request, env.ADMIN_REPORT_TOKEN!)) return json({ error: 'Invalid administrator access key.' }, 401)
    if (!env.REPORTS_DB) return json({ error: 'Question review is temporarily unavailable.' }, 503)
    if (request.method === 'POST' && !request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) return json({ error: 'Use JSON format.' }, 415)
    if (url.pathname === '/api/catalog') return json((await load(env.REPORTS_DB)).catalog)
    if (url.pathname === '/api/review' || url.pathname === '/api/admin/review') {
      const state = await load(env.REPORTS_DB)
      return json({ modules: manifest.modules.map(module => ({ id: module.id, title: module.title, questions: module.questions.map(q => {
        const decision = [...state.decisions].reverse().find(d => d.questionId === q.id)
        const published = state.catalog.modules.find(m => m.id === module.id)?.packages[0].questions.find(item => item.id === q.id)
        return { id: q.id, code: q.code, text: (decision?.question.blocks ?? published?.blocks ?? q.blocks).filter(b => b.type === 'paragraph').map(b => b.text).join(' '), active: !!decision || !!published }
      }) })) })
    }
    const moderation = url.pathname.match(/^\/api\/admin\/review\/suggestions\/([a-f0-9-]+)\/moderate$/)
    if (moderation) {
      const body = await readBody(request).catch(() => null)
      if (typeof body !== 'object' || body === null || !('hidden' in body) || typeof body.hidden !== 'boolean' || Object.keys(body).length !== 1) return json({ error: 'Invalid moderation request.' }, 400)
      const result = await env.REPORTS_DB.prepare('UPDATE question_suggestions SET hidden = ? WHERE id = ?').bind(body.hidden ? 1 : 0, moderation[1]).run()
      return result.meta?.changes ? json({ accepted: true }) : json({ error: 'Suggestion unavailable.' }, 404)
    }
    const match = url.pathname.match(/^\/api\/(?:admin\/)?review\/questions\/([a-z0-9_-]+)(?:\/(suggestions|activate))?$/)!
    const module = manifest.modules.find(m => m.questions.some(q => q.id === match[1]))
    const sourceQuestion = module?.questions.find(q => q.id === match[1])
    if (!module || !sourceQuestion) return json({ error: 'Question unavailable.' }, 404)
    const state = await load(env.REPORTS_DB)
    const currentDecision = [...state.decisions].reverse().find(item => item.questionId === sourceQuestion.id) ?? null
    const publishedQuestion = state.catalog.modules.find(m => m.id === module.id)?.packages[0].questions.find(q => q.id === sourceQuestion.id) ?? null
    const effective = currentDecision?.question ?? publishedQuestion
    const question = effective ? { ...sourceQuestion, blocks: effective.blocks, options: effective.options, issue: 'answer-review' as const } : sourceQuestion
    if (effective) question.version = await sha256(canonicalJson({ ...question, version: undefined }))
    if (method === 'GET') {
      const cursor = url.searchParams.get('before')
      const parts = cursor?.match(/^(\d{1,16}):([a-f0-9-]{36})$/i)
      if (cursor !== null && !parts) return json({ error: 'Invalid suggestion page.' }, 400)
      const before = parts ? Number(parts[1]) : Date.now() + 1
      if (!Number.isSafeInteger(before) || before < 1) return json({ error: 'Invalid suggestion page.' }, 400)
      const beforeId = parts?.[2] ?? 'ffffffff-ffff-ffff-ffff-ffffffffffff'
      const rows = await env.REPORTS_DB.prepare(`SELECT id, snapshot_json, hidden FROM question_suggestions WHERE question_id = ? ${admin ? '' : 'AND hidden = 0'} AND (created_at < ? OR (created_at = ? AND id < ?)) ORDER BY created_at DESC, id DESC LIMIT 51`).bind(question.id, before, before, beforeId).all<SuggestionRow>()
      const suggestions = rows.results.slice(0, 50).map(row => suggestionSchema.parse({ ...JSON.parse(row.snapshot_json), ...(admin ? { hidden: !!row.hidden } : {}) }))
      const last = suggestions[suggestions.length - 1]
      return json({ moduleId: module.id, moduleTitle: module.title, question, suggestions, decision: currentDecision, publishedQuestion, nextCursor: rows.results.length > 50 ? `${Date.parse(last.createdAt)}:${last.id}` : null })
    }
    if (match[2] === 'suggestions') {
      if (!env.ADMIN_REPORT_TOKEN) return json({ error: 'Suggestions are temporarily unavailable.' }, 503)
      const body = await readBody(request).catch(() => null)
      const parsed = suggestionInputSchema.safeParse(body)
      if (!parsed.success) return json({ error: 'Check your suggested answer and name.' }, 400)
      const input = parsed.data
      const bodyHash = await sha256(canonicalJson(input))
      const existing = await env.REPORTS_DB.prepare('SELECT id, body_hash, question_id FROM question_suggestions WHERE submission_id = ?').bind(input.submissionId).first<{ id: string; body_hash: string; question_id: string }>()
      if (existing) return existing.body_hash === bodyHash && existing.question_id === question.id ? json({ accepted: true, id: existing.id }) : json({ error: 'This submission has changed. Send it as a new suggestion.' }, 409)
      if (input.questionVersion !== question.version) return json({ error: 'This question has changed. Reload it before sending.' }, 409)
      const option = question.options.find(o => o.id === input.optionId)
      if (input.optionId !== null && !option) return json({ error: 'Choose an available answer or enter another answer.' }, 400)
      const now = Date.now(), id = crypto.randomUUID()
      const suggestion: Suggestion = { id, questionId: question.id, questionVersion: question.version, createdAt: new Date(now).toISOString(), optionId: input.optionId, answer: option?.text ?? input.answer, reason: input.reason, senderName: input.senderName }
      const clientHash = await sha256(env.ADMIN_REPORT_TOKEN + ':' + clientAddress)
      try {
        const result = await env.REPORTS_DB.prepare('INSERT INTO question_suggestions (id, submission_id, body_hash, question_id, question_version, created_at, client_hash, snapshot_json) SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM question_suggestions WHERE client_hash = ? AND created_at > ?) < 120').bind(id, input.submissionId, bodyHash, question.id, question.version, now, clientHash, JSON.stringify(suggestion), clientHash, now - 3600000).run()
        if (!result.meta?.changes) return json({ error: 'Suggestion limit reached. Please try again later.' }, 429, { 'Retry-After': '3600' })
      } catch {
        const prior = await env.REPORTS_DB.prepare('SELECT id, body_hash, question_id FROM question_suggestions WHERE submission_id = ?').bind(input.submissionId).first<{ id: string; body_hash: string; question_id: string }>()
        if (prior) return prior.body_hash === bodyHash && prior.question_id === question.id ? json({ accepted: true, id: prior.id }) : json({ error: 'This submission has changed.' }, 409)
        throw Error('Suggestion insert failed')
      }
      return json({ accepted: true, id }, 201)
    }
    const parsed = activationInputSchema.safeParse(await readBody(request, 65536).catch(() => null))
    if (!parsed.success) return json({ error: parsed.error.issues[0]?.message ?? 'Complete the question, options, answer and explanation.' }, 400)
    const input = parsed.data
    const bodyHash = await sha256(canonicalJson(input))
    const previous = await env.REPORTS_DB.prepare('SELECT seq, decision_json, body_hash FROM question_activations WHERE submission_id = ?').bind(input.submissionId).first<DecisionRow>()
    if (previous) return previous.body_hash === bodyHash && decisionFrom(previous).questionId === question.id ? json({ accepted: true, decision: decisionFrom(previous) }) : json({ error: 'This decision has changed. Review it before publishing again.' }, 409)
    if (input.questionVersion !== question.version) return json({ error: 'The source question has changed. Reload before publishing.' }, 409)
    if (question.issue === 'wording-review' && input.questionText.trim() === question.blocks.filter(b => b.type === 'paragraph').map(b => b.text).join('\n\n').trim()) return json({ error: 'Complete the question wording before publishing it to practice.' }, 400)
    if (input.suggestionId) {
      const suggestion = await env.REPORTS_DB.prepare('SELECT id FROM question_suggestions WHERE id = ? AND question_id = ?').bind(input.suggestionId, question.id).first()
      if (!suggestion) return json({ error: 'The selected suggestion is unavailable.' }, 400)
    }
    const practiceModule = state.catalog.modules.find(m => m.id === module.id)
    if (!practiceModule) return json({ error: 'This module is not available for practice yet.' }, 409)
    const published = questionSchema.parse({ id: 'live-' + crypto.randomUUID(), blocks: [{ type: 'paragraph', text: input.questionText }, ...question.blocks.filter(b => b.type !== 'paragraph')], options: input.options, correctOptionId: input.correctOptionId,
      explanation: [{ type: 'paragraph', text: input.explanation }], references: [], verification: 'ambiguous', source: { ...question.source, originalKey: 'Answer under review; administrator decision recorded separately' } })
    const signature = plainSignature(published.blocks, published.options)
    const targetId = question.replacesQuestionId ?? question.id
    if (question.replacesQuestionId && ![...practiceModule.packages[0].questions, ...(practiceModule.packages[0].runtimeHistory?.archivedQuestions ?? [])].some(q => q.id === targetId)) return json({ error: 'The linked practice question is unavailable. Reload before publishing.' }, 409)
    const relatedIds = manifest.modules.find(m => m.id === module.id)!.questions.filter(q => (q.replacesQuestionId ?? q.id) === targetId).map(q => q.id)
    const sameReviewActive = [targetId, ...state.decisions.filter(d => relatedIds.includes(d.questionId)).map(d => d.question.id)]
    if (practiceModule.packages[0].questions.some(q => !sameReviewActive.includes(q.id) && plainSignature(q.blocks, q.options) === signature)) return json({ error: 'This question is already in the practice bank.' }, 409)
    const receipt: Omit<ReviewDecision, 'revision'> = { id: input.submissionId, moduleId: module.id, questionId: question.id, questionVersion: question.version, createdAt: new Date().toISOString(), question: published, suggestionId: input.suggestionId }
    try {
      const globalRevision = state.decisions[state.decisions.length - 1]?.revision ?? 0
      const result = await env.REPORTS_DB.prepare('INSERT INTO question_activations (submission_id, body_hash, review_question_id, question_version, created_at, decision_json) SELECT ?, ?, ?, ?, ?, ? WHERE COALESCE((SELECT MAX(seq) FROM question_activations WHERE review_question_id = ?), 0) = ? AND COALESCE((SELECT MAX(seq) FROM question_activations), 0) = ?').bind(input.submissionId, bodyHash, question.id, question.version, Date.parse(receipt.createdAt), JSON.stringify(receipt), question.id, input.expectedRevision, globalRevision).run()
      if (!result.meta?.changes) return json({ error: 'Another decision was saved first. Reload and review the current answer.' }, 409)
    } catch {
      const retry = await env.REPORTS_DB.prepare('SELECT seq, decision_json, body_hash FROM question_activations WHERE submission_id = ?').bind(input.submissionId).first<DecisionRow>()
      if (retry?.body_hash === bodyHash && decisionFrom(retry).questionId === question.id) return json({ accepted: true, decision: decisionFrom(retry) })
      throw Error('Activation insert failed')
    }
    const inserted = await env.REPORTS_DB.prepare('SELECT seq, decision_json, body_hash FROM question_activations WHERE submission_id = ?').bind(input.submissionId).first<DecisionRow>()
    if (!inserted) throw Error('Decision not persisted')
    return json({ accepted: true, decision: decisionFrom(inserted) }, 201)
  } catch { return json({ error: 'Question review is temporarily unavailable. Please try again.' }, 503) }
}
