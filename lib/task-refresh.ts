// Merge bursts such as a recurring completion plus its new occurrence.
export function watchRevision(read: () => Promise<string | null>, refresh: () => void) {
  let stopped = false
  let generation = 0
  let revision: string | null | undefined
  let timer: ReturnType<typeof setTimeout> | undefined

  function changed(next: string | null) {
    if (stopped || next === revision) return
    generation++
    const initial = revision === undefined
    revision = next
    if (initial && next === null) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(refresh, 200)
  }

  async function check() {
    const current = ++generation
    try {
      const next = await read()
      if (current === generation) changed(next)
    } catch {
      // Keep the last known revision and retry on the next wake or interval.
    }
  }

  return { changed, check, stop() {
    stopped = true
    if (timer) clearTimeout(timer)
  } }
}
