import { nextDateForWeekday } from '@/lib/utils/dateWords'
import { readAiRequest } from '@/lib/ai/request'
import { extractOutputSchema, parseExtraction, geminiExtractSchema, type ExtractedTask } from '@/lib/ai/schemas'
import { aiBlocked, GEMINI_MODELS, fetchGemini, fetchGroq, GROQ_MODEL, geminiText, getGeminiAccess, readGeminiJson, type GeminiResponse } from '@/lib/ai/server'
import { extractTaskDrafts, type TaskDraft } from '@/lib/ai/taskExtraction'

const SYSTEM_PROMPT = `Extract tasks in the order they appear. Return a JSON object with a tasks array.
Each task has name, category, lifeDomain, demandType, difficulty, priority, deadline, startDate, estimatedMinutes, notes, recurring, recurringHours, recurringDays and timesPerDay.
- Keep the original wording of each task name, removing only its scheduling details. Keep separate lines and distinct actions as separate tasks.
- Use the provided category names. lifeDomain is work, study, personal, health, finance, social, creativity or home.
- demandType is cognitive, emotional, creative, routine or physical. Difficulty is 1–5 and priority is 1–4. Judge effort by the work described, such as troubleshooting or a difficult conversation versus uploading a file, independently of the duration.
- Put the exact extracted names of all tasks whose action, subject, or meaning is unclear into unclearTasks. Keep them as drafts and leave their unclear details unset. Return an empty array when no task needs explanation.
- Use YYYY-MM-DD for date-only deadlines and YYYY-MM-DDTHH:mm for a date with a time. Use the provided date as the reference for relative days and weekdays. Use null when there is no date or time. Use startDate for an appointment at a fixed time. Use deadline for an action that needs to finish by a time.
- Use weekdayDates for the next occurrence of each weekday. Never invent midnight or 23:59 for date-only tasks. Never put the start after the deadline.
- estimatedMinutes is minutes only when the user gives a duration. Use null otherwise.
- recurring is none, daily, weekly, monthly or yearly. Preserve explicit cadence. Use recurringHours for every N hours and recurringDays for every N days, or the month/year interval for monthly/yearly tasks.
- Create one task per explicit daily time and use timesPerDay = 1 for each. Use timesPerDay greater than 1 only for a daily count without separate times.`

