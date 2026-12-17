import { useCallback, useEffect, useRef, useState } from 'react'
import { App } from '../App'
import { catalogSchema, type Catalog } from '../domain/content'
import { apiUrl } from '../config'
import { mergePublishedCatalog } from '../domain/published-catalog'
import { reviewIndexSchema } from '../domain/question-review'
import { PublishedServices } from './PublishedServices'

const cacheKey = 'ocus:published-catalog:v1'
function savedCatalog(): Catalog | null {
  try { const saved = localStorage.getItem(cacheKey); return saved ? catalogSchema.parse(JSON.parse(saved)) : null } catch { return null }
}
export function RuntimeApp({ initialCatalog, isDev, contentError }: { initialCatalog: Catalog; isDev: boolean; contentError: boolean }) {
  const [state, setState] = useState(() => {
    const cached = isDev ? null : savedCatalog()
    return { catalog: cached ? mergePublishedCatalog(initialCatalog, cached) : initialCatalog, serviceCatalog: cached, reviewModuleIds: [] as string[] }
  })
  const [ready, setReady] = useState(false)
  const [notice, setNotice] = useState('')
  const inFlight = useRef<Promise<void> | null>(null)
  const lastFetch = useRef(0)
  const refresh = useCallback((force = false) => {
    if (inFlight.current) return inFlight.current
    if (!force && Date.now() - lastFetch.current < 10000) return Promise.resolve()
    lastFetch.current = Date.now()
    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), 5000)
    const endpoint = import.meta.env.DEV && isDev ? '/api/dev-catalog' : '/api/catalog'
    const work = (async () => {
      try {
        const reviewEndpoint = import.meta.env.DEV && isDev ? '/api/dev-review' : '/api/review'
        const [catalogResult, reviewResult] = await Promise.allSettled([
          fetch(apiUrl(endpoint), { signal: controller.signal, credentials: 'omit', cache: 'no-store' }).then(async response => {
            if (!response.ok) throw Error('Unavailable')
            return catalogSchema.parse(await response.json())
          }),
          fetch(apiUrl(reviewEndpoint), { signal: controller.signal, credentials: 'omit', cache: 'no-store' }).then(async response => {
            if (!response.ok) throw Error('Unavailable')
            return reviewIndexSchema.parse(await response.json()).modules.map(m => m.id)
          }),
        ])
        const next = catalogResult.status === 'fulfilled' ? catalogResult.value : null
        setState(previous => ({
          catalog: next ? isDev ? next : mergePublishedCatalog(initialCatalog, next) : previous.catalog,
          serviceCatalog: next ?? previous.serviceCatalog,
          reviewModuleIds: reviewResult.status === 'fulfilled' ? reviewResult.value : previous.reviewModuleIds,
        }))
        if (!next) throw Error('Unavailable')
        setNotice('')
        // Cache the actual service response, not locally added modules: it also
        // tells the client which versions the reporting service can recognize.
        if (!isDev) try { localStorage.setItem(cacheKey, JSON.stringify(next)) } catch { /* Progress storage takes priority over caching public data. */ }
      } catch { setNotice('Updates are unavailable. Showing the last available question banks.') }
      finally { clearTimeout(timeout); setReady(true); inFlight.current = null }
    })()
    inFlight.current = work
    return work
  }, [isDev, initialCatalog])
  useEffect(() => {
    void refresh(true)
    const focus = () => {
      const currentPath = location.hash.startsWith('#/') ? location.hash.slice(1) : location.pathname
      if (!/\/module\/[^/]+\/(?:exam|review|results)$/.test(currentPath)) void refresh()
    }
    const updated = () => { void refresh(true) }
    window.addEventListener('focus', focus)
    window.addEventListener('ocus:catalog-updated', updated)
    return () => { window.removeEventListener('focus', focus); window.removeEventListener('ocus:catalog-updated', updated) }
  }, [refresh])
  return <PublishedServices value={isDev ? undefined : { catalog: state.serviceCatalog, reviewModuleIds: state.reviewModuleIds }}><App catalog={state.catalog} isDev={isDev} contentError={contentError} contentLoading={!ready} catalogNotice={notice} onCatalogRefresh={() => { void refresh() }}/></PublishedServices>
}
