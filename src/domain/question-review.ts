import { z } from 'zod'
import { blockSchema, idSchema, questionSchema } from './content.ts'

const version = z.string().regex(/^[a-f0-9]{64}$/)
const uuid = z.string().uuid()
export const reviewQuestionSchema = z.strictObject({
  id: idSchema, code: z.string().min(1).max(32), version,
  blocks: z.array(blockSchema).min(1),
  options: z.array(z.strictObject({ id: idSchema, text: z.string().trim().min(1).max(2000) })).max(26),
  issue: z.enum(['answer-review', 'incomplete-options', 'wording-review', 'image-review']),
  replacesQuestionId: idSchema.optional(),
  source: z.strictObject({ file: z.string().min(1), location: z.string().min(1), originalNumber: z.string().min(1) }),
})
export type ReviewQuestion = z.infer<typeof reviewQuestionSchema>
export const reviewCatalogSchema = z.strictObject({ schemaVersion: z.literal(1), modules: z.array(z.strictObject({ id: idSchema, title: z.string().min(1), questions: z.array(reviewQuestionSchema) })) }).superRefine((catalog, ctx) => {
  const ids = catalog.modules.flatMap(m => m.questions.map(q => q.id))
  if (new Set(ids).size !== ids.length || new Set(catalog.modules.map(m => m.id)).size !== catalog.modules.length) ctx.addIssue({ code: 'custom', message: 'Duplicate review identity' })
})
export type ReviewCatalog = z.infer<typeof reviewCatalogSchema>
export const suggestionInputSchema = z.strictObject({
  submissionId: uuid, questionVersion: version, optionId: idSchema.nullable(), answer: z.string().trim().max(1000),
  reason: z.string().trim().max(3000), senderName: z.string().trim().max(80), website: z.literal(''),
}).superRefine((input, ctx) => { if (input.optionId === null && !input.answer) ctx.addIssue({ code: 'custom', path: ['answer'], message: 'Enter a suggested answer.' }) })
export type SuggestionInput = z.infer<typeof suggestionInputSchema>
export const suggestionSchema = z.strictObject({
  id: uuid, questionId: idSchema, questionVersion: version, createdAt: z.iso.datetime(),
  optionId: idSchema.nullable(), answer: z.string(), reason: z.string(), senderName: z.string(), hidden: z.boolean().optional(),
})
export type Suggestion = z.infer<typeof suggestionSchema>
export const activationInputSchema = z.strictObject({
  submissionId: uuid, questionVersion: version, expectedRevision: z.number().int().nonnegative(),
  questionText: z.string().trim().min(1).max(16000),
  options: z.array(z.strictObject({ id: idSchema, text: z.string().trim().min(1).max(2000) })).min(2).max(26),
  correctOptionId: idSchema, explanation: z.string().trim().min(1).max(6000), suggestionId: uuid.nullable(),
}).superRefine((input, ctx) => {
  if (new Set(input.options.map(o => o.id)).size !== input.options.length || new Set(input.options.map(o => o.text.normalize('NFKC').toLowerCase())).size !== input.options.length || !input.options.some(o => o.id === input.correctOptionId)) ctx.addIssue({ code: 'custom', message: 'Check the options and selected answer.' })
  if (input.options.some(o => /^[a-z](?:\s*[,/&]\s*[a-z]|\s+(?:dan|atau|and|or)\s+[a-z])+\s+(?:benar|salah|correct|incorrect)$/i.test(o.text))) ctx.addIssue({ code: 'custom', message: 'Replace references to option letters with the actual statements before shuffling.' })
})
export type ActivationInput = z.infer<typeof activationInputSchema>
export const decisionSchema = z.strictObject({
  id: uuid, moduleId: idSchema, questionId: idSchema, questionVersion: version, revision: z.number().int().positive(),
  createdAt: z.iso.datetime(), question: questionSchema, suggestionId: uuid.nullable(),
})
export type ReviewDecision = z.infer<typeof decisionSchema>
export const reviewDetailSchema = z.object({ moduleId: idSchema, moduleTitle: z.string(), question: reviewQuestionSchema,
  suggestions: z.array(suggestionSchema), nextCursor: z.string().nullable(), decision: decisionSchema.nullable(), publishedQuestion: questionSchema.nullable().optional(),
})
export type ReviewDetail = z.infer<typeof reviewDetailSchema>
export const reviewIndexSchema = z.object({ modules: z.array(z.object({ id: idSchema, title: z.string(), questions: z.array(z.object({ id: idSchema, code: z.string(), text: z.string(), active: z.boolean() })) })) })
export type ReviewIndex = z.infer<typeof reviewIndexSchema>
