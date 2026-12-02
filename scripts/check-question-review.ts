import { readFile, access } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { canonicalJson } from '../src/domain/content.ts'
import { reviewCatalogSchema } from '../src/domain/question-review.ts'

const catalog = reviewCatalogSchema.parse(JSON.parse(await readFile('src/content/question-review.json', 'utf8')))
const practice = JSON.parse(await readFile('src/content/catalog.json', 'utf8'))
for (const module of catalog.modules) for (const question of module.questions) {
  const { version, ...payload } = question
  const actual = createHash('sha256').update(canonicalJson(payload)).digest('hex')
  if (actual !== version) throw new Error(`Review version mismatch: ${question.code}`)
  if (question.replacesQuestionId && !practice.modules.find((m: { id: string }) => m.id === module.id)?.packages[0].questions.some((q: { id: string }) => q.id === question.replacesQuestionId)) throw Error(`Unknown linked practice question: ${question.code}`)
  for (const block of question.blocks) if (block.type === 'image') await access('public' + block.src)
}
console.log(`Review catalog valid: ${catalog.modules.map(m => `${m.title} ${m.questions.length}`).join('; ')}. No answer keys in this catalog.`)
