import * as webpush from 'web-push'

export async function sendPush(
  subscription: webpush.PushSubscription,
  payload: { title: string; body: string; tag: string },
  ttl: number,
) {
  const url = new URL(subscription.endpoint)
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    !/(^|\.)push\.apple\.com$/.test(url.hostname)
  )
    return 'gone'
  const { publicKey, privateKey } = JSON.parse(process.env.LOADLIGHT_PUSH_KEYS!)
  try {
    await webpush.sendNotification(subscription, JSON.stringify(payload), {
      vapidDetails: {
        subject: 'https://loadlight.vercel.app',
        publicKey,
        privateKey,
      },
      TTL: ttl,
      urgency: 'high',
      timeout: 8000,
    })
    return 'sent'
  } catch (e) {
    if (e instanceof webpush.WebPushError && [404, 410].includes(e.statusCode))
      return 'gone'
    return 'retry'
  }
}
