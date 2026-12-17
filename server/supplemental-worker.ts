import catalogData from '../src/content/catalog.json'
import reviewData from '../src/content/question-review.json'
import historyData from '../src/content/release-history.json'
import { catalogSchema, moduleSchema } from '../src/domain/content'
import { reviewCatalogSchema } from '../src/domain/question-review'
import { createApiHandler } from './site-handler'
import type { ReportingEnv } from './complaints'

// Own only the new module. No replication, reset or proxying of the legacy D1.
const moduleId = 'pedo-uam-c5afc7e6c2a4'
const catalog = catalogSchema.parse({ ...catalogData, modules: catalogData.modules.filter(m => m.id === moduleId) })
const review = reviewCatalogSchema.parse({ ...reviewData, modules: reviewData.modules.filter(m => m.id === moduleId) })
const history = historyData.modules.filter(m => m.id === moduleId).map(m => moduleSchema.parse(m))
const handler = createApiHandler(catalog, review, history)
export default {
  async fetch(request: Request, env: ReportingEnv) {
    if (!new URL(request.url).pathname.startsWith('/api/')) return new Response('OCUS review service', { status: 404 })
    return handler(request, env, request.headers.get('CF-Connecting-IP') ?? 'unknown')
  },
}
