# Mateo on every platform — apps, sync and notifications

This document covers the Android, iOS and desktop apps, the shared backend that all of them use, and how to build,
configure, test and publish them. Nothing here is published automatically: every store upload and every release is a
manual step.

## 1. Architecture

```
            ┌──────────── one account, one database, one set of rules ────────────┐
            │                                                                      │
  Browser ──┤                                                                      │
  (PWA)     │     https://www.mateo.uz  (Vercel: api/index.mjs  ·  or Node: server/)│
            │       ├─ auth: rk_user session cookie (HttpOnly, SameSite=Strict)    │
  Android ──┤       ├─ games: server decides every move (ply check, clocks, result)│──── Turso / libSQL (or SQLite)
  app       │       ├─ progress + settings: merged on the server, versioned        │       users, user_sessions,
  (Capacitor)       ├─ friends, invites, challenges, notifications                 │       games, user_progress,
            │       ├─ push: Web Push · FCM · APNs (keys only on the server)       │       notifications, push_devices,
  iOS app ──┤       └─ admin: /admin + /api/admin/* (ADMIN_EMAIL only, server-side)│       audit_log …
  (Capacitor)                                                                      │
            │                                                                      │
  Desktop ──┘   Windows · macOS · Linux (Electron)                                 │
            └──────────────────────────────────────────────────────────────────────┘
```

**The apps are shells around the real site.** The Android and iOS apps (Capacitor) and the desktop app (Electron)
open `https://www.mateo.uz` itself. They contain no copy of the website, no server keys and no separate accounts.
This is deliberate:

- the login cookie is bound to `www.mateo.uz` (HttpOnly, SameSite=Strict, CSRF header, Origin = Host), so the same
  account and the same server-side checks apply everywhere, admin authorization included;
- a fix or a new feature on the site reaches every app at once, without a store update;
- the site already works offline for computer play, lessons and puzzles (service worker + precache), and that works
  inside the apps too.

What the shells add: an app icon and window, the `mateo://` link scheme and https app links, native push
notifications (FCM / APNs), the Android back button, a branded offline page, desktop menus and keyboard shortcuts,
and remembered window size. Each shell adds `MateoApp/<version> (android|ios|desktop)` to its user agent. The
server uses it **only** to name the device in Settings → Signed-in devices; it grants nothing.

## 2. Synchronisation rules

| Data | Where it lives | How devices agree |
|---|---|---|
| Account, rating, XP, friends, notifications | server tables | the server is the only copy |
| Online games (moves, clocks, result) | `games` | the server checks every move (see below) |
| Lessons, puzzles, skills, achievements, activity, endgames, openings | `user_progress` | grow-only merge (`js/sync-merge.js`), done on the server for every save |
| Games against the computer (finished) | `user_progress.games` | union by game id, last 100 kept |
| Board / piece / site theme, coordinates, sound, animations, highlight, auto-queen | `user_progress.prefs` | last write wins **per setting**, by the time it was changed |
| Language | `users.lang` | sent by the client after sign-in; used for push texts |
| Engine choice, telemetry, the offline cache | the device only | not synced on purpose (depends on the device) |

Every save to `PUT /api/me/progress` is merged with the stored copy on the server, guarded by a `version` column
(optimistic locking, 5 retries). Two devices saving at the same moment can no longer overwrite each other; an old
tab that saves later cannot erase newer progress. Open pages re-check the server when they become visible, come back
online or get focus (at most every 30 s). A setting changed on another device appears on an open Settings page.

### One game, several devices

A player may have the same game open on a phone and a computer. Every move now carries `ply` (the number of moves
the device has seen). The server accepts a move only if `ply` equals the number of moves already played:

- a move sent from a board that is behind gets `409 STALE_MOVE` and the device reloads the position
  ("The game has moved on: your board now shows the latest position.");
- the same move sent twice (network retry) is answered with the current game, not an error;
- moves without `ply` (old cached pages) keep the old turn check, so nothing breaks during the update.

Clocks, results, resignations and draw offers were already decided on the server.

### Sessions

Every sign-in is a separate session (`user_sessions`), now with the device type and user agent.
Settings → **Signed-in devices** lists them; any other device can be signed out, or all of them at once.
Signing out removes that device's push registration. Changing the password already ended every other session.
A sign-in on a new device sends an "account" notification to the player's other devices.

## 3. Notifications

One server function (`pushTo` in `server/push.mjs`) sends to every device of a player:

