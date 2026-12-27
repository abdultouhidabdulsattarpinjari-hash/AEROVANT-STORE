import path from 'node:path';
import { newId, nowIso } from '../db.js';
import {
  HttpError,
  clientIp,
  isValidEmail,
  isValidHttpUrl,
  isValidPackageName,
  parseMultipartForm,
  readJsonBody,
  safeJsonParse,
  sendJson,
} from '../httpUtils.js';
import { inspectUploadedPackage } from '../security/apkInspector.js';
import { createNotification, writeAuditLog } from '../security/audit.js';

function requireDeveloperProfile(db, userId, { requireVerified = false } = {}) {
  const dev = db.one('SELECT * FROM developer_profiles WHERE user_id = ?', [userId]);
  if (!dev) throw new HttpError(403, 'DEVELOPER_PROFILE_REQUIRED', 'Register a developer account before submitting apps');
  if (dev.verification_status === 'SUSPENDED') {
    throw new HttpError(403, 'DEVELOPER_SUSPENDED', 'Your developer account is suspended');
  }
  if (requireVerified && dev.verification_status !== 'VERIFIED') {
    throw new HttpError(403, 'DEVELOPER_NOT_VERIFIED', `Developer verification status is ${dev.verification_status}. Admin verification is required.`);
  }
  return dev;
}

