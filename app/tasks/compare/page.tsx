'use client'
import { useState } from 'react'

export default function Compare() {
  const [rows,setRows] = useState<string[]>([])
  const [running,setRunning] = useState(false)
  async function run() {
    setRunning(true)
    for (let index=0; index<9; index++) {
      const results = await Promise.all(['G','Q'].map(async provider => {
        try {
          const res = await fetch('/api/ai/compare', { method:'POST', headers:{'Content-Type':'application/json'},body:JSON.stringify({index,provider}) })
          return (index+1) + provider + ' ' + (res.ok ? await res.json() : res.status)
        } catch { return 'network error' }
      }))
      setRows(prev=>[...prev,...results])
      if (results.some(r=>r.includes('access or quota') || r.includes('unconfigured'))) break
    }
    setRunning(false)
  }
  return <main className="bg-white text-black p-4 text-sm">
    <h1>Gemini and Groq · nine fixed examples · up to 18 quota requests</h1>
    <button className="p-3 bg-blue-100" disabled={running || !!rows.length} onClick={run}>{running ? 'Testing' : rows.length ? 'Finished' : 'Run comparison'}</button>
    {rows.map((row,i)=><p key={i}>{row}</p>)}
    <a href="/tasks/new">Return to tasks</a>
  </main>
}
