import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { authParams, callback, issuer } from '@/lib/connector/oauth'

export default async function Connect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[]>>
}) {
  const params = await searchParams
  const parsed = authParams.safeParse(params)
  const db = await createClient()
  const {
    data: { user },
  } = await db.auth.getUser()
  const owner = user?.id
  const request = parsed.success ? parsed.data : null
  async function signIn() {
    'use server'
    if (!request) redirect('/connect?failed=1')
    const jar = await cookies()
    jar.set('ll-connect', new URLSearchParams(request).toString(), {
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 600,
    })
    redirect('/login?reauth=1&connector=1')
  }
  async function decide(form: FormData) {
    'use server'
    const client = await createClient()
    const {
      data: { user: current },
    } = await client.auth.getUser()
    if (!current || current.id !== owner || current.is_anonymous)
      redirect('/connect?failed=1')
    const action = form.get('decision')
    if (action === 'disconnect') {
      const { data } = await client.rpc('ll_connector', {
        op: 'disconnect',
        credential: '',
      })
      redirect(data ? '/connect?removed=1' : '/connect?failed=1')
    }
    if (!request) redirect('/connect?failed=1')
    const url = new URL(callback)
    url.searchParams.set('iss', issuer)
    url.searchParams.set('state', request.state)
    if (action === 'allow') {
      const { data } = await client.rpc('ll_connector', {
        op: 'authorize',
        credential: request.code_challenge,
      })
      if (!data) redirect('/connect?failed=1')
      url.searchParams.set('code', data)
    } else url.searchParams.set('error', 'access_denied')
    redirect(url.toString())
  }
  return (
    <main className="aero-bg min-h-screen flex items-center justify-center p-5">
      <section className="glass-panel max-w-md space-y-4 p-6 text-slate-900">
        <h1 className="font-bold text-2xl">LoadLight × ChatGPT</h1>
        {params.failed && (
          <p role="alert">Connection failed. Restart from ChatGPT.</p>
        )}
        {params.removed && <p>All ChatGPT connections have been revoked.</p>}
        {!request && params.client_id && (
          <p role="alert">
            Invalid connection request. Restart the connection from ChatGPT.
          </p>
        )}
        {!user || user.is_anonymous ? (
          request ? (
            <form action={signIn} className="space-y-4">
              <p>
                Sign in to review ChatGPT’s request. You can then allow or
                cancel access.
              </p>
              <button type="submit">Sign in to LoadLight</button>
            </form>
          ) : (
            <p>
              Start the connection from the LoadLight plugin in ChatGPT. Opening
              this page alone cannot grant access.
            </p>
          )
        ) : (
          <form action={decide} className="space-y-4">
            <p>Signed in as {user.email}</p>
            {request ? (
              <>
                <p>
                  Allow ChatGPT and your dot to read active task names, dates,
                  estimates, priorities, notes, labels, project and repeat details, add or import tasks, set task reminders, sync Todoist schedules into LoadLight, complete
                  one-time tasks, and remove active tasks for 30 days?
                </p>
                <p>
                  Only approve if you started this connection in ChatGPT. You
                  can revoke access at loadlight.vercel.app/connect.
                </p>
                <button
                  className="px-4 py-2 font-bold"
                  name="decision"
                  value="allow"
                >
                  Allow access
                </button>{' '}
                <button name="decision" value="deny">
                  Cancel
                </button>
              </>
            ) : (
              <>
                <p>
                  To connect, start in ChatGPT with the server URL{' '}
                  <code>https://loadlight.vercel.app/api/mcp</code>.
                </p>
                <button name="decision" value="disconnect">
                  Disconnect all ChatGPT sessions
                </button>
              </>
            )}
          </form>
        )}
      </section>
    </main>
  )
}