| Event | Kind (preference) | Opens |
|---|---|---|
| Friend request / accepted | `friend` | Friends / the friend's profile |
| Game invitation / invitation accepted | `invite` | Play / the game |
| Challenge from a friend | `challenge` | the game |
| Stream announcement (admin, once per stream) | `stream` (off by default) | Watch |
| Sign-in on a new device | `account` | Settings |

- **Web browsers**: standard Web Push (VAPID, RFC 8291 encryption), implemented with `node:crypto`, no new
  dependency. The service worker shows the notification and opens the page on tap.
- **Android**: Firebase Cloud Messaging HTTP v1. **iOS**: APNs with a token key (HTTP/2).
- In-app notifications (the bell) are unchanged and are created whatever the push preferences say.
- Preferences are per account (`users.notify_prefs`) and apply to all devices. Each device can be turned on or off
  in Settings → Notifications, with a "Send a test" button.
- Dead tokens are removed automatically (410 / UNREGISTERED); a device that fails 20 times is dropped.
- Push endpoints are restricted to the known push services (no server-side request to arbitrary hosts).
- Sending never blocks or breaks the action that caused it (2.5 s budget, errors are swallowed and counted).

Not built because the features do not exist on Mateo: direct messages, favourites, subscriptions.

## 4. API added

All endpoints use the existing session cookie; changes need the `x-csrf-token` header. Responses are JSON.

| Method & path | Purpose |
|---|---|
| `GET /api/me/progress` | now also returns `version` |
| `PUT /api/me/progress` | body `{data}`; merged on the server; returns `{ok, data, updatedAt, version}`; `409` if another device kept saving for 5 tries |
| `POST /api/games/:id/move` · WebSocket `move` | optional `ply`; `409 STALE_MOVE` when behind |
| `GET /api/me/sessions` | `{sessions:[{id, client, device, createdAt, lastSeenAt, current}]}` (`id` is a hash prefix, never the token) |
| `DELETE /api/me/sessions/:id` | sign out one other device (`400` for the current one, `404` unknown) |
| `POST /api/me/sessions/sign-out-others` | sign out every other device |
| `GET /api/push/config` | which push services the server can use; the public VAPID key |
| `POST /api/me/devices` | register this device: `{kind: webpush\|fcm\|apns, platform, token, keys?}` (30/hour) |
| `POST /api/me/devices/remove` | `{token}` |
| `GET /api/me/devices` | this account's devices, `thisDevice` marked |
| `POST /api/me/devices/test` | send a test notification to this account's devices (5 per 10 min) |
| `GET` / `PUT /api/me/notify-prefs` | `{prefs:{friend, invite, challenge, stream, account}}` |
| `POST /api/admin/streams/:id/announce` | admin (`content:write`), once per stream, audited |
| `GET /.well-known/assetlinks.json` | Android App Links, from `ANDROID_CERT_SHA256` |
| `GET /.well-known/apple-app-site-association` | iOS Universal Links, from `APPLE_TEAM_ID` |

## 5. Database changes — `server/migrations/021_cross_device.sql`

Additive only; no existing row is changed or deleted.

- `user_progress.version` (integer, default 0)
- `user_sessions.client`, `user_sessions.user_agent`
- new table `push_devices` (user, session hash, kind, platform, unique token, keys, timestamps, failures)
- `users.notify_prefs` (JSON, empty = defaults)
- `world_broadcasts.announced_at`
- indexes: unread notifications, login attempts by IP / username

## 6. Server configuration (environment variables)

Only on the server (Vercel → Project → Settings → Environment Variables). Never in the apps.

| Variable | Needed for | How to get it |
|---|---|---|
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | browser notifications | generate once (command below) |
| `VAPID_SUBJECT` | optional contact for push services | `mailto:` address or `https://www.mateo.uz` |
| `FIREBASE_SERVICE_ACCOUNT` | Android notifications | Firebase console → Project settings → Service accounts → Generate new private key; paste the whole JSON |
| `APNS_KEY`, `APNS_KEY_ID`, `APNS_TEAM_ID` | iOS notifications | Apple Developer → Keys → new key with APNs; paste the `.p8` contents |
| `APNS_BUNDLE_ID` | optional, default `uz.mateo.app` | |
| `APNS_SANDBOX=1` | only for development builds from Xcode | |
| `ANDROID_CERT_SHA256` | Android app links | Play Console → App integrity → App signing key SHA-256 (comma-separate several) |
| `APPLE_TEAM_ID` | iOS universal links | Apple Developer → Membership |

