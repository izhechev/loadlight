"use client"

import { Suspense, useEffect, useState } from "react"
import Image from "next/image"
import Link from "next/link"
import { macBridge } from "@/lib/mac"
import { createClient } from "@/lib/supabase/client"
import { disableGuestMode, enableGuestMode } from "@/lib/data/tasks"
import { useRouter, useSearchParams } from "next/navigation"
import { ArrowLeft } from "@/lib/icons"
import styles from "./login.module.css"

export default function LoginPage() {
  return <Suspense fallback={<main className="aero-bg">Loading…</main>}><LoginForm /></Suspense>
}

function LoginForm() {
  const params = useSearchParams()
  const router = useRouter()
  const [tab, setTab] = useState<'signin' | 'signup'>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPass, setShowPass] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [googlePending, setGooglePending] = useState(false)
  const loading = submitting || googlePending
  const [error, setError] = useState<string | null>(params.get('error') === 'auth_callback_failed'
    ? 'Sign-in did not finish. Try again in this browser using Google or your latest verification link.' : null)
  const [verifyPending, setVerifyPending] = useState(false)

  useEffect(() => {
    function restore() {
      setGooglePending(false)
    }
    window.addEventListener('pageshow', restore)
    return () => window.removeEventListener('pageshow', restore)
  }, [])

  async function signInWithGoogle() {
    if (loading) return
    setGooglePending(true)
    setError(null)
    try {
      const mac = macBridge()
      const { data, error } = await createClient().auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: location.origin + '/auth/callback', skipBrowserRedirect: !!mac },
      })
      if (!error && mac && data.url) {
        const challenge = new URL(data.url).searchParams.get('code_challenge')
        const code = await mac.postMessage({ action: 'google', challenge })
        if (!code) throw new Error()
        window.location.assign('/auth/callback?' + new URLSearchParams({ code }))
      }
      if (!error) return
    } catch {
      // Keep other sign-in options available when the provider cannot start.
    }
    setGooglePending(false)
    setError('Google sign-in could not start. Try again or use another option.')
  }

  function switchTab(next: 'signin' | 'signup') {
    setTab(next)
    setError(null)
    setVerifyPending(false)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (loading) return
    setSubmitting(true)
    setError(null)

    if (!process.env.NEXT_PUBLIC_SUPABASE_URL) {
      router.push('/dashboard')
      return
    }

    try {
      const supabase = createClient()
      const credentials = { email: email.trim(), password }
      const { data, error } = tab === 'signup'
        ? await supabase.auth.signUp({
            ...credentials,
            options: { emailRedirectTo: location.origin + '/auth/callback' },
          })
        : await supabase.auth.signInWithPassword(credentials)
      if (error) {
        setError(error.message)
        return
      }
      if (!data.session) {
        setVerifyPending(true)
        setPassword('')
        return
      }
      disableGuestMode()
      if (params.get('connector') === '1') {
        window.location.assign('/auth/resume')
        return
      }
      const { data: profile, error: profileError } = await supabase.from('profiles')
        .select('onboarding_complete').eq('id', data.session.user.id).maybeSingle()
      if (profileError) {
        setError('Could not load your profile. Please try signing in again.')
        return
      }
      router.replace(profile?.onboarding_complete ? '/dashboard' : '/onboarding')
    } catch {
      setError('Could not connect. Check your connection and try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className={`aero-bg ${styles.desktop}`}>
      <div className={styles.window}>
        <div className={styles.titleBar}>
          <Image src="/logo.png" alt="" width={26} height={26} />
          <span>LoadLight</span>
          <Link href="/" className={styles.homeLink}>
            <ArrowLeft aria-hidden="true" />
            Home
          </Link>
        </div>

        <div className={styles.body}>
          {verifyPending ? (
            <div className={styles.verify}>
              <h1>Check your email</h1>
              <p>
                We sent a verification link to <strong>{email}</strong>.
                Open the link in this browser to finish setup. If you open it elsewhere, return here and sign in.
              </p>
              <button type="button" disabled={loading} onClick={() => switchTab('signin')} className={styles.primary}>
                Back to sign in
              </button>
            </div>
          ) : (
            <>
              <h1>{tab === 'signup' ? 'Create an account' : 'Sign in'}</h1>
              <div className={styles.switcher} role="group" aria-label="Account options">
                <button type="button" aria-pressed={tab === 'signin'} disabled={loading} onClick={() => switchTab('signin')}>
                  Sign in
                </button>
                <button type="button" aria-pressed={tab === 'signup'} disabled={loading} onClick={() => switchTab('signup')}>
                  Create account
                </button>
              </div>

              {process.env.NEXT_PUBLIC_SUPABASE_URL && (
                <div className={styles.google}>
                  <button type="button" onClick={signInWithGoogle} disabled={loading} aria-busy={googlePending}>
                    <Image src="/google-sign-in.svg" alt="Sign in with Google" width={180} height={40} unoptimized />
                  </button>
                  <Link href="/privacy" className="underline">How we use your Google profile</Link>
                  <span role="status">{googlePending ? 'Opening Google…' : 'or use email'}</span>
                </div>
              )}
              {error && <p role="alert" className={styles.error}>{error}</p>}

              <form onSubmit={handleSubmit} className={styles.form}>
                <label htmlFor="email">Email</label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  value={email}
                  onChange={event => setEmail(event.target.value)}
                  required
                  autoComplete="email"
                  className="input-skeu"
                />

                <label htmlFor="password">Password</label>
                <div className={styles.password}>
                  <input
                    id="password"
                    name="password"
                    type={showPass ? 'text' : 'password'}
                    value={password}
                    onChange={event => setPassword(event.target.value)}
                    required
                    minLength={tab === 'signup' ? 6 : undefined}
                    autoComplete={tab === 'signup' ? 'new-password' : 'current-password'}
                    aria-describedby={tab === 'signup' ? 'password-hint' : undefined}
                    className="input-skeu"
                  />
                  <button type="button" onClick={() => setShowPass(!showPass)} aria-controls="password">
                    {showPass ? 'Hide' : 'Show'}
                  </button>
                </div>
                {tab === 'signup' && <p id="password-hint" className={styles.hint}>Use at least 6 characters.</p>}


                <button type="submit" disabled={loading} className={styles.primary}>
                  {submitting
                    ? tab === 'signup' ? 'Creating account…' : 'Signing in…'
                    : tab === 'signup' ? 'Create account' : 'Sign in'}
                </button>
              </form>

              {params.get('connector') !== '1' && <div className={styles.guest}>
                <button type="button" disabled={loading} onClick={() => { enableGuestMode(); router.push('/dashboard') }}>
                  Try without an account
                </button>
                <p>Guest tasks are saved on this device.</p>
              </div>}
            </>
          )}
        </div>
      </div>
    </main>
  )
}
