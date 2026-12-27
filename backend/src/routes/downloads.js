import fs from 'node:fs';
import { newId, nowIso } from '../db.js';
import { HttpError, clientIp, readJsonBody, safeJsonParse, sendJson } from '../httpUtils.js';
import { sha256Hex } from '../security/auth.js';
import { createNotification, writeAuditLog } from '../security/audit.js';
import { signDownloadToken, verifyDownloadToken } from '../security/signedUrls.js';

export async function handleDownloadRoutes({ req, res, pathname, method, searchParams, db, config, storage, auth }) {
  // POST /downloads/create
  if (pathname === '/downloads/create' && method === 'POST') {
    const session = auth.optionalUser(req);
    const body = await readJsonBody(req);
    const appId = String(body.appId || '').trim();
    const versionId = body.versionId ? String(body.versionId).trim() : null;
    const clientAndroidSdk = body.clientAndroidSdk ? Number.parseInt(body.clientAndroidSdk, 10) : null;

    if (!appId) throw new HttpError(400, 'MISSING_APP_ID', 'appId is required');

    // CRITICAL: Only PUBLISHED apps can EVER be downloaded by normal users
    const app = db.one('SELECT * FROM apps WHERE id = ?', [appId]);
    if (!app) throw new HttpError(404, 'APP_NOT_FOUND', 'Application not found');
    if (app.approval_status !== 'PUBLISHED') {
      throw new HttpError(403, 'APP_NOT_PUBLISHED', `Downloads are blocked because app status is ${app.approval_status}`);
    }

    const version = versionId
      ? db.one('SELECT * FROM app_versions WHERE id = ? AND app_id = ? AND status = ?', [versionId, appId, 'PUBLISHED'])
      : db.one('SELECT * FROM app_versions WHERE id = ? AND status = ?', [app.current_version_id, 'PUBLISHED']);

    if (!version) {
      throw new HttpError(404, 'VERSION_NOT_AVAILABLE', 'No approved and published version is available for download');
    }

    if (version.artifact_type !== 'APK' || !version.is_directly_installable) {
      throw new HttpError(422, 'AAB_NOT_DIRECTLY_INSTALLABLE', 'This release is an Android App Bundle (AAB) and requires conversion to a signed APK before direct installation.');
    }

    if (clientAndroidSdk && version.min_android_sdk && clientAndroidSdk < version.min_android_sdk) {
      throw new HttpError(
        422,
        'INCOMPATIBLE_ANDROID_VERSION',
        `This app requires Android API ${version.min_android_sdk} or higher (device is API ${clientAndroidSdk}).`
      );
    }

    const ttlSeconds = Number(db.getSetting('downloads.signed_url_ttl_seconds', 300)) || 300;
    const downloadId = newId();
    const { token, expiresAtIso } = signDownloadToken(
      { downloadId, versionId: version.id, expectedSha256: version.sha256_checksum, ttlSeconds },
      config.downloadSigningSecret
    );

    const ipHash = sha256Hex(`${clientIp(req)}:${config.jwtSecret.slice(0, 12)}`);
    const now = nowIso();

    db.run(
      `INSERT INTO app_downloads (id, app_id, version_id, user_id, status, expected_sha256, bytes_served, total_bytes, token_expires_at, client_android_sdk, ip_hash, created_at)
       VALUES (?, ?, ?, ?, 'INITIATED', ?, 0, ?, ?, ?, ?, ?)`,
      [downloadId, app.id, version.id, session?.user?.id || null, version.sha256_checksum, version.file_size_bytes, expiresAtIso, clientAndroidSdk, ipHash, now]
    );

    db.run(
      `INSERT INTO download_events (id, download_id, event_type, bytes_transferred, detail, created_at)
       VALUES (?, ?, 'CREATED', 0, 'Authorized short-lived download token issued', ?)`,
      [newId(), downloadId, now]
    );

    const baseUrl = `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host || `${config.host}:${config.port}`}`;
    return sendJson(res, 201, {
      downloadId,
      appId: app.id,
      packageName: app.package_name,
      versionId: version.id,
      versionName: version.version_name,
      versionCode: version.version_code,
      fileName: version.file_name,
      fileSizeBytes: version.file_size_bytes,
      sha256Checksum: version.sha256_checksum,
      signingCertSha256: version.signing_cert_sha256,
      minAndroidSdk: version.min_android_sdk,
      supportedAbis: safeJsonParse(version.supported_abis, []),
      expiresAt: expiresAtIso,
      downloadUrl: `${baseUrl}/downloads/${downloadId}/file?token=${encodeURIComponent(token)}`,
    });
  }

  // GET /downloads/:id/status
  const statusMatch = pathname.match(/^\/downloads\/([^/]+)\/status$/);
  if (statusMatch && method === 'GET') {
    const dl = db.one(
      `SELECT d.*, a.name AS app_name, a.package_name, v.version_name, v.version_code
       FROM app_downloads d
       JOIN apps a ON a.id = d.app_id
       JOIN app_versions v ON v.id = d.version_id
       WHERE d.id = ?`,
      [statusMatch[1]]
    );
    if (!dl) throw new HttpError(404, 'DOWNLOAD_NOT_FOUND', 'Download session not found');
    const events = db.all('SELECT event_type, bytes_transferred, detail, created_at FROM download_events WHERE download_id = ? ORDER BY created_at ASC', [dl.id]);
    return sendJson(res, 200, { download: dl, events });
  }

  // POST /downloads/:id/verify (client reports SHA-256 verification after real download finishes)
  const verifyMatch = pathname.match(/^\/downloads\/([^/]+)\/verify$/);
  if (verifyMatch && method === 'POST') {
    const dl = db.one('SELECT * FROM app_downloads WHERE id = ?', [verifyMatch[1]]);
    if (!dl) throw new HttpError(404, 'DOWNLOAD_NOT_FOUND', 'Download session not found');
    const body = await readJsonBody(req);
    const clientSha256 = String(body.sha256 || '').trim().toLowerCase();
    const matched = clientSha256 === dl.expected_sha256.toLowerCase();
    const now = nowIso();

    if (matched) {
      db.transaction(() => {
        db.run(`UPDATE app_downloads SET status = 'COMPLETED', bytes_served = total_bytes, completed_at = ? WHERE id = ?`, [now, dl.id]);
        db.run(`INSERT INTO download_events (id, download_id, event_type, bytes_transferred, detail, created_at) VALUES (?, ?, 'CHECKSUM_VERIFIED', ?, 'Client verified SHA-256 match', ?)`, [newId(), dl.id, dl.total_bytes, now]);
        db.run(`UPDATE apps SET download_count = download_count + 1, updated_at = ? WHERE id = ?`, [now, dl.app_id]);
      });
      if (dl.user_id) {
        const app = db.one('SELECT name FROM apps WHERE id = ?', [dl.app_id]);
        createNotification(db, {
          userId: dl.user_id,
          type: 'DOWNLOAD_COMPLETE',
          title: `Download ready: ${app?.name || 'App'}`,
          body: 'SHA-256 checksum verified. You can now open Android Package Installer.',
          relatedAppId: dl.app_id,
        });
      }
      return sendJson(res, 200, { verified: true, status: 'COMPLETED', sha256Checksum: dl.expected_sha256 });
    }

    db.run(`UPDATE app_downloads SET status = 'FAILED' WHERE id = ?`, [dl.id]);
    db.run(`INSERT INTO download_events (id, download_id, event_type, bytes_transferred, detail, created_at) VALUES (?, ?, 'CHECKSUM_FAILED', ?, ?, ?)`, [newId(), dl.id, dl.bytes_served, `Expected ${dl.expected_sha256}, received ${clientSha256}`, now]);
    return sendJson(res, 409, { verified: false, status: 'FAILED', expectedSha256: dl.expected_sha256 });
  }

  // POST /downloads/:id/cancel
  const cancelMatch = pathname.match(/^\/downloads\/([^/]+)\/cancel$/);
  if (cancelMatch && method === 'POST') {
    const dl = db.one('SELECT * FROM app_downloads WHERE id = ?', [cancelMatch[1]]);
    if (!dl) throw new HttpError(404, 'DOWNLOAD_NOT_FOUND', 'Download session not found');
    db.run(`UPDATE app_downloads SET status = 'CANCELLED' WHERE id = ?`, [dl.id]);
    db.run(`INSERT INTO download_events (id, download_id, event_type, bytes_transferred, detail, created_at) VALUES (?, ?, 'CANCELLED', ?, 'Download cancelled by user', ?)`, [newId(), dl.id, dl.bytes_served, nowIso()]);
    return sendJson(res, 200, { cancelled: true, status: 'CANCELLED' });
  }

  // GET /downloads/:id/file?token=... (REAL file streaming with HTTP Range support for pause/resume)
  const fileMatch = pathname.match(/^\/downloads\/([^/]+)\/file$/);
  if (fileMatch && method === 'GET') {
    const downloadId = fileMatch[1];
    const token = searchParams.get('token') || '';
    const dl = db.one('SELECT * FROM app_downloads WHERE id = ?', [downloadId]);
    if (!dl) throw new HttpError(404, 'DOWNLOAD_NOT_FOUND', 'Download session not found');
    if (dl.status === 'CANCELLED') throw new HttpError(410, 'DOWNLOAD_CANCELLED', 'Download session was cancelled');

    const valid = verifyDownloadToken(
      { downloadId: dl.id, versionId: dl.version_id, expectedSha256: dl.expected_sha256, token },
      config.downloadSigningSecret
    );
    if (!valid) {
      throw new HttpError(403, 'INVALID_OR_EXPIRED_TOKEN', 'Download link has expired or signature is invalid');
    }

    // Re-check app status at stream time so newly suspended/removed apps stop serving immediately
    const app = db.one('SELECT approval_status FROM apps WHERE id = ?', [dl.app_id]);
    if (!app || app.approval_status !== 'PUBLISHED') {
      throw new HttpError(403, 'APP_UNAVAILABLE', 'This app is no longer published and cannot be downloaded');
    }

    const version = db.one('SELECT * FROM app_versions WHERE id = ?', [dl.version_id]);
    if (!version || version.status !== 'PUBLISHED') {
      throw new HttpError(403, 'VERSION_UNAVAILABLE', 'This version is no longer available');
    }

    const absStat = storage.stat(version.storage_key);
    const total = absStat.size;
    const rangeHeader = req.headers.range;
    const safeFilename = version.file_name.replace(/[^a-zA-Z0-9._\-]/g, '_');

    let start = 0;
    let end = total - 1;
    let statusCode = 200;

    if (rangeHeader) {
      const m = rangeHeader.match(/bytes=(\d*)-(\d*)/);
      if (!m) {
        res.writeHead(416, { 'Content-Range': `bytes */${total}` });
        return res.end();
      }
      start = m[1] ? Number.parseInt(m[1], 10) : 0;
      end = m[2] ? Number.parseInt(m[2], 10) : total - 1;
      if (start >= total || end >= total || start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${total}` });
        return res.end();
      }
      statusCode = 206;
    }

    const chunkLen = end - start + 1;
    const headers = {
      'Content-Type': 'application/vnd.android.package-archive',
      'Content-Disposition': `attachment; filename="${safeFilename}"`,
      'Content-Length': chunkLen,
      'Accept-Ranges': 'bytes',
      'X-Aerovant-SHA256': version.sha256_checksum,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    };
    if (statusCode === 206) {
      headers['Content-Range'] = `bytes ${start}-${end}/${total}`;
    }

    db.run(`UPDATE app_downloads SET status = 'IN_PROGRESS', bytes_served = MAX(bytes_served, ?) WHERE id = ?`, [end + 1, dl.id]);
    if (statusCode === 206) {
      db.run(`INSERT INTO download_events (id, download_id, event_type, bytes_transferred, detail, created_at) VALUES (?, ?, 'RANGE_REQUEST', ?, ?, ?)`, [newId(), dl.id, chunkLen, `bytes=${start}-${end}`, nowIso()]);
    }

    res.writeHead(statusCode, headers);
    const stream = storage.createReadStream(version.storage_key, { start, end });
    stream.pipe(res);
    stream.on('error', () => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });

    writeAuditLog(db, {
      actorUserId: dl.user_id,
      eventType: 'DOWNLOAD_STREAMED',
      resourceType: 'app_version',
      resourceId: version.id,
      ipAddress: clientIp(req),
      metadata: { downloadId: dl.id, range: statusCode === 206 ? `${start}-${end}` : 'full' },
    });
    return true;
  }

  return false;
}
