import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { afterEach, expect, it } from 'vitest'
import { fixtureReviewCatalog, fixtureReviewPracticeCatalog } from '../../src/dev/review-fixture'
import { versionPayload, questionsAtVersion, type Catalog, type Question } from '../../src/domain/content'
import { compatible, createSession, score, transition } from '../../src/domain/session'
import { applyDecisions } from '../../server/runtime-catalog'
import { createApiHandler } from '../../server/site-handler'
import { sqliteAdapter } from '../../server/sqlite'
import type { ActivationInput } from '../../src/domain/question-review'

const connections: DatabaseSync[] = []
afterEach(() => connections.splice(0).forEach(db => db.close()))
function setup() {
  const base = structuredClone(fixtureReviewPracticeCatalog), manifest = structuredClone(fixtureReviewCatalog)
  const module = base.modules.find(m => m.id === manifest.modules[0].id)!
  const q = manifest.modules[0].questions[0]
  const published: Question = { id:q.id, blocks:q.blocks, options:q.options, correctOptionId:q.options[0].id,
    explanation:[{type:'paragraph',text:'Red is a color.'}], references:[],verification:'verified', source:{...q.source,originalKey:'Non-medical fixture'} }
  const database = new DatabaseSync(':memory:'); connections.push(database)
  database.exec(readFileSync('migrations/0001_complaints.sql','utf8'))
  database.exec(readFileSync('drizzle/0002_question_review.sql','utf8'))
  const env = { REPORTS_DB:sqliteAdapter(database), ADMIN_REPORT_TOKEN:'local-source-update-test-'.repeat(3) }
  const request = (path:string, body?:unknown, admin=false) => new Request('https://ocus.test'+path,{
    method:body===undefined?'GET':'POST',headers:{...(admin?{Authorization:`Bearer ${env.ADMIN_REPORT_TOKEN}`}:{ }),...(body===undefined?{}:{'Content-Type':'application/json'})},
    ...(body===undefined?{}:{body:JSON.stringify(body)}) })
  const add = (catalog:Catalog, question:Question) => { const next=structuredClone(catalog), m=next.modules.find(m=>m.id===module.id)!;m.packages[0].questions.push(question);m.packages[0].contentVersion=createHash('sha256').update(versionPayload(m,m.packages[0])).digest('hex');return next }
  const input = (version:string):ActivationInput => ({submissionId:crypto.randomUUID(),questionVersion:version,expectedRevision:0,questionText:'Which word names a color?',options:q.options,correctOptionId:q.options[0].id,explanation:'Red is a color.',suggestionId:null})
  return {base,manifest,module,q,published,database,env,request,add,input}
}

it('preserves both static and runtime sessions when an approved source adds new questions', async()=>{
  const c=setup(), oldPkg=c.module.packages[0]
  const variant={...c.published,id:'live-'+crypto.randomUUID(),verification:'ambiguous' as const}
  const row={seq:1,decision_json:JSON.stringify({id:crypto.randomUUID(),moduleId:c.module.id,questionId:c.q.id,questionVersion:c.q.version,createdAt:new Date().toISOString(),question:variant,suggestionId:null})}
  const oldRuntime=await applyDecisions(c.base,[row],c.manifest)
  const activeOld=oldRuntime.catalog.modules.find(m=>m.id===c.module.id)!.packages[0]
  let saved=createSession(c.module.id,activeOld,{timed:false,minutes:1,shuffleQuestions:true,shuffleOptions:true})
  for(const q of activeOld.questions) saved=transition(saved,activeOld,{type:'answer',questionId:q.id,optionId:q.correctOptionId})
  const added={...c.published,id:'release-added-furniture',blocks:[{type:'paragraph' as const,text:'Which word names furniture?'}],correctOptionId:c.q.options[1].id}
  const updated=await applyDecisions(c.add(c.base,added),[row],c.manifest,[structuredClone(c.module)])
  const current=updated.catalog.modules.find(m=>m.id===c.module.id)!.packages[0]
  expect(current.questions).toHaveLength(3)
  expect(compatible(saved,c.module.id,current)).toBe(true)
  expect(score(saved,current).correct).toBe(2)
  expect(questionsAtVersion(current,oldPkg.contentVersion)?.map(q=>q.id)).toEqual(oldPkg.questions.map(q=>q.id))
  expect(questionsAtVersion(current,activeOld.contentVersion)?.map(q=>q.id)).toEqual(activeOld.questions.map(q=>q.id))
})

