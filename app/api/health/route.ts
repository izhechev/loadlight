import { createClient } from '@/lib/supabase/server'
import { version } from '@/package.json'

export async function GET() {
  const start = Date.now()
  let db: 'connected' | 'degraded' | 'error' = 'error'
  let attempts = 0

  try {
    const supabase = await createClient()
    while (attempts < 2) {
      attempts++
      const { error, status } = await supabase.from('profiles')
        .select('id', { head: true }).limit(1).abortSignal(AbortSignal.timeout(3000))
      if (!error) {
        db = 'connected'
        break
      }
      db = 'degraded'
      console.warn('LoadLight database probe', { status, code: error.code, attempts })
      if (status !== 0 && status < 500) break
    }
  } catch {
    db = 'error'
    console.warn('LoadLight database probe failed', { attempts })
  }

  return Response.json({
    status: db === 'connected' ? 'ok' : 'degraded',
    version, db, attempts,
    latency_ms: Date.now() - start,
    timestamp: new Date(start).toISOString(),
  }, { headers: { 'Cache-Control': 'no-store' } })
}
