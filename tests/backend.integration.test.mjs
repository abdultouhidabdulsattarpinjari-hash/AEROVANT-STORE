import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createAerovantServer } from '../backend/src/server.js';
import { computeTotpCode, encryptSecret, generateTotpSecret, hashPassword } from '../backend/src/security/auth.js';
import { newId, nowIso } from '../backend/src/db.js';

/**
 * Builds a genuine, signed minimal Android APK using the system Android SDK toolchain
 * (aapt2 + keytool + apksigner) inside an isolated temp folder so we test the REAL
 * server-side APK validation, manifest extraction, and signing certificate pipeline.
 */
function buildRealSignedTestApk(dir, packageName, versionCode, versionName, keystorePass = 'testpass123') {
  const sdkRoot = process.env.ANDROID_HOME || '/opt/android-sdk';
  const btDir = path.join(sdkRoot, 'build-tools', '35.0.0');
  const androidJar = path.join(sdkRoot, 'platforms', 'android-35', 'android.jar');
  const aapt2 = path.join(btDir, 'aapt2');
  const zipalign = path.join(btDir, 'zipalign');
  const apksigner = path.join(btDir, 'apksigner');

  const work = fs.mkdtempSync(path.join(dir, 'apkbuild-'));
  const manifestPath = path.join(work, 'AndroidManifest.xml');
  fs.writeFileSync(
    manifestPath,
    `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="${packageName}"
    android:versionCode="${versionCode}"
    android:versionName="${versionName}">
    <uses-sdk android:minSdkVersion="24" android:targetSdkVersion="35" />
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.READ_SMS" />
    <application android:label="Test App" />
</manifest>`
  );

  const unsignedApk = path.join(work, 'unsigned.apk');
  const alignedApk = path.join(work, 'aligned.apk');
  const signedApk = path.join(work, 'signed.apk');
  const ksPath = path.join(work, 'debug.jks');

  execFileSync(aapt2, ['link', '-o', unsignedApk, '-I', androidJar, '--manifest', manifestPath]);

  // Inject minimal valid classes.dex header inside ZIP using python3 zipfile
  execFileSync('python3', ['-c', `
import zipfile
with zipfile.ZipFile(${JSON.stringify(unsignedApk)}, 'a') as z:
    z.writestr('classes.dex', b'dex\\n035\\x00' + b'\\x00' * 104)
`]);

  execFileSync(zipalign, ['-f', '4', unsignedApk, alignedApk]);
  execFileSync('keytool', [
    '-genkeypair', '-v', '-keystore', ksPath, '-storepass', keystorePass,
    '-alias', 'devkey', '-keypass', keystorePass, '-keyalg', 'RSA', '-keysize', '2048',
    '-validity', '365', '-dname', 'CN=AEROVANT Test,O=TestOrg,C=US',
  ], { stdio: 'ignore' });
  execFileSync(apksigner, [
    'sign', '--ks', ksPath, '--ks-pass', `pass:${keystorePass}`,
    '--key-pass', `pass:${keystorePass}`, '--out', signedApk, alignedApk,
  ]);

  return { apkPath: signedApk, ksPath };
}