it('keeps suggestions and marks a promoted static question active; later correction replaces rather than duplicates it',async()=>{
  const c=setup(), path='/api/review/questions/'+c.q.id
  const oldApi=createApiHandler(c.base,c.manifest)
  const suggestion={submissionId:crypto.randomUUID(),questionVersion:c.q.version,optionId:c.q.options[0].id,answer:'',reason:'A color.',senderName:'',website:''}
  expect((await oldApi(c.request(path+'/suggestions',suggestion),c.env)).status).toBe(201)
  const promoted=c.add(c.base,c.published), pkg=promoted.modules.find(m=>m.id===c.module.id)!.packages[0]
  let saved=createSession(c.module.id,pkg,{timed:false,minutes:1,shuffleQuestions:true,shuffleOptions:true})
  for(const q of pkg.questions)saved=transition(saved,pkg,{type:'answer',questionId:q.id,optionId:q.correctOptionId})
  const api=createApiHandler(promoted,c.manifest,[c.module])
  const index=await(await api(c.request('/api/review'),c.env)).json()
  expect(index.modules[0].questions[0].active).toBe(true)
  const detail=await(await api(c.request(path),c.env)).json()
  expect(detail.decision).toBeNull()
  expect(detail.publishedQuestion.id).toBe(c.q.id)
  expect(detail.suggestions).toHaveLength(1)
  expect(detail.suggestions[0].questionVersion).toBe(c.q.version)
  const correction={...c.input(detail.question.version),questionText:'Which word names furniture?',correctOptionId:c.q.options[1].id,explanation:'A desk is furniture.'}
  expect((await api(c.request('/api/admin/review/questions/'+c.q.id+'/activate',correction,true),c.env)).status).toBe(201)
  const current=(await(await api(c.request('/api/catalog'),c.env)).json()).modules.find((m:{id:string})=>m.id===c.module.id).packages[0]
  expect(current.questions).toHaveLength(2)
  expect(current.questions.some((q:{id:string})=>q.id===c.q.id)).toBe(false)
  expect(compatible(saved,c.module.id,current)).toBe(true)
  expect(score(saved,current).correct).toBe(2)
})

it('leaves a linked conflicting note pending until an owner decision; correction archives the existing practice question',async()=>{
  const c=setup(), original=c.module.packages[0].questions[0]
  c.q.replacesQuestionId=original.id
  const api=createApiHandler(c.base,c.manifest)
  const index=await(await api(c.request('/api/review'),c.env)).json()
  expect(index.modules[0].questions[0].active).toBe(false)
  let saved=createSession(c.module.id,c.module.packages[0],{timed:false,minutes:1,shuffleQuestions:true,shuffleOptions:true})
  saved=transition(saved,c.module.packages[0],{type:'answer',questionId:original.id,optionId:original.correctOptionId})
  const path='/api/admin/review/questions/'+c.q.id+'/activate', input=c.input(c.q.version)
  expect((await api(c.request(path,input),c.env)).status).toBe(401)
  expect((await api(c.request(path,input,true),c.env)).status).toBe(201)
  const current=(await(await api(c.request('/api/catalog'),c.env)).json()).modules.find((m:{id:string})=>m.id===c.module.id).packages[0]
  expect(current.questions).toHaveLength(1)
  expect(current.runtimeHistory.archivedQuestions[0].id).toBe(original.id)
  expect(compatible(saved,c.module.id,current)).toBe(true)
  expect(score(saved,current).correct).toBe(1)
})
