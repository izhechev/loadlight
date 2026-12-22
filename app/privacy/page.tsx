import Link from 'next/link'

export const metadata = { title: 'Privacy | LoadLight' }

export default function PrivacyPage() {
  return (
    <main className="aero-bg px-4 py-8">
      <article className="mx-auto max-w-2xl rounded-xl bg-white p-5 text-slate-800 shadow-xl sm:p-8 space-y-4 leading-relaxed">
        <h1 className="text-2xl font-bold">LoadLight privacy policy</h1>
        <p>Updated 22 December 2026</p>
        <h2 className="text-lg font-bold">Google sign-in</h2>
        <p>Google shares your account identifier, email address and basic profile, which can include your name and picture. Supabase stores these details to identify your account and manage sign-in. A matching verified email can connect Google to an existing LoadLight account. Your browser uses cookies to keep you signed in.</p>
        <p>Signing in does not grant access to Gmail or Calendar. You can remove access in your <a className="underline" href="https://myaccount.google.com/connections">Google account connections</a>. Removing access does not delete your LoadLight account.</p>
        <h2 className="text-lg font-bold">Tasks and planning</h2>
        <p>LoadLight runs on Vercel. Supabase stores signed-in tasks, profile settings and workload records. Your browser stores preferences and guest tasks. If you separately connect Google Calendar, the import reads busy times from your primary calendar to plan around commitments and saves those times in your browser.</p>
        <p>For task drafts and planning advice, LoadLight may send the notes, task details and schedule information needed for the request to Google Gemini or Groq. For project icons, LoadLight sends project names to Gemini or Groq and caches the designs on your device. LoadLight records usage details such as model, response time and token counts. Google sign-in credentials are not part of the prompts.</p>
        <h2 className="text-lg font-bold">iPhone reminders</h2>
        <p>If you enable reminders, Supabase stores your device’s push subscription, time zone and reminder time. LoadLight sends encrypted task names, start times and deadlines through Apple’s push service. They may appear on your Lock Screen. Turn reminders off in LoadLight Settings to remove this device’s subscription.</p>
        <h2 className="text-lg font-bold">Managing your data</h2>
        <p>Use Tasks to manage saved tasks. Clearing site data removes local preferences, imported busy times and guest tasks. Account records remain in Supabase until deleted. For account deletion or privacy questions, contact the developer using the support address on the Google consent screen.</p>
        <Link className="inline-block font-bold underline" href="/login">Back to sign in</Link>
      </article>
    </main>
  )
}
