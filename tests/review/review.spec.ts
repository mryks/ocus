import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { readFile, mkdir } from 'node:fs/promises'
import { fixtureReviewPracticeCatalog } from '../../src/dev/review-fixture'
import type { Session } from '../../src/domain/session'

const moduleId = 'review-uji-lokal', packageId = 'review-paket-uji'
const base = `/dev/module/${moduleId}`
const key = `cbt:v1:${moduleId}:${packageId}`
async function number(page: Page, n: number) {
  const toolbar = page.locator('.mobile-exam-toolbar')
  if (await toolbar.isVisible()) {
    await toolbar.getByRole('button', { name: 'Questions', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: new RegExp(`^Question ${n},`) }).click()
  } else await page.locator('.exam-sidebar').getByRole('button', { name: new RegExp(`^Question ${n},`) }).click()
}
async function finish(page: Page) {
  await page.getByRole('button', { name: 'Finish practice', exact: true }).filter({ visible: true }).click()
  await page.getByRole('button', { name: 'Submit answers', exact: true }).click()
}

test('module order and public review keep GSM and Pedo separate, including original question images', async ({ page }, info) => {
  await page.goto('/')
  await expect(page.locator('.module-item h2').first()).toHaveText('Pedo utm')
  await expect(page.locator('.module-item h2').nth(1)).toHaveText('GSM')
  await page.getByRole('link', { name: 'Question review', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'GSM', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Pedo utm', exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Review Pedo utm', exact: true }).click()
  await page.getByLabel('Find a question', { exact: true }).fill('P049')
  await page.locator('.review-question-list a').click()
  await expect(page.getByRole('heading', { name: 'P049', exact: true })).toBeVisible()
  const picture = page.locator('.review-question img')
  await expect.poll(() => picture.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true)
  await expect(page.getByRole('heading', { name: 'Suggest an answer', exact: true })).toBeVisible()
  await expect(page.locator('input[name="website"]')).toBeHidden()
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await mkdir('reports/visual', { recursive: true })
  await page.screenshot({ path: `reports/visual/${info.project.name}-question-review.png`, fullPage: true })
})

