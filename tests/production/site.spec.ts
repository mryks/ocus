import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { readFile, mkdir } from 'node:fs/promises'
import rawCatalog from '../../src/content/catalog.json' with { type: 'json' }
import { catalogSchema, questionsAtVersion } from '../../src/domain/content'
import releaseHistory from '../../src/content/release-history.json' with { type: 'json' }
import type { Session } from '../../src/domain/session'
import { reviewDetailSchema, reviewIndexSchema } from '../../src/domain/question-review'

let catalog = catalogSchema.parse(rawCatalog)
let module = catalog.modules[0], pkg = module.packages[0]
const pages = process.env.OCUS_TEST_PAGES === '1'
const appPath = (path: string) => pages ? '/ocus/#' + path : path
const apiPath = (path: string) => (process.env.OCUS_TEST_REPORTS_ORIGIN ?? '') + path
const base = appPath(`/module/${module.id}`)
const key = `cbt:v1:${module.id}:${pkg.id}`
test.beforeAll(async ({ request }) => {
  const response = await request.get(apiPath('/api/catalog'))
  expect(response.status()).toBe(200)
  catalog = catalogSchema.parse(await response.json())
  module = catalog.modules.find(m => m.id === module.id)!
  pkg = module.packages[0]
})
async function number(page: Page, n: number) {
  await expect(page.locator('.question-surface')).toBeVisible()
  const toolbar = page.locator('.mobile-exam-toolbar')
  if (await toolbar.isVisible()) {
    await toolbar.getByRole('button', { name: 'Questions' }).click()
    await page.getByRole('dialog').getByRole('button', { name: new RegExp(`^Question ${n},`) }).click()
  } else await page.locator('.exam-sidebar').getByRole('button', { name: new RegExp(`^Question ${n},`) }).click()
}
test('produksi: katalog, CSP, sesi, gambar, nilai, protes tersimpan dan akses pengelola', async ({ page, request }, info) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(() => {
    (window as unknown as { cspViolations: string[] }).cspViolations = []
    document.addEventListener('securitypolicyviolation', event => (window as unknown as { cspViolations: string[] }).cspViolations.push(`${event.effectiveDirective}: ${event.blockedURI}; ${event.sourceFile}:${event.lineNumber}; ${event.sample}`))
  })
  const home = await page.goto(appPath('/'))
  expect(home?.status()).toBe(200)
  if (pages) await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute('content', /strict-dynamic/)
  else expect(home?.headers()['content-security-policy']).toContain("'strict-dynamic'")
  await expect(page.getByRole('heading', { name: 'GSM', exact: true })).toBeVisible()
  await expect(page.getByText(`${pkg.questions.length} questions`, { exact: false })).toBeVisible()
  await expect(page.getByText('Preview lokal', { exact: false })).toHaveCount(0)
  await page.goto(base)
  await page.getByRole('button', { name: 'Start practice', exact: true }).click()
  const session: Session = await page.evaluate(k => JSON.parse(localStorage.getItem(k)!), key)
  const first = pkg.questions.find(q => q.id === session.order[0])!
  await page.getByRole('radio').nth(session.optionOrder[first.id].indexOf(first.correctOptionId)).check()
  await page.reload()
  await page.getByRole('link', { name: 'Resume practice', exact: true }).click()
  await expect(page.getByRole('radio').nth(session.optionOrder[first.id].indexOf(first.correctOptionId))).toBeChecked()
  const imageQuestion = pkg.questions.find(q => q.blocks.some(b => b.type === 'image'))!
  const image = imageQuestion.blocks.find(b => b.type === 'image')!
  await number(page, session.order.indexOf(imageQuestion.id) + 1)
  await page.getByRole('radio').nth(session.optionOrder[imageQuestion.id].indexOf(imageQuestion.correctOptionId)).check()
  const picture = page.getByRole('img', { name: image.alt, exact: true })
  await picture.scrollIntoViewIfNeeded()
  await expect.poll(() => picture.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true)
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([])
  await mkdir('reports/visual', { recursive: true })
  await page.screenshot({ path: `reports/visual/${info.project.name}-production-exam.png` })
  await page.getByRole('button', { name: 'Finish practice', exact: true }).filter({ visible: true }).click()
  await page.getByRole('button', { name: 'Submit answers', exact: true }).click()
  await expect(page.getByText(`${first.id === imageQuestion.id ? 1 : 2} correct out of ${pkg.questions.length} questions`, { exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Review answers', exact: true }).click()
  await number(page, session.order.indexOf(imageQuestion.id) + 1)
  await page.getByRole('button', { name: 'Report an answer', exact: true }).click()
  const dialog = page.getByRole('dialog')
  const reason = `Uji deployment OCUS ${info.project.name} ${crypto.randomUUID()} — laporan pengujian`
  await dialog.getByLabel('Reason (required)', { exact: true }).fill(reason)
  const sent = page.waitForResponse(r => r.url().endsWith('/api/complaints') && r.request().method() === 'POST')
  await dialog.getByRole('button', { name: 'Send report', exact: true }).click()
  const response = await sent
  expect(response.status()).toBe(201)
  const receipt = await response.json()
  await expect(dialog.getByRole('heading', { name: 'Report received', exact: true })).toBeVisible()
  const env = await readFile('.env.production.local', 'utf8')
  const token = /^ADMIN_REPORT_TOKEN=(.+)$/m.exec(env)?.[1].trim()
  if (!token) throw Error('Kunci pengelola produksi belum tersedia.')
  expect((await request.get(apiPath('/api/admin/complaints'))).status()).toBe(401)
  const reportList = await request.get(apiPath('/api/admin/complaints'), { headers: { Authorization: `Bearer ${token}` } })
  expect(reportList.status()).toBe(200)
  expect((await reportList.json()).reports.find((r: { id: string }) => r.id === receipt.id)).toMatchObject({ reason, questionId: imageQuestion.id, contentVersion: pkg.contentVersion })
  await page.goto(appPath('/admin/reports'))
  await page.getByLabel('Administrator access key', { exact: true }).fill(token)
  await page.getByRole('button', { name: 'Open reports', exact: true }).click()
  await expect(page.getByText(reason, { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect(page.getByText(reason, { exact: true })).toBeVisible()
  expect(await page.evaluate(() => Object.keys(localStorage).some(k => /token/i.test(k)))).toBe(false)
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await expect(page.getByLabel('Administrator access key', { exact: true })).toHaveValue('')
  expect(errors).toEqual([])
  expect(await page.evaluate(() => (window as unknown as { cspViolations: string[] }).cspViolations)).toEqual([])
  for (const path of ['/api/dev-preview/catalog', '/content/private/drafts/gsm-akt22.json', '/output/pdf/GSM-tinjauan-34-kandidat.pdf']) expect((await request.get(apiPath(path))).status()).toBe(404)
  await page.goto(appPath('/preview'))
  await expect(page.getByRole('heading', { name: 'Page unavailable', exact: true })).toBeVisible()
})

test('production pre-practice report and subset score work independently of a full bank session',async({page},info)=>{
  await page.goto(base)
  await page.getByRole('button',{name:'Report an answer',exact:true}).click()
  const dialog=page.getByRole('dialog')
  await dialog.getByLabel('Find a question').fill('1')
  await dialog.locator('.question-picker-item').first().click()
  await dialog.getByLabel('Reason (required)',{exact:true}).fill('Uji deployment OCUS pre-practice '+info.project.name+' '+crypto.randomUUID())
  await dialog.getByLabel('Name or initials (optional)').fill('QA')
  await dialog.getByRole('button',{name:'Send report',exact:true}).click()
  await expect(dialog.getByRole('heading',{name:'Report received',exact:true})).toBeVisible()
  await dialog.getByRole('button',{name:'Close',exact:true}).click()
  expect(await page.evaluate(k=>localStorage.getItem(k),key)).toBeNull()
  await page.getByLabel('Number of questions',{exact:true}).fill('2')
  await page.getByRole('button',{name:'Start practice',exact:true}).click()
  const session:Session=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)!),key)
  expect(session.order).toHaveLength(2)
  const q=pkg.questions.find(q=>q.id===session.order[0])!
  await page.getByRole('radio').nth(session.optionOrder[q.id].indexOf(q.correctOptionId)).check()
  await page.getByRole('button',{name:'Finish practice',exact:true}).filter({visible:true}).click()
  await page.getByRole('button',{name:'Submit answers',exact:true}).click()
  await expect(page.locator('.score-display strong')).toHaveText('50')
})

test('Pedo utm: sesi terpisah dari GSM, subset dinilai benar dan laporan diterima backend', async ({ page, request }, info) => {
  const pedo = catalog.modules.find(item => item.title === 'Pedo utm')!
  expect(pedo).toBeDefined()
  const bank = pedo.packages[0]
  const pedoKey = `cbt:v1:${pedo.id}:${bank.id}`
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(appPath('/'))
  await expect(page.getByRole('heading', { name: 'GSM', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Pedo utm', exact: true })).toBeVisible()
  await page.goto(base)
  await page.getByLabel('Number of questions', { exact: true }).fill('1')
  await page.getByRole('button', { name: 'Start practice', exact: true }).click()
  await expect(page.locator('.question-surface')).toBeVisible()
  const gsmSession = await page.evaluate(k => localStorage.getItem(k), key)
  expect(gsmSession).not.toBeNull()
  await page.goto(appPath(`/module/${pedo.id}`))
  await page.getByRole('button', { name: 'Report an answer', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Find a question').fill('1')
  await dialog.locator('.question-picker-item').first().click()
  const reason = `Uji deployment OCUS Pedo utm ${info.project.name} ${crypto.randomUUID()}`
  await dialog.getByLabel('Reason (required)', { exact: true }).fill(reason)
  await dialog.getByLabel('Name or initials (optional)').fill('QA')
  const sent = page.waitForResponse(r => r.url().endsWith('/api/complaints') && r.request().method() === 'POST')
  await dialog.getByRole('button', { name: 'Send report', exact: true }).click()
  const response = await sent
  expect(response.status()).toBe(201)
  const receipt = await response.json()
  await expect(dialog.getByRole('heading', { name: 'Report received', exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  expect(await page.evaluate(k => localStorage.getItem(k), pedoKey)).toBeNull()
  await page.getByLabel('Number of questions', { exact: true }).fill('3')
  await page.getByRole('button', { name: 'Start practice', exact: true }).click()
  await expect(page.locator('.question-surface')).toBeVisible()
  const session: Session = await page.evaluate(k => JSON.parse(localStorage.getItem(k)!), pedoKey)
  expect(new Set(session.order).size).toBe(3)
  expect(session.order.every(id => bank.questions.some(q => q.id === id))).toBe(true)
  const first = bank.questions.find(q => q.id === session.order[0])!
  await page.getByRole('radio').nth(session.optionOrder[first.id].indexOf(first.correctOptionId)).check()
  await page.reload()
  await page.getByRole('link', { name: 'Resume practice', exact: true }).click()
  await expect(page.getByRole('radio').nth(session.optionOrder[first.id].indexOf(first.correctOptionId))).toBeChecked()
  await number(page, 2)
  const second = bank.questions.find(q => q.id === session.order[1])!
  const wrong = session.optionOrder[second.id].find(id => id !== second.correctOptionId)!
  await page.getByRole('radio').nth(session.optionOrder[second.id].indexOf(wrong)).check()
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([])
  await mkdir('reports/visual', { recursive: true })
  await page.screenshot({ path: `reports/visual/${info.project.name}-pedo-exam.png` })
  await page.getByRole('button', { name: 'Finish practice', exact: true }).filter({ visible: true }).click()
  await page.getByRole('button', { name: 'Submit answers', exact: true }).click()
  await expect(page.getByText('1 correct out of 3 questions', { exact: true })).toBeVisible()
  await expect(page.locator('.score-display strong')).toHaveText('33.3')
  await page.getByRole('link', { name: 'Review answers', exact: true }).click()
  await expect(page.locator('.question-surface')).toBeVisible()
  expect(await page.evaluate(k => localStorage.getItem(k), key)).toBe(gsmSession)
  const env = await readFile('.env.production.local', 'utf8')
  const token = /^ADMIN_REPORT_TOKEN=(.+)$/m.exec(env)?.[1].trim()
  if (!token) throw Error('Kunci pengelola produksi belum tersedia.')
  const reports = await request.get(apiPath('/api/admin/complaints'), { headers: { Authorization: `Bearer ${token}` } })
  expect(reports.status()).toBe(200)
  expect((await reports.json()).reports.find((r: { id: string }) => r.id === receipt.id)).toMatchObject({
    reason, moduleId: pedo.id, packageId: bank.id, contentVersion: bank.contentVersion,
  })
  expect(errors).toEqual([])
})

test('public review separates modules, loads source images and protects publishing decisions', async ({ page, request }) => {
  await page.goto(appPath('/'))
  await expect(page.locator('.module-item h2').first()).toHaveText('Pedo utm')
  await page.getByRole('link', { name: 'Question review', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'GSM', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Pedo utm', exact: true })).toBeVisible()
  const index = reviewIndexSchema.parse(await (await request.get(apiPath('/api/review'))).json())
  expect(index.modules.map(m => m.title)).toEqual(['GSM', 'Pedo utm'])
  expect(index.modules.find(m => m.title === 'GSM')!.questions.length).toBeGreaterThan(0)
  const pedo = index.modules.find(m => m.title === 'Pedo utm')!
  const pictureQuestion = pedo.questions.find(q => q.code === 'P049')!
  await page.goto(appPath(`/question-review/${pedo.id}/${pictureQuestion.id}`))
  await expect(page.getByRole('heading', { name: 'P049', exact: true })).toBeVisible()
  const picture = page.locator('.review-question img')
  await expect.poll(() => picture.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true)
  const detail = reviewDetailSchema.parse(await (await request.get(apiPath(`/api/review/questions/${pictureQuestion.id}`))).json())
  expect(detail.question).not.toHaveProperty('correctOptionId')
  expect((await request.get(apiPath('/api/admin/review'))).status()).toBe(401)
  const env = await readFile('.env.production.local', 'utf8')
  const token = /^ADMIN_REPORT_TOKEN=(.+)$/m.exec(env)?.[1].trim()
  if (!token) throw Error('Kunci pengelola produksi belum tersedia.')
  expect((await request.get(apiPath('/api/admin/review'), { headers: { Authorization: `Bearer ${token}` } })).status()).toBe(200)
  // Validate mutation authorization without publishing a medical key or a public test suggestion.
  const rejected = await request.post(apiPath(`/api/admin/review/questions/${pictureQuestion.id}/activate`), { headers: { Authorization: `Bearer ${token}` }, data: {} })
  expect(rejected.status()).toBe(400)
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([])
})

test('Pedo Jopin release retains version54 and exposes both held cases without activating their keys', async ({ page, request }, info) => {
  const pedo = catalog.modules.find(m => m.title === 'Pedo utm')!, bank = pedo.packages[0]
  expect(bank.questions).toHaveLength(76)
  expect(bank.questions.some(q => q.id === 'pedo-utm-q0036')).toBe(false)
  const old = releaseHistory.modules.find(m => m.id === pedo.id)!.packages[0]
  expect(questionsAtVersion(bank, old.contentVersion)).toEqual(old.questions)
  expect(bank.questions.find(q => q.id === 'pedo-utm-q0110')).toEqual(old.questions.find(q => q.id === 'pedo-utm-q0110'))
  const index = reviewIndexSchema.parse(await (await request.get(apiPath('/api/review'))).json())
  const reviewed = index.modules.find(m => m.id === pedo.id)!
  expect(reviewed.questions.find(q => q.code === 'P036')?.active).toBe(false)
  const conflict = reviewed.questions.find(q => q.code === 'P110 / B9')!
  expect(conflict.active).toBe(false)
  await page.goto(appPath(`/question-review/${pedo.id}/${conflict.id}`))
  await expect(page.getByRole('heading', { name: 'P110 / B9', exact: true })).toBeVisible()
  await expect(page.getByLabel('Your answer (required)', { exact: true })).toBeVisible()
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([])
  await page.screenshot({ path: `reports/visual/${info.project.name}-jopin-held-production.png`, fullPage: true })
  await page.goto(appPath(`/question-review/${pedo.id}/pedo-utm-q0001`))
  await expect(page.getByRole('heading', { name: 'Published answer', exact: true })).toBeVisible()
  for (const code of ['P001', 'P004', 'P021', 'P072', 'P106']) expect(reviewed.questions.find(q => q.code === code)?.active).toBe(true)
})
