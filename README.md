# AEROVANT Store

Full-stack Android application marketplace built around **real apps, verified developers, mandatory server-side admin approval, real APK security inspection, and official Android package installation**.

## Repository Structure

```
AEROVANT-STORE/
├── app/                     # Kotlin + Jetpack Compose + Material 3 Android app (32 screens, 5-tab nav)
│   └── src/main/java/com/aerovant/store/
│       ├── auth/            # Splash, Onboarding, Login, Google/Email Sign-In, Register
│       ├── home/            # Home Dashboard, Trending, Featured, New Releases
│       ├── categories/      # 13 Categories grid
│       ├── search/          # Live search & filters
│       ├── details/         # App Details, Developer Details, Ratings & Reviews, Screenshots
│       ├── downloads/       # Download Manager, Progress, Completed + Official Installer
│       ├── updates/         # App Updates & Installed Apps
│       ├── wishlist/        # Saved wishlist
│       ├── notifications/   # Notification Center
│       ├── profile/         # Profile & Download History
│       ├── settings/        # Settings, Theme toggle, Privacy, Terms, Help, About
│       ├── navigation/      # All 32 routes + bottom navigation
│       ├── domain/entities/ # Domain models
│       └── core/            # designsystem, network, database, security, downloads, ads, common
├── backend/                 # Node.js 22 API server, PostgreSQL migrations, SQLite dev DB, APK inspector
│   ├── migrations/          # 001_initial_schema.sql (20 required tables), 002_seed_categories_and_settings.sql
│   ├── scripts/             # migrate.js, create-admin.js (zero hardcoded secrets)
│   └── src/                 # config, db, httpUtils, security/, storage/, routes/
├── admin-dashboard/         # React 18 + Vite 6 Admin Console (TOTP 2FA required)
├── developer-portal/        # React 18 + Vite 6 Developer Console (APK/AAB upload + security scan report)
├── tests/                   # End-to-end integration test building a real signed APK via Android SDK
└── docs/                    # API.md, TESTING.md, RELEASE_BUILD.md
```

## Quick Start (Local Development)

### 1. Backend API
```bash
cd AEROVANT-STORE/backend
cp .env.example .env
node scripts/migrate.js
ADMIN_EMAIL=admin@yourdomain.com ADMIN_PASSWORD='ChooseStrong12+CharPassword' node scripts/create-admin.js
# Save the displayed otpauth:// TOTP secret into an authenticator app
node src/server.js
```

### 2. Admin Dashboard (port 5173)
```bash
cd AEROVANT-STORE/admin-dashboard
npm install
npm run dev
```

### 3. Developer Portal (port 5174)
```bash
cd AEROVANT-STORE/developer-portal
npm install
npm run dev
```

### 4. Android App
Open `AEROVANT-STORE` in Android Studio Ladybug / Koala+ (JDK 17, compileSdk 35, Gradle 8.8+).
Update `API_BASE_URL` in `app/build.gradle.kts` (`10.0.2.2:4000` is preconfigured for the Android Emulator).

### 5. Run End-to-End Integration Tests
```bash
cd AEROVANT-STORE/backend
npm test
```

## Core Security Invariants
- Zero fake apps, developers, reviews, or downloads are seeded.
- Pending and rejected apps never appear in public search or downloads.
- Every APK upload passes `aapt2` manifest extraction, `apksigner` certificate verification, ZIP structure checks, SHA-256 hashing, suspicious permission flagging, and duplicate version checks.
- External malware scanning honestly reports `PENDING_EXTERNAL_SCAN` until `VIRUSTOTAL_API_KEY` or `CLAMAV_HOST` is configured.
- All AdMob placements strictly use official Google **test** ad unit IDs during development.