export async function handleDeveloperRoutes({ req, res, pathname, method, db, config, storage, auth }) {
  // POST /developer/register
  if (pathname === '/developer/register' && method === 'POST') {
    const session = auth.requireUser(req);
    const existing = db.one('SELECT * FROM developer_profiles WHERE user_id = ?', [session.user.id]);
    if (existing) throw new HttpError(409, 'DEVELOPER_EXISTS', 'A developer profile already exists for this account');

    const body = await readJsonBody(req);
    const developerName = String(body.developerName || '').trim();
    const accountType = String(body.accountType || 'INDIVIDUAL').toUpperCase();
    const organizationName = body.organizationName ? String(body.organizationName).trim() : null;
    const supportEmail = String(body.supportEmail || session.user.email).trim().toLowerCase();
    const phoneNumber = body.phoneNumber ? String(body.phoneNumber).trim() : null;
    const websiteUrl = body.websiteUrl ? String(body.websiteUrl).trim() : null;
    const bio = body.bio ? String(body.bio).trim().slice(0, 1000) : null;
    const countryCode = body.countryCode ? String(body.countryCode).trim().toUpperCase().slice(0, 2) : null;
    const agreementAccepted = body.agreementAccepted === true;

    if (developerName.length < 2) throw new HttpError(400, 'INVALID_DEVELOPER_NAME', 'developerName must be at least 2 characters');
    if (!['INDIVIDUAL', 'ORGANIZATION'].includes(accountType)) {
      throw new HttpError(400, 'INVALID_ACCOUNT_TYPE', 'accountType must be INDIVIDUAL or ORGANIZATION');
    }
    if (accountType === 'ORGANIZATION' && !organizationName) {
      throw new HttpError(400, 'ORGANIZATION_NAME_REQUIRED', 'organizationName is required for ORGANIZATION accounts');
    }
    if (!isValidEmail(supportEmail)) throw new HttpError(400, 'INVALID_SUPPORT_EMAIL', 'Valid supportEmail is required');
    if (websiteUrl && !isValidHttpUrl(websiteUrl)) throw new HttpError(400, 'INVALID_WEBSITE_URL', 'websiteUrl must be a valid http(s) URL');
    if (!agreementAccepted) {
      throw new HttpError(400, 'AGREEMENT_REQUIRED', 'You must accept the AEROVANT Developer Distribution Agreement');
    }

    const nameTaken = db.one('SELECT id FROM developer_profiles WHERE developer_name = ?', [developerName]);
    if (nameTaken) throw new HttpError(409, 'DEVELOPER_NAME_TAKEN', 'This developer name is already registered');

    const devId = newId();
    const now = nowIso();

    db.transaction(() => {
      db.run(
        `INSERT INTO developer_profiles (
          id, user_id, developer_name, account_type, organization_name, website_url, support_email,
          phone_number, phone_verified, bio, country_code, agreement_accepted, agreement_accepted_at,
          agreement_version, verification_status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 1, ?, '1.0', 'PENDING', ?, ?)`,
        [devId, session.user.id, developerName, accountType, organizationName, websiteUrl, supportEmail, phoneNumber, bio, countryCode, now, now, now]
      );

      // Promote USER role to DEVELOPER (never overrides ADMIN roles)
      if (session.user.role === 'USER') {
        db.run(`UPDATE users SET role = 'DEVELOPER', updated_at = ? WHERE id = ?`, [now, session.user.id]);
      }

      // Create initial verification checklist records
      db.run(
        `INSERT INTO developer_verifications (id, developer_id, verification_type, status, verified_at, created_at)
         VALUES (?, ?, 'EMAIL', ?, ?, ?)`,
        [newId(), devId, session.user.email_verified ? 'VERIFIED' : 'PENDING', session.user.email_verified ? now : null, now]
      );
      db.run(
        `INSERT INTO developer_verifications (id, developer_id, verification_type, status, evidence_ref, created_at)
         VALUES (?, ?, 'PHONE', 'PENDING', ?, ?)`,
        [newId(), devId, phoneNumber || null, now]
      );
      db.run(
        `INSERT INTO developer_verifications (id, developer_id, verification_type, status, created_at)
         VALUES (?, ?, 'IDENTITY', 'PENDING', ?)`,
        [newId(), devId, now]
      );
      db.run(
        `INSERT INTO developer_verifications (id, developer_id, verification_type, status, created_at)
         VALUES (?, ?, 'OWNERSHIP', 'PENDING', ?)`,
        [newId(), devId, now]
      );
    });

    writeAuditLog(db, {
      actorUserId: session.user.id,
      actorRole: 'DEVELOPER',
      eventType: 'DEVELOPER_REGISTERED',
      resourceType: 'developer_profile',
      resourceId: devId,
      ipAddress: clientIp(req),
      metadata: { developerName, accountType },
    });

    const profile = db.one('SELECT * FROM developer_profiles WHERE id = ?', [devId]);
    const verifications = db.all('SELECT * FROM developer_verifications WHERE developer_id = ?', [devId]);
    return sendJson(res, 201, { developerProfile: profile, verifications });
  }

  // POST /developer/verifications (submit identity/ownership/phone evidence)
  if (pathname === '/developer/verifications' && method === 'POST') {
    const session = auth.requireUser(req);
    const dev = requireDeveloperProfile(db, session.user.id);
    const body = await readJsonBody(req);
    const type = String(body.verificationType || '').toUpperCase();
    const evidenceRef = String(body.evidenceRef || '').trim().slice(0, 500);
    if (!['PHONE', 'IDENTITY', 'OWNERSHIP', 'ORGANIZATION'].includes(type)) {
      throw new HttpError(400, 'INVALID_VERIFICATION_TYPE', 'Invalid verificationType');
    }
    if (!evidenceRef) throw new HttpError(400, 'EVIDENCE_REQUIRED', 'evidenceRef is required');

    const now = nowIso();
    const existing = db.one('SELECT id FROM developer_verifications WHERE developer_id = ? AND verification_type = ?', [dev.id, type]);
    if (existing) {
      db.run(`UPDATE developer_verifications SET evidence_ref = ?, status = 'PENDING' WHERE id = ?`, [evidenceRef, existing.id]);
    } else {
      db.run(
        `INSERT INTO developer_verifications (id, developer_id, verification_type, status, evidence_ref, created_at) VALUES (?, ?, ?, 'PENDING', ?, ?)`,
        [newId(), dev.id, type, evidenceRef, now]
      );
    }
    db.run(`UPDATE developer_profiles SET verification_status = 'UNDER_REVIEW', updated_at = ? WHERE id = ? AND verification_status = 'PENDING'`, [now, dev.id]);
    return sendJson(res, 200, { submitted: true, verificationType: type });
  }

  // GET /developer/dashboard
  if (pathname === '/developer/dashboard' && method === 'GET') {
    const session = auth.requireUser(req);
    const dev = requireDeveloperProfile(db, session.user.id);
    const apps = db.all(
      `SELECT a.*, c.name AS category_name,
              (SELECT COUNT(*) FROM app_versions v WHERE v.app_id = a.id) AS version_count
       FROM apps a JOIN categories c ON c.id = a.category_id
       WHERE a.developer_id = ? ORDER BY a.updated_at DESC`,
      [dev.id]
    );
    const stats = db.one(
      `SELECT COUNT(*) AS total_apps,
              COALESCE(SUM(CASE WHEN approval_status = 'PUBLISHED' THEN 1 ELSE 0 END), 0) AS published_apps,
              COALESCE(SUM(CASE WHEN approval_status IN ('SUBMITTED','UNDER_REVIEW','UPDATE_UNDER_REVIEW') THEN 1 ELSE 0 END), 0) AS pending_apps,
              COALESCE(SUM(CASE WHEN approval_status = 'REJECTED' THEN 1 ELSE 0 END), 0) AS rejected_apps,
              COALESCE(SUM(download_count), 0) AS total_downloads
       FROM apps WHERE developer_id = ?`,
      [dev.id]
    );
    const verifications = db.all('SELECT * FROM developer_verifications WHERE developer_id = ?', [dev.id]);
    const uploadLimits = {
      maxApkSizeBytes: db.getSetting('upload.max_apk_size_bytes', 524288000),
      maxIconSizeBytes: db.getSetting('upload.max_icon_size_bytes', 5242880),
      maxScreenshotSizeBytes: db.getSetting('upload.max_screenshot_size_bytes', 10485760),
      maxScreenshotsCount: db.getSetting('upload.max_screenshots_count', 8),
      allowedArtifactTypes: db.getSetting('upload.allowed_artifact_types', ['APK', 'AAB']),
    };
    return sendJson(res, 200, { developerProfile: dev, verifications, stats, apps, uploadLimits });
  }

  // POST /developer/apps (create DRAFT app listing)
  if (pathname === '/developer/apps' && method === 'POST') {
    const session = auth.requireUser(req);
    const dev = requireDeveloperProfile(db, session.user.id);
    const body = await readJsonBody(req);

    const name = String(body.name || '').trim();
    const packageName = String(body.packageName || '').trim();
    const shortDescription = String(body.shortDescription || '').trim().slice(0, 240);
    const description = String(body.description || '').trim();
    const categoryId = String(body.categoryId || '').trim();
    const appType = String(body.appType || 'APP').toUpperCase();
    const privacyPolicyUrl = String(body.privacyPolicyUrl || '').trim();
    const contentRating = String(body.contentRating || 'EVERYONE').trim().slice(0, 32);

    if (name.length < 2) throw new HttpError(400, 'INVALID_APP_NAME', 'App name must be at least 2 characters');
    if (!isValidPackageName(packageName)) throw new HttpError(400, 'INVALID_PACKAGE_NAME', 'packageName must follow Java reverse-domain format (e.g., com.example.app)');
    if (description.length < 20) throw new HttpError(400, 'INVALID_DESCRIPTION', 'App description must be at least 20 characters');
    if (!isValidHttpUrl(privacyPolicyUrl)) throw new HttpError(400, 'INVALID_PRIVACY_URL', 'A valid privacyPolicyUrl (https://...) is required');
    if (!['APP', 'GAME'].includes(appType)) throw new HttpError(400, 'INVALID_APP_TYPE', 'appType must be APP or GAME');

    const category = db.one('SELECT id FROM categories WHERE (id = ? OR slug = ?) AND is_active = 1', [categoryId, categoryId]);
    if (!category) throw new HttpError(400, 'INVALID_CATEGORY', 'Selected category does not exist or is inactive');

    const pkgExists = db.one('SELECT id FROM apps WHERE package_name = ?', [packageName]);
    if (pkgExists) throw new HttpError(409, 'PACKAGE_NAME_EXISTS', 'An app with this package name is already registered');

    const id = newId();
    const now = nowIso();
    db.run(
      `INSERT INTO apps (
        id, developer_id, package_name, name, short_description, description, category_id, app_type,
        privacy_policy_url, content_rating, approval_status, security_status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', 'PENDING', ?, ?)`,
      [id, dev.id, packageName, name, shortDescription, description, category.id, appType, privacyPolicyUrl, contentRating, now, now]
    );

    writeAuditLog(db, {
      actorUserId: session.user.id,
      actorRole: session.user.role,
      eventType: 'APP_CREATED',
      resourceType: 'app',
      resourceId: id,
      ipAddress: clientIp(req),
      metadata: { packageName, name },
    });

    return sendJson(res, 201, { app: db.one('SELECT * FROM apps WHERE id = ?', [id]) });
  }

  // POST /developer/apps/upload (real multipart APK/AAB upload + 11-step security pipeline)
  if ((pathname === '/developer/apps/upload' || pathname === '/developer/apps/version') && method === 'POST') {
    const session = auth.requireUser(req);
    const dev = requireDeveloperProfile(db, session.user.id);
    const maxApkBytes = Number(db.getSetting('upload.max_apk_size_bytes', 524288000)) || 524288000;

    const form = await parseMultipartForm(req, path.join(config.storageDir, 'tmp'), maxApkBytes + 10 * 1024 * 1024);
    try {
      const appId = String(form.fields.appId || '').trim();
      const versionNameInput = String(form.fields.versionName || '').trim();
      const versionCodeInput = Number.parseInt(form.fields.versionCode || '0', 10);
      const minAndroidSdkInput = Number.parseInt(form.fields.minAndroidSdk || '24', 10);
      const changelog = String(form.fields.changelog || '').trim().slice(0, 4000);
      const artifactTypeInput = String(form.fields.artifactType || '').trim().toUpperCase();
      const declaredPermissions = safeJsonParse(form.fields.declaredPermissions, []);
      const declaredAbis = safeJsonParse(form.fields.supportedAbis, ['arm64-v8a']);
      const pkgFile = form.files.file || form.files.apk;

      if (!appId) throw new HttpError(400, 'MISSING_APP_ID', 'appId field is required');
      if (!pkgFile) throw new HttpError(400, 'MISSING_PACKAGE_FILE', 'APK or AAB file upload (field "file") is required');

      const app = db.one('SELECT * FROM apps WHERE id = ? AND developer_id = ?', [appId, dev.id]);
      if (!app) throw new HttpError(404, 'APP_NOT_FOUND', 'App listing not found under your developer account');

      const prevPublishedVersion = app.current_version_id
        ? db.one('SELECT signing_cert_sha256, version_code FROM app_versions WHERE id = ?', [app.current_version_id])
        : null;

      // Execute REAL 11-step APK/AAB security inspection pipeline
      const scan = await inspectUploadedPackage({
        filePath: pkgFile.tmpPath,
        originalFileName: pkgFile.originalName,
        declaredArtifactType: artifactTypeInput || undefined,
        expectedPackageName: app.package_name,
        previousSigningCertSha256: prevPublishedVersion?.signing_cert_sha256 || null,
        maxBytes: maxApkBytes,
        config,
      });

      const resolvedVersionCode = scan.versionCodeExtracted || versionCodeInput;
      const resolvedVersionName = scan.versionNameExtracted || versionNameInput;

      if (!resolvedVersionCode || resolvedVersionCode <= 0) {
        throw new HttpError(400, 'INVALID_VERSION_CODE', 'Valid versionCode is required (or must be extractable from APK manifest)');
      }
      if (!resolvedVersionName) {
        throw new HttpError(400, 'INVALID_VERSION_NAME', 'Valid versionName is required');
      }

      // Reject duplicate package/version submissions
      const dupVersion = db.one('SELECT id FROM app_versions WHERE app_id = ? AND version_code = ?', [app.id, resolvedVersionCode]);
      if (dupVersion) {
        throw new HttpError(409, 'DUPLICATE_VERSION', `Version code ${resolvedVersionCode} has already been uploaded for ${app.package_name}`);
      }

      // Reject blocked/invalid APKs immediately without storing them
      if (!scan.fileTypeValid || !scan.fileSizeValid || !scan.structureValid || scan.overallStatus === 'BLOCKED') {
        writeAuditLog(db, {
          actorUserId: session.user.id,
          actorRole: session.user.role,
          eventType: 'APK_UPLOAD_REJECTED',
          resourceType: 'app',
          resourceId: app.id,
          ipAddress: clientIp(req),
          metadata: { fileName: pkgFile.originalName, sha256: scan.sha256, findings: scan.findings },
        });
        throw new HttpError(422, 'SECURITY_VALIDATION_FAILED', 'Uploaded package failed security/structure validation and was rejected.', {
          overallStatus: scan.overallStatus,
          findings: scan.findings,
          sha256Checksum: scan.sha256,
        });
      }

      const ext = scan.artifactType === 'AAB' ? '.aab' : '.apk';
      const stored = storage.moveTempToVault(pkgFile.tmpPath, 'packages', ext);
      const versionId = newId();
      const scanId = newId();
      const now = nowIso();

      db.transaction(() => {
        db.run(
          `INSERT INTO app_versions (
            id, app_id, version_name, version_code, artifact_type, is_directly_installable,
            storage_key, file_name, file_size_bytes, sha256_checksum, signing_cert_sha256,
            min_android_sdk, target_android_sdk, supported_abis, declared_permissions, extracted_permissions,
            changelog, status, security_status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?, ?)`,
          [
            versionId,
            app.id,
            resolvedVersionName,
            resolvedVersionCode,
            scan.artifactType,
            scan.isDirectlyInstallable ? 1 : 0,
            stored.storageKey,
            pkgFile.originalName,
            scan.fileSizeBytes,
            scan.sha256,
            scan.signingCertSha256,
            scan.minAndroidSdk || minAndroidSdkInput || 24,
            scan.targetAndroidSdk || null,
            JSON.stringify(scan.extractedAbis.length ? scan.extractedAbis : declaredAbis),
            JSON.stringify(Array.isArray(declaredPermissions) ? declaredPermissions : []),
            JSON.stringify(scan.extractedPermissions),
            changelog,
            scan.overallStatus,
            now,
          ]
        );

        db.run(
          `INSERT INTO security_scans (
            id, version_id, app_id, file_type_valid, file_size_valid, structure_valid, manifest_valid,
            package_name_extracted, version_name_extracted, version_code_extracted, signing_cert_sha256,
            cert_matches_previous, sha256_checksum, suspicious_permissions, malware_scanner, malware_status,
            overall_status, findings_json, scanned_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            scanId,
            versionId,
            app.id,
            scan.fileTypeValid ? 1 : 0,
            scan.fileSizeValid ? 1 : 0,
            scan.structureValid ? 1 : 0,
            scan.manifestValid ? 1 : 0,
            scan.packageNameExtracted,
            scan.versionNameExtracted,
            scan.versionCodeExtracted,
            scan.signingCertSha256,
            scan.certMatchesPrevious === null ? null : scan.certMatchesPrevious ? 1 : 0,
            scan.sha256,
            JSON.stringify(scan.suspiciousPermissions),
            scan.malwareScanner,
            scan.malwareStatus,
            scan.overallStatus,
            JSON.stringify(scan.findings),
            now,
          ]
        );

        db.run('UPDATE apps SET security_status = ?, updated_at = ? WHERE id = ?', [scan.overallStatus, now, app.id]);
      });

      writeAuditLog(db, {
        actorUserId: session.user.id,
        actorRole: session.user.role,
        eventType: 'APK_UPLOADED',
        resourceType: 'app_version',
        resourceId: versionId,
        ipAddress: clientIp(req),
        metadata: { appId: app.id, packageName: app.package_name, versionCode: resolvedVersionCode, overallStatus: scan.overallStatus },
      });

      return sendJson(res, 201, {
        version: db.one('SELECT id, app_id, version_name, version_code, artifact_type, is_directly_installable, file_name, file_size_bytes, sha256_checksum, signing_cert_sha256, min_android_sdk, target_android_sdk, status, security_status, created_at FROM app_versions WHERE id = ?', [versionId]),
        securityScan: {
          id: scanId,
          ...scan,
        },
      });
    } finally {
      form.cleanup();
    }
  }

  // POST /developer/apps/assets (upload icon, banner, or screenshots)
  if (pathname === '/developer/apps/assets' && method === 'POST') {
    const session = auth.requireUser(req);
    const dev = requireDeveloperProfile(db, session.user.id);
    const maxShot = Number(db.getSetting('upload.max_screenshot_size_bytes', 10485760)) || 10485760;
    const form = await parseMultipartForm(req, path.join(config.storageDir, 'tmp'), maxShot + 2 * 1024 * 1024);
    try {
      const appId = String(form.fields.appId || '').trim();
      const assetType = String(form.fields.assetType || 'SCREENSHOT').toUpperCase();
      const file = form.files.file;
      if (!appId || !file) throw new HttpError(400, 'MISSING_FIELDS', 'appId and file are required');
      if (!['ICON', 'BANNER', 'SCREENSHOT'].includes(assetType)) throw new HttpError(400, 'INVALID_ASSET_TYPE', 'assetType must be ICON, BANNER, or SCREENSHOT');

      const allowedMime = ['image/png', 'image/jpeg', 'image/webp'];
      if (!allowedMime.includes(file.mimeType)) {
        throw new HttpError(400, 'INVALID_IMAGE_TYPE', 'Only PNG, JPEG, and WebP images are accepted');
      }

      const app = db.one('SELECT * FROM apps WHERE id = ? AND developer_id = ?', [appId, dev.id]);
      if (!app) throw new HttpError(404, 'APP_NOT_FOUND', 'App not found');

      const ext = file.mimeType === 'image/png' ? '.png' : file.mimeType === 'image/webp' ? '.webp' : '.jpg';
      const stored = storage.moveTempToVault(file.tmpPath, 'assets', ext);
      const assetId = newId();
      const assetUrl = `/store/assets/${assetId}`;

      db.transaction(() => {
        db.run(
          `INSERT INTO app_assets (id, app_id, asset_type, storage_key, mime_type, file_size_bytes, sort_order, created_at)
           VALUES (?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(sort_order)+1, 0) FROM app_assets WHERE app_id = ? AND asset_type = ?), ?)`,
          [assetId, app.id, assetType, stored.storageKey, file.mimeType, file.size, app.id, assetType, nowIso()]
        );
        if (assetType === 'ICON') db.run('UPDATE apps SET icon_url = ?, updated_at = ? WHERE id = ?', [assetUrl, nowIso(), app.id]);
        if (assetType === 'BANNER') db.run('UPDATE apps SET banner_url = ?, updated_at = ? WHERE id = ?', [assetUrl, nowIso(), app.id]);
      });

      return sendJson(res, 201, { assetId, assetType, url: assetUrl });
    } finally {
      form.cleanup();
    }
  }

  // POST /developer/apps/submit (strict server-side transition DRAFT -> SUBMITTED)
  if (pathname === '/developer/apps/submit' && method === 'POST') {
    const session = auth.requireUser(req);
    const dev = requireDeveloperProfile(db, session.user.id);
    const body = await readJsonBody(req);
    const appId = String(body.appId || '').trim();
    const versionId = String(body.versionId || '').trim();
    const developerNotes = String(body.developerNotes || '').trim().slice(0, 1000);

    const app = db.one('SELECT * FROM apps WHERE id = ? AND developer_id = ?', [appId, dev.id]);
    if (!app) throw new HttpError(404, 'APP_NOT_FOUND', 'App not found');

    const version = db.one('SELECT * FROM app_versions WHERE id = ? AND app_id = ?', [versionId, app.id]);
    if (!version) throw new HttpError(404, 'VERSION_NOT_FOUND', 'App version not found');
    if (version.security_status === 'BLOCKED') {
      throw new HttpError(422, 'SECURITY_BLOCKED', 'Cannot submit a version that failed security validation');
    }

    const isUpdate = app.approval_status === 'PUBLISHED' && app.current_version_id !== version.id;
    const submissionType = isUpdate ? 'VERSION_UPDATE' : 'INITIAL_RELEASE';
    const nextAppStatus = isUpdate ? 'UPDATE_UNDER_REVIEW' : 'SUBMITTED';
    const submissionId = newId();
    const now = nowIso();

    db.transaction(() => {
      db.run(`UPDATE app_versions SET status = 'SUBMITTED' WHERE id = ?`, [version.id]);
      // Notice: PUBLISHED apps stay visible on current_version_id while new version is UPDATE_UNDER_REVIEW!
      db.run(`UPDATE apps SET approval_status = ?, updated_at = ? WHERE id = ?`, [isUpdate ? 'PUBLISHED' : nextAppStatus, now, app.id]);
      db.run(
        `INSERT INTO app_submissions (id, app_id, version_id, developer_id, submission_type, status, developer_notes, submitted_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'SUBMITTED', ?, ?, ?)`,
        [submissionId, app.id, version.id, dev.id, submissionType, developerNotes, now, now]
      );
    });

    createNotification(db, {
      userId: session.user.id,
      type: 'SYSTEM',
      title: `Submitted for review: ${app.name} v${version.version_name}`,
      body: 'Your submission is in the AEROVANT admin review queue. It will not appear publicly until manually approved.',
      relatedAppId: app.id,
    });

    writeAuditLog(db, {
      actorUserId: session.user.id,
      actorRole: session.user.role,
      eventType: 'APP_SUBMITTED',
      resourceType: 'app_submission',
      resourceId: submissionId,
      ipAddress: clientIp(req),
      metadata: { appId: app.id, versionId: version.id, submissionType },
    });

    return sendJson(res, 201, {
      submissionId,
      appId: app.id,
      versionId: version.id,
      submissionType,
      status: 'SUBMITTED',
      publiclyVisible: false,
    });
  }

  // GET /developer/submissions
  if (pathname === '/developer/submissions' && method === 'GET') {
    const session = auth.requireUser(req);
    const dev = requireDeveloperProfile(db, session.user.id);
    const submissions = db.all(
      `SELECT s.*, a.name AS app_name, a.package_name, a.approval_status AS app_status,
              v.version_name, v.version_code, v.security_status, v.artifact_type, v.file_size_bytes
       FROM app_submissions s
       JOIN apps a ON a.id = s.app_id
       JOIN app_versions v ON v.id = s.version_id
       WHERE s.developer_id = ?
       ORDER BY s.submitted_at DESC`,
      [dev.id]
    );
    return sendJson(res, 200, { submissions });
  }

  // GET /developer/analytics
  if (pathname === '/developer/analytics' && method === 'GET') {
    const session = auth.requireUser(req);
    const dev = requireDeveloperProfile(db, session.user.id);
    const perApp = db.all(
      `SELECT a.id, a.name, a.package_name, a.approval_status, a.download_count, a.average_rating, a.rating_count,
              (SELECT COUNT(*) FROM app_downloads d WHERE d.app_id = a.id AND d.status = 'COMPLETED') AS verified_downloads,
              (SELECT COUNT(*) FROM app_downloads d WHERE d.app_id = a.id AND d.status = 'FAILED') AS failed_downloads
       FROM apps a WHERE a.developer_id = ? ORDER BY a.download_count DESC`,
      [dev.id]
    );
    return sendJson(res, 200, { apps: perApp });
  }

  // POST /developer/reviews/:id/reply
  const replyMatch = pathname.match(/^\/developer\/reviews\/([^/]+)\/reply$/);
  if (replyMatch && method === 'POST') {
    const session = auth.requireUser(req);
    const dev = requireDeveloperProfile(db, session.user.id);
    const body = await readJsonBody(req);
    const reply = String(body.reply || '').trim().slice(0, 1500);
    if (reply.length < 2) throw new HttpError(400, 'INVALID_REPLY', 'Reply cannot be empty');

    const review = db.one(
      `SELECT r.id FROM app_reviews r JOIN apps a ON a.id = r.app_id WHERE r.id = ? AND a.developer_id = ?`,
      [replyMatch[1], dev.id]
    );
    if (!review) throw new HttpError(404, 'REVIEW_NOT_FOUND', 'Review not found for your apps');

    db.run('UPDATE app_reviews SET developer_reply = ?, developer_replied_at = ?, updated_at = ? WHERE id = ?', [reply, nowIso(), nowIso(), review.id]);
    return sendJson(res, 200, { replied: true });
  }

  return false;
}
