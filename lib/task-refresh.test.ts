import { afterEach, expect, it, vi } from 'vitest'
import { watchRevision } from './task-refresh'

afterEach(() => { vi.useRealTimers() })

it('refreshes for the first connector write and coalesces rapid updates', async () => {
  vi.useFakeTimers()
  const refresh = vi.fn()
  const w = watchRevision(async () => null, refresh)
  await w.check()
  w.changed('created')
  w.changed('moved')
  vi.advanceTimersByTime(250)
  w.changed('moved')
  vi.advanceTimersByTime(250)
  expect(refresh).toHaveBeenCalledTimes(1)
  w.changed('archived')
  vi.advanceTimersByTime(250)
  expect(refresh).toHaveBeenCalledTimes(2)
})
it('recovers after losing a socket or connection without polling full task lists', async () => {
  vi.useFakeTimers()
  const read = vi.fn().mockResolvedValueOnce('a').mockRejectedValueOnce(new Error()).mockResolvedValueOnce('b')
  const refresh = vi.fn()
  const w = watchRevision(read, refresh)
  for (let i=0; i<3; i++) { await w.check(); vi.advanceTimersByTime(250) }
  expect(refresh).toHaveBeenCalledTimes(2)
})
it('ignores stale reads and cancels updates after sign-out', async () => {
  vi.useFakeTimers()
  const refresh = vi.fn()
  const w = watchRevision(async () => 'old', refresh)
  const pending = w.check()
  w.changed('new')
  await pending
  vi.advanceTimersByTime(250)
  w.changed('new')
  vi.advanceTimersByTime(250)
  w.changed('after')
  w.stop()
  vi.advanceTimersByTime(250)
  expect(refresh).toHaveBeenCalledTimes(1)
})
