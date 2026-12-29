# Shady Business: Android APK using only a phone

The APK holds the game client. The Node server must be hosted separately.
Use Chrome; turn on "Desktop site" if a GitHub button is missing.

## 1. Upload
1. On github.com create a repository (private is fine).
2. Add file > Upload files: pick `shady-business-android.zip`, commit.
3. Add file > Create new file. Name it `.github/workflows/apk.yml`, paste the content of `apk.yml`, commit.
The first run unpacks the zip into the repository. It does not build the APK yet.

## 2. Host the server (e.g. Render)
1. New Web Service from your repository. Build `npm install`, start `npm start`.
2. Add a persistent disk mounted at `/data` and set `DB_PATH=/data/shops.db` (without it, shops are lost on restart).
3. Copy the `https://...` address.

## 3. Build
1. Repository Settings > Secrets and variables > Actions > Variables > New variable: `SERVER_URL` = your https address, no trailing slash.
2. Actions > Build APK > Run workflow.
3. Open the finished run, download the artifact `shady-business-apk`, extract it, tap `app-debug.apk` and allow installation from this source.

## Updates
Each run signs with a new debug key: uninstall the old app first. Shops stay on the server, so note your room code before uninstalling.

## Test (not yet performed)
Phone A on Wi-Fi creates a lobby, phone B on mobile data joins with the code. Check movement, carrying, selling, camera switch, then reconnect with Continue business.
