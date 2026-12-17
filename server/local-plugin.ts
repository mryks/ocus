import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import path from 'node:path'
import type { Plugin } from 'vite'
import { authorized, handleComplaints } from './complaints.ts'
import { sqliteAdapter } from './sqlite.ts'
import publicCatalog from '../src/content/catalog.json' with { type: 'json' }
import { fixtureCatalog } from '../src/dev/fixture.ts'
import { catalogSchema, moduleSchema } from '../src/domain/content.ts'
import releaseHistory from '../src/content/release-history.json' with { type: 'json' }
import { createDraftPreviewLoader, localPreviewRequestAllowed, previewHeaders } from './draft-preview.ts'
import { createPendingModulePreviewLoader } from './pending-module-preview.ts'
import { createApiHandler } from './site-handler.ts'
import { createRuntimeCatalogLoader } from './runtime-catalog.ts'
import { reviewMethod } from './question-review.ts'
import reviewData from '../src/content/question-review.json' with { type: 'json' }
import { reviewCatalogSchema } from '../src/domain/question-review.ts'
import { fixtureReviewCatalog, fixtureReviewPracticeCatalog } from '../src/dev/review-fixture.ts'

export function localReportingPlugin(secret: string): Plugin {
  return { name: 'ocus-local-reporting', apply: 'serve', configureServer(server) {
    const draftModule = process.env.OCUS_DRAFT_MODULE ?? 'gsm'
    if (!['gsm', 'pedo-uam'].includes(draftModule)) throw Error('Modul preview tidak dikenal.')
    const loadDraftPreview = draftModule === 'pedo-uam' ? createPendingModulePreviewLoader() : createDraftPreviewLoader()
    if (!secret) {
      const file = path.join(process.cwd(), '.env.local')
      const current = existsSync(file) ? readFileSync(file, 'utf8') : ''
      secret = randomBytes(32).toString('hex')
      writeFileSync(file, `${current}\nADMIN_REPORT_TOKEN=${secret}\n`, 'utf8')
    }
    const directory = path.join(process.cwd(), 'content/private/runtime')
    mkdirSync(directory, { recursive: true })
    const database = new DatabaseSync(path.join(directory, 'complaints.sqlite'))
    database.exec(readFileSync(path.join(process.cwd(), 'migrations/0001_complaints.sql'), 'utf8'))
    database.exec(readFileSync(path.join(process.cwd(), 'drizzle/0002_question_review.sql'), 'utf8'))
    const env = { REPORTS_DB: sqliteAdapter(database), ADMIN_REPORT_TOKEN: secret }
    const history = releaseHistory.modules.map(m => moduleSchema.parse(m))
    const api = createApiHandler(catalogSchema.parse(publicCatalog), reviewCatalogSchema.parse(reviewData), history)
    const fixtureDatabase = new DatabaseSync(':memory:')
    fixtureDatabase.exec(readFileSync(path.join(process.cwd(), 'migrations/0001_complaints.sql'), 'utf8'))
    fixtureDatabase.exec(readFileSync(path.join(process.cwd(), 'drizzle/0002_question_review.sql'), 'utf8'))
    const fixtureEnv = { REPORTS_DB: sqliteAdapter(fixtureDatabase), ADMIN_REPORT_TOKEN: secret }
    const fixtureApi = createApiHandler(fixtureReviewPracticeCatalog, fixtureReviewCatalog)
    const loadReportingCatalog = createRuntimeCatalogLoader(catalogSchema.parse({ schemaVersion: 1, modules: [...publicCatalog.modules, ...fixtureCatalog.modules] }), reviewCatalogSchema.parse(reviewData), history)
    server.httpServer?.once('close', () => { database.close(); fixtureDatabase.close() })
    server.middlewares.use(async (req, res, next) => {
      const requestUrl = new URL(req.url ?? '/', `http://${req.headers.host ?? '127.0.0.1'}`)
      const draftApi = requestUrl.pathname.startsWith('/api/dev-preview/')
      const draftImage = draftModule === 'pedo-uam'
        ? /^\/assets\/content\/pedo-uam-c5afc7e6c2a4\/u[0-9]{3}-[a-f0-9]{12}\.(png|jpg)$/.test(requestUrl.pathname)
        : requestUrl.pathname === '/assets/content/gsm-569a327df59b/causal-pies-utm2019-q3.png'
      const fixtureReview = requestUrl.pathname.startsWith('/api/dev-review') || requestUrl.pathname.startsWith('/api/dev-admin-review') || requestUrl.pathname === '/api/dev-catalog'
      const fixtureReset = requestUrl.pathname === '/api/dev-review/reset'
      if (!draftApi && !draftImage && !fixtureReview && !reviewMethod(requestUrl.pathname) && !['/api/complaints', '/api/admin/complaints'].includes(requestUrl.pathname)) { next(); return }
      try {
        if (draftApi || draftImage) {
          const headers = new Headers()
          for (const [name, value] of Object.entries(req.headers)) if (value) headers.set(name, Array.isArray(value) ? value.join(', ') : value)
          const request = new Request(requestUrl, { headers })
          if (!localPreviewRequestAllowed(request, req.socket.remoteAddress ?? '')) { res.writeHead(403, previewHeaders); res.end(); return }
          if (!['/api/dev-preview/catalog', '/api/dev-preview/complaints'].includes(requestUrl.pathname) && !draftImage) { res.writeHead(404, previewHeaders); res.end(); return }
          const method = requestUrl.pathname === '/api/dev-preview/complaints' ? 'POST' : 'GET'
          if (req.method !== method) { res.writeHead(405, { ...previewHeaders, Allow: method }); res.end(); return }
          if (method === 'GET') {
            const snapshot = await loadDraftPreview()
            const data = draftImage ? snapshot.assets.get(requestUrl.pathname) : JSON.stringify(snapshot.catalog)
            if (!data) { res.writeHead(404, previewHeaders); res.end(); return }
            res.writeHead(200, { ...previewHeaders, 'Content-Type': draftImage ? requestUrl.pathname.endsWith('.jpg') ? 'image/jpeg' : 'image/png' : 'application/json' }); res.end(data); return
          }
        }
        const chunks: Buffer[] = []; let length = 0
        for await (const chunk of req) { length += chunk.length; if (length > 65536) { res.writeHead(413); res.end(); return }; chunks.push(Buffer.from(chunk)) }
        const headers = new Headers()
        for (const [name, value] of Object.entries(req.headers)) if (value) headers.set(name, Array.isArray(value) ? value.join(', ') : value)
        const body = Buffer.concat(chunks)
        if (fixtureReset) {
          const resetRequest = new Request(requestUrl, { headers })
          if (!localPreviewRequestAllowed(resetRequest, req.socket.remoteAddress ?? '')) { res.writeHead(403); res.end(); return }
          if (req.method !== 'POST') { res.writeHead(405); res.end(); return }
          if (!await authorized(resetRequest, secret)) { res.writeHead(401); res.end(); return }
          // This database exists only in memory, contains non-medical fixtures, and is never the user's database.
          fixtureDatabase.exec('DELETE FROM question_suggestions; DELETE FROM question_activations;')
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify({ accepted: true })); return
        }
        if (fixtureReview) requestUrl.pathname = requestUrl.pathname.replace(/^\/api\/dev-admin-review/, '/api/admin/review').replace(/^\/api\/dev-review/, '/api/review').replace(/^\/api\/dev-catalog$/, '/api/catalog')
        if (draftApi) requestUrl.pathname = '/api/complaints'
        const request = new Request(requestUrl, { method: req.method, headers, ...(body.length ? { body } : {}) })
        const address = req.socket.remoteAddress ?? 'local'
        const response = reviewMethod(requestUrl.pathname) ? await (fixtureReview ? fixtureApi(request, fixtureEnv, address) : api(request, env, address))
          : await handleComplaints(request, env, draftApi ? (await loadDraftPreview()).catalog : (await loadReportingCatalog(env.REPORTS_DB)).catalog, address, draftApi)
        if (draftApi) for (const [key, value] of Object.entries(previewHeaders)) response.headers.set(key, value)
        res.writeHead(response.status, Object.fromEntries(response.headers)); res.end(await response.text())
      } catch { res.writeHead(503, { ...previewHeaders, 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: draftApi || draftImage ? 'Draf preview belum dapat dimuat. Jalankan ulang validasi konten lalu coba lagi.' : 'Layanan laporan lokal belum tersedia.' })) }
    })
  } }
}
