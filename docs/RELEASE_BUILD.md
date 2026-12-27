# AEROVANT Store Release Build & Production Deployment Guide

## 1. Database Setup (PostgreSQL / Supabase)
1. Provision a PostgreSQL 15+ instance (e.g. Supabase or Cloud SQL).
2. Apply migrations in order:
   ```bash
   psql "$DATABASE_URL" -f backend/migrations/001_initial_schema.sql
   psql "$DATABASE_URL" -f backend/migrations/002_seed_categories_and_settings.sql
   ```
3. Configure `DATABASE_URL`, `JWT_SECRET` (48+ random bytes), `DOWNLOAD_SIGNING_SECRET` (48+ random bytes), `TOTP_ENC_KEY` (48+ random bytes), `VIRUSTOTAL_API_KEY` or `CLAMAV_HOST`, and `CORS_ORIGINS`.

## 2. Admin Account Provisioning (Zero Hardcoded Secrets)
```bash
cd backend
ADMIN_EMAIL=ops@aerovant.store ADMIN_PASSWORD='<strong-12+-char-password>' node scripts/create-admin.js
```
Scan or save the one-time `otpauth://` TOTP URI printed by the script. Every admin login enforces 2FA.

## 3. Web Portals Deployment
Set `VITE_API_URL=https://api.aerovant.store` at build time:
```bash
cd admin-dashboard && npm ci && npm run build
cd developer-portal && npm ci && npm run build
```
Serve `dist/` behind HTTPS (Cloudflare Pages, Vercel, Nginx, or Cloud Run) with strict CSP and HSTS headers.

## 4. Android App Release Build
1. Replace `google-services.json` (if enabling FCM push notifications) inside `app/`.
2. Set your production API endpoint in `gradle.properties` or CI flags:
   `-PAEROVANT_PROD_API_URL=https://api.aerovant.store/`
3. Generate your upload keystore (`keytool -genkeypair -v -keystore aerovant-release.jks ...`) and keep it outside Git.
4. Build signed release bundle/APK in Android Studio (**Build → Generate Signed Bundle / APK**) or via Gradle:
   ```bash
   ./gradlew assembleRelease bundleRelease
   ```
5. **AdMob Rule:** Keep official Google test IDs during all development and QA stages. Only swap in verified AdMob production unit IDs after store policy review and account approval.