Generate the VAPID keys (prints two lines to paste into Vercel):

```bash
node -e "const c=require('crypto').createECDH('prime256v1');c.generateKeys();console.log('VAPID_PUBLIC_KEY='+c.getPublicKey('base64url'));console.log('VAPID_PRIVATE_KEY='+c.getPrivateKey('base64url'))"
```

Without these variables everything else works; the Notifications section then offers only notifications while
Mateo is open.

## 7. Building the apps

Both app folders are independent of the website and are not uploaded to Vercel (`apps/` is excluded from the
precache and from the site).

### Android (`apps/mobile`)

Needs: Node 20+, JDK 21, Android SDK (Android Studio installs both).

```bash
cd apps/mobile && npm install && npm run add:android
```

`add:android` creates `android/` and then runs `scripts/native-config.mjs`, which adds the `mateo://` scheme, the
https app links for www.mateo.uz and the release signing setup. Push notifications also need
`android/app/google-services.json` from the Firebase console (Project settings → Your apps → Android, package
`uz.mateo.app`). It is not secret, but keep it out of public repositories anyway.

Release signing (do this once, keep the file and passwords safe, never commit them):

```bash
keytool -genkeypair -v -keystore mateo-release.jks -alias mateo -keyalg RSA -keysize 4096 -validity 10000
```

Put `android/keystore.properties` next to it:

```
storeFile=../../mateo-release.jks
storePassword=…
keyAlias=mateo
keyPassword=…
```

Then: `npm run apk:debug` (test APK) or `npm run aab:release` (the AAB for Google Play, in
`android/app/build/outputs/bundle/release/`). Use Play App Signing; then put the **app signing** SHA-256 from Play
Console into `ANDROID_CERT_SHA256`.

### iOS (`apps/mobile`)

Needs: a Mac with Xcode (from the App Store), CocoaPods, and an Apple Developer account ($99/year).

```bash
cd apps/mobile && npm install && npm run add:ios && npx cap open ios
```

In Xcode: choose the team, keep the bundle id `uz.mateo.app`, add the capabilities **Push Notifications** and
**Associated Domains** (`applinks:www.mateo.uz`, `applinks:mateo.uz`) — `native-config.mjs` already wrote
`App.entitlements` and the Info.plist entries. Product → Archive → Distribute → App Store Connect.

### Desktop (`apps/desktop`)

```bash
cd apps/desktop && npm install
```

```bash
npm start
```

```bash
npm run dist:mac
```

`dist:win` and `dist:linux` work the same way; Windows builds are best made on Windows or in CI. Output goes to
`apps/desktop/dist/`: `.dmg`/`.zip` (macOS), `.exe` installer (Windows), `.AppImage`/`.deb` (Linux).

Signing: macOS needs a Developer ID certificate and notarization (`CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_ID`,
`APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` set in the shell before `dist:mac`); Windows needs a code-signing
certificate (`WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD`) or SmartScreen will warn. Unsigned builds work for testing.

Automatic updates are built in but stay off until a `publish` target (for example GitHub Releases) is added to
`build` in `apps/desktop/package.json`; the scripts pass `--publish never`, so nothing is uploaded by a build.

The Linux `maintainer` (`support@mateo.uz`) is a placeholder; change it to a real support address.

## 8. Store checklists

**Google Play**
- [ ] Play Console developer account; app created with package `uz.mateo.app`
- [ ] signed AAB uploaded to Internal testing first
- [ ] icon 512×512 (`icons/icon-512.png`), feature graphic 1024×500, phone screenshots (2–8)
- [ ] short and full description (uz / ru / en), category Games → Board
- [ ] **privacy policy page — missing on the site, must be written and published first**; Data safety form: account (username, email if given), game
      history; no ads, no location
- [ ] content rating questionnaire; target audience; the app has accounts → provide a test account for review
- [ ] **account deletion — missing: Google requires an in-app option and a web link to delete the account; to be built before submission**
- [ ] `ANDROID_CERT_SHA256` set on the server, then check `https://www.mateo.uz/.well-known/assetlinks.json`

**Apple App Store**
- [ ] bundle id `uz.mateo.app` registered; APNs key created
- [ ] screenshots for 6.9" and 6.5" iPhone (and iPad if supported)
- [ ] privacy nutrition labels, privacy policy URL (**page missing, see Google Play**), support URL
- [ ] review notes: a test account; explain that the app is the Mateo service (Guideline 4.2: the shell adds push,
      app links, offline play — mention them)