test('public suggestion, owner activation and correction preserve older sessions and scores', async ({ page, request }, info) => {
  const env = await readFile('.env.local', 'utf8')
  const token = /^ADMIN_REPORT_TOKEN=(.+)$/m.exec(env)?.[1].trim()
  if (!token) throw Error('Local test access key missing')
  const headers = { Authorization: `Bearer ${token}` }
  expect((await request.post('/api/dev-review/reset', { headers })).status()).toBe(200)
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  await page.goto(base)
  await page.getByRole('button', { name: 'Start practice', exact: true }).click()
  await expect(page.locator('.question-surface')).toBeVisible()
  const originalSession: Session = await page.evaluate(k => JSON.parse(localStorage.getItem(k)!), key)
  const original = fixtureReviewPracticeCatalog.modules.find(m => m.id === moduleId)!.packages[0].questions[0]
  await page.getByRole('radio').nth(originalSession.optionOrder[original.id].indexOf(original.correctOptionId)).check()
  await page.goto(`/dev/question-review/${moduleId}/fixture-review-color`)
  await page.getByRole('radio', { name: 'A. Red', exact: true }).check()
  await page.getByLabel('Explanation (optional)', { exact: true }).fill('Red is a color.')
  await page.getByLabel('Name or initials (optional)', { exact: true }).fill('QA')
  await page.getByRole('button', { name: 'Send suggestion', exact: true }).click()
  await expect(page.getByText('Your suggestion is now public.', { exact: true })).toBeVisible()
  await expect(page.locator('.suggestion-list .suggested-answer')).toHaveText('Red')
  expect((await (await request.get('/api/dev-catalog')).json()).modules.find((m: { id: string }) => m.id === moduleId).packages[0].questions).toHaveLength(1)

  const openAdmin = async () => {
    await page.goto('/dev/admin/review')
    await page.getByLabel('Administrator access key', { exact: true }).fill(token)
    await page.getByRole('button', { name: 'Open review', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible()
  }
  await openAdmin()
  await page.getByRole('button', { name: /T01.*Needs decision/ }).click()
  await page.getByRole('button', { name: 'Use this suggestion', exact: true }).click()
  await expect(page.getByLabel('Explanation (required)', { exact: true })).toHaveValue('Red is a color.')
  expect(await page.locator('.option-edit-row').evaluateAll(rows => rows.every(row => {
    const pick = row.querySelector('.correct-pick')!.getBoundingClientRect()
    const field = row.querySelector('textarea')!.getBoundingClientRect()
    return pick.right <= field.left || pick.bottom <= field.top
  }))).toBe(true)
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([])
  await page.screenshot({ path: `reports/visual/${info.project.name}-review-admin.png`, fullPage: true })
  await page.getByRole('checkbox', { name: 'I have checked the question, options, correct answer and explanation.', exact: true }).check()
  await page.getByRole('button', { name: 'Activate for practice', exact: true }).click()
  await expect(page.getByText('Answer published. It is active for new practice sessions.', { exact: true })).toBeVisible()
  let currentCatalog = await (await request.get('/api/dev-catalog')).json()
  let bank = currentCatalog.modules.find((m: { id: string }) => m.id === moduleId).packages[0]
  expect(bank.questions).toHaveLength(2)
  await page.getByRole('button', { name: 'Hide suggestion', exact: true }).click()
  const thread = await (await request.get('/api/dev-review/questions/fixture-review-color')).json()
  expect(thread.suggestions).toHaveLength(0)
  await page.getByRole('button', { name: 'Show suggestion', exact: true }).click()
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await expect(page.getByLabel('Administrator access key', { exact: true })).toHaveValue('')
  expect(await page.evaluate(() => Object.keys(localStorage).some(k => /token|access.?key/i.test(k)))).toBe(false)

  await page.goto(base)
  await page.getByRole('link', { name: 'Resume practice', exact: true }).click()
  await expect(page.getByRole('radio').nth(originalSession.optionOrder[original.id].indexOf(original.correctOptionId))).toBeChecked()
  await finish(page)
  await expect(page.locator('.score-display strong')).toHaveText('100')
  await page.goto(base)
  await page.getByLabel('Number of questions', { exact: true }).fill('2')
  await page.getByRole('button', { name: 'Start again', exact: true }).click()
  await page.getByRole('button', { name: 'Start again', exact: true }).filter({ visible: true }).last().click()
  await expect(page.locator('.question-surface')).toBeVisible()
  const saved: Session = await page.evaluate(k => JSON.parse(localStorage.getItem(k)!), key)
  for (let index = 0; index < saved.order.length; index++) {
    await number(page, index + 1)
    const q = bank.questions.find((q: { id: string }) => q.id === saved.order[index])
    await page.getByRole('radio').nth(saved.optionOrder[q.id].indexOf(q.correctOptionId)).check()
  }
  await finish(page)
  await expect(page.locator('.score-display strong')).toHaveText('100')
  const admitted = bank.questions.find((q: { id: string }) => q.id.startsWith('live-'))
  await openAdmin()
  await page.getByLabel('Include active questions', { exact: true }).check()
  await page.getByRole('button', { name: /T01.*Active/ }).click()
  await page.getByLabel('Question text (required)', { exact: true }).fill('Which of these names a piece of furniture?')
  await page.getByRole('radio', { name: 'Correct B', exact: true }).check()
  await page.getByLabel('Explanation (required)', { exact: true }).fill('A desk is a piece of furniture.')
  await page.getByRole('checkbox', { name: 'I have checked the question, options, correct answer and explanation.', exact: true }).check()
  await page.getByRole('button', { name: 'Publish updated answer', exact: true }).click()
  await expect(page.getByText('Answer published. It is active for new practice sessions.', { exact: true })).toBeVisible()
  currentCatalog = await (await request.get('/api/dev-catalog')).json()
  bank = currentCatalog.modules.find((m: { id: string }) => m.id === moduleId).packages[0]
  expect(bank.questions).toHaveLength(2)
  expect(bank.questions.some((q: { id: string }) => q.id === admitted.id)).toBe(false)
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await page.goto(base + '/review')
  await number(page, saved.order.indexOf(admitted.id) + 1)
  await expect(page.locator('.question-body')).toContainText('name of a color')
  await expect(page.getByText('Red is a color.', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Results summary', exact: true }).filter({ visible: true }).first().click()
  await expect(page.locator('.score-display strong')).toHaveText('100')
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([])
  await page.screenshot({ path: `reports/visual/${info.project.name}-review-old-score.png` })
  expect(errors).toEqual([])
})
