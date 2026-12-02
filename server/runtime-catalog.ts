import { canonicalJson, catalogSchema, type Catalog, type Question } from '../src/domain/content.ts'
import { decisionSchema, type ReviewDecision } from '../src/domain/question-review.ts'
import { digest, type SqlDatabase } from './complaints.ts'

export type ActivationRow = { seq: number; decision_json: string }
export type RuntimeState = { catalog: Catalog; decisions: ReviewDecision[] }
export const sha256 = async (value: string) => [...await digest(value)].map(b => b.toString(16).padStart(2, '0')).join('')

/** Append-only decision events preserve old questions and scores, including later key corrections. */
export async function applyDecisions(base: Catalog, rows: ActivationRow[]): Promise<RuntimeState> {
  const catalog = structuredClone(base)
  const decisions = rows.map(row => decisionSchema.parse({ ...JSON.parse(row.decision_json), revision: row.seq }))
  for (const module of catalog.modules) {
    const events = decisions.filter(event => event.moduleId === module.id)
    if (!events.length) continue
    const pkg = module.packages[0]
    let version = pkg.contentVersion
    const versions = [{ contentVersion: version, revision: 0, questionCount: pkg.questions.length }]
    const latest = new Map<string, ReviewDecision>()
    const firstPosition = new Map<string, number>()
    const variants: NonNullable<typeof pkg.runtimeHistory>['variants'] = []
    const archivedQuestions: Question[] = []
    const decisionsForActive = new Map<string, string>()
    for (const event of events) {
      const previous = latest.get(event.questionId)
      if (previous) {
        archivedQuestions.push(previous.question)
        variants.find(item => item.questionId === previous.question.id)!.retired = event.revision
        decisionsForActive.delete(previous.question.id)
      }
      if (!firstPosition.has(event.questionId)) firstPosition.set(event.questionId, pkg.questions.length + event.revision)
      variants.push({ questionId: event.question.id, introduced: event.revision, retired: null, position: firstPosition.get(event.questionId)! })
      latest.set(event.questionId, event)
      decisionsForActive.set(event.question.id, `Administrator decision ${event.id}, ${event.createdAt}; retained as ambiguous, not independently verified.`)
      // A content-derived hash chain avoids repeatedly hashing the entire bank for every historical revision.
      version = await sha256(version + '\n' + canonicalJson(event.question))
      versions.push({ contentVersion: version, revision: event.revision, questionCount: pkg.questions.length + latest.size })
    }
    pkg.questions.push(...[...latest.values()].sort((a, b) => firstPosition.get(a.questionId)! - firstPosition.get(b.questionId)!).map(event => event.question))
    pkg.contentVersion = version
    pkg.runtimeHistory = { versions: versions.slice(0, -1), variants, archivedQuestions }
    pkg.approval = { status: 'approved', approvedBy: 'Project owner through OCUS administrator page', approvedAt: events[events.length - 1].createdAt,
      decisionReference: 'Published release plus explicit, version-bound administrator decisions stored in the existing reporting database.',
      sourceKeyDecisions: [...(pkg.approval.sourceKeyDecisions ?? []), ...[...decisionsForActive].map(([questionId, decisionReference]) => ({ questionId, decisionReference }))],
    }
  }
  return { catalog: catalogSchema.parse(catalog), decisions }
}

export function createRuntimeCatalogLoader(base: Catalog) {
  let cache: { database: SqlDatabase; revision: number; state: Promise<RuntimeState> } | undefined
  return async (database?: SqlDatabase): Promise<RuntimeState> => {
    if (!database) return { catalog: base, decisions: [] }
    const last = await database.prepare('SELECT COALESCE(MAX(seq), 0) AS revision FROM question_activations').bind().first<{ revision: number }>()
    const revision = Number(last?.revision ?? 0)
    if (cache?.database === database && cache.revision === revision) return cache.state
    const state = (async () => {
      const rows = await database.prepare('SELECT seq, decision_json FROM question_activations WHERE seq <= ? ORDER BY seq').bind(revision).all<ActivationRow>()
      return applyDecisions(base, rows.results)
    })()
    cache = { database, revision, state }
    try { return await state } catch (error) { if (cache?.state === state) cache = undefined; throw error }
  }
}
