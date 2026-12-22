import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { TaskText } from './task-text'
const render = (text: string) => renderToStaticMarkup(<TaskText text={text} />)
it.each([
  '[FinanzOnline](https://finanzonline.bmf.gv.at/)',
  String.raw`[FinanzOnline]\(https\://finanzonline.bmf.gv.at/)`,
])('links %s safely', (value) => {
  const html = render('Log in to ' + value + ' today')
  expect(html).toContain('href="https://finanzonline.bmf.gv.at/"')
  expect(html).toContain('rel="noopener noreferrer"')
  expect(html).toContain('>FinanzOnline</a> today')
})
it('handles multiple links, parentheses and trailing punctuation', () => {
  const html = render(
    '[Info](https://example.org/a_(b)) and https://example.com/a?b=1&c=2.',
  )
  expect(html).toContain('href="https://example.org/a_(b)"')
  expect(html).toContain('href="https://example.com/a?b=1&amp;c=2"')
  expect(html).toMatch(/<\/a>\.$/)
})
it('keeps markup inert and skips unsafe links', () => {
  const html = render(
    '<img src=x> [Bad](javascript:alert(1)) https://example.com@evil.example/',
  )
  expect(html).not.toContain('<a ')
  expect(html).toContain('&lt;img')
})
