import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { extractTaskDrafts } from './taskExtraction'

const provider = vi.hoisted(() => ({
  getGeminiAccess: vi.fn(),
  fetchGemini: vi.fn(),
  fetchGroq: vi.fn(),
  recordAiCall: vi.fn(),
}))

vi.mock('@/lib/ai/server', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/ai/server')>(),
  ...provider,
}))

const today = '2026-11-28'

describe('local task extraction', () => {
  it.each([
    ['Buy groceries\nCall Mom', ['Buy groceries', 'Call Mom']],
    ['Buy groceries, call Mom, and wash the car', ['Buy groceries', 'Call Mom', 'Wash the car']],
    ['Buy groceries and call Mom', ['Buy groceries', 'Call Mom']],
    ['Cook mac and cheese', ['Cook mac and cheese']],
  ])('keeps the actions in %s', (text, names) => {
    expect(extractTaskDrafts(text, today).map(task => task.name)).toEqual(names)
  })

  it.each([
    ['Practice piano the day after tomorrow for a quarter of an hour', { name: 'Practice piano', deadline: '2026-11-30', estimatedMinutes: 15 }],
    ['Среща вдругиден в 15:00', { name: 'Среща', startDate: '2026-11-30T15:00' }],
    ['Meeting tomorrow from 14:00 to 15:30', { name: 'Meeting', startDate: '2026-11-29T14:00', deadline: null, estimatedMinutes: 90 }],
    ['Lecture tomorrow at 10:00', { name: 'Lecture', startDate: '2026-11-29T10:00', deadline: null }],
    ['Среща утре в 15:00', { name: 'Среща', startDate: '2026-11-29T15:00', deadline: null }],
    ['Submit report in two days', { name: 'Submit report', deadline: '2026-11-30' }],
    ['Finish lab by December 21', { name: 'Finish lab', deadline: '2026-12-21' }],
    ['Finish lab by January 2', { name: 'Finish lab', deadline: '2027-01-02' }],
    ['Finish lab by February 30', { deadline: null }],
    ['Study tomorrow for half an hour', { name: 'Study', deadline: '2026-11-29', estimatedMinutes: 30 }],
    ['Buy milk, bread and eggs tomorrow', { name: 'Buy milk, bread and eggs', deadline: '2026-11-29' }],
    ['Meeting 9am–10:15am', { name: 'Meeting', startDate: '2026-11-28T09:00', estimatedMinutes: 75 }],
    ['Send the email tomorrow at 3pm', { deadline: '2026-11-29T15:00' }],
    ['Submit lab report by Monday at 15:00', { name: 'Submit lab report', deadline: '2026-11-30T15:00', lifeDomain: 'study' }],
    ['Doctor appointment tomorrow at 3pm for 45 minutes', { name: 'Doctor appointment', startDate: '2026-11-29T15:00', deadline: null, estimatedMinutes: 45 }],
    ['Book a dentist appointment by Monday at 3pm', { name: 'Book a dentist appointment', startDate: null, deadline: '2026-11-30T15:00' }],
    ['Read for 45 min', { name: 'Read', estimatedMinutes: 45 }],
    ['Read for 1 hour and 30 minutes', { name: 'Read', estimatedMinutes: 90 }],
    ['Run every Friday at 7 AM', { name: 'Run', deadline: '2026-12-04T07:00', recurring: 'weekly' }],
    ['Pay rent on the first of every month', { name: 'Pay rent', deadline: '2026-12-01', recurring: 'monthly', lifeDomain: 'finance' }],
    ['Water plants every other day', { name: 'Water plants', deadline: today, recurring: 'daily', recurringDays: 2 }],
    ['Call Dad by Monday', { name: 'Call Dad', deadline: '2026-11-30' }],
    ['Study starting on Sunday at 9am by Monday at 3pm', { name: 'Study', startDate: '2026-11-29T09:00', deadline: '2026-11-30T15:00' }],
  ])('recognizes explicit details in %s', (text, details) => {
    expect(extractTaskDrafts(text, today)).toEqual([expect.objectContaining(details)])
  })

  it('keeps each date, estimate and recurrence with its line', () => {
    expect(extractTaskDrafts('Review notes tomorrow for 30 min\nRun every Sunday at 8am\nBuy groceries Monday', today)).toEqual([
      expect.objectContaining({ deadline: '2026-11-29', estimatedMinutes: 30, recurring: 'none' }),
      expect.objectContaining({ deadline: '2026-11-29T08:00', recurring: 'weekly', estimatedMinutes: null }),
      expect.objectContaining({ deadline: '2026-11-30', recurring: 'none', estimatedMinutes: null }),
    ])
  })

  it('accepts each task from the original mixed input', () => {
    expect(extractTaskDrafts('Pay invoice tomorrow at 10:00\nGym every Tuesday at 18:30', today)).toEqual([
      expect.objectContaining({ name: 'Pay invoice', deadline: '2026-11-29T10:00' }),
      expect.objectContaining({ name: 'Gym', deadline: '2026-12-01T18:30', recurring: 'weekly' }),
    ])
  })

  it('makes distinct daily slots without losing their common action', () => {
    expect(extractTaskDrafts('Take medicine at 8am, 8pm daily', today)).toEqual([
      expect.objectContaining({ name: 'Take medicine', deadline: '2026-11-28T08:00', recurring: 'daily' }),
      expect.objectContaining({ name: 'Take medicine', deadline: '2026-11-28T20:00', recurring: 'daily' }),
    ])
  })
})

