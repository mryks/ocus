import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, CheckCircle2 } from 'lucide-react'
import { reviewDetailSchema, reviewIndexSchema, type ReviewDetail, type ReviewIndex, type SuggestionInput } from '../domain/question-review'
import { apiUrl } from '../config'
import { Blocks } from './Blocks'

export const reviewEndpoint = (path: string, admin = false, isDev = false) => apiUrl((import.meta.env.DEV && isDev ? (admin ? '/api/dev-admin-review' : '/api/dev-review') : admin ? '/api/admin/review' : '/api/review') + path)
export async function reviewRequest(url: string, options: RequestInit = {}) {
  const response = await fetch(url, { credentials: 'omit', cache: 'no-store', ...options })
  const body = await response.json().catch(() => null)
  if (!response.ok) throw Error(typeof body?.error === 'string' && body.error.length < 300 ? body.error : 'This request could not complete. Please try again.')
  return body
}
const issueText = { 'answer-review': 'Answer under review', 'incomplete-options': 'Answer choices need completion', 'wording-review': 'Question wording needs clarification', 'image-review': 'Image-based question under review' }
const dateText = (text: string) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(text))

export function QuestionReview({ isDev = false }: { isDev?: boolean }) {
  const { moduleId, questionId } = useParams()
  const [index, setIndex] = useState<ReviewIndex | null>(null)
  const [detail, setDetail] = useState<ReviewDetail | null>(null)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [includeActive, setIncludeActive] = useState(false)
  const requestId = useRef(0)
  useEffect(() => {
    const current = ++requestId.current
    let cancelled = false
    void reviewRequest(reviewEndpoint(questionId ? `/questions/${encodeURIComponent(questionId)}` : '', false, isDev)).then(body => {
      if (cancelled || current !== requestId.current) return
      if (questionId) { setDetail(reviewDetailSchema.parse(body)); setIndex(null) }
      else { setIndex(reviewIndexSchema.parse(body)); setDetail(null) }
      setError('')
    }).catch(() => { if (!cancelled) setError('Question review could not load. Please try again.') })
    return () => { cancelled = true }
  }, [questionId, moduleId, isDev])
  useEffect(() => { document.title = `${detail?.question.code ?? index?.modules.find(m => m.id === moduleId)?.title ?? 'Question review'} | OCUS.` }, [detail, index, moduleId])
  const refreshDetail = async (before: string | null = null) => {
    if (!questionId) return
    const body = reviewDetailSchema.parse(await reviewRequest(reviewEndpoint(`/questions/${encodeURIComponent(questionId)}${before ? `?before=${encodeURIComponent(before)}` : ''}`, false, isDev)))
    setDetail(previous => before && previous ? { ...body, suggestions: [...previous.suggestions, ...body.suggestions.filter(s => !previous.suggestions.some(old => old.id === s.id))] } : body)
  }
  const module = index?.modules.find(m => m.id === moduleId)
  const pending = index?.modules.reduce((count, m) => count + m.questions.filter(q => !q.active).length, 0) ?? 0
  const questions = module?.questions.filter(q => (includeActive || !q.active) && `${q.code} ${q.text}`.toLowerCase().includes(search.toLowerCase())) ?? []
  const validDetail = detail && detail.question.id === questionId && detail.moduleId === moduleId ? detail : null
  const published = validDetail?.decision?.question ?? validDetail?.publishedQuestion
  return <main className="container review-page">
    <Link to={questionId ? `/question-review/${moduleId}` : moduleId ? '/question-review' : '/'} className="back-link"><ArrowLeft size={16} aria-hidden="true"/>{questionId ? 'Question list' : moduleId ? 'Question review' : 'Modules'}</Link>
    <div className="review-heading"><div><p className="eyebrow">{validDetail?.moduleTitle ?? module?.title ?? 'Community input'}</p><h1 id="content" tabIndex={-1}>{validDetail ? validDetail.question.code : module ? `${module.title} review` : 'Question review'}</h1></div>{published && <span className="review-status active"><CheckCircle2 size={16} aria-hidden="true"/>Active in practice</span>}</div>
    {!questionId && !moduleId && <><p className="review-intro">Skipped and held questions, separated by module. Share an answer for administrator review.</p><p className="small muted">{pending} questions awaiting a decision.</p></>}
    {error && <p className="field-error" role="alert">{error} <button type="button" className="text-link" onClick={() => location.reload()}>Reload</button></p>}
    {!index && !validDetail && !error && <p className="muted">Loading questions…</p>}
    {index && !moduleId && <div className="module-list review-modules">{[...index.modules].reverse().map(m => <section className="module-item" key={m.id}><div className="module-title"><h2>{m.title}</h2><span className="module-count">{m.questions.filter(q => !q.active).length} pending</span></div><Link className="button secondary" to={`/question-review/${m.id}`}>Review {m.title}</Link></section>)}</div>}
    {index && moduleId && !module && <p>This module is unavailable.</p>}
    {module && !questionId && <><search className="review-filters"><div className="form-field"><label htmlFor="review-search">Find a question</label><input id="review-search" name="query" type="search" value={search} onChange={e => setSearch(e.target.value)} autoCapitalize="none" spellCheck={false}/></div><label className="check-label"><input type="checkbox" checked={includeActive} onChange={e => setIncludeActive(e.target.checked)}/>Include active questions</label></search><ul className="review-question-list">{questions.map(q => <li key={q.id}><Link to={`/question-review/${module.id}/${q.id}`}><span className="review-code">{q.code}</span><span className="review-question-summary" lang="id">{q.text}</span><span className="review-status">{q.active ? 'Active' : 'Under review'}</span></Link></li>)}</ul>{questions.length === 0 && <p className="muted">No matching questions.</p>}</>}
    {validDetail && <><article className="review-question question-surface"><span className="review-status">{published ? 'Published answer available' : issueText[validDetail.question.issue]}</span><Blocks blocks={validDetail.question.blocks}/>{validDetail.question.options.length > 0 && <ol className="review-options" type="A" lang="id">{validDetail.question.options.map(option => <li key={option.id}>{option.text}</li>)}</ol>}</article>
      {published && <section className="review-decision"><h2>{validDetail.decision ? 'Administrator decision' : 'Published answer'}</h2><p lang="id"><strong>{published.options.find(o => o.id === published.correctOptionId)?.text}</strong></p><Blocks blocks={published.explanation}/><p className="small muted">{validDetail.decision ? `Published ${dateText(validDetail.decision.createdAt)}. ` : ''}New practice sessions use this answer.</p></section>}
      <SuggestionForm key={validDetail.question.id + validDetail.question.version} detail={validDetail} isDev={isDev} onSent={() => refreshDetail()}/>
      <section className="suggestions-section"><div className="section-heading"><h2>Suggestions</h2><button className="text-link" type="button" onClick={() => { void refreshDetail().catch(() => setError('Suggestions could not refresh. Please try again.')) }}>Refresh suggestions</button></div><p className="small muted">Suggestions are public. Only an administrator decision sets the practice answer.</p>{validDetail.suggestions.length === 0 ? <p className="muted">No suggestions yet.</p> : <ul className="suggestion-list">{validDetail.suggestions.map(s => <li key={s.id}><div className="suggestion-meta"><span>{s.senderName || 'Anonymous'}</span><time dateTime={s.createdAt}>{dateText(s.createdAt)}</time></div><p className="suggested-answer" lang="id">{s.answer}</p>{s.reason && <p className="report-prose" lang="id">{s.reason}</p>}{s.questionVersion !== validDetail.question.version && <p className="small muted">Submitted for an earlier version of this question.</p>}</li>)}</ul>}{validDetail.nextCursor && <button type="button" className="button secondary" onClick={() => { void refreshDetail(validDetail.nextCursor).catch(() => setError('Older suggestions could not load.')) }}>Older suggestions</button>}</section>
    </>}
  </main>
}

