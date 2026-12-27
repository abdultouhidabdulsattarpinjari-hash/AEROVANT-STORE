# AEROVANT Store REST API Documentation

Base URL (local): `http://127.0.0.1:4000`
Authentication: `Authorization: Bearer <JWT>` (obtained from `/auth/register` or `/auth/login`).
All errors follow `{ "error": { "code": "ERROR_CODE", "message": "...", "details": ... } }`.

## Health
- `GET /health` — Server status, DB dialect, Android SDK build-tools detection, AdMob mode.

## Authentication (`/auth/*`)
- `POST /auth/register` — `{ email, password, fullName }` → creates `USER`, returns JWT + email verification requirement.
- `POST /auth/login` — `{ email, password, totpCode? }` → verifies scrypt hash; **requires 6-digit TOTP 2FA** for admin roles.
- `POST /auth/google` — `{ idToken }` → verifies Google ID token server-side when `GOOGLE_CLIENT_ID` is configured.
- `POST /auth/verify-email` — `{ token }` → marks email verified.
- `POST /auth/logout` — revokes active JWT `jti`.
- `GET /auth/me` — returns authenticated user, developer profile (if any), and admin role info.
- `DELETE /auth/account` — anonymizes account & revokes active session.
- `POST /auth/data-deletion-request` — logs compliance data deletion request.

## Developer Portal (`/developer/*`)
- `POST /developer/register` — requires `agreementAccepted: true`. Creates `developer_profiles` + verification checklist (`EMAIL`, `PHONE`, `IDENTITY`, `OWNERSHIP`).
- `POST /developer/verifications` — submit identity/phone/ownership evidence reference.
- `GET /developer/dashboard` — profile, verification checklist, stats, apps, and admin-configured upload limits.
- `POST /developer/apps` — create `DRAFT` app listing (validates reverse-domain `packageName`, description, HTTPS privacy URL, category).
- `POST /developer/apps/upload` (alias `/developer/apps/version`) — `multipart/form-data` with `appId`, `file` (`.apk`/`.aab`), optional `versionName`, `versionCode`, `changelog`, `artifactType`. Executes the 11-step security pipeline:
  1. File type validation
  2. File size validation
  3. ZIP/APK/AAB archive structure validation
  4. `aapt2` package name extraction & listing match check
  5. `aapt2` version extraction
  6. `apksigner` signing certificate SHA-256 extraction & continuity check
  7. SHA-256 checksum computation
  8. Manifest permission extraction & suspicious permission flagging
  9. External malware scanner hook (VirusTotal v3 / ClamAV, or honest `PENDING_EXTERNAL_SCAN`)
  10. Duplicate `(app_id, version_code)` rejection
  11. Persists `app_versions` + `security_scans` in `DRAFT` state (never publicly visible)
- `POST /developer/apps/assets` — `multipart/form-data` for `ICON`, `BANNER`, or `SCREENSHOT` (PNG/JPEG/WebP).
- `POST /developer/apps/submit` — transitions `DRAFT → SUBMITTED` (or creates `VERSION_UPDATE` submission while keeping live version untouched).
- `GET /developer/submissions` — review queue status & rejection reasons.
- `GET /developer/analytics` — real download counts, verified checksum counts, failed downloads, and rating stats.
- `POST /developer/reviews/:id/reply` — developer reply to user review.

## Public Store (`/store/*`) — STRICTLY `PUBLISHED` apps only
- `GET /store/home` — banners, featured, trending, new releases, popular games, categories, `admobMode`.
- `GET /store/categories` — all active categories with published app counts.
- `GET /store/apps` — query params: `category`, `sort` (`latest`, `popular`, `rating`, `updated`, `trending`), `type` (`APP`/`GAME`), `q`, `limit`, `offset`.
- `GET /store/games` — games-only alias.
- `GET /store/search?q=...` — database-backed search across published apps only.
- `GET /store/apps/:id` — full detail, current published version metadata, extracted permissions, SHA-256, screenshots, reviews, rating distribution.
- `GET /store/developers/:id` — public developer profile and published apps.
- `GET /store/assets/:id` — serves icon/banner/screenshot (public only when parent app is `PUBLISHED`).
- `POST /store/apps/:id/reviews` — auth required; enforces 1 review per user/app and sets `verified_download` only from server-recorded `COMPLETED` downloads.
- `POST /store/apps/:id/report` — submit app, review, developer, or copyright complaint.
- `POST /store/updates/check` — compares `{ installedPackages: [{ packageName, versionCode, signingCertSha256 }] }` against published releases.
- `GET/POST/DELETE /store/wishlist(/:id)` — auth required.
- `GET /store/notifications` & `POST /store/notifications/:id/read` — auth required.
- `GET /store/history` — auth required.

## Secure Downloads (`/downloads/*`)
- `POST /downloads/create` — enforces `PUBLISHED` status, APK direct installability (rejects AAB), and Android `minSdk` compatibility; returns short-lived HMAC-signed URL.
- `GET /downloads/:id/file?token=...` — verifies token signature, expiry, and re-checks live `PUBLISHED` status at stream time; supports HTTP `Range` (`206 Partial Content`) for pause/resume.
- `GET /downloads/:id/status` — download session & event trail.
- `POST /downloads/:id/verify` — records client SHA-256 match/mismatch and increments `download_count` only after verified completion.
- `POST /downloads/:id/cancel` — cancels active download session.

## Admin Console (`/admin/*`) — Requires admin role + 2FA login
- `GET /admin/dashboard` — live metrics including real vault disk usage.
- `GET /admin/apps` — all registered apps across every status.
- `GET /admin/submissions` — review queue with APK metadata, extracted permissions, cert SHA-256, malware scan, and screenshots.
- `POST /admin/apps/:id/review` — mark `UNDER_REVIEW`.
- `POST /admin/apps/:id/approve` — enforces `VERIFIED` developer, non-blocked security scan, signing cert continuity, and external malware scan gate when enabled.
- `POST /admin/apps/:id/publish` — strictly requires manually `APPROVED` version.
- `POST /admin/apps/:id/reject` — requires rejection reason; notifies developer.
- `POST /admin/apps/:id/suspend` — immediately removes from search and blocks signed download streams.
- `POST /admin/apps/:id/remove` — removes app from store.
- `PATCH /admin/apps/:id/visibility` — toggle `isFeatured` / `isTrending`.
- `GET /admin/developers` & `POST /admin/developers/:id/{verify,reject,suspend}`.
- `GET /admin/users` & `PATCH /admin/users/:id/status`.
- `GET /admin/reports` & `POST /admin/reports/:id/resolve`.
- `GET /admin/reviews` & `PATCH /admin/reviews/:id`.
- `POST /admin/categories`, `POST /admin/banners`, `POST /admin/notifications`.
- `GET /admin/settings` & `PATCH /admin/settings` (enforces `ads.mode === 'test'`).
- `GET /admin/audit-logs` — immutable `admin_actions` & `audit_logs`.
