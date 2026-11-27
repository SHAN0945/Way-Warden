# Way-Warden — getting it onto a real phone

Everything here needs your accounts, so it couldn't be done for you. Do the steps
in order; each one is needed by the next. Commands run in `app/`.

## 1. Database — Upstash Redis (≈5 min)

1. Create a free Redis database at <https://console.upstash.com> (pick the region
   closest to India, e.g. Mumbai if offered).
2. `cp .env.example .env.local`, then fill in from the database's **REST API**
   section:
   - `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`
   - `WW_REPORTER_SALT` — generate once, never change:
     `node -e "console.log(crypto.randomUUID())"`
3. Check the Redis code against the real database:

   ```sh
   npm run test:redis
   ```

   All tests should pass (none skipped). They use a throwaway key prefix and
   clean up after themselves. **This is the first time the Lua scripts run
   against real Redis — if anything fails, send me the output.**

## 2. Expo account + project (≈5 min)

```sh
npx eas-cli@latest login
npx eas-cli@latest init          # links the project; adds a projectId to app.json
```

Add permanent app identifiers to `app.json` — use a domain you own, they can't
change after the first store upload:

```jsonc
"ios":     { "bundleIdentifier": "com.yourdomain.waywarden", ... },
"android": { "package": "com.yourdomain.waywarden", ... }
```

## 3. Put the server online (EAS Hosting)

1. Add the three values from step 1 as EAS environment variables for the
   **production** environment, visibility **Sensitive** (never `EXPO_PUBLIC_`).
   Use the Expo dashboard (project → Environment variables) or
   `npx eas-cli@latest env:create --help`.
2. Build and deploy:

   ```sh
   npx expo export --platform web
   npx eas-cli@latest deploy --environment production
   ```

   The first deploy asks for a subdomain and prints a preview URL like
   `https://way-warden--abc123.expo.app`. Promote to production when happy
   (see `npx eas-cli@latest deploy --help`); production URLs look like
   `https://way-warden.expo.app`.
3. Smoke test (replace the URL):

   ```sh
   curl -X POST https://YOUR-URL/api/incidents/nearby \
     -H "content-type: application/json" \
     -d '{"location":{"latitude":12.97,"longitude":77.59}}'
   ```

   Expect `{"ok":true,"incidents":[]}`. A 500 means an env var is missing — the
   deploy log says which (the server refuses to run without its database rather
   than silently losing data).

## 4. Point the app at the server

In `app.json`, give the `expo-router` plugin your **production** URL:

```jsonc
"plugins": [
  ["expo-router", { "origin": "https://way-warden.expo.app" }],
  ...
]
```

Without this, a native build can't reach the API at all (SOS still works through
the phone's SMS app, but there's no live link and no nearby alerts). Rebuild
after changing it.

## 5. Development build on your phone

Background alerts and the live link while locked don't work in Expo Go.

```sh
npx eas-cli@latest build --profile development --platform android   # or ios
```

Install it from the link EAS prints, then `npx expo start` and open the project
from the development build.

## 6. On-phone test checklist

Nobody has run the native-only parts yet — expect to find a bug or two here.

- [ ] First launch shows the welcome; adding a contact and allowing location works
- [ ] Hold SOS → countdown → the SMS app opens with location + live link
- [ ] Open the live link on another phone: location shows and updates
- [ ] Walk around with the phone **locked**: the live link keeps updating
      (needs "Always" location — turn on background alerts once to grant it)
- [ ] "I'm safe" → contacts' page says they're safe, location gone
- [ ] Airplane mode → SOS still opens the SMS app; "I'm safe" later closes the
      link once you're back online
- [ ] Alerts tab → turn on alerts, report something, see it from a 2nd phone
- [ ] Background alerts on, phone locked, walk toward a report → notification;
      tapping it opens the Alerts tab
- [ ] Swipe the app away → the background location indicator disappears
- [ ] Privacy → "Delete all my data on this phone" → back to the welcome

## Still needs your decision

- **SMS from the server** — pick a provider (MSG91, Twilio, Gupshup…). India
  requires DLT registration of the sender ID and message templates first. Until
  then texts go from the user's own phone, which works fine.
- **Device sign-in** — phone OTP, or App Attest + Play Integrity. Needed before
  server SMS is switched on (stops someone using the API to text strangers).
- **Icon, adaptive icon and splash** — still Expo's template artwork.
- **Legal privacy policy** — the in-app "Your data" screen is a plain-language
  summary, not a policy; app stores require a hosted one.
- **Google Play background-location declaration** — Play reviews apps using
  "Allow all the time" location and asks for a justification and short video.
