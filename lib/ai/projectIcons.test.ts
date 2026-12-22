import { expect, it } from 'vitest'
import { pixelPaths, design, localDesign, motifs, projectLabel, sprites } from './projectIcons'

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

it('draws a new object independently of its fallback and ignores corrupted grids', () => {
  const pixels = '..1111../.122223./.122223./..3223../...33.../..2332../.122223./33333333'
  const fallback = localDesign('Hourglass')
  const custom = design.parse({ ...fallback, pixels })
  expect(custom.pixels).toBe(pixels)
  expect(pixelPaths(custom)).not.toEqual(pixelPaths(fallback))
  for (const bad of ['<script>', '2'.repeat(301), '......', pixels + '/222222222222222']) {
    expect(design.parse({ ...fallback, pixels: bad }).pixels).toBeUndefined()
  }
})
it('uses the preview palette with black borders and checkerboard shading', () => {
  const paths = pixelPaths(localDesign('University'))
  expect([...paths.keys()].sort()).toEqual(['000000','000080','0080ff','ffffff','ffff00'].sort())
})

it('rejects low-detail tiles on both fresh responses and cache reads', () => {
  const tile = ['12222222222', ...Array(10).fill('22222222222')].join('/')
  const icon = design.parse({ ...localDesign('Health'), pixels: tile })
  expect(icon.pixels).toBeUndefined()
  expect(icon.motif).toBe('heart')
})
