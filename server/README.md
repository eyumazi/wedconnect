# WedConnect API

This is the NestJS replacement backend for the Flutter application.

## Stack

- NestJS and TypeScript
- Neon-hosted PostgreSQL through Prisma 6
- Backblaze B2 S3-compatible object storage (B2 credentials are server-only)
- Firebase-managed authentication and ID tokens
- TOTP MFA sessions and Argon2id-hashed recovery codes

## Local setup

1. Copy `.env.example` to `.env`; use a development Neon database and random secrets.
2. Install dependencies with `npm install`.
3. Generate the Prisma client: `npx prisma generate`.
4. Apply migrations after reviewing the schema: `npx prisma migrate dev --name initial`.
5. Start the API with `npm run start:dev`.

The API is served under `/api`. Never put `DATABASE_URL`, JWT secrets, or R2 secret keys in the Flutter app.

## Render deployment

Configure the Render web service with:

- **Root Directory:** `server`
- **Build Command:** `npm run build`
- **Start Command:** `npm run start`

These scripts run `nest build` and `nest start`. The Nest CLI and TypeScript
compiler are production dependencies so they remain available if Render installs
production dependencies only. Add the required server environment variables from
`.env.example` in Render's Environment settings; do not commit secrets.

Before deploying the app changes:

1. Register the Android, Apple, and Web apps in Firebase App Check. Configure
   Android to use the reCAPTCHA Enterprise provider, Apple to use App Attest,
   and Web to use reCAPTCHA v3. Create an Android reCAPTCHA Enterprise site key
   in Google Cloud and register it with the Android app in Firebase App Check.
   For Android, set that public site key in the client-only `assets/app.env`
   as `ANDROID_RECAPTCHA_ENTERPRISE_SITE_KEY=<site-key>`, or pass it at build
   time with `--dart-define=ANDROID_RECAPTCHA_ENTERPRISE_SITE_KEY=<site-key>`.
   A `--dart-define` overrides the client env value. The site key is public
   configuration, not a secret, and belongs to the Flutter client: do not add
   it to `server/.env` or Render. The backend only verifies the resulting App
   Check token using its existing Firebase Admin credentials. When the key is
   present, Android debug builds use reCAPTCHA Enterprise instead of the debug
   provider. Otherwise, on the first Android debug launch, copy the debug token
   printed in the device logs into Firebase Console > App Check > Manage debug
   tokens. Alternatively, pass an already-registered token to debug builds
   with `--dart-define=ANDROID_APP_CHECK_DEBUG_TOKEN=<registered-token>`.
   Never commit debug tokens. Register debug-provider tokens for local Apple
   debug builds as well.
   Release Windows builds are intentionally blocked because Firebase App Check
   has no supported release attestation provider for Windows.
2. Set `MFA_ENCRYPTION_KEY` in Render to a base64-encoded random 32-byte key.
   Keep a secure backup: losing it prevents decrypting enrolled TOTP secrets.
3. If serving Flutter Web, set `CORS_ORIGINS` to a comma-separated allowlist of
   the exact deployed web origins. Native Flutter requests do not need CORS.
4. Back up the database, then run `npx prisma migrate deploy` from `server` to
   create the MFA session table before releasing the updated app.
5. The Nest API rejects requests without a valid App Check token. This protects
   calls to the Nest API, but it does **not** protect account creation that the
   Flutter client sends directly to Firebase Authentication. To require App
   Check for Firebase Authentication calls, enable App Check enforcement in the
   Firebase Console; that feature requires Firebase Authentication with
   Identity Platform. Without it, a client can bypass the Nest password-policy
   preflight and call the Firebase SDK directly. App Check attests the app,
   not the person using it, so keep email verification and server-side rate
   limits enabled as well.
6. For Web release builds, pass the matching public site key using
   `--dart-define=RECAPTCHA_V3_SITE_KEY=<site-key>`.

## App Check troubleshooting

Debug builds use platform debug providers (Android `AndroidDebugProvider`,
Apple `AppleDebugProvider`, Web `WebDebugProvider`) and do not exercise the
release attestation path. On Android, the app switches to reCAPTCHA Enterprise
when `ANDROID_RECAPTCHA_ENTERPRISE_SITE_KEY` is configured through a
`--dart-define` or the client-only `assets/app.env`; otherwise it uses the
Android debug provider in debug mode and requires the reCAPTCHA Enterprise key
in release mode.

If the Android logs show:

```text
Failed to exchange debug token ... 403 ... App attestation failed
Error getting App Check token; using placeholder token instead ...
... Too many attempts
```

and the app shows "Could not verify your account security", the debug token is
not registered for the correct Firebase Android app. "Too many attempts" is the
secondary SDK retry failure, not the app's own rate limiter. The Flutter
`BackendClient` obtains the token before calling Nest, so in this case the Nest
API is never reached.

