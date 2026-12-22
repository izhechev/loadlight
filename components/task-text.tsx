import React from 'react'

const webLinks =
  /\[([^\]\n]{1,512})\]\\?\((https?\\?:\/\/(?:[^\s()<>"\\]|\([^\s()<>"]*\))+)\\?\)|\bhttps?\\?:\/\/[^\s<>"\\]+/gi

export function TaskText({ text }: { text: string }) {
  const parts: React.ReactNode[] = []
  let offset = 0
  for (const match of text.matchAll(webLinks)) {
    let source = match[2] ?? match[0]
    if (!match[2]) {
      source = source.replace(/[.,!?;:'’\]]+$/, '')
      const open = source.split('(').length
      let close = source.split(')').length
      while (close > open && source.endsWith(')')) {
        source = source.slice(0, -1)
        close--
      }
    }
    const href = source.replace('\\:', ':')
    let url: URL
    try {
      url = new URL(href)
    } catch {
      continue
    }
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password
    )
      continue
    parts.push(text.slice(offset, match.index))
    parts.push(
      <a
        key={match.index}
        href={url.href}
        target="_blank"
        rel="noopener noreferrer"
        title={url.hostname}
        className="text-sky-800 underline underline-offset-2 [overflow-wrap:anywhere] hover:text-sky-950"
      >
        {match[1]?.trim() || href}
      </a>,
    )
    offset = match.index + (match[2] ? match[0].length : source.length)
  }
  return (
    <>
      {parts}
      {text.slice(offset)}
    </>
  )
}
