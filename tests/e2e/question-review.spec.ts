import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { parseEnv } from 'node:util'
import AxeBuilder from '@axe-core/playwright'

test('anonymous suggestions persist and a real owner decision activates only the isolated nonmedical fixture', async ({ page, request }) => {
  const key = parseEnv(await readFile('.env.local', 'utf8')).ADMIN_REPORT_TOKEN
  if (!key) throw Error('Local nonmedical fixture key is missing.')
  expect((await request.post('/api/dev-review/reset', { headers: { Authorization: `Bearer ${key}` } })).ok()).toBe(true)
  await page.goto('/dev/question-review/review-uji-lokal/fixture-review-color')
  await page.getByRole('radio', { name: 'A. Red', exact: true }).check()
  await page.getByLabel('Explanation (optional)', { exact: true }).fill('Red is the name of a color.')
  let retry = true
  await page.route('**/api/dev-review/questions/fixture-review-color/suggestions', async route => {
    if (retry) { retry = false; await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Temporary test outage.' }) }) }
    else await route.continue()
  })
  await page.getByRole('button', { name: 'Send suggestion', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Temporary test outage')
  await expect(page.getByRole('radio', { name: 'A. Red', exact: true })).toBeChecked()
  await page.getByRole('button', { name: 'Send suggestion', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Your suggestion is now public.' })).toBeVisible()
  await page.reload()
  await expect(page.locator('.suggestion-list li')).toHaveCount(1)
  await expect(page.locator('.suggestion-list')).toContainText('Anonymous')
  await expect(page.locator('.suggestion-list')).toContainText('Red is the name of a color.')
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([])
  await page.goto('/dev/admin/review')
  await page.getByLabel('Administrator access key', { exact: true }).fill(key)
  await page.getByRole('button', { name: 'Open review', exact: true }).click()
  await page.locator('.admin-review-layout aside button').filter({ hasText: 'T01' }).click()
  await page.getByRole('button', { name: 'Use this suggestion', exact: true }).click()
  await page.getByRole('checkbox', { name: 'I have checked the question, options, correct answer and explanation.', exact: true }).check()
  await page.getByRole('button', { name: 'Activate for practice', exact: true }).click()
  await expect(page.getByText('Answer published. It is active for new practice sessions.', { exact: true })).toBeVisible()
  const catalog = await (await request.get('/api/dev-catalog')).json()
  expect(catalog.modules.find((m: { id: string }) => m.id === 'review-uji-lokal').packages[0].questions).toHaveLength(2)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
