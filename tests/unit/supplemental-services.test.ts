import { afterEach, describe, expect, it, vi } from 'vitest'
vi.mock('../../src/content/services.json', () => ({ default: { supplementalOrigin: 'https://uam-review.test' } }))
import { loadReviewIndex, reviewEndpoint } from '../../src/services/review-api'
import { loadComplaintReports } from '../../src/services/complaint-api'

afterEach(() => vi.unstubAllGlobals())
const index = (id: string) => ({ modules: [{ id, title: id, questions: [] }] })
describe('Independent review storage ownership', () => {
  it('routes new threads and their moderation to UAM while preserving legacy endpoints and fixture isolation', () => {
    expect(reviewEndpoint('/questions/pedo-uam-q0383/suggestions')).toBe('https://uam-review.test/api/review/questions/pedo-uam-q0383/suggestions')
    expect(reviewEndpoint('/suggestions/123/moderate', true, false, 'pedo-uam-q0383')).toBe('https://uam-review.test/api/admin/review/suggestions/123/moderate')
    expect(reviewEndpoint('/questions/review-gsm-g004')).toBe('/api/review/questions/review-gsm-g004')
    expect(reviewEndpoint('/questions/pedo-utm-p110-jopin-review')).toBe('/api/review/questions/pedo-utm-p110-jopin-review')
    expect(reviewEndpoint('/questions/pedo-uam-q0383', false, true)).toBe('/api/dev-review/questions/pedo-uam-q0383')
  })
  it('combines module indexes, keeps public partial availability, and never masks failed administrator authorization', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(index(url.startsWith('https:') ? 'uam' : 'legacy'))))
    expect((await loadReviewIndex()).modules.map(m => m.id)).toEqual(['legacy', 'uam'])
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url.startsWith('https:') ? Response.json({ error: 'Invalid key' }, { status: 401 }) : Response.json(index('legacy'))))
    expect((await loadReviewIndex()).modules.map(m => m.id)).toEqual(['legacy'])
    await expect(loadReviewIndex(true)).rejects.toThrow('every review service')
  })
  it('does not query the production service from the nonmedical development index', async () => {
    const fetcher = vi.fn(async (url: string) => Response.json(index(url === '/api/dev-review' ? 'fixture' : 'unexpected')))
    vi.stubGlobal('fetch', fetcher)
    await loadReviewIndex(false, true)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(fetcher.mock.calls[0][0]).toBe('/api/dev-review')
  })
  it('reads both private report stores and refuses to show a falsely complete report list on auth failure', async () => {
    const fetcher = vi.fn(async () => Response.json({ reports: [], nextCursor: null }))
    vi.stubGlobal('fetch', fetcher)
    expect(await loadComplaintReports('test-only', null)).toEqual({ reports: [], nextCursor: null })
    expect(fetcher).toHaveBeenCalledTimes(2)
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'Invalid administrator key' }, { status: 401 })))
    await expect(loadComplaintReports('wrong', null)).rejects.toThrow('Invalid administrator key')
  })
})
