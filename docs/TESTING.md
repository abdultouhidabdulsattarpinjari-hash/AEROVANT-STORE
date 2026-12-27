# AEROVANT Store Testing Report & Checklist

## Automated Verification Executed in This Environment

### 1. Backend End-to-End Integration Suite (`tests/backend.integration.test.mjs`)
Command: `cd AEROVANT-STORE/backend && npm test`
Result: **PASS (1/1 comprehensive suite, 0 failures, ~2.85s)**

Verified behaviors against a real isolated HTTP server and a **genuine signed Android APK** compiled via Android SDK build-tools (`aapt2`, `zipalign`, `keytool`, `apksigner`):
- Health endpoint detects Android SDK build-tools and enforces `admobMode = "test"`.
- Initial store contains 13 official categories and **0** fake apps.
- User registration, email verification, and developer registration with mandatory agreement acceptance work.
- Corrupted/fake APK upload is rejected with HTTP `422 SECURITY_VALIDATION_FAILED`.
- Real signed APK upload extracts `packageName`, `versionCode`, SHA-256 checksum, and signing certificate SHA-256 via `aapt2`/`apksigner`.
- Suspicious permission (`android.permission.READ_SMS`) is automatically flagged.
- External malware scanner honestly reports `PENDING_EXTERNAL_SCAN` when no scanner key is configured.
- Duplicate `(app_id, version_code)` upload is rejected with HTTP `409`.
- Pending/submitted app is invisible in `/store/search` and `/store/apps/:id` (`404`) and blocked from `/downloads/create` (`403`).
- Regular developer calling `/admin/apps/:id/publish` is rejected with HTTP `403`.
- Admin login without TOTP 2FA code fails (`401 TOTP_REQUIRED`); valid RFC 6238 TOTP code succeeds.
- Approval is blocked if developer is unverified (`422 DEVELOPER_NOT_VERIFIED`).
- Approval is blocked while external malware scan is required and pending (`422 EXTERNAL_MALWARE_SCAN_REQUIRED`).
- Direct publishing without manual approval is blocked (`422`).
- Disabling `ads.mode = "test"` is blocked (`400 TEST_ADS_ENFORCED`).
- After manual approval + publish, app becomes searchable and downloadable.
- Incompatible Android `minSdk` is rejected (`422`).
- Tampered signed download token is rejected (`403`).
- HTTP `Range: bytes=0-99` returns `206 Partial Content` with exact 100 bytes.
- Full download SHA-256 matches server checksum; `/verify` records `COMPLETED` and increments download count.
- Verified download flag is `true` on user review; duplicate review is blocked (`409`).
- `/store/updates/check` identifies available update for older installed `versionCode`.
- Suspending the app immediately removes it from search and returns `403` on active signed download URLs.
- Immutable `admin_actions` audit log records `DEVELOPER_VERIFIED`, `APPROVE_APP`, `PUBLISH_APP`, and `SUSPEND_APP`.

### 2. Web Production Builds
- `admin-dashboard`: `npm run build` → **PASS** (`vite build`, 827ms, `dist/` generated cleanly)
- `developer-portal`: `npm run build` → **PASS** (`vite build`, 669ms, `dist/` generated cleanly)

### 3. Real Android Device Testing Checklist (Run Before Release)
- [ ] Run `./gradlew test` (executes `FormattersTest` and future ViewModel/repository tests).
- [ ] Install debug APK on physical Android 7.0–15 device and confirm all 32 navigation routes work cleanly.
- [ ] Verify Google AdMob **test** banner/native/interstitial ads display "Test Ad" watermark and never block downloads.
- [ ] Verify `REQUEST_INSTALL_PACKAGES` permission prompt appears cleanly and opens official Android Settings screen.
- [ ] Verify downloaded APK launches official Android Package Installer (never silent install).
- [ ] Confirm `PackageInstallReceiver` updates UI only after Android broadcasts `PACKAGE_ADDED` / `PACKAGE_REPLACED`.
- [ ] Verify Dark Mode (Obsidian `#050816`), Light Mode, and System theme transitions.
