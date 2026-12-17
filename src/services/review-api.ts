import { apiUrl } from '../config'
import services from '../content/services.json'
import { reviewIndexSchema } from '../domain/question-review'

export const supplementalApiUrl = (path: string) => import.meta.env.MODE === 'development' ? null : services.supplementalOrigin ? new URL(path, services.supplementalOrigin).href : null
export function reviewEndpoint(path: string, admin = false, isDev = false, questionId = '') {
  const prefix = import.meta.env.DEV && isDev ? (admin ? '/api/dev-admin-review' : '/api/dev-review') : admin ? '/api/admin/review' : '/api/review'
  const owned = (path.match(/^\/questions\/([^/?]+)/)?.[1] ?? questionId).startsWith('pedo-uam-')
  return !(import.meta.env.DEV && isDev) && owned ? supplementalApiUrl(prefix + path) ?? apiUrl(prefix + path) : apiUrl(prefix + path)
}
export async function reviewRequest(url: string, options: RequestInit = {}) {
  const response = await fetch(url, { credentials: 'omit', cache: 'no-store', ...options })
  const body = await response.json().catch(() => null)
  if (!response.ok) throw Error(typeof body?.error === 'string' && body.error.length < 300 ? body.error : 'This request could not complete. Please try again.')
  return body
}
/** Each thread keeps its original storage service, including all old suggestions. */
export async function loadReviewIndex(admin = false, isDev = false, options: RequestInit = {}) {
  const path = admin ? '/api/admin/review' : '/api/review'
  const other = !(import.meta.env.DEV && isDev) ? supplementalApiUrl(path) : null
  const urls = [reviewEndpoint('', admin, isDev), ...(other ? [other] : [])]
  const results = await Promise.allSettled(urls.map(async url => reviewIndexSchema.parse(await reviewRequest(url, options))))
  // Authentication failures cannot be concealed by a partial admin index.
  if (admin && results.some(r => r.status === 'rejected')) throw Error('Could not open every review service. Check your access key and try again.')
  const available = results.flatMap(r => r.status === 'fulfilled' ? r.value.modules : [])
  if (!available.length) throw Error('Question review could not load. Please try again.')
  if (new Set(available.map(m => m.id)).size !== available.length) throw Error('Review module ownership is inconsistent.')
  return { modules: available }
}
