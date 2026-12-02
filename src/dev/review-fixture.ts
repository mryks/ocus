import { fixtureCatalog } from './fixture.ts'
import type { ReviewCatalog } from '../domain/question-review'
import type { Catalog } from '../domain/content'

/** Non-medical workflow fixture. Imported by the development server only. */
const reviewModule = structuredClone(fixtureCatalog.modules[0])
reviewModule.id = 'review-uji-lokal'
reviewModule.title = 'Review workflow · non-medical'
reviewModule.packages[0].id = 'review-paket-uji'
reviewModule.packages[0].title = 'Review workflow fixture'
reviewModule.packages[0].questions = reviewModule.packages[0].questions.slice(0, 1)
reviewModule.packages[0].contentVersion = 'b'.repeat(64)
export const fixtureReviewPracticeCatalog: Catalog = { schemaVersion: 1, modules: [...fixtureCatalog.modules, reviewModule] }
export const fixtureReviewCatalog: ReviewCatalog = { schemaVersion: 1, modules: [{ id: reviewModule.id, title: reviewModule.title, questions: [{
  id: 'fixture-review-color', code: 'T01', version: '7'.repeat(64), issue: 'answer-review',
  blocks: [{ type: 'paragraph', text: 'Which of these is the name of a color?' }],
  options: [{ id: 'fixture-review-red', text: 'Red' }, { id: 'fixture-review-desk', text: 'Desk' }],
  source: { file: 'non-medical-fixture', location: 'Local test only', originalNumber: 'T01' },
}] }] }