- [ ] **account deletion inside the app — missing, required by Apple (Guideline 5.1.1(v)); to be built before submission**
- [ ] `APPLE_TEAM_ID` set, then check `https://www.mateo.uz/.well-known/apple-app-site-association`

**Microsoft Store / direct download**
- [ ] signed `.exe` (or MSIX via electron-builder `appx` target for the Store)
- [ ] the download page links only to signed builds

**Mac App Store / direct download**
- [ ] notarized `.dmg` for direct download (Mac App Store would need the `mas` target and sandbox entitlements)

**Linux**
- [ ] `.AppImage` and `.deb`; optional Flathub / Snap later

**Before any store submission** two things are missing on the site itself: a privacy policy page and a
"Delete my account" option. Both stores reject apps that allow sign-up without them.

## 9. Platform status

| Platform | Status |
|---|---|
| Web (all browsers) | **Ready.** Sync, sessions and Web Push work once the server variables are set. |
| Android | Code and configuration ready (`apps/mobile`). **Not built here:** this computer has no JDK 21 / Android SDK. Needs the download, `google-services.json` and a release keystore. |
| iOS | Code and configuration ready. **Not built here:** needs Xcode (not installed) and an Apple Developer account. |
| Windows / macOS / Linux | Code and configuration ready (`apps/desktop`). **Not built here:** Electron is not installed yet (download needed). Signing certificates needed for release builds. |

## 10. Test report

Automated (`npm test`, the whole suite against SQLite, and again with `ROOKERY_TEST_DB=libsql` against libSQL/Turso):
**228 / 228 pass on both.**

New tests:
- `tests/cross-device.test.mjs`
  1. one game on two devices: a move from a stale board gets 409, the retry of the same move is accepted once,
     an old ply cannot be replayed later, a client without `ply` still plays;
  2. two devices saving progress and settings at once: nothing lost, versions increase, per-setting last write
     wins, computer games merged, an old page cannot wipe newer data;
  3. sessions: list with device names, another player cannot sign out your device, sign out one / all others;
  4. notifications against stand-in Web Push, FCM and APNs servers: Web Push payload decrypted and VAPID
     signature checked, APNs token checked, preferences respected (in-app notification still created), new sign-in
     warns the other devices, sign-out removes the device, a 410 removes a dead browser, a non-push URL is refused.
- `tests/app-links.test.mjs`: app-link files empty until configured, filled from the environment, bad values ignored.

Checked by hand in a browser on the local server, with a throw-away local account: Settings shows Notifications and
Signed-in devices (three devices: Android app, macOS app, Chrome on Windows), a setting changed from "another
device" appears on the open Settings page, theme/board/pieces follow the newest change, no console errors.

Not tested here (needs the downloads / accounts above): real Android, iOS and desktop builds, real FCM/APNs delivery.

## The Download button (install system)

One component serves the button in the menu, the top bar, the "More" sheet, the footer and the `/download` page (the
address inside the QR code): `js/ui/install.js`. What it offers is decided in one place, `installPlan()` in
`js/install/device.js`:

| Device | App published | Not published (today) |
|---|---|---|
| Android phone / tablet | Google Play, web app as the alternative | web app (PWA) |
| iPhone / iPad | App Store, web app from Safari as the alternative | web app from Safari |
| Windows / macOS / Linux | the published desktop app, web app as the alternative | web app where the browser supports it |

**When an app is published** nothing has to be changed in the code: Admin → Settings → *Apps and installation* → paste
the store address, switch on *Published*, save. The server accepts only app pages of known stores and asks the store for
the page first (an app that is not public answers 404 and is refused). The same card holds the web app switch, a message
per platform and optional own instructions. Everything is stored in the `apps` setting and is in the audit log.

- The browser's own install dialog is used when it offers one (`beforeinstallprompt`); otherwise the steps for that
  browser are shown. Browsers report no percentage, so none is shown.
- Installed copies are recognised with `getInstalledRelatedApps()` (Chrome, Edge) and the `appinstalled` event. Safari
  and Firefox do not tell a page whether the web app is installed.
- `id` in `manifest.webmanifest` must stay `/index.html`: it is the identity of the copies already installed.
- A new release: the page shows "A new version of Mateo is ready" outside games (`js/install/updates.js`).