test('AEROVANT Store full end-to-end marketplace security & publishing workflow', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aerovant-e2e-'));
  const totpKey = crypto.randomBytes(32);
  const config = {
    isProd: false,
    port: 0,
    host: '127.0.0.1',
    databaseUrl: '',
    sqlitePath: path.join(tmpDir, 'test.db'),
    storageDir: path.join(tmpDir, 'storage'),
    corsOrigins: ['http://localhost:5173'],
    jwtSecret: crypto.randomBytes(48).toString('hex'),
    downloadSigningSecret: crypto.randomBytes(48).toString('hex'),
    totpEncryptionKey: totpKey,
    virusTotalApiKey: '',
    clamAvHost: '',
    clamAvPort: 3310,
    androidBuildToolsDir: '/opt/android-sdk/build-tools/35.0.0',
    googleClientId: '',
    admobMode: 'test',
  };

  const { server, db } = createAerovantServer(config);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  t.after(() => {
    server.close();
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // 0. Health & empty store guarantee (zero fake apps!)
  const health = await fetch(`${baseUrl}/health`).then((r) => r.json());
  assert.equal(health.status, 'ok');
  assert.equal(health.androidSdkToolsDetected, true);
  assert.equal(health.admobMode, 'test');

  const homeInitial = await fetch(`${baseUrl}/store/home`).then((r) => r.json());
  assert.equal(homeInitial.categories.length, 13);
  assert.equal(homeInitial.newReleases.length, 0);
  assert.equal(homeInitial.featured.length, 0);

  // 1. User registration & email verification
  const regRes = await fetch(`${baseUrl}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'dev@realstudio.example', password: 'StrongPassword1!', fullName: 'Real Dev' }),
  });
  assert.equal(regRes.status, 201);
  const regData = await regRes.json();
  const devToken = regData.accessToken;
  assert.ok(regData.devEmailVerificationToken);

  const verifyEmailRes = await fetch(`${baseUrl}/auth/verify-email`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: regData.devEmailVerificationToken }),
  });
  assert.equal(verifyEmailRes.status, 200);

  // 2. Developer registration (requires agreement acceptance)
  const devNoAgree = await fetch(`${baseUrl}/developer/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${devToken}` },
    body: JSON.stringify({ developerName: 'RealStudio', accountType: 'INDIVIDUAL', agreementAccepted: false }),
  });
  assert.equal(devNoAgree.status, 400);

  const devReg = await fetch(`${baseUrl}/developer/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${devToken}` },
    body: JSON.stringify({
      developerName: 'RealStudio',
      accountType: 'ORGANIZATION',
      organizationName: 'RealStudio Labs LLC',
      supportEmail: 'support@realstudio.example',
      phoneNumber: '+15551234567',
      agreementAccepted: true,
    }),
  });
  assert.equal(devReg.status, 201);
  const devProfileId = (await devReg.json()).developerProfile.id;

  // 3. Create DRAFT app listing
  const createAppRes = await fetch(`${baseUrl}/developer/apps`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${devToken}` },
    body: JSON.stringify({
      name: 'Pulse Utility',
      packageName: 'com.realstudio.pulse',
      shortDescription: 'Real diagnostic tool',
      description: 'A real production diagnostic utility compiled for Android integration verification.',
      categoryId: 'tools',
      appType: 'APP',
      privacyPolicyUrl: 'https://realstudio.example/privacy',
    }),
  });
  assert.equal(createAppRes.status, 201);
  const appId = (await createAppRes.json()).app.id;

  // 4. Reject corrupted / fake APK upload
  const badForm = new FormData();
  badForm.append('appId', appId);
  badForm.append('versionName', '1.0.0');
  badForm.append('versionCode', '1');
  badForm.append('file', new Blob(['NOT A REAL APK FILE'], { type: 'application/vnd.android.package-archive' }), 'fake.apk');
  const badUpload = await fetch(`${baseUrl}/developer/apps/upload`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${devToken}` },
    body: badForm,
  });
  assert.equal(badUpload.status, 422);
  const badJson = await badUpload.json();
  assert.equal(badJson.error.code, 'SECURITY_VALIDATION_FAILED');

  // 5. Upload REAL signed APK generated with Android SDK build-tools
  const { apkPath } = buildRealSignedTestApk(tmpDir, 'com.realstudio.pulse', 1, '1.0.0');
  const apkBytes = fs.readFileSync(apkPath);
  const expectedSha256 = crypto.createHash('sha256').update(apkBytes).digest('hex');

  const goodForm = new FormData();
  goodForm.append('appId', appId);
  goodForm.append('changelog', 'Initial verified release');
  goodForm.append('file', new Blob([apkBytes], { type: 'application/vnd.android.package-archive' }), 'pulse-1.0.0.apk');

  const goodUpload = await fetch(`${baseUrl}/developer/apps/upload`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${devToken}` },
    body: goodForm,
  });
  assert.equal(goodUpload.status, 201);
  const uploadData = await goodUpload.json();
  assert.equal(uploadData.securityScan.packageNameExtracted, 'com.realstudio.pulse');
  assert.equal(uploadData.securityScan.versionCodeExtracted, 1);
  assert.equal(uploadData.securityScan.sha256, expectedSha256);
  assert.ok(uploadData.securityScan.signingCertSha256, 'Signing certificate SHA-256 must be extracted via apksigner');
  assert.ok(uploadData.securityScan.suspiciousPermissions.includes('android.permission.READ_SMS'), 'READ_SMS must be flagged');
  // Honest malware scan check: no scanner configured => PENDING_EXTERNAL_SCAN (never falsely CLEAN!)
  assert.equal(uploadData.securityScan.malwareStatus, 'PENDING_EXTERNAL_SCAN');
  const versionId = uploadData.version.id;

  // Duplicate version rejection
  const dupForm = new FormData();
  dupForm.append('appId', appId);
  dupForm.append('file', new Blob([apkBytes], { type: 'application/vnd.android.package-archive' }), 'pulse-1.0.0.apk');
  const dupUpload = await fetch(`${baseUrl}/developer/apps/upload`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${devToken}` },
    body: dupForm,
  });
  assert.equal(dupUpload.status, 409);

  // 6. Submit for review (DRAFT -> SUBMITTED)
  const submitRes = await fetch(`${baseUrl}/developer/apps/submit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${devToken}` },
    body: JSON.stringify({ appId, versionId, developerNotes: 'Ready for manual review' }),
  });
  assert.equal(submitRes.status, 201);
  const submissionId = (await submitRes.json()).submissionId;

  // 7. CRITICAL: Pending app MUST be invisible in search & detail & blocked from download!
  const searchPending = await fetch(`${baseUrl}/store/search?q=Pulse`).then((r) => r.json());
  assert.equal(searchPending.items.length, 0);
  const detailPending = await fetch(`${baseUrl}/store/apps/${appId}`);
  assert.equal(detailPending.status, 404);
  const dlPending = await fetch(`${baseUrl}/downloads/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ appId }),
  });
  assert.equal(dlPending.status, 403);

  // 8. Unauthorized publishing blocked (regular developer cannot call /admin/*)
  const unauthPublish = await fetch(`${baseUrl}/admin/apps/${appId}/publish`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${devToken}` },
  });
  assert.equal(unauthPublish.status, 403);

  // 9. Provision SUPER_ADMIN with TOTP 2FA & verify 2FA is enforced on login
  const adminId = newId();
  const adminSecret = generateTotpSecret();
  const adminPassword = 'AdminUltraSecurePassword99!';
  db.run(
    `INSERT INTO users (id, email, password_hash, full_name, role, auth_provider, email_verified, status, created_at, updated_at)
     VALUES (?, 'admin@aerovant.test', ?, 'Store Admin', 'SUPER_ADMIN', 'EMAIL', 1, 'ACTIVE', ?, ?)`,
    [adminId, hashPassword(adminPassword), nowIso(), nowIso()]
  );
  db.run(
    `INSERT INTO admin_users (id, user_id, role_name, permissions_json, totp_secret_enc, totp_enabled, created_at, updated_at)
     VALUES (?, ?, 'SUPER_ADMIN', '["*"]', ?, 1, ?, ?)`,
    [newId(), adminId, encryptSecret(adminSecret, totpKey), nowIso(), nowIso()]
  );

  // Login without TOTP fails
  const adminNoTotp = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@aerovant.test', password: adminPassword }),
  });
  assert.equal(adminNoTotp.status, 401);
  assert.equal((await adminNoTotp.json()).error.code, 'TOTP_REQUIRED');

  // Login with valid TOTP succeeds
  const adminLogin = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@aerovant.test', password: adminPassword, totpCode: computeTotpCode(adminSecret) }),
  });
  assert.equal(adminLogin.status, 200);
  const adminToken = (await adminLogin.json()).accessToken;

  // 10. Strict server gates: approve fails if developer is NOT verified
  const approveUnverified = await fetch(`${baseUrl}/admin/apps/${appId}/approve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ submissionId }),
  });
  assert.equal(approveUnverified.status, 422);
  assert.equal((await approveUnverified.json()).error.code, 'DEVELOPER_NOT_VERIFIED');

  // Admin verifies developer
  const verifyDev = await fetch(`${baseUrl}/admin/developers/${devProfileId}/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ reason: 'Verified organization docs' }),
  });
  assert.equal(verifyDev.status, 200);

  // Strict server gate: approve fails while external malware scan is required & PENDING
  const approveNoMalwareScan = await fetch(`${baseUrl}/admin/apps/${appId}/approve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ submissionId }),
  });
  assert.equal(approveNoMalwareScan.status, 422);
  assert.equal((await approveNoMalwareScan.json()).error.code, 'EXTERNAL_MALWARE_SCAN_REQUIRED');

  // Cannot publish unapproved app!
  const publishUnapproved = await fetch(`${baseUrl}/admin/apps/${appId}/publish`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ versionId }),
  });
  assert.equal(publishUnapproved.status, 422);

  // Admin explicitly toggles dev risk setting to allow manual approval after review, then approves & publishes
  await fetch(`${baseUrl}/admin/settings`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ key: 'security.require_external_malware_scan', value: false }),
  });

  // Ensure AdMob mode cannot be flipped away from test
  const badAdSetting = await fetch(`${baseUrl}/admin/settings`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ key: 'ads.mode', value: 'production' }),
  });
  assert.equal(badAdSetting.status, 400);

  const approveOk = await fetch(`${baseUrl}/admin/apps/${appId}/approve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ submissionId, notes: 'Manual review passed in isolated test' }),
  });
  assert.equal(approveOk.status, 200);

  const publishOk = await fetch(`${baseUrl}/admin/apps/${appId}/publish`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ versionId }),
  });
  assert.equal(publishOk.status, 200);

  // 11. Now app IS searchable & downloadable with real HTTP Range + SHA-256 verification!
  const searchLive = await fetch(`${baseUrl}/store/search?q=Pulse`).then((r) => r.json());
  assert.equal(searchLive.items.length, 1);

  const dlCreate = await fetch(`${baseUrl}/downloads/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${devToken}` },
    body: JSON.stringify({ appId, clientAndroidSdk: 35 }),
  });
  assert.equal(dlCreate.status, 201);
  const dlMeta = await dlCreate.json();

  // Incompatible API level is blocked
  const dlIncompatible = await fetch(`${baseUrl}/downloads/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ appId, clientAndroidSdk: 21 }),
  });
  assert.equal(dlIncompatible.status, 422);

  // Tampered download token is rejected
  const badTokenRes = await fetch(dlMeta.downloadUrl + 'tampered');
  assert.equal(badTokenRes.status, 403);

  // Partial HTTP Range resume check
  const rangeRes = await fetch(dlMeta.downloadUrl, { headers: { Range: 'bytes=0-99' } });
  assert.equal(rangeRes.status, 206);
  const partialBuf = Buffer.from(await rangeRes.arrayBuffer());
  assert.equal(partialBuf.length, 100);

  // Full download & SHA-256 check
  const fullRes = await fetch(dlMeta.downloadUrl);
  assert.equal(fullRes.status, 200);
  const fullBuf = Buffer.from(await fullRes.arrayBuffer());
  const downloadedSha = crypto.createHash('sha256').update(fullBuf).digest('hex');
  assert.equal(downloadedSha, expectedSha256);

  const verifyDl = await fetch(`${baseUrl}/downloads/${dlMeta.downloadId}/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sha256: downloadedSha }),
  });
  assert.equal(verifyDl.status, 200);

  // 12. Reviews: verified download badge & duplicate review prevention
  const rev1 = await fetch(`${baseUrl}/store/apps/${appId}/reviews`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${devToken}` },
    body: JSON.stringify({ rating: 5, title: 'Great tool', body: 'Verified download works great!' }),
  });
  assert.equal(rev1.status, 201);
  assert.equal((await rev1.json()).review.verifiedDownload, true);

  const revDup = await fetch(`${baseUrl}/store/apps/${appId}/reviews`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${devToken}` },
    body: JSON.stringify({ rating: 4, body: 'Duplicate review attempt' }),
  });
  assert.equal(revDup.status, 409);

  // 13. Update check detects older installed versionCode
  const updCheck = await fetch(`${baseUrl}/store/updates/check`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ installedPackages: [{ packageName: 'com.realstudio.pulse', versionCode: 0 }] }),
  }).then((r) => r.json());
  assert.equal(updCheck.updates.length, 1);
  assert.equal(updCheck.updates[0].latestVersionCode, 1);

  // 14. Suspension IMMEDIATELY removes app from public search and blocks existing signed download links!
  const suspendRes = await fetch(`${baseUrl}/admin/apps/${appId}/suspend`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ reason: 'Security investigation' }),
  });
  assert.equal(suspendRes.status, 200);

  const searchAfterSuspend = await fetch(`${baseUrl}/store/search?q=Pulse`).then((r) => r.json());
  assert.equal(searchAfterSuspend.items.length, 0);
  const streamAfterSuspend = await fetch(dlMeta.downloadUrl);
  assert.equal(streamAfterSuspend.status, 403);

  // 15. Audit logs record admin actions
  const auditData = await fetch(`${baseUrl}/admin/audit-logs`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  }).then((r) => r.json());
  assert.ok(auditData.adminActions.length >= 4);
  const actionTypes = auditData.adminActions.map((a) => a.action_type);
  assert.ok(actionTypes.includes('DEVELOPER_VERIFIED'));
  assert.ok(actionTypes.includes('APPROVE_APP'));
  assert.ok(actionTypes.includes('PUBLISH_APP'));
  assert.ok(actionTypes.includes('SUSPEND_APP'));
});