const SAFETY_SETTINGS = [
  { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_LOW_AND_ABOVE' },
  { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_LOW_AND_ABOVE' },
  { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_LOW_AND_ABOVE' },
  { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
]

type ReviewedTask = TaskDraft & { reviewSchedule?: boolean }

function knownDetails(model: ExtractedTask, local?: TaskDraft): ReviewedTask {
  const recurrence = local?.recurring !== undefined && local.recurring !== 'none' ? local : model
  const draft = {
    ...model,
    lifeDomain: model.lifeDomain ?? local?.lifeDomain ?? 'personal',
    deadline: local?.startDate ? local.deadline : local?.deadline ?? model.deadline ?? null,
    startDate: local?.deadline ? local.startDate : local?.startDate ?? model.startDate ?? null,
    estimatedMinutes: local?.estimatedMinutes ?? model.estimatedMinutes ?? null,
    recurring: recurrence.recurring,
    recurringHours: recurrence.recurringHours ?? null,
    recurringDays: recurrence.recurringDays ?? null,
    timesPerDay: recurrence.timesPerDay ?? 1,
  }
  if (draft.startDate && draft.deadline) {
    const end = draft.deadline.length === 10 ? draft.deadline + 'T23:59' : draft.deadline.slice(0, 16)
    if (draft.startDate.slice(0, 16) > end) {
      return { ...draft, startDate: null, reviewSchedule: true }
    }
  }
  const conflict = (model.startDate && model.startDate.slice(0, 16) !== draft.startDate?.slice(0, 16)) ||
    (model.deadline && model.deadline.slice(0, 16) !== draft.deadline?.slice(0, 16)) ||
    (model.estimatedMinutes && model.estimatedMinutes !== draft.estimatedMinutes)
  return conflict ? { ...draft, reviewSchedule: true } : draft
}

function taskNameKey(name: string) {
  const words = name.normalize('NFKC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
  return words.filter(word => !['a', 'an', 'the'].includes(word)).join(' ')
}

function alignTasks(localTasks: TaskDraft[], modelTasks: ExtractedTask[]): TaskDraft[] | null {
  if (localTasks.length !== modelTasks.length) {
    return localTasks.length === 1 ? modelTasks.map(model => knownDetails(model)) : null
  }

  const localKeys = localTasks.map(task => taskNameKey(task.name))
  const modelKeys = modelTasks.map(task => taskNameKey(task.name))
  const used = new Set<ExtractedTask>()
  const aligned: TaskDraft[] = []

  for (const [index, task] of localTasks.entries()) {
    const key = localKeys[index]
    if (!key) return null
    const sameName = modelTasks.filter((_, i) => modelKeys[i] === key)
    const repeatedName = localKeys.filter(localKey => localKey === key).length > 1
    // Same-name drafts need an exact appointment or deadline to identify the occurrence.
    const candidates = repeatedName || sameName.length > 1
      ? sameName.filter(model => (
        task.startDate
          ? model.startDate?.slice(0, 16) === task.startDate
          : task.deadline && model.deadline?.slice(0, 16) === task.deadline
      ))
      : sameName

    if (candidates.length !== 1 || used.has(candidates[0])) return null
    used.add(candidates[0])
    aligned.push(knownDetails(candidates[0], task))
  }

  return aligned
}

import { z } from 'zod'
const samples = [
  ["Meeting tomorrow from 14:00 to 15:30", [["17T14:00",null,90]]],
  ["Lecture tomorrow at 10:00", [["17T10:00",null,null]]],
  ["Среща утре в 15:00", [["17T15:00",null,null]]],
  ["Submit report in two days\nStudy tomorrow for half an hour\nFinish lab by December 21", [[null,"18",null],[null,"17",30],[null,"21",null]]],
  ["Buy milk, bread and eggs tomorrow", [[null,"17",null]]],
  ["Practice piano the day after tomorrow for a quarter of an hour", [[null,"18",15]]],
  ["Study starting Thursday at 09:00 due Friday at 12:00", [["17T09:00","18T12:00",null]]],
  ["Print the slides by Thursday at noon. Afterwards, rehearse the presentation for forty minutes on Friday.", [[null,"17T12:00",null],[null,"18",40]]],
  ["Call mom and pay rent tomorrow", null]
] as const

export async function POST(request: Request) {
  if (Date.now() > Date.parse('2026-12-16T18:25:00Z') || request.headers.get('sec-fetch-site') !== 'same-origin') {
    return new Response(null, { status: 403 })
  }
  const input = await readAiRequest(request, z.object({ index: z.number().int().min(0).max(samples.length-1), provider: z.enum(['G','Q']) }))
  if (input instanceof Response) return input
  const [text, expected] = samples[input.index]
  const today = '2026-12-16'
  const categories = ['Study','Work','Personal','Admin','Creative','Exercise']
  const localTasks = extractTaskDrafts(text, today, categories)
  const access = await getGeminiAccess()
  if (!access) return Response.json('access or quota')
  const groq = input.provider === 'Q'
  if (!(groq ? access.groqKey : access.apiKey)) return Response.json('unconfigured')
  const clarifying = undefined
  const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
  const weekdayDates = Object.fromEntries(weekdays.map((name, index) =>
    [name, nextDateForWeekday(index, Date.parse(today))]))
  const requestBody = JSON.stringify({
    systemInstruction: { parts: [{ text: clarifying ? SYSTEM_PROMPT +
      '\nThe user is explaining one existing draft. Interpret the answer as a single task and use the original title only as context. Only extract times, dates and durations stated in the answer.' : SYSTEM_PROMPT }] },
    contents: [{ parts: [{ text: JSON.stringify({ today, weekdayDates, categories, text, clarifying }) }] }],
    generationConfig: { maxOutputTokens: 8192, responseMimeType: 'application/json', responseJsonSchema: geminiExtractSchema },
    safetySettings: SAFETY_SETTINGS,
  })
  const start = Date.now()


  const model = groq ? GROQ_MODEL : GEMINI_MODELS[0]
  const events: string[] = []
  try {
    const res = groq ? await fetchGroq(access.groqKey!, requestBody, event => {
      events.push([event.stage, event.status, event.retrySeconds ?? '-'].join('/'))
    }) : await fetchGemini(GEMINI_MODELS[0], access.apiKey, requestBody)
    const ms = Date.now() - start
    const reply = (result: string) => Response.json(model + ' ' + ms + 'ms ' + events.join(',') + ' ' + result)
    if (!res.ok) return reply('HTTP ' + res.status)
    const data: GeminiResponse = await res.json()
    if (aiBlocked(data)) return reply('blocked')
    const raw = geminiText(data)
    if (!raw) return reply('empty')
    const value = readGeminiJson(raw)
    const parsed = parseExtraction(value)
    if (parsed.success && !extractOutputSchema.safeParse(value).success) events.push('clarification-removed')
    if (!parsed.success) return reply('invalid ' + parsed.error.issues.map(i=>i.path.join('.')).join(',').slice(0,100))
    const tasks = parsed.data.tasks
    const aligned = alignTasks(localTasks, tasks)
    function score(rows: ExtractedTask[]) {
      const values = rows.map(t=>[t.startDate?.replace(/^2026-12-/, '') ?? null, t.deadline?.replace(/^2026-12-/, '') ?? null,t.estimatedMinutes ?? null])
      return expected === null ? JSON.stringify(values) : JSON.stringify(values) === JSON.stringify(expected) ? 'OK' : JSON.stringify(values)
    }
    return reply(score(tasks) + ' => ' + (aligned ? score(aligned) : 'local ' + score(localTasks)) + ' ' + tasks.map(t=>t.name.slice(0,55)).join('/').slice(0,150))
  } catch (e) {
    return Response.json(model + ' ' + (Date.now()-start) + 'ms ' + events.join(',') + ' ' + (e instanceof Error ? e.name : 'error'))
  }
}
