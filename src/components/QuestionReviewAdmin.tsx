import { useImperativeHandle, useRef, useState, type FormEvent, type RefObject } from 'react'
import { Link } from 'react-router-dom'
import { reviewDetailSchema, reviewIndexSchema, type ActivationInput, type ReviewDetail, type ReviewIndex, type Suggestion } from '../domain/question-review'
import { reviewEndpoint, reviewRequest } from './QuestionReview'
import { loadReviewIndex } from '../services/review-api'
import { Blocks } from './Blocks'

export function QuestionReviewAdmin({ isDev = false }: { isDev?: boolean }) {
  const [token, setToken] = useState('')
  const [index, setIndex] = useState<ReviewIndex | null>(null)
  const [moduleId, setModuleId] = useState('')
  const [detail, setDetail] = useState<ReviewDetail | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [includeActive, setIncludeActive] = useState(false)
  const requestId = useRef(0)
  const authorizedToken = useRef('')
  const editor = useRef<{ chooseSuggestion: (suggestion: Suggestion) => void } | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const headers = () => ({ Authorization: `Bearer ${token.trim()}` })
  const loadIndex = async () => {
    authorizedToken.current = token.trim()
    const current = ++requestId.current
    setPending(true); setError('')
    try {
      const data = reviewIndexSchema.parse(await loadReviewIndex(true, isDev, { headers: headers() }))
      if (current !== requestId.current) return
      setIndex(data); setModuleId(previous => previous || data.modules[data.modules.length - 1]?.id || '')
      heading.current?.focus()
    } catch (e) { if (current === requestId.current) setError(e instanceof Error && !(e instanceof TypeError) ? e.message : 'Question review could not load.') }
    finally { if (current === requestId.current) setPending(false) }
  }
  const loadDetail = async (id: string, before: string | null = null) => {
    const current = ++requestId.current
    setPending(true); setError('')
    try {
      const data = reviewDetailSchema.parse(await reviewRequest(reviewEndpoint(`/questions/${encodeURIComponent(id)}${before ? `?before=${encodeURIComponent(before)}` : ''}`, true, isDev), { headers: headers() }))
      if (current !== requestId.current) return
      setDetail(previous => before && previous?.question.id === data.question.id ? { ...data, suggestions: [...previous.suggestions, ...data.suggestions.filter(s => !previous.suggestions.some(old => old.id === s.id))] } : data)
    } catch (e) { if (current === requestId.current) setError(e instanceof Error && !(e instanceof TypeError) ? e.message : 'This question could not load.') }
    finally { if (current === requestId.current) setPending(false) }
  }
  const logout = () => { requestId.current++; authorizedToken.current = ''; setToken(''); setIndex(null); setDetail(null); setModuleId(''); setPending(false); setError(''); setStatus('') }
  const published = async () => {
    if (!authorizedToken.current || authorizedToken.current !== token.trim()) return
    if (detail) await loadDetail(detail.question.id)
    await loadIndex()
    setStatus('Answer published. It is active for new practice sessions.')
    window.dispatchEvent(new Event('ocus:catalog-updated'))
  }
  const moderate = async (suggestion: Suggestion) => {
    const current = requestId.current
    try {
      await reviewRequest(reviewEndpoint(`/suggestions/${suggestion.id}/moderate`, true, isDev, detail?.question.id), { method: 'POST', headers: { ...headers(), 'Content-Type': 'application/json' }, body: JSON.stringify({ hidden: !suggestion.hidden }) })
      if (current === requestId.current && detail) await loadDetail(detail.question.id)
    } catch (e) { setError(e instanceof Error && !(e instanceof TypeError) ? e.message : 'The suggestion could not be moderated.') }
  }
  const module = index?.modules.find(m => m.id === moduleId)
  return <main className="container admin-page review-admin-page"><div className="page-heading"><p className="eyebrow">Administrator</p><h1 id="content" ref={heading} tabIndex={-1}>Question review</h1></div><nav className="admin-sections" aria-label="Administrator"><Link to="/admin/reports">Answer reports</Link><Link to="/admin/review" aria-current="page">Question review</Link></nav>
    {!index ? <form className="admin-login settings-panel" action={reviewEndpoint('', true, isDev)} method="post" onSubmit={e => { e.preventDefault(); void loadIndex() }}><h2>Administrator access</h2><p>Use your access key to review suggestions and publish answers.</p><div className="form-field"><label htmlFor="review-admin-key">Administrator access key</label><input id="review-admin-key" name="accessKey" type="password" required autoComplete="current-password" value={token} onChange={e => { setToken(e.target.value); setError('') }}/></div>{error && <p className="field-error" role="alert">{error}</p>}<button type="submit" className="button primary" disabled={pending}>{pending ? 'Checking access…' : 'Open review'}</button></form> : <>
      <div className="admin-toolbar"><p>Suggestions are public. Publishing sets the practice answer.</p><button type="button" className="text-link" onClick={logout}>Sign out</button></div>
      <div className="admin-review-controls"><div className="form-field"><label htmlFor="admin-review-module">Module</label><select id="admin-review-module" name="module" value={moduleId} onChange={e => { requestId.current++; setModuleId(e.target.value); setDetail(null); setPending(false); setStatus('') }}>{[...index.modules].reverse().map(m => <option key={m.id} value={m.id}>{m.title}</option>)}</select></div><label className="check-label"><input type="checkbox" checked={includeActive} onChange={e => setIncludeActive(e.target.checked)}/>Include active questions</label><button type="button" className="text-link" disabled={pending} onClick={() => { void loadIndex() }}>Refresh list</button></div>
      {error && <p className="field-error" role="alert">{error}</p>}<p className="form-status" role="status">{status}</p>
      <div className="admin-review-layout"><aside className="admin-review-list"><h2>{module?.title}</h2>{module?.questions.filter(q => includeActive || !q.active).map(q => <button className={detail?.question.id === q.id ? 'review-pick selected' : 'review-pick'} type="button" key={q.id} disabled={pending} aria-pressed={detail?.question.id === q.id} onClick={() => { setStatus(''); void loadDetail(q.id) }}><span>{q.code}</span><span lang="id">{q.text}</span><small>{q.active ? 'Active' : 'Needs decision'}</small></button>)}</aside>
        <div className="admin-review-detail">{!detail ? <p className="muted">Select a question to review its suggestions.</p> : <><div className="section-heading"><h2>{detail.question.code}</h2><Link className="text-link" to={`/question-review/${detail.moduleId}/${detail.question.id}`}>Student view</Link></div><Blocks blocks={detail.question.blocks}/><DecisionEditor key={detail.question.id + ':' + (detail.decision?.revision ?? detail.question.version)} detail={detail} token={token} isDev={isDev} onPublished={published} editorRef={editor}/>
          <section className="admin-suggestions"><div className="section-heading"><h2>Student suggestions</h2><button type="button" className="text-link" disabled={pending} onClick={() => { void loadDetail(detail.question.id) }}>Refresh suggestions</button></div>{detail.suggestions.length === 0 ? <p className="muted">No suggestions yet.</p> : <ul className="suggestion-list">{detail.suggestions.map(s => <li key={s.id} className={s.hidden ? 'hidden-suggestion' : ''}><div className="suggestion-meta"><span>{s.senderName || 'Anonymous'}</span><span>{s.hidden ? 'Hidden from students' : 'Public'}</span></div><p className="suggested-answer" lang="id">{s.answer}</p>{s.reason && <p className="report-prose" lang="id">{s.reason}</p>}<div className="suggestion-actions"><button type="button" className="text-link" onClick={() => editor.current?.chooseSuggestion(s)}>Use this suggestion</button><button type="button" className="text-link" disabled={pending} onClick={() => { void moderate(s) }}>{s.hidden ? 'Show suggestion' : 'Hide suggestion'}</button></div></li>)}</ul>}{detail.nextCursor && <button type="button" className="button secondary" disabled={pending} onClick={() => { void loadDetail(detail.question.id, detail.nextCursor) }}>Older suggestions</button>}</section>
        </>}</div></div>
    </>}
  </main>
}