1. In Firebase Console open **Security > App Check > Apps**, find the Android
   app `com.wedconnect.wedconnect` in project `wedconnect-auth`, open its
   overflow menu, and select **Manage debug tokens**.
2. Register the token printed by the debug build, or pass a token created there
   to a debug build with
   `flutter run --dart-define=ANDROID_APP_CHECK_DEBUG_TOKEN=<debug-token>`.
   Never put a debug token in `assets/app.env`, source control, or a release
   build.
3. A token that has been shared or committed should be deleted and replaced.
   Clearing app data on Android generates a new token the next time the debug
   app starts. Register the new token for the intended app and project.
4. Fully stop and restart the app after registering. A hot reload or immediate
   Retry does not clear a native App Check retry/backoff state.
5. When the token is accepted, the exchange warnings disappear and requests
   proceed to the Nest API. Delete development debug tokens when they are no
   longer needed.

The `FirebaseAuth` log line `Logging in as ... with empty reCAPTCHA token`
belongs to Firebase Authentication's own request path and is not the App Check
debug token. It does not by itself explain the error screen above. reCAPTCHA v3
is the Web App Check provider; Android uses reCAPTCHA Enterprise or Play
Integrity, and Apple uses App Attest. Enforcing App Check for Firebase
Authentication requires Firebase Authentication with Identity Platform.

## Migration variables

- `SUPABASE_DB_URL`: Supabase Dashboard > **Connect** > direct Postgres URI. This is
  only used as the source by `scripts/migrate-db.sh`.
- `DATABASE_URL`: Neon Dashboard > **Connect** > pooled connection string.
- `DIRECT_URL`: Neon Dashboard > **Connect** > direct connection string.
- `SUPABASE_PROJECT_REF`: the project reference in the Supabase project URL.
- `SUPABASE_S3_ENDPOINT`, `SUPABASE_S3_ACCESS_KEY`, and
  `SUPABASE_S3_SECRET_KEY`: Supabase Dashboard > **Storage** > S3 connection
  details. These are source credentials and must never be committed.
- `B2_ENDPOINT` and `B2_REGION`: Backblaze B2 bucket details. The endpoint looks
  like `https://s3.<region>.backblazeb2.com`.
- `B2_ACCESS_KEY_ID` and `B2_SECRET_ACCESS_KEY`: a Backblaze application key
  restricted to the target bucket with read/write permissions. Do not use the
  master application key.
- `B2_BUCKET_NAME`: the target bucket created in Backblaze B2.
- `B2_PUBLIC_URL`: a B2 public/custom-domain URL without a trailing slash, or
  leave it empty when all downloads are private and presigned.

On Windows, `migrate-db.sh` must be run from Git Bash/WSL with PostgreSQL
client tools installed and available on `PATH` (`pg_dump`, `psql`, and `perl`).
The script fails before touching either database if a tool is missing. Run it
only after reviewing its dump and confirming a Neon backup. Run
`npm run migrate:storage` only after the database import and B2 bucket are
ready. Neither command creates sample data.

## Security boundary

Firebase Authentication remains the identity provider and owns password hashing
and Firebase ID-token refresh. Registration checks a 12-128-character mixed-class
password against Have I Been Pwned using its k-anonymity range API; Firebase
Console password policy and App Check enforcement are also required because
Firebase credentials are created directly by the Flutter SDK. This password
preflight can be bypassed by clients calling Firebase directly; enforcing the
HIBP check for all account creation would require disabling direct client
sign-up and routing registration through a trusted server flow. Nest verifies
email status and revoked Firebase tokens, requires a TOTP-confirmed session for
protected routes, stores TOTP secrets encrypted at rest, and supports one-time
hashed recovery codes. MFA sessions expire after 30 minutes idle or 12 hours
absolute. Authenticated API requests are limited to 120/minute per user, with
sensitive MFA and global-logout operations limited to 10/minute. A separate
300/minute per-IP global limit also applies.
The Flutter password-change flow requires reauthentication and requests
server-side revocation of Firebase refresh tokens and MFA sessions; password
reset links are sent by Firebase Authentication.

Firebase controls credential hashing, failed-password protections, and
ID/refresh-token lifecycle; this app does not implement its own password-hash
database, lockout counter, or rotating refresh-token family. Configure provider
password policy and abuse protections in Firebase Console. The per-user rate
and per-IP rate limits are process-local and should use a shared store if the
Render service is scaled to multiple instances.

## Migration order

1. Export Supabase tables and storage object manifests without exposing secrets.
2. Map the export into the Prisma models and verify row/object counts.
3. Import into a staging Neon database and R2 bucket.
4. Add protected feature endpoints and migrate Flutter calls behind one API client.
5. Run authentication, authorization, import reconciliation, and security tests.
6. Cut over production only after a rollback export and token/session invalidation plan are approved.
