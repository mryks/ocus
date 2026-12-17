import { complaintListSchema } from '../domain/complaints'
import { apiUrl } from '../config'
import { reviewRequest, supplementalApiUrl } from './review-api'

export async function loadComplaintReports(token: string, before: string | null) {
  const path = `/api/admin/complaints${before ? `?before=${encodeURIComponent(before)}` : ''}`
  const extra = supplementalApiUrl(path)
  const pages = await Promise.all([apiUrl(path), ...(extra ? [extra] : [])].map(async url => complaintListSchema.parse(await reviewRequest(url, { headers: { Authorization: `Bearer ${token}` } }))))
  const sorted = pages.flatMap(p => p.reports).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id.localeCompare(a.id))
  const reports = sorted.slice(0, 50)
  const last = reports.at(-1)
  return { reports, nextCursor: last && (sorted.length > 50 || pages.some(p => p.nextCursor)) ? `${Date.parse(last.createdAt)}:${last.id}` : null }
}