function DecisionEditor({ detail, token, isDev, onPublished, editorRef }: { detail: ReviewDetail; token: string; isDev: boolean; onPublished: () => Promise<void>; editorRef: RefObject<{ chooseSuggestion: (suggestion: Suggestion) => void } | null> }) {
  const publishedQuestion = detail.decision?.question ?? detail.publishedQuestion
  const initial = publishedQuestion ?? detail.question
  const [text, setText] = useState(initial.blocks.filter(b => b.type === 'paragraph').map(b => b.text).join('\n\n'))
  const [options, setOptions] = useState(initial.options.map(o => ({ id: o.id, text: o.text })))
  const [correct, setCorrect] = useState(publishedQuestion?.correctOptionId ?? '')
  const [explanation, setExplanation] = useState(publishedQuestion?.explanation.filter(b => b.type === 'paragraph').map(b => b.text).join('\n\n') ?? '')
  const [suggestionId, setSuggestionId] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const retry = useRef<{ value: string; id: string } | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  // A sibling suggestion list can populate this form without sending or publishing it.
  useImperativeHandle(editorRef, () => ({ chooseSuggestion: suggestion => {
    const same = options.find(o => o.text.trim().toLocaleLowerCase() === suggestion.answer.trim().toLocaleLowerCase())
    if (same) setCorrect(same.id)
    else if (options.length < 26) { const id = 'option-' + crypto.randomUUID(); setOptions(previous => [...previous, { id, text: suggestion.answer }]); setCorrect(id) }
    else { setError('There are already 26 choices. Edit a choice before selecting this answer.'); return }
    setSuggestionId(suggestion.id); if (suggestion.reason) setExplanation(suggestion.reason)
    setStatus('Suggestion copied into the form. Check the question, options and explanation before publishing.')
    formRef.current?.scrollIntoView({ block: 'start', behavior: 'auto' })
  } }), [options])
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (pending) return
    const fields = { questionVersion: detail.question.version, expectedRevision: detail.decision?.revision ?? 0, questionText: text, options, correctOptionId: correct, explanation, suggestionId }
    const parsed = activationInputSchemaForEditor(fields)
    if (parsed) { setError(parsed); formRef.current?.querySelector<HTMLTextAreaElement>('textarea')?.focus(); return }
    const value = JSON.stringify(fields)
    if (retry.current?.value !== value) retry.current = { value, id: crypto.randomUUID() }
    const body: ActivationInput = { ...fields, submissionId: retry.current.id }
    setPending(true); setError(''); setStatus('')
    try {
      await reviewRequest(reviewEndpoint(`/questions/${detail.question.id}/activate`, true, isDev), { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      setStatus('Answer published.'); retry.current = null
      await onPublished()
    } catch (e) { setError(e instanceof Error && !(e instanceof TypeError) ? e.message : 'The answer could not be published. Your entries are still here.') }
    finally { setPending(false) }
  }
  const prefix = 'decision-' + detail.question.id
  return <form className="decision-editor" ref={formRef} action={reviewEndpoint(`/questions/${detail.question.id}/activate`, true, isDev)} method="post" aria-labelledby={prefix + '-title'} onSubmit={e => { void submit(e) }}><h3 id={prefix + '-title'}>{publishedQuestion ? 'Update the published answer' : 'Set the practice answer'}</h3><p className="small muted">New sessions use your decision. Existing sessions keep their saved version.</p>
    <div className="form-field"><label htmlFor={prefix + '-text'}>Question text (required)</label><textarea id={prefix + '-text'} name="questionText" required maxLength={16000} rows={5} value={text} onChange={e => { setText(e.target.value); setError('') }}/></div>
    <fieldset className="option-editor"><legend>Options and correct answer (required)</legend><p className="small muted">Provide at least two distinct choices. Select one correct answer.</p>{options.map((option, index) => <div className="option-edit-row" key={option.id}><div className="correct-pick"><input id={prefix + '-correct-' + option.id} name="correctOptionId" required type="radio" checked={correct === option.id} onChange={() => { setCorrect(option.id); setError('') }}/><label htmlFor={prefix + '-correct-' + option.id}>Correct {String.fromCharCode(65 + index)}</label></div><div className="form-field"><label htmlFor={prefix + '-option-' + option.id}>Option {String.fromCharCode(65 + index)}</label><textarea id={prefix + '-option-' + option.id} name={`option-${index}`} required maxLength={2000} rows={2} value={option.text} onChange={e => { setOptions(previous => previous.map(o => o.id === option.id ? { ...o, text: e.target.value } : o)); setError('') }}/></div><button type="button" className="text-link remove-option" aria-label={`Remove option ${String.fromCharCode(65 + index)}`} onClick={() => { setOptions(previous => previous.filter(o => o.id !== option.id)); if (correct === option.id) setCorrect('') }}>Remove</button></div>)}<button type="button" className="button secondary" disabled={options.length >= 26 || pending} onClick={() => setOptions(previous => [...previous, { id: 'option-' + crypto.randomUUID(), text: '' }])}>Add option</button></fieldset>
    <div className="form-field"><label htmlFor={prefix + '-explanation'}>Explanation (required)</label><textarea id={prefix + '-explanation'} name="explanation" required maxLength={6000} rows={4} value={explanation} onChange={e => { setExplanation(e.target.value); setError('') }}/></div>
    <label className="check-label"><input type="checkbox" name="confirmed" required/>I have checked the question, options, correct answer and explanation.</label>
    {error && <p className="field-error" role="alert">{error}</p>}<button type="submit" className="button primary" disabled={pending}>{pending ? 'Publishing…' : publishedQuestion ? 'Publish updated answer' : 'Activate for practice'}</button><p className="form-status" role="status">{status}</p>
  </form>
}

// Native required constraints handle field errors; this covers relationships between fields.
function activationInputSchemaForEditor(fields: Omit<ActivationInput, 'submissionId'>) {
  if (fields.options.length < 2) return 'Add at least two answer choices before publishing.'
  if (new Set(fields.options.map(o => o.text.trim().normalize('NFKC').toLowerCase())).size !== fields.options.length) return 'Each answer choice must be distinct.'
  if (!fields.options.some(o => o.id === fields.correctOptionId)) return 'Select one correct answer.'
  return ''
}