describe('extract route', () => {
  async function extract(text: string, clarifying?: string) {
    const { POST } = await import('@/app/api/ai/extract/route')
    return POST(new Request('http://localhost/api/ai/extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, clarifying, today: '2026-11-29', categories: ['Study', 'Personal'] }),
    }))
  }

  function respondFromGemini(tasks: object[]) {
    provider.getGeminiAccess.mockResolvedValue({ apiKey: 'fixture' })
    provider.fetchGemini.mockResolvedValueOnce(Response.json({
      candidates: [{ content: { parts: [{ text: JSON.stringify({ tasks }) }] } }],
    }))
  }

  it.each([
    ['Lecture tomorrow at 10:00', 'Lecture', '10:00', null],
    ['Meeting tomorrow from 14:00 to 15:30', 'Meeting', '14:00', 90],
  ])('preserves the provider appointment for %s', async (text, name, clock, minutes) => {
    const startDate = '2026-11-30T' + clock
    respondFromGemini([{ name, startDate, estimatedMinutes: minutes, category: 'Study' }])
    expect(await (await extract(text)).json()).toMatchObject({
      offline: false, tasks: [{ name, start_date: startDate, deadline: null, estimated_minutes: minutes }],
    })
    expect(provider.recordAiCall).toHaveBeenCalledOnce()
  })

  it('keeps each sentence on its own weekday despite incorrect provider dates', async () => {
    respondFromGemini([
      { name: 'Print the slides', category: 'Study', deadline: '2026-12-04T12:00' },
      { name: 'Rehearse the presentation', category: 'Study', startDate: '2026-12-05T00:00', deadline: '2026-12-04T23:59' },
    ])
    const response = await extract('Print the slides by Thursday at noon. Afterwards, rehearse the presentation for forty minutes on Friday.')
    expect(await response.json()).toMatchObject({
      offline: false, tasks: [
        { deadline: '2026-12-03T12:00', start_date: null, reviewSchedule: true },
        { deadline: '2026-12-04', start_date: null, estimated_minutes: 40, reviewSchedule: true },
      ],
    })
    const body = JSON.parse(provider.fetchGemini.mock.calls[0][2])
    expect(JSON.parse(body.contents[0].parts[0].text).weekdayDates.Thursday).toBe('2026-12-03')
  })

  it('removes a model start after the deadline when there is no local time', async () => {
    respondFromGemini([{ name: 'Rehearse', category: 'Study', startDate: '2026-12-05T00:00', deadline: '2026-12-04T23:59' }])
    expect(await (await extract('Rehearse')).json()).toMatchObject({
      tasks: [{ start_date: null, reviewSchedule: true }],
    })
  })

  it('flags disagreement on appointment timing', async () => {
    respondFromGemini([{ name: 'Lecture', deadline: '2026-11-30T10:00', category: 'Study' }])
    expect(await (await extract('Lecture tomorrow at 10:00')).json()).toMatchObject({
      tasks: [{ reviewSchedule: true, start_date: '2026-11-30T10:00', deadline: null }],
    })
  })

  it('lets Gemini interpret a clarification while keeping the explicitly stated deadline', async () => {
    respondFromGemini([{ name: 'Reconcile invoices', category: 'Personal', demandType: 'cognitive', difficulty: 4 }])
    const response = await extract('I mean reconcile the invoices by Monday at 15:00', 'QXZ')
    expect(await response.json()).toMatchObject({ offline: false, tasks: [{
      name: 'Reconcile invoices', demand_type: 'cognitive', difficulty: 4, deadline: '2026-11-30T15:00',
    }] })
    const body = JSON.parse(provider.fetchGemini.mock.calls[0][2])
    expect(JSON.parse(body.contents[0].parts[0].text).clarifying).toBe('QXZ')
  })

  it('returns unclear task names only when they belong to the draft', async () => {
    provider.getGeminiAccess.mockResolvedValue({ apiKey: 'fixture' })
    provider.fetchGemini.mockResolvedValueOnce(Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({
      tasks: [{ name: 'Handle the thing', category: 'Personal' }],
      unclearTasks: ['Handle the thing', 'Made-up task'],
    }) }] } }] }))
    expect(await (await extract('Handle the thing today')).json()).toMatchObject({
      unclearTasks: ['Handle the thing'], offline: false,
    })
  })

  beforeEach(() => {
    provider.getGeminiAccess.mockReset()
    provider.fetchGemini.mockReset()
    provider.fetchGroq.mockReset()
    provider.recordAiCall.mockReset()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  it('tries Groq after both Gemini attempts fail and identifies the actual provider', async () => {
    provider.getGeminiAccess.mockResolvedValue({ apiKey: 'fixture', groqKey: 'groq-fixture' })
    provider.fetchGemini.mockImplementation(async () => new Response(null, { status: 503 }))
    provider.fetchGroq.mockResolvedValueOnce(Response.json({
      candidates: [{ content: { parts: [{ text: '{"tasks":[{"name":"Review checklist","category":"Study"}]}' }] } }],
    }))
    expect(await (await extract('Review checklist tomorrow at 14:00 for 25 minutes')).json()).toMatchObject({
      offline: false, source: 'groq', tasks: [{ deadline: '2026-11-30T14:00', estimated_minutes: 25 }],
    })
    expect(provider.fetchGemini).toHaveBeenCalledTimes(2)
    expect(provider.fetchGroq).toHaveBeenCalledTimes(1)
  })

  it('respects a Gemini safety denial without trying a different provider', async () => {
    provider.getGeminiAccess.mockResolvedValue({ apiKey: 'fixture', groqKey: 'groq-fixture' })
    provider.fetchGemini.mockResolvedValueOnce(Response.json({ promptFeedback: { blockReason: 'SAFETY' } }))
    expect(await (await extract('Review checklist')).json()).toMatchObject({ blocked: true })
    expect(provider.fetchGroq).not.toHaveBeenCalled()
  })

  afterEach(() => vi.restoreAllMocks())

  it('returns editable preview fields and uses the browser date without Gemini', async () => {
    const response = await extract('Submit lab report by Monday at 15:00 for 45 minutes')
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      offline: true,
      tasks: [{
        name: 'Submit lab report',
        deadline: '2026-11-30T15:00',
        estimated_minutes: 45,
        life_domain: 'study',
        category: 'Study',
        demand_type: 'cognitive',
      }],
    })
  })

  it('pairs a reordered same-length response by task name before correcting dates', async () => {
    respondFromGemini([
      { name: 'Call Alex', category: 'Personal', deadline: '2026-11-29T13:00', notes: 'Call after lunch' },
      { name: 'Submit the lab report.', category: 'Study', deadline: '2026-11-29T08:00', notes: 'Submit through the portal' },
    ])
    const response = await extract('Submit lab report by Monday at 15:00\nCall Alex today at 13:00')
    expect(await response.json()).toMatchObject({
      offline: false,
      tasks: [
        { name: 'Submit the lab report.', deadline: '2026-11-30T15:00', notes: 'Submit through the portal' },
        { name: 'Call Alex', deadline: '2026-11-29T13:00', notes: 'Call after lunch' },
      ],
    })
  })

  it('uses structured output on the backup model and accepts null optional details', async () => {
    provider.fetchGemini.mockResolvedValueOnce(Response.json({}, { status: 503 }))
    respondFromGemini([{
      name: 'Review checklist', category: 'Study', notes: null, lifeDomain: null, timesPerDay: null,
      priority: null, difficulty: null, demandType: null, recurring: null, estimatedMinutes: null, startDate: null, deadline: null,
    }])
    const response = await extract('Review checklist')
    expect(await response.json()).toMatchObject({
      offline: false,
      tasks: [{ name: 'Review checklist', notes: '', deadline: null, start_date: null, estimated_minutes: null, times_per_day: 1 }],
    })
    for (const [, , body] of provider.fetchGemini.mock.calls) {
      const { responseJsonSchema } = JSON.parse(body).generationConfig
      const task = responseJsonSchema.properties.tasks.items
      expect(task.required).toContain('name')
      expect(task.properties.deadline.type).toEqual(['string', 'null'])
      expect(task.properties.recurring.enum).toContain('weekly')
      expect(responseJsonSchema.properties.clarification.properties.options.items.properties.label.type).toBe('string')
      expect(JSON.stringify(responseJsonSchema)).not.toMatch(/"pattern"|"default"|"\$schema"/)
    }
  })

  it('rejects an invalid date and logs only its field and validation code', async () => {
    respondFromGemini([{ name: 'Review checklist', category: 'Study', deadline: 'private invalid value' }])
    provider.fetchGemini.mockResolvedValueOnce(Response.json({}, { status: 503 }))
    const response = await extract('Review checklist')
    expect(await response.json()).toMatchObject({ offline: true, tasks: [{ deadline: null }] })
    expect(vi.mocked(console.warn).mock.calls).toEqual([[
      'LoadLight Gemini extraction', { model: expect.any(String), reason: 'invalid_schema', issues: ['deadline:invalid_union'] },
    ]])
  })

  it('uses the original draft when same-name model results cannot be distinguished', async () => {
    respondFromGemini([
      { name: 'Review notes', category: 'Study', deadline: '2026-11-29T13:00', notes: 'Chemistry' },
      { name: 'Review notes', category: 'Study', deadline: '2026-11-29T13:00', notes: 'Physics' },
    ])
    const response = await extract('Review notes today at 13:00\nReview notes tomorrow at 15:00')
    expect(provider.recordAiCall).not.toHaveBeenCalled()
    expect(console.warn).toHaveBeenCalledWith('LoadLight Gemini extraction', {
      model: expect.any(String), reason: 'unmatched_tasks',
    })
    expect(await response.json()).toMatchObject({
      offline: true,
      tasks: [
        { deadline: '2026-11-29T13:00', notes: '' },
        { deadline: '2026-11-30T15:00', notes: '' },
      ],
    })
  })

  it('keeps invalid model output out of diagnostics and returns local drafts', async () => {
    provider.getGeminiAccess.mockResolvedValue({ apiKey: 'fixture' })
    provider.fetchGemini.mockImplementation(async () => Response.json({
      candidates: [{ content: { parts: [{ text: 'private text rather than JSON' }] } }],
    }))
    const response = await extract('Review notes')
    const preview = await response.json()
    expect(preview).toMatchObject({ offline: true, tasks: [{ name: 'Review notes' }] })
    expect(Object.keys(preview).sort()).toEqual(['offline', 'tasks'])
    expect(vi.mocked(console.warn).mock.calls).toEqual([
      ['LoadLight Gemini extraction', { model: expect.any(String), reason: 'invalid_json' }],
      ['LoadLight Gemini extraction', { model: expect.any(String), reason: 'invalid_json' }],
    ])
  })

  it('matches same-name occurrences only when their times identify each one', async () => {
    respondFromGemini([
      { name: 'Water seedlings', category: 'Personal', deadline: '2026-11-29T20:00Z', notes: 'Evening' },
      { name: 'Water seedlings', category: 'Personal', deadline: '2026-11-29T08:00', notes: 'Morning' },
    ])
    const response = await extract('Water seedlings daily at 08:00 and 20:00')
    expect(await response.json()).toMatchObject({
      offline: false,
      tasks: [
        { deadline: '2026-11-29T08:00', notes: 'Morning' },
        { deadline: '2026-11-29T20:00', notes: 'Evening' },
      ],
    })
  })

  it('falls back when similar names refer to different people', async () => {
    respondFromGemini([
      { name: 'Call Joan', category: 'Personal', deadline: '2026-11-29T13:00' },
      { name: 'Call Jonathan', category: 'Personal', deadline: '2026-11-29T15:00' },
    ])
    const response = await extract('Call John today at 13:00\nCall Joan tomorrow at 15:00')
    expect(await response.json()).toMatchObject({
      offline: true,
      tasks: [
        { name: 'Call John', deadline: '2026-11-29T13:00' },
        { name: 'Call Joan', deadline: '2026-11-30T15:00' },
      ],
    })
  })
})

it('keeps valid tasks when only an optional follow-up is malformed', async () => {
  const { parseExtraction } = await import('./schemas')
  const clarification = { question: 'When?', taskName: '', options: [{ label: 'Once', recurring: 'none' }] }
  const task = { name: 'Lecture', category: 'Study', startDate: '2026-12-17T10:00' }
  expect(parseExtraction({ tasks: [task], clarification })).toMatchObject({
    success: true, data: { tasks: [task], clarification: null },
  })
  expect(parseExtraction({ tasks: [{ ...task, deadline: 'bad' }], clarification }).success).toBe(false)
})
