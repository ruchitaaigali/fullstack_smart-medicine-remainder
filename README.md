# Smart Medicine Reminder System

A full-stack MCA major project for managing medicines, reminders, adherence, and health reports. The project is organized into independent React and Express applications.

## Implemented: accounts, medicines, and reminders

Create an account or sign in with email/password or Google, add medicines with dosage, type, dates, instructions, and daily reminder times, toggle reminders, and delete medicines. New email/password accounts must verify a one-time email code before signing in. Password resets also use a one-time email code. User records are scoped to the signed-in account.

### Requirements

- Node.js 20.19+ or 22.12+
- npm
- MongoDB Community Server running locally, or a MongoDB Atlas connection string

### 1. Configure environment variables

From the project root, copy the example only if `backend/.env` does not already exist. Update `MONGODB_URI` with your local MongoDB URL or Atlas connection string and set `JWT_SECRET` to a random secret at least 32 characters long. Never commit or share the `.env` file.

In the VS Code PowerShell terminal:

```powershell
if (-not (Test-Path backend\.env)) { Copy-Item backend\.env.example backend\.env }
notepad backend\.env
```

Generate a signing key locally with `node -p "require('crypto').randomBytes(48).toString('base64url')"` and put its output in `JWT_SECRET`. Do not use the example placeholder as a real key.

