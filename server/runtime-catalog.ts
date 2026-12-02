import { canonicalJson, catalogSchema, type Catalog, type LearningModule, type Question } from '../src/domain/content.ts'
import { decisionSchema, type ReviewCatalog, type ReviewDecision } from '../src/domain/question-review.ts'
import { digest, type SqlDatabase } from './complaints.ts'

export type ActivationRow = { seq: number; decision_json: string }
export type RuntimeState = { catalog: Catalog; decisions: ReviewDecision[] }
export const sha256 = async (value: string) => [...await digest(value)].map(b => b.toString(16).padStart(2, '0')).join('')
const emptyReview: ReviewCatalog = { schemaVersion: 1, modules: [] }

async function replay(module: LearningModule, events: ReviewDecision[], manifest: ReviewCatalog) {
  if (!events.length) return
  const pkg = module.packages[0]
  let version = pkg.contentVersion
  const live = [...pkg.questions]
  const versions = [{ contentVersion: version, revision: 0, questionCount: live.length, questionIds: live.map(q => q.id) }]
  const latest = new Map<string, Question>()
  const variants: NonNullable<typeof pkg.runtimeHistory>['variants'] = []
  const archivedQuestions: Question[] = []
  const decisionsForActive = new Map<string, string>()
  for (const event of events) {
    const definition = manifest.modules.find(m => m.id === module.id)?.questions.find(q => q.id === event.questionId)
    const target = definition?.replacesQuestionId ?? event.questionId
    const previous = latest.get(target) ?? live.find(q => q.id === target)
    const position = previous ? live.findIndex(q => q.id === previous.id) : live.length
    if (previous) {
      archivedQuestions.push(previous)
      const variant = variants.find(v => v.questionId === previous.id)
      if (variant) variant.retired = event.revision
      else variants.push({ questionId: previous.id, introduced: 0, retired: event.revision, position })
      decisionsForActive.delete(previous.id)
      live[position] = event.question
    } else live.push(event.question)
    variants.push({ questionId: event.question.id, introduced: event.revision, retired: null, position })
    latest.set(target, event.question)
    decisionsForActive.set(event.question.id, `Administrator decision ${event.id}, ${event.createdAt}; retained as ambiguous, not independently verified.`)
    version = await sha256(version + '\n' + canonicalJson(event.question))
    versions.push({ contentVersion: version, revision: event.revision, questionCount: live.length, questionIds: live.map(q => q.id) })
  }
  pkg.questions = live
  pkg.contentVersion = version
  pkg.runtimeHistory = { versions: versions.slice(0, -1), variants, archivedQuestions }
  pkg.approval = { status: 'approved', approvedBy: 'Project owner through OCUS administrator page', approvedAt: events[events.length - 1].createdAt,
    decisionReference: 'Published release plus explicit, version-bound administrator decisions stored in the existing reporting database.',
    sourceKeyDecisions: [...(pkg.approval.sourceKeyDecisions ?? []).filter(d => live.some(q => q.id === d.questionId)), ...[...decisionsForActive].map(([questionId, decisionReference]) => ({ questionId, decisionReference }))] }
}

/** Static source additions and append-only owner corrections both preserve prior questions and scores. */
export async function applyDecisions(base: Catalog, rows: ActivationRow[], manifest: ReviewCatalog = emptyReview, releaseHistory: LearningModule[] = []): Promise<RuntimeState> {
  const catalog = structuredClone(base)
  const decisions = rows.map(row => decisionSchema.parse({ ...JSON.parse(row.decision_json), revision: row.seq }))
  for (const module of catalog.modules) {
    const events = decisions.filter(event => event.moduleId === module.id)
    await replay(module, events, manifest)
    const pkg = module.packages[0]
    for (const historicalModule of releaseHistory.filter(m => m.id === module.id)) {
      const older = structuredClone(historicalModule)
      if (older.packages[0].id !== pkg.id) throw Error('Historical package identity differs')
      // Also cover decisions made while an approved source update is being rolled out.
      await replay(older, events, manifest)
      const oldPkg = older.packages[0]
      pkg.runtimeHistory ??= { versions: [], variants: [], archivedQuestions: [] }
      const all = new Map([...pkg.questions, ...pkg.runtimeHistory.archivedQuestions].map(q => [q.id, q]))
      for (const q of [...oldPkg.questions, ...(oldPkg.runtimeHistory?.archivedQuestions ?? [])]) {
        const existing = all.get(q.id)
        if (existing && canonicalJson(existing) !== canonicalJson(q)) throw Error('A historical question ID was changed; use a new version identity')
        if (!existing) { pkg.runtimeHistory.archivedQuestions.push(q); all.set(q.id, q) }
      }
      const versions = [...(oldPkg.runtimeHistory?.versions ?? []), { contentVersion: oldPkg.contentVersion, revision: events.at(-1)?.revision ?? 0, questionCount: oldPkg.questions.length, questionIds: oldPkg.questions.map(q => q.id) }]
      for (const v of versions) if (v.contentVersion !== pkg.contentVersion && !pkg.runtimeHistory.versions.some(existing => existing.contentVersion === v.contentVersion)) pkg.runtimeHistory.versions.push(v)
    }
  }
  return { catalog: catalogSchema.parse(catalog), decisions }
}

export function createRuntimeCatalogLoader(base: Catalog, manifest: ReviewCatalog = emptyReview, releaseHistory: LearningModule[] = []) {
  let cache: { database: SqlDatabase; revision: number; state: Promise<RuntimeState> } | undefined
  return async (database?: SqlDatabase): Promise<RuntimeState> => {
    if (!database) return applyDecisions(base, [], manifest, releaseHistory)
    const last = await database.prepare('SELECT COALESCE(MAX(seq), 0) AS revision FROM question_activations').bind().first<{ revision: number }>()
    const revision = Number(last?.revision ?? 0)
    if (cache?.database === database && cache.revision === revision) return cache.state
    const state = (async () => {
      const rows = await database.prepare('SELECT seq, decision_json FROM question_activations WHERE seq <= ? ORDER BY seq').bind(revision).all<ActivationRow>()
      return applyDecisions(base, rows.results, manifest, releaseHistory)
    })()
    cache = { database, revision, state }
    try { return await state } catch (error) { if (cache?.state === state) cache = undefined; throw error }
  }
}
