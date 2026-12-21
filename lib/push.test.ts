import { it, expect, vi } from 'vitest'
import * as webpush from 'web-push'
import { sendPush } from './push'
import { POST } from '@/app/api/push/dispatch/route'
const sub = {
  endpoint: 'https://web.push.apple.com/example',
  keys: { auth: 'example', p256dh: 'example' },
}
const payload = { title: 'Read', body: 'Due 10:00', tag: '1' }
it('only sends to Apple push hosts using the deadline TTL', async () => {
  vi.stubEnv('LOADLIGHT_PUSH_KEYS', JSON.stringify(webpush.generateVAPIDKeys()))
  const send = vi
    .spyOn(webpush, 'sendNotification')
    .mockResolvedValue({ statusCode: 201, headers: {}, body: '' })
  try {
    for (const endpoint of [
      'https://push.apple.com.evil.example/a',
      'https://push.apple.com@localhost/a',
      'http://push.apple.com/a',
      'https://push.apple.com:5000/a',
    ])
      expect(await sendPush({ ...sub, endpoint }, payload, 60)).toBe('gone')
    expect(send).not.toHaveBeenCalled()
    expect(await sendPush(sub, payload, 300)).toBe('sent')
    expect(send).toHaveBeenCalledWith(
      sub,
      JSON.stringify(payload),
      expect.objectContaining({ TTL: 300 }),
    )
    send.mockRejectedValueOnce(new Error('temporary'))
    expect(await sendPush(sub, payload, 300)).toBe('retry')
  } finally {
    send.mockRestore()
    vi.unstubAllEnvs()
  }
})
it('refuses a dispatch request without a scheduler ticket', async () => {
  expect(
    (
      await POST(
        new Request('https://loadlight.vercel.app/api/push/dispatch', {
          method: 'POST',
          body: '{}',
        }),
      )
    ).status,
  ).toBe(403)
})
vi.mock('web-push', { spy: true })