Email verification and password reset require SMTP. For Gmail, enable 2-Step Verification and create an App Password at [Google Account App Passwords](https://myaccount.google.com/apppasswords). Put the App Password—not your normal Gmail password—in `backend/.env`:

```env
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your_gmail_address@gmail.com
SMTP_PASS=your_google_app_password
EMAIL_FROM=your_gmail_address@gmail.com
```

Keep the Gmail App Password private and do not add it to frontend files or commit it. The API checks the SMTP configuration at startup with Nodemailer `verify()` and reports missing setting names without printing secret values. Verification links expire after 24 hours and can only be used once; resend requests have a 30-second cooldown.

Google sign-in setup:

1. In [Google Cloud Console](https://console.cloud.google.com/apis/credentials), create or select a project and configure the OAuth consent screen. Add your Google account as a test user while the app is in testing.
2. Create an OAuth client ID with application type **Web application** and add `http://localhost:5173` under **Authorized JavaScript origins**. This implementation uses Google Identity Services ID tokens, so no redirect URI is needed.
3. Copy the client ID (not a client secret) to `GOOGLE_CLIENT_ID` in `backend/.env` and `VITE_GOOGLE_CLIENT_ID` in `frontend/.env.local`. The client ID is public; never put a Google client secret or SMTP credentials in frontend files.
4. Restart both development servers after changing environment variables. Set `CLIENT_URL` to your frontend origin.

Create the frontend environment file from the example in PowerShell, then add your OAuth client ID:

```powershell
if (-not (Test-Path frontend\.env.local)) { Copy-Item frontend\.env.example frontend\.env.local }
notepad frontend\.env.local
```

The backend example file lists the required variable names. Do not commit `backend/.env` or `frontend/.env.local`.

#### Local mock Google sign-in (development only)

If you do not have a Google OAuth client ID yet, set `MOCK_GOOGLE_AUTH=true` in `backend/.env`. This mode is disabled when `NODE_ENV=production` or a backend `GOOGLE_CLIENT_ID` is configured, and the API binds to `127.0.0.1` while mock sign-in is active. It always signs in as the reserved `mock-google-local@example.test` demo user; request-supplied names and emails are ignored. This is not Google authentication and must not be exposed or used in production. MongoDB must still be connected to create or load the demo user.

For a local MongoDB server, the URI can be:

```env
MONGODB_URI=mongodb://127.0.0.1:27017/smart-medicine-reminder
```

Database-backed features need a running MongoDB server and a successful connection. For MongoDB Atlas, add this machine's IP address under **Network Access** in Atlas. The API remains available if MongoDB cannot connect, but account and medicine requests return a service-unavailable error until the database connection succeeds.

### 2. Start the API and React app

From the project root, install the root development tool once and start both servers in one terminal:

```powershell
npm install
npm run dev
```

The API listens at `http://localhost:5000` and Vite prints the frontend URL (normally `http://localhost:5173`). Vite proxies `/api` requests to Express. Keep this terminal open while using the app. If Vite is already running in another terminal, its duplicate-start warning is harmless: the API will still start, and the existing Vite server will use it.

Check `http://localhost:5000/api/health` to see API and database status. To check it in Postman, create a `GET` request for that URL and select **Send**. The JSON response reports the API status and whether MongoDB is connected or still needs configuration.

### 4. Test authentication

Use Postman with `Content-Type: application/json`:

1. `POST http://localhost:5000/api/auth/register` with `{"name":"Ruchi Sharma","email":"you@example.com","phone":"+919876543210","password":"a-strong-password","confirmPassword":"a-strong-password"}`. The API returns `202` and emails a secure verification link.
2. Open the link in the email. The frontend submits its token to `POST http://localhost:5000/api/auth/verify-email` with `{"token":"<verificationToken>"}`. The token is stored only as a hash, expires after 24 hours, and is consumed on success. Resend with `POST /api/auth/resend-verification` and `{"email":"you@example.com"}`; requests are limited by rate limiting and a 30-second per-account cooldown.
3. `POST http://localhost:5000/api/auth/login` with `{"email":"you@example.com","password":"a-strong-password"}`. Unverified accounts are denied. Use the returned token as a Bearer token for protected endpoints.
4. To reset a password, call `POST /api/auth/password/forgot` with `{"email":"you@example.com"}`, verify the emailed code using `POST /api/auth/password/verify` with `{"email":"you@example.com","otp":"123456"}`, then call `POST /api/auth/password/reset` with `{"token":"<resetToken>","password":"a-new-strong-password","confirmPassword":"a-new-strong-password"}`.
5. Test Google sign-in using the official button in the frontend. It obtains a short-lived Google credential which the app sends to `POST /api/auth/google`; the backend verifies the signature and audience against `GOOGLE_CLIENT_ID`. Do not save or share live Google credentials in a Postman collection.
6. Without Google OAuth credentials, set `MOCK_GOOGLE_AUTH=true` in `backend/.env`, restart the API, and click the local demo sign-in button. It uses `mock-google-local@example.test`; the backend ignores any client-supplied identity and returns a normal app JWT only outside production.

Registration, resend, and password-reset requests are limited to five per IP every 15 minutes. Verification and password-reset-code attempts are limited to ten per IP every 15 minutes; password-reset codes also allow at most five incorrect attempts. These limits use the process-local memory store and reset when the backend restarts.

Create an account in the app, then add medicines from **My medicines**. Use **Enable alarm sound** on the dashboard or due popup to unlock sound in the browser; it is off until enabled. In **Reminders**, choose a tone and volume, and enable browser notifications.

Reminder occurrences and their statuses are stored per user and local schedule date. The open app checks upcoming events every second and syncs due/missed transitions with MongoDB; the timestamps are compared as instants while the schedule is generated in the device’s local time zone (Asia/Kolkata when configured on the device). If a newly entered reminder time has already passed in the current local minute, the app asks whether to keep its next daily occurrence tomorrow and does not fire it retroactively today. A reminder set for the current minute fires immediately; future events are triggered as their scheduled time arrives. Each occurrence can be marked **Taken**, snoozed for five minutes, or skipped. An unresolved due occurrence becomes **Missed** after 60 minutes from its current due time (including after a snooze); a skipped occurrence is also recorded as missed with a skipped resolution. Reminder history is retained when a medicine is deleted.

Browser notifications require permission. Delivery in a background tab depends on browser throttling, notification settings, and operating-system behavior. This project does not configure Web Push, so reminders cannot wake a closed browser or a device where the app is not running. Sound also depends on browser autoplay policies and audio support.

## API endpoints

- `POST /api/auth/register`, `POST /api/auth/verify-email`, and `POST /api/auth/resend-verification` — create and verify an email/password account.
- `POST /api/auth/login` and `POST /api/auth/google` — sign in using email/password or a Google Identity Services credential.
- `POST /api/auth/google/mock` — local development-only demo sign-in; disabled in production.
- `POST /api/auth/password/forgot`, `POST /api/auth/password/verify`, and `POST /api/auth/password/reset` — request a password-reset code, verify it, and set a new password. Previously issued reset links remain valid until they expire.
- `GET /api/auth/me` — get the signed-in user.
- `POST /api/auth/logout` — revoke the current JWT session.
- `GET /api/medicines` and `POST /api/medicines` — list or add the current user’s medicines.
- `DELETE /api/medicines/:id` — delete one of the current user’s medicines and its reminders.
- `PATCH /api/medicines/:id/reminders` — enable or disable that medicine’s reminders.
- `POST /api/reminders/ensure` — create idempotent scheduled occurrences and update due/missed statuses for the signed-in user.
- `GET /api/reminders?from=YYYY-MM-DD&to=YYYY-MM-DD` — list reminder events in a local-date range.
- `PATCH /api/reminders/:id/status` — mark a due event taken, snooze it, or skip it.
- `GET /api/health` — check API and database connection status.

Protected endpoints require `Authorization: Bearer <token>`. Occurrences are materialized and checked by the open client; browser notifications are not server push notifications.