function SuggestionForm({ detail, isDev, onSent }: { detail: ReviewDetail; isDev: boolean; onSent: () => Promise<void> }) {
  const [optionId, setOptionId] = useState('')
  const [answer, setAnswer] = useState('')
  const [reason, setReason] = useState('')
  const [senderName, setSenderName] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const retry = useRef<{ value: string; id: string } | null>(null)
  const prefix = 'suggest-' + detail.question.id
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (pending) return
    const fields = { questionVersion: detail.question.version, optionId: optionId && optionId !== 'other' ? optionId : null, answer, reason, senderName, website: new FormData(event.currentTarget).get('website') as '' }
    const value = JSON.stringify(fields)
    if (retry.current?.value !== value) retry.current = { value, id: crypto.randomUUID() }
    const body: SuggestionInput = { ...fields, submissionId: retry.current.id }
    setPending(true); setError(''); setStatus('')
    try {
      await reviewRequest(reviewEndpoint(`/questions/${detail.question.id}/suggestions`, false, isDev), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      setStatus('Your suggestion is now public.'); setOptionId(''); setAnswer(''); setReason(''); setSenderName(''); retry.current = null
      await onSent().catch(() => setError('Your suggestion was saved. Refresh the list to view it.'))
    } catch (e) { setError(e instanceof Error && !(e instanceof TypeError) ? e.message : 'Your suggestion could not be sent. Your entries are still here.') }
    finally { setPending(false) }
  }
  return <section className="suggestion-form-section"><h2 id={prefix + '-title'}>Suggest an answer</h2><form action={reviewEndpoint(`/questions/${detail.question.id}/suggestions`, false, isDev)} method="post" aria-labelledby={prefix + '-title'} onSubmit={event => { void submit(event) }}>
    {detail.question.options.length > 0 && <fieldset className="suggestion-choices"><legend>Suggested answer (required)</legend>{detail.question.options.map((option, index) => <div key={option.id}><input id={prefix + '-' + index} name="optionId" type="radio" required checked={optionId === option.id} onChange={() => { setOptionId(option.id); setError('') }}/><label htmlFor={prefix + '-' + index} lang="id">{String.fromCharCode(65 + index)}. {option.text}</label></div>)}<div><input id={prefix + '-other'} type="radio" name="optionId" required checked={optionId === 'other'} onChange={() => { setOptionId('other'); setError('') }}/><label htmlFor={prefix + '-other'}>Other answer</label></div></fieldset>}
    {(detail.question.options.length === 0 || optionId === 'other') && <div className="form-field"><label htmlFor={prefix + '-answer'}>Your answer (required)</label><textarea id={prefix + '-answer'} name="answer" required maxLength={1000} rows={3} value={answer} onChange={e => { setAnswer(e.target.value); setError('') }}/></div>}
    <div className="form-field"><label htmlFor={prefix + '-reason'}>Explanation (optional)</label><textarea id={prefix + '-reason'} name="reason" maxLength={3000} rows={3} value={reason} onChange={e => { setReason(e.target.value); setError('') }}/></div>
    <div className="form-field"><label htmlFor={prefix + '-name'}>Name or initials (optional)</label><input id={prefix + '-name'} name="senderName" autoComplete="name" maxLength={80} value={senderName} onChange={e => { setSenderName(e.target.value); setError('') }}/></div>
    <div hidden aria-hidden="true"><label htmlFor={prefix + '-website'}>Website</label><input id={prefix + '-website'} name="website" tabIndex={-1} autoComplete="off" defaultValue=""/></div>
    <p className="small muted">Your answer, explanation, and optional name will be visible to everyone.</p>{error && <p role="alert" className="field-error">{error}</p>}<button type="submit" className="button primary" disabled={pending}>{pending ? 'Sending…' : 'Send suggestion'}</button><p className="form-status" role="status">{status}</p>
  </form></section>
}
