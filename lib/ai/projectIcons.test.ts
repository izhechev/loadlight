import { expect, it } from 'vitest'
import { design, localDesign, motifs, projectLabel, sprites } from './projectIcons'

it('matches imported projects and keeps emoji-only names legible', () => {
  expect(localDesign('🎓 University & Exams').motif).toBe('book')
  expect(localDesign('XAOS & Music').motif).toBe('music')
  expect(localDesign('Музика').motif).toBe('music')
  expect(projectLabel('🧑‍💻 Coding & AI Builds')).toBe('Coding & AI Builds')
  expect(projectLabel('🎓')).toBe('🎓')
})
it('keeps sprite pixels within a 16px grid including the dark border', () => {
  for (const motif of motifs) {
    const rows = sprites[motif].split('/')
    expect(rows.length).toBeLessThanOrEqual(14)
    for (const row of rows) expect(row).toMatch(/^[.1234wgk]{1,14}$/)
  }
})
it('only accepts trusted symbols and palette names', () => {
  expect(design.safeParse(localDesign('Inbox')).success).toBe(true)
  expect(design.safeParse({ motif: '<svg>', color: 'blue', accent: 'red' }).success).toBe(false)
})
