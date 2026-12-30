# Google Play release pipeline

Every push to `main` (and every published GitHub release, or a manual run from the Actions tab)
builds one release folder and saves it as the workflow artifact `play-release-<run>`:

| File | What it is |
|---|---|
| `store-graphics/icon-512.png` | 512x512, 32-bit PNG with alpha, sRGB, full square (Play rounds it) |
| `store-graphics/feature-graphic-1024x500.png` | 1024x500, 24-bit PNG, no transparency, logo and name inside the 924x400 safe zone |
| `screenshots/phone` | up to 8 at 1080x1920 |
| `screenshots/tablet-7in`, `screenshots/tablet-10in` | 4 each at 1080x1920 and 1440x2560 |
| `launcher-icons/mipmap-*` | adaptive foreground and background layers, mdpi to xxxhdpi |
| `splash/` | splash logo centered in the Android 12 safe circle |
| `<package>-<version>.aab` | Android App Bundle, target API 36, 16 KB page check, signed when the upload key is set |
| `assetlinks.json` | goes on the website at `/.well-known/assetlinks.json` |
| `play_store_manifest.md` | listing copy with length and wording checks, privacy and account deletion URLs, SDK audit for Data Safety, declarations, web-only features, release notes, and what is still missing |

versionCode goes up by 1 on every run (`versionCodeBase` + run number). versionName is `versionNamePrefix.run`.

Run only the missing-items check locally: `node play/scripts/build-release.mjs --check`

## How the app works

The app is a Trusted Web Activity: it opens the live website full screen, so it always looks and works like the site.
It starts at `startPath` (`/?source=twa`). The website can read that flag (or `document.referrer` starting with
`android-app://`) to hide the features listed under `webOnly` in `play.config.json`.

## One-time setup (owner's steps)

1. Make an upload key on your own computer (never commit it):
   `keytool -genkeypair -v -keystore upload.keystore -alias upload -keyalg RSA -keysize 2048 -validity 10000`
2. In the repo, Settings > Secrets and variables > Actions, add secrets
   `PLAY_UPLOAD_KEYSTORE_BASE64` (`base64 -w0 upload.keystore`), `PLAY_UPLOAD_KEYSTORE_PASSWORD`,
   `PLAY_UPLOAD_KEY_ALIAS`, `PLAY_UPLOAD_KEY_PASSWORD`.
3. After the first upload to Play Console, copy the app signing SHA-256 from Test and release > App integrity
   into the repo variable `PLAY_APP_SIGNING_SHA256`, then put the generated `assetlinks.json` on the website.

## Automatic uploads to Google Play (owner's steps)

The first version of each app is uploaded by hand in Play Console (Play needs that before its API accepts builds).
After that, every push to `main` uploads the new signed .aab to the **internal testing** track by itself.

1. In Google Cloud Console, make a service account in any project and create a JSON key for it.
2. In Play Console, Users and permissions > Invite new users, add the service account's email and give it
   release access for the app (Release apps to testing tracks; add production only if you want that from here).
3. Add the whole JSON file as the repo secret `PLAY_SERVICE_ACCOUNT_JSON`.

To send a build to production, run the workflow by hand from the Actions tab and pick `production`.
Website changes reach the app at once without any upload, because the app shows the live site; only
changes to the app shell (name, icon, version, package) need a new upload.

## Another site

Copy `play/` and `.github/workflows/play-release.yml` into the site's repo and edit `play/play.config.json`.
