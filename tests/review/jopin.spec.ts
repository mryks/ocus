import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { readFile, mkdir } from 'node:fs/promises'
import history from '../../src/content/release-history.json' with { type:'json' }
import { moduleSchema } from '../../src/domain/content'
import { createSession, transition } from '../../src/domain/session'

test('Pedo source update preserves prior sessions, promotes five discussions and keeps both held cases in review', async({page,request},info)=>{
  const catalog=await(await request.get('/api/catalog')).json()
  const module=catalog.modules.find((m:{title:string})=>m.title==='Pedo utm'), bank=module.packages[0]
  expect(bank.questions).toHaveLength(76)
  expect(bank.questions.some((q:{id:string})=>q.id==='pedo-utm-q0036')).toBe(false)
  const old=moduleSchema.parse(history.modules.find(m=>m.id===module.id)), previous=old.packages[0]
  expect(previous.questions).toHaveLength(54)
  expect(bank.questions.find((q:{id:string})=>q.id==='pedo-utm-q0110')).toEqual(previous.questions.find(q=>q.id==='pedo-utm-q0110'))
  const index=await(await request.get('/api/review')).json(), review=index.modules.find((m:{id:string})=>m.id===module.id)
  for(const code of ['P001','P004','P021','P072','P106'])expect(review.questions.find((q:{code:string})=>q.code===code).active).toBe(true)
  expect(review.questions.find((q:{code:string})=>q.code==='P036').active).toBe(false)
  const conflict=review.questions.find((q:{code:string})=>q.code==='P110 / B9')
  expect(conflict.active).toBe(false)
  await page.goto(`/question-review/${module.id}/${conflict.id}`)
  await expect(page.getByRole('heading',{name:'P110 / B9',exact:true})).toBeVisible()
  await expect(page.getByText('Question wording needs clarification',{exact:true})).toBeVisible()
  await expect(page.getByLabel('Your answer (required)',{exact:true})).toBeVisible()
  await mkdir('reports/visual',{recursive:true})
  await page.screenshot({path:`reports/visual/${info.project.name}-jopin-held.png`,fullPage:true})
  expect((await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze()).violations).toEqual([])
  await page.goto(`/question-review/${module.id}/pedo-utm-q0001`)
  await expect(page.getByRole('heading',{name:'Published answer',exact:true})).toBeVisible()
  await expect(page.getByText('Active in practice',{exact:true})).toBeVisible()

  const env=await readFile('.env.local','utf8'),token=/^ADMIN_REPORT_TOKEN=(.+)$/m.exec(env)?.[1].trim()
  if(!token)throw Error('Local administrator key unavailable')
  await page.goto('/admin/review')
  await page.getByLabel('Administrator access key',{exact:true}).fill(token)
  await page.getByRole('button',{name:'Open review',exact:true}).click()
  await page.getByLabel('Include active questions',{exact:true}).check()
  await page.getByRole('button',{name:/^P001 /}).click()
  await expect(page.getByRole('radio',{name:'Correct A',exact:true})).toBeChecked()
  await expect(page.getByRole('button',{name:'Publish updated answer',exact:true})).toBeVisible()
  await expect(page.getByLabel('Explanation (required)',{exact:true})).not.toHaveValue('')
  await page.getByRole('button',{name:'Sign out',exact:true}).click()

  let saved=createSession(old.id,previous,{timed:false,minutes:1,shuffleQuestions:true,shuffleOptions:true,questionCount:3})
  for(const id of saved.order){const q=previous.questions.find(q=>q.id===id)!;saved=transition(saved,previous,{type:'answer',questionId:q.id,optionId:q.correctOptionId})}
  const storageKey=`cbt:v1:${module.id}:${bank.id}`
  await page.evaluate(({storageKey,saved})=>localStorage.setItem(storageKey,JSON.stringify(saved)),{storageKey,saved})
  await page.goto(`/module/${module.id}`)
  await page.getByRole('link',{name:'Resume practice',exact:true}).click()
  await expect(page.locator('.question-surface')).toBeVisible()
  await page.getByRole('button',{name:'Finish practice',exact:true}).filter({visible:true}).click()
  await page.getByRole('button',{name:'Submit answers',exact:true}).click()
  await expect(page.locator('.score-display strong')).toHaveText('100')
  await expect(page.getByText('3 correct out of 3 questions',{exact:true})).toBeVisible()
  await page.screenshot({path:`reports/visual/${info.project.name}-jopin-old-session.png`})
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
})
