# The Android app

The app is the website packed into an Android app with Capacitor, plus a few
things only an app can do:

- **Lock-screen and notification controls**, and the radio keeps playing with
  the screen off (`@capgo/capacitor-media-session`)
- **Wake-up alarm** that rings with the app closed (`@capacitor/local-notifications`,
  chime in `android/app/src/main/res/raw/stw_chime.wav`)
- **Google sign-in** through the phone's browser, handed back to the app via
  `com.soundtracktotheworld.app://auth`
- The station list and clouds come fresh from soundtracktotheworld.com, with
  the copy packed into the app as the offline fallback

Builds happen on GitHub (no Android Studio needed): **Actions → Android app →
Run workflow**. The finished run has the `.aab` for Google Play and an `.apk`
to install on your phone directly.

## One-time setup

### 1. Repo variables (the same values as Cloudflare Pages)
GitHub → the repo → Settings → Secrets and variables → Actions → **Variables**:

| Name | Value |
| --- | --- |
| `VITE_PROXY_URL` | your Worker address |
| `VITE_SUPABASE_URL` | Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Supabase anon / publishable key |
| `VITE_GOOGLE_AUTH` | `1` |

### 2. Signing key
Same page, **Secrets** tab. Add three secrets (make up two long passwords and
keep them in your password manager):

| Name | Value |
| --- | --- |
| `ANDROID_KEYSTORE_PASSWORD` | password 1 |
| `ANDROID_KEY_PASSWORD` | password 2 (can be the same as 1) |
| `ANDROID_KEY_ALIAS` | `upload` |

Then Actions → **Android upload key (run once)** → Run workflow. Download its
`upload-key` result. Keep `upload.jks` safe (with the passwords), and paste the
whole contents of `upload.jks.b64.txt` into a fourth secret,
`ANDROID_KEYSTORE_B64`. Delete that workflow run afterwards.

Google Play keeps the real app-signing key itself (Play App Signing); this one
only proves uploads come from you, and Google can reset it if it's ever lost.

### 3. Let the app use the Worker
The app's pages come from `https://localhost` inside the phone. Cloudflare →
Workers → stw-proxy → Settings → Variables → `ALLOWED_ORIGINS`: add
`,https://localhost` to the end. (Also in `worker/wrangler.toml`.)

### 4. Let sign-ins come back to the app
Supabase → Authentication → URL Configuration → Redirect URLs → add
`com.soundtracktotheworld.app://auth`

## Releasing
1. Actions → Android app → Run workflow, with a version name (1.0, 1.0.1, …)
2. Download the result; upload `app-release.aab` in Play Console
   (Testing → Closed testing → Create release)

## Changing native bits locally (optional)
`npm run build && npx cap sync android` copies the site into `android/`.
Opening `android/` in Android Studio lets you run it on a plugged-in phone.
