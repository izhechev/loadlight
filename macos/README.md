# LoadLight for Mac

Run `bash macos/build.sh` from the repository root on Apple silicon with the macOS SDK. The local build writes `build/LoadLight.app` and `build/LoadLight-Mac.zip`. This personal build requires macOS 14 or newer. It is ad hoc signed and has no Apple notarization. Public distribution requires a separate signing and notarization process.

Launch the app and sign in to the hosted LoadLight workspace. Google sign-in uses the system authentication session. LoadLight keeps the one-time verifier in the app. No user credentials ship with the application.

Choose **LoadLight → Settings → Mac reminders**, set your default and select **Turn on Mac reminders**. Allow notifications when macOS asks. You can try **LoadLight → Send Test Notification** before signing in. Check System Settings → Notifications → LoadLight if alerts are blocked. Names and times may appear on the lock screen.

The app schedules up to 60 upcoming alerts locally and honors task reminder overrides. A heavy-day alert is optional and covers the next 8 AM on the Mac clock based on the last synced schedule. Changes on other devices require the app to run and connect. Reopen after quitting, travel or a network outage to refresh alerts. Quitting leaves scheduled alerts in place. Signing out through Mac settings clears them. The iPhone push subscription and Dot schedule are independent.
