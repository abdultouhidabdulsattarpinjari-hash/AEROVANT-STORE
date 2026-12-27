import { newId, nowIso } from '../db.js';
import { HttpError, clientIp, readJsonBody, safeJsonParse, sendJson } from '../httpUtils.js';
import { createNotification, writeAdminAction, writeAuditLog } from '../security/audit.js';

export async function handleAdminRoutes({ req, res, pathname, method, searchParams, db, storage, auth }) {
  // Every route under /admin/* requires an authenticated admin role
  if (!pathname.startsWith('/admin/')) return false;
  const session = auth.requireAdmin(req);

  // GET /admin/dashboard
  if (pathname === '/admin/dashboard' && method === 'GET') {
    const counts = db.one(`
      SELECT
        (SELECT COUNT(*) FROM users WHERE status != 'DELETED') AS total_users,
        (SELECT COUNT(*) FROM developer_profiles) AS total_developers,
        (SELECT COUNT(*) FROM apps) AS registered_apps,
        (SELECT COUNT(*) FROM app_submissions WHERE status IN ('SUBMITTED','UNDER_REVIEW')) AS pending_submissions,
        (SELECT COUNT(*) FROM apps WHERE approval_status IN ('APPROVED','PUBLISHED')) AS approved_apps,
        (SELECT COUNT(*) FROM apps WHERE approval_status = 'PUBLISHED') AS published_apps,
        (SELECT COUNT(*) FROM apps WHERE approval_status = 'REJECTED') AS rejected_apps,
        (SELECT COUNT(*) FROM apps WHERE approval_status = 'SUSPENDED') AS suspended_apps,
        (SELECT COALESCE(SUM(download_count), 0) FROM apps) AS total_downloads,
        (SELECT COUNT(*) FROM users WHERE created_at >= datetime('now', '-7 days')) AS new_registrations_7d,
        (SELECT COUNT(*) FROM app_reports WHERE status = 'OPEN') AS open_reports
    `);
    const storageUsageBytes = storage.calculateDiskUsageBytes();
    return sendJson(res, 200, {
      overview: { ...counts, storageUsageBytes },
      settings: {
        requireExternalMalwareScan: Boolean(db.getSetting('security.require_external_malware_scan', true)),
        maxApkSizeBytes: Number(db.getSetting('upload.max_apk_size_bytes', 524288000)),
        admobMode: db.getSetting('ads.mode', 'test'),
      },
    });
  }

  // GET /admin/apps (list all registered apps regardless of approval status)
  if (pathname === '/admin/apps' && method === 'GET') {
    const statusFilter = (searchParams.get('status') || '').toUpperCase();
    const where = statusFilter ? 'WHERE a.approval_status = ?' : '';
    const params = statusFilter ? [statusFilter] : [];
    const apps = db.all(
      `SELECT a.*, c.name AS category_name, d.developer_name, d.verification_status AS developer_verification_status
       FROM apps a
       JOIN categories c ON c.id = a.category_id
       JOIN developer_profiles d ON d.id = a.developer_id
       ${where}
       ORDER BY a.updated_at DESC`,
      params
    );
    return sendJson(res, 200, { apps });
  }

  // GET /admin/submissions
  if (pathname === '/admin/submissions' && method === 'GET') {
    const statusFilter = (searchParams.get('status') || '').toUpperCase();
    const where = statusFilter ? 'WHERE s.status = ?' : '';
    const params = statusFilter ? [statusFilter] : [];

    const rows = db.all(
      `SELECT s.*, a.name AS app_name, a.package_name, a.description AS app_description, a.approval_status AS app_status,
              a.privacy_policy_url, a.icon_url, c.name AS category_name,
              d.developer_name, d.verification_status AS developer_verification_status, d.account_type,
              v.version_name, v.version_code, v.artifact_type, v.is_directly_installable, v.file_name,
              v.file_size_bytes, v.sha256_checksum, v.signing_cert_sha256, v.min_android_sdk, v.target_android_sdk,
              v.supported_abis, v.declared_permissions, v.extracted_permissions, v.changelog, v.security_status,
              sc.id AS scan_id, sc.malware_scanner, sc.malware_status, sc.overall_status AS scan_overall_status,
              sc.suspicious_permissions, sc.findings_json, sc.cert_matches_previous, sc.scanned_at
       FROM app_submissions s
       JOIN apps a ON a.id = s.app_id
       JOIN categories c ON c.id = a.category_id
       JOIN developer_profiles d ON d.id = s.developer_id
       JOIN app_versions v ON v.id = s.version_id
       LEFT JOIN security_scans sc ON sc.version_id = v.id
       ${where}
       ORDER BY s.submitted_at DESC`,
      params
    ).map((r) => ({
      ...r,
      supported_abis: safeJsonParse(r.supported_abis, []),
      declared_permissions: safeJsonParse(r.declared_permissions, []),
      extracted_permissions: safeJsonParse(r.extracted_permissions, []),
      suspicious_permissions: safeJsonParse(r.suspicious_permissions, []),
      findings: safeJsonParse(r.findings_json, []),
      screenshots: db.all(`SELECT id, asset_type, mime_type FROM app_assets WHERE app_id = ? AND asset_type = 'SCREENSHOT'`, [r.app_id])
        .map((a) => ({ ...a, url: `/store/assets/${a.id}` })),
    }));
    return sendJson(res, 200, { submissions: rows });
  }

  // POST /admin/apps/:id/review (mark UNDER_REVIEW)
  const reviewMatch = pathname.match(/^\/admin\/apps\/([^/]+)\/review$/);
  if (reviewMatch && method === 'POST') {
    const appId = reviewMatch[1];
    const body = await readJsonBody(req);
    const app = db.one('SELECT * FROM apps WHERE id = ?', [appId]);
    if (!app) throw new HttpError(404, 'APP_NOT_FOUND', 'App not found');
    const submission = body.submissionId
      ? db.one('SELECT * FROM app_submissions WHERE id = ? AND app_id = ?', [body.submissionId, appId])
      : db.one(`SELECT * FROM app_submissions WHERE app_id = ? AND status = 'SUBMITTED' ORDER BY submitted_at DESC LIMIT 1`, [appId]);
    if (!submission) throw new HttpError(404, 'SUBMISSION_NOT_FOUND', 'No submitted release found');

    const now = nowIso();
    db.transaction(() => {
      db.run(`UPDATE app_submissions SET status = 'UNDER_REVIEW', reviewer_id = ?, updated_at = ? WHERE id = ?`, [session.user.id, now, submission.id]);
      db.run(`UPDATE app_versions SET status = 'UNDER_REVIEW' WHERE id = ?`, [submission.version_id]);
      if (app.approval_status !== 'PUBLISHED') {
        db.run(`UPDATE apps SET approval_status = 'UNDER_REVIEW', updated_at = ? WHERE id = ?`, [now, appId]);
      }
      writeAdminAction(db, { adminUserId: session.user.id, actionType: 'MARK_UNDER_REVIEW', targetType: 'app', targetId: appId, previousState: { status: app.approval_status }, newState: { status: 'UNDER_REVIEW' } });
    });
    return sendJson(res, 200, { status: 'UNDER_REVIEW', submissionId: submission.id });
  }

  // POST /admin/apps/:id/approve (strict server-side approval with malware/developer checks!)
  const approveMatch = pathname.match(/^\/admin\/apps\/([^/]+)\/approve$/);
  if (approveMatch && method === 'POST') {
    const appId = approveMatch[1];
    const body = await readJsonBody(req);
    const notes = String(body.notes || '').trim().slice(0, 1000);

    const app = db.one('SELECT * FROM apps WHERE id = ?', [appId]);
    if (!app) throw new HttpError(404, 'APP_NOT_FOUND', 'App not found');

    const dev = db.one('SELECT * FROM developer_profiles WHERE id = ?', [app.developer_id]);
    if (!dev || dev.verification_status !== 'VERIFIED') {
      throw new HttpError(422, 'DEVELOPER_NOT_VERIFIED', 'Cannot approve app until developer account is VERIFIED by admin.');
    }

    const submission = body.submissionId
      ? db.one('SELECT * FROM app_submissions WHERE id = ? AND app_id = ?', [body.submissionId, appId])
      : db.one(`SELECT * FROM app_submissions WHERE app_id = ? AND status IN ('SUBMITTED','UNDER_REVIEW') ORDER BY submitted_at DESC LIMIT 1`, [appId]);
    if (!submission) throw new HttpError(404, 'SUBMISSION_NOT_FOUND', 'No pending submission found for approval');

    const scan = db.one('SELECT * FROM security_scans WHERE version_id = ? ORDER BY scanned_at DESC LIMIT 1', [submission.version_id]);
    if (!scan || scan.overall_status === 'BLOCKED') {
      throw new HttpError(422, 'SECURITY_BLOCKED', 'Cannot approve an app version that failed security validation.');
    }
    const requireExternalScan = Boolean(db.getSetting('security.require_external_malware_scan', true));
    if (requireExternalScan && scan.malware_status !== 'CLEAN') {
      throw new HttpError(
        422,
        'EXTERNAL_MALWARE_SCAN_REQUIRED',
        `Cannot approve while malware scan status is ${scan.malware_status}. Configure VIRUSTOTAL_API_KEY / CLAMAV_HOST or adjust security.require_external_malware_scan with documented risk sign-off.`
      );
    }

    const blockMismatch = Boolean(db.getSetting('security.block_mismatched_signing_cert', true));
    if (blockMismatch && scan.cert_matches_previous === 0) {
      throw new HttpError(422, 'SIGNING_CERT_MISMATCH', 'Cannot approve version signed with a different certificate than the published release.');
    }

    const now = nowIso();
    db.transaction(() => {
      db.run(`UPDATE app_versions SET status = 'APPROVED', approved_by = ?, approved_at = ? WHERE id = ?`, [session.user.id, now, submission.version_id]);
      db.run(`UPDATE app_submissions SET status = 'APPROVED', reviewer_id = ?, reviewer_notes = ?, reviewed_at = ?, updated_at = ? WHERE id = ?`, [session.user.id, notes, now, now, submission.id]);
      if (app.approval_status !== 'PUBLISHED') {
        db.run(`UPDATE apps SET approval_status = 'APPROVED', updated_at = ? WHERE id = ?`, [now, app.id]);
      }
      writeAdminAction(db, {
        adminUserId: session.user.id,
        actionType: 'APPROVE_APP',
        targetType: 'app',
        targetId: app.id,
        previousState: { appStatus: app.approval_status, submissionStatus: submission.status },
        newState: { status: 'APPROVED', versionId: submission.version_id },
        reason: notes,
      });
      createNotification(db, {
        userId: dev.user_id,
        type: 'APP_APPROVED',
        title: `Approved: ${app.name}`,
        body: `Your submission has been approved by AEROVANT review.${notes ? ` Notes: ${notes}` : ''}`,
        relatedAppId: app.id,
      });
    });

    writeAuditLog(db, {
      actorUserId: session.user.id,
      actorRole: session.user.role,
      eventType: 'ADMIN_APPROVE_APP',
      resourceType: 'app',
      resourceId: app.id,
      ipAddress: clientIp(req),
      metadata: { versionId: submission.version_id, submissionId: submission.id },
    });

    return sendJson(res, 200, { approved: true, appId: app.id, versionId: submission.version_id, status: 'APPROVED' });
  }

  // POST /admin/apps/:id/publish (strictly requires APPROVED version!)
  const publishMatch = pathname.match(/^\/admin\/apps\/([^/]+)\/publish$/);
  if (publishMatch && method === 'POST') {
    const appId = publishMatch[1];
    const body = await readJsonBody(req);
    const app = db.one('SELECT * FROM apps WHERE id = ?', [appId]);
    if (!app) throw new HttpError(404, 'APP_NOT_FOUND', 'App not found');

    const version = body.versionId
      ? db.one(`SELECT * FROM app_versions WHERE id = ? AND app_id = ? AND status = 'APPROVED'`, [body.versionId, appId])
      : db.one(`SELECT * FROM app_versions WHERE app_id = ? AND status = 'APPROVED' ORDER BY version_code DESC LIMIT 1`, [appId]);

    if (!version) {
      throw new HttpError(422, 'NO_APPROVED_VERSION', 'Only manually APPROVED versions can be published to the store.');
    }

    const now = nowIso();
    db.transaction(() => {
      // Supersede prior published version
      if (app.current_version_id && app.current_version_id !== version.id) {
        db.run(`UPDATE app_versions SET status = 'SUPERSEDED' WHERE id = ?`, [app.current_version_id]);
      }
      db.run(`UPDATE app_versions SET status = 'PUBLISHED', published_at = ? WHERE id = ?`, [now, version.id]);
      db.run(`UPDATE app_submissions SET status = 'PUBLISHED', updated_at = ? WHERE version_id = ?`, [now, version.id]);
      db.run(
        `UPDATE apps SET current_version_id = ?, current_version_name = ?, current_version_code = ?, approval_status = 'PUBLISHED', published_at = COALESCE(published_at, ?), updated_at = ? WHERE id = ?`,
        [version.id, version.version_name, version.version_code, now, now, app.id]
      );
      writeAdminAction(db, {
        adminUserId: session.user.id,
        actionType: 'PUBLISH_APP',
        targetType: 'app',
        targetId: app.id,
        previousState: { currentVersionId: app.current_version_id, status: app.approval_status },
        newState: { currentVersionId: version.id, status: 'PUBLISHED' },
      });
      const dev = db.one('SELECT user_id FROM developer_profiles WHERE id = ?', [app.developer_id]);
      if (dev) {
        createNotification(db, {
          userId: dev.user_id,
          type: app.current_version_id ? 'NEW_VERSION' : 'APP_RELEASE',
          title: `Live on AEROVANT Store: ${app.name} v${version.version_name}`,
          body: 'Your approved release is now published and available for download.',
          relatedAppId: app.id,
        });
      }
    });

    writeAuditLog(db, {
      actorUserId: session.user.id,
      actorRole: session.user.role,
      eventType: 'ADMIN_PUBLISH_APP',
      resourceType: 'app',
      resourceId: app.id,
      ipAddress: clientIp(req),
      metadata: { versionId: version.id, versionCode: version.version_code },
    });

    return sendJson(res, 200, { published: true, appId: app.id, versionId: version.id, status: 'PUBLISHED' });
  }

  // POST /admin/apps/:id/reject
  const rejectMatch = pathname.match(/^\/admin\/apps\/([^/]+)\/reject$/);
  if (rejectMatch && method === 'POST') {
    const appId = rejectMatch[1];
    const body = await readJsonBody(req);
    const reason = String(body.reason || '').trim().slice(0, 1000);
    if (!reason) throw new HttpError(400, 'REASON_REQUIRED', 'Rejection reason is required');

    const app = db.one('SELECT * FROM apps WHERE id = ?', [appId]);
    if (!app) throw new HttpError(404, 'APP_NOT_FOUND', 'App not found');
    const submission = body.submissionId
      ? db.one('SELECT * FROM app_submissions WHERE id = ? AND app_id = ?', [body.submissionId, appId])
      : db.one(`SELECT * FROM app_submissions WHERE app_id = ? AND status IN ('SUBMITTED','UNDER_REVIEW') ORDER BY submitted_at DESC LIMIT 1`, [appId]);
    if (!submission) throw new HttpError(404, 'SUBMISSION_NOT_FOUND', 'No pending submission found');

    const now = nowIso();
    db.transaction(() => {
      db.run(`UPDATE app_versions SET status = 'REJECTED' WHERE id = ?`, [submission.version_id]);
      db.run(`UPDATE app_submissions SET status = 'REJECTED', reviewer_id = ?, rejection_reason = ?, reviewed_at = ?, updated_at = ? WHERE id = ?`, [session.user.id, reason, now, now, submission.id]);
      if (app.approval_status !== 'PUBLISHED') {
        db.run(`UPDATE apps SET approval_status = 'REJECTED', updated_at = ? WHERE id = ?`, [now, app.id]);
      }
      writeAdminAction(db, {
        adminUserId: session.user.id,
        actionType: 'REJECT_APP',
        targetType: 'app',
        targetId: app.id,
        previousState: { status: app.approval_status },
        newState: { status: 'REJECTED' },
        reason,
      });
      const dev = db.one('SELECT user_id FROM developer_profiles WHERE id = ?', [app.developer_id]);
      if (dev) {
        createNotification(db, {
          userId: dev.user_id,
          type: 'APP_REJECTED',
          title: `Rejected: ${app.name}`,
          body: `Your submission was rejected. Reason: ${reason}`,
          relatedAppId: app.id,
        });
      }
    });

    return sendJson(res, 200, { rejected: true, status: 'REJECTED' });
  }

  // POST /admin/apps/:id/suspend (immediately disables downloads & visibility!)
  const suspendMatch = pathname.match(/^\/admin\/apps\/([^/]+)\/suspend$/);
  if (suspendMatch && method === 'POST') {
    const appId = suspendMatch[1];
    const body = await readJsonBody(req);
    const reason = String(body.reason || 'Policy violation').trim().slice(0, 1000);
    const app = db.one('SELECT * FROM apps WHERE id = ?', [appId]);
    if (!app) throw new HttpError(404, 'APP_NOT_FOUND', 'App not found');

    const now = nowIso();
    db.transaction(() => {
      db.run(`UPDATE apps SET approval_status = 'SUSPENDED', suspended_reason = ?, is_featured = 0, is_trending = 0, updated_at = ? WHERE id = ?`, [reason, now, app.id]);
      writeAdminAction(db, { adminUserId: session.user.id, actionType: 'SUSPEND_APP', targetType: 'app', targetId: app.id, previousState: { status: app.approval_status }, newState: { status: 'SUSPENDED' }, reason });
      const dev = db.one('SELECT user_id FROM developer_profiles WHERE id = ?', [app.developer_id]);
      if (dev) {
        createNotification(db, { userId: dev.user_id, type: 'APP_SUSPENDED', title: `Suspended: ${app.name}`, body: `Your app has been suspended from AEROVANT Store. Reason: ${reason}`, relatedAppId: app.id });
      }
    });
    return sendJson(res, 200, { suspended: true, status: 'SUSPENDED' });
  }

  // POST /admin/apps/:id/remove
  const removeMatch = pathname.match(/^\/admin\/apps\/([^/]+)\/remove$/);
  if (removeMatch && method === 'POST') {
    const appId = removeMatch[1];
    const body = await readJsonBody(req);
    const reason = String(body.reason || 'Removed by admin').trim();
    const app = db.one('SELECT * FROM apps WHERE id = ?', [appId]);
    if (!app) throw new HttpError(404, 'APP_NOT_FOUND', 'App not found');
    db.transaction(() => {
      db.run(`UPDATE apps SET approval_status = 'REMOVED', is_featured = 0, is_trending = 0, updated_at = ? WHERE id = ?`, [nowIso(), appId]);
      writeAdminAction(db, { adminUserId: session.user.id, actionType: 'REMOVE_APP', targetType: 'app', targetId: appId, previousState: { status: app.approval_status }, newState: { status: 'REMOVED' }, reason });
    });
    return sendJson(res, 200, { removed: true, status: 'REMOVED' });
  }

  // PATCH /admin/apps/:id/visibility (featured / trending flags)
  const visMatch = pathname.match(/^\/admin\/apps\/([^/]+)\/visibility$/);
  if (visMatch && method === 'PATCH') {
    const body = await readJsonBody(req);
    const app = db.one('SELECT * FROM apps WHERE id = ?', [visMatch[1]]);
    if (!app) throw new HttpError(404, 'APP_NOT_FOUND', 'App not found');
    const isFeatured = body.isFeatured !== undefined ? (body.isFeatured ? 1 : 0) : app.is_featured;
    const isTrending = body.isTrending !== undefined ? (body.isTrending ? 1 : 0) : app.is_trending;
    db.run('UPDATE apps SET is_featured = ?, is_trending = ?, updated_at = ? WHERE id = ?', [isFeatured, isTrending, nowIso(), app.id]);
    writeAdminAction(db, { adminUserId: session.user.id, actionType: 'UPDATE_VISIBILITY', targetType: 'app', targetId: app.id, newState: { isFeatured: Boolean(isFeatured), isTrending: Boolean(isTrending) } });
    return sendJson(res, 200, { updated: true, isFeatured: Boolean(isFeatured), isTrending: Boolean(isTrending) });
  }

  // Developer Management
  if (pathname === '/admin/developers' && method === 'GET') {
    const developers = db.all(
      `SELECT d.*, u.email AS account_email, u.email_verified,
              (SELECT COUNT(*) FROM apps a WHERE a.developer_id = d.id) AS app_count
       FROM developer_profiles d JOIN users u ON u.id = d.user_id ORDER BY d.created_at DESC`
    );
    return sendJson(res, 200, { developers });
  }

  const devVerifyMatch = pathname.match(/^\/admin\/developers\/([^/]+)\/(verify|reject|suspend)$/);
  if (devVerifyMatch && method === 'POST') {
    const [, devId, action] = devVerifyMatch;
    const body = await readJsonBody(req);
    const dev = db.one('SELECT * FROM developer_profiles WHERE id = ?', [devId]);
    if (!dev) throw new HttpError(404, 'DEVELOPER_NOT_FOUND', 'Developer not found');

    const statusMap = { verify: 'VERIFIED', reject: 'REJECTED', suspend: 'SUSPENDED' };
    const nextStatus = statusMap[action];
    const now = nowIso();
    db.transaction(() => {
      db.run('UPDATE developer_profiles SET verification_status = ?, updated_at = ? WHERE id = ?', [nextStatus, now, devId]);
      if (action === 'verify') {
        db.run(`UPDATE developer_verifications SET status = 'VERIFIED', reviewed_by = ?, verified_at = ? WHERE developer_id = ?`, [session.user.id, now, devId]);
      }
      writeAdminAction(db, { adminUserId: session.user.id, actionType: `DEVELOPER_${nextStatus}`, targetType: 'developer_profile', targetId: devId, previousState: { status: dev.verification_status }, newState: { status: nextStatus }, reason: body.reason || null });
      createNotification(db, {
        userId: dev.user_id,
        type: action === 'verify' ? 'DEVELOPER_VERIFIED' : 'DEVELOPER_REJECTED',
        title: `Developer account ${nextStatus.toLowerCase()}`,
        body: body.reason ? `Admin note: ${body.reason}` : `Your AEROVANT developer verification status is now ${nextStatus}.`,
      });
    });
    return sendJson(res, 200, { developerId: devId, verificationStatus: nextStatus });
  }

  // User Management
  if (pathname === '/admin/users' && method === 'GET') {
    const users = db.all('SELECT id, email, full_name, role, auth_provider, email_verified, status, last_login_at, created_at FROM users ORDER BY created_at DESC LIMIT 200');
    return sendJson(res, 200, { users });
  }

  const userStatusMatch = pathname.match(/^\/admin\/users\/([^/]+)\/status$/);
  if (userStatusMatch && method === 'PATCH') {
    const body = await readJsonBody(req);
    const nextStatus = ['ACTIVE', 'SUSPENDED'].includes(body.status) ? body.status : null;
    if (!nextStatus) throw new HttpError(400, 'INVALID_STATUS', 'status must be ACTIVE or SUSPENDED');
    db.run('UPDATE users SET status = ?, updated_at = ? WHERE id = ?', [nextStatus, nowIso(), userStatusMatch[1]]);
    writeAdminAction(db, { adminUserId: session.user.id, actionType: 'UPDATE_USER_STATUS', targetType: 'user', targetId: userStatusMatch[1], newState: { status: nextStatus }, reason: body.reason || null });
    return sendJson(res, 200, { userId: userStatusMatch[1], status: nextStatus });
  }

  // Reports
  if (pathname === '/admin/reports' && method === 'GET') {
    const reports = db.all(
      `SELECT r.*, a.name AS app_name, u.email AS reporter_email
       FROM app_reports r
       LEFT JOIN apps a ON a.id = r.app_id
       LEFT JOIN users u ON u.id = r.reporter_user_id
       ORDER BY r.created_at DESC LIMIT 200`
    );
    return sendJson(res, 200, { reports });
  }

  const reportResolveMatch = pathname.match(/^\/admin\/reports\/([^/]+)\/resolve$/);
  if (reportResolveMatch && method === 'POST') {
    const body = await readJsonBody(req);
    const nextStatus = ['INVESTIGATING', 'RESOLVED', 'DISMISSED'].includes(body.status) ? body.status : 'RESOLVED';
    db.run('UPDATE app_reports SET status = ?, resolved_by = ?, resolution_notes = ?, resolved_at = ? WHERE id = ?', [nextStatus, session.user.id, String(body.notes || ''), nowIso(), reportResolveMatch[1]]);
    writeAdminAction(db, { adminUserId: session.user.id, actionType: 'RESOLVE_REPORT', targetType: 'app_report', targetId: reportResolveMatch[1], newState: { status: nextStatus } });
    return sendJson(res, 200, { reportId: reportResolveMatch[1], status: nextStatus });
  }

  // Review Moderation
  if (pathname === '/admin/reviews' && method === 'GET') {
    const reviews = db.all(
      `SELECT r.*, a.name AS app_name, u.email AS author_email, u.full_name AS author_name
       FROM app_reviews r
       JOIN apps a ON a.id = r.app_id
       JOIN users u ON u.id = r.user_id
       ORDER BY r.created_at DESC LIMIT 200`
    );
    return sendJson(res, 200, { reviews });
  }

  const reviewModMatch = pathname.match(/^\/admin\/reviews\/([^/]+)$/);
  if (reviewModMatch && method === 'PATCH') {
    const body = await readJsonBody(req);
    const status = ['PUBLISHED', 'FLAGGED', 'HIDDEN', 'REMOVED'].includes(body.moderationStatus) ? body.moderationStatus : null;
    if (!status) throw new HttpError(400, 'INVALID_STATUS', 'moderationStatus must be PUBLISHED, FLAGGED, HIDDEN, or REMOVED');
    db.run('UPDATE app_reviews SET moderation_status = ?, updated_at = ? WHERE id = ?', [status, nowIso(), reviewModMatch[1]]);
    writeAdminAction(db, { adminUserId: session.user.id, actionType: 'MODERATE_REVIEW', targetType: 'app_review', targetId: reviewModMatch[1], newState: { moderationStatus: status } });
    return sendJson(res, 200, { reviewId: reviewModMatch[1], moderationStatus: status });
  }

  // Categories & Banners management
  if (pathname === '/admin/categories' && method === 'POST') {
    const body = await readJsonBody(req);
    const slug = String(body.slug || '').trim().toLowerCase().replace(/[^a-z0-9\-]/g, '-');
    const name = String(body.name || '').trim();
    if (!slug || !name) throw new HttpError(400, 'MISSING_FIELDS', 'slug and name required');
    const id = newId();
    db.run(`INSERT INTO categories (id, slug, name, description, icon_name, kind, sort_order, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, 1)`, [id, slug, name, body.description || '', body.iconName || 'apps', body.kind === 'GAME' ? 'GAME' : 'APP', Number(body.sortOrder || 50)]);
    writeAdminAction(db, { adminUserId: session.user.id, actionType: 'CREATE_CATEGORY', targetType: 'category', targetId: id, newState: { slug, name } });
    return sendJson(res, 201, { id, slug, name });
  }

  if (pathname === '/admin/banners' && method === 'POST') {
    const body = await readJsonBody(req);
    const title = String(body.title || '').trim();
    if (!title) throw new HttpError(400, 'MISSING_TITLE', 'title is required');
    const id = newId();
    db.run(`INSERT INTO store_banners (id, title, subtitle, app_id, image_url, sort_order, is_active) VALUES (?, ?, ?, ?, ?, ?, 1)`, [id, title, body.subtitle || null, body.appId || null, body.imageUrl || null, Number(body.sortOrder || 0)]);
    writeAdminAction(db, { adminUserId: session.user.id, actionType: 'CREATE_BANNER', targetType: 'store_banner', targetId: id, newState: { title } });
    return sendJson(res, 201, { id, title });
  }

  // Broadcast notifications
  if (pathname === '/admin/notifications' && method === 'POST') {
    const body = await readJsonBody(req);
    const title = String(body.title || '').trim();
    const msg = String(body.body || '').trim();
    if (!title || !msg) throw new HttpError(400, 'MISSING_FIELDS', 'title and body required');
    if (body.userId) {
      createNotification(db, { userId: body.userId, type: 'SYSTEM', title, body: msg });
      return sendJson(res, 201, { sentCount: 1 });
    }
    const users = db.all(`SELECT id FROM users WHERE status = 'ACTIVE'`);
    for (const u of users) createNotification(db, { userId: u.id, type: 'SYSTEM', title, body: msg });
    writeAdminAction(db, { adminUserId: session.user.id, actionType: 'BROADCAST_NOTIFICATION', targetType: 'notification', targetId: 'all', newState: { title, sentCount: users.length } });
    return sendJson(res, 201, { sentCount: users.length });
  }

  // System settings (configurable upload limits, scan policy, etc.)
  if (pathname === '/admin/settings' && method === 'GET') {
    const rows = db.all('SELECT * FROM system_settings ORDER BY setting_key ASC').map((r) => ({ ...r, setting_value: safeJsonParse(r.setting_value, r.setting_value) }));
    return sendJson(res, 200, { settings: rows });
  }

  if (pathname === '/admin/settings' && method === 'PATCH') {
    const body = await readJsonBody(req);
    const key = String(body.key || '').trim();
    if (!key) throw new HttpError(400, 'MISSING_KEY', 'key is required');
    if (key === 'ads.mode' && body.value !== 'test') {
      throw new HttpError(400, 'TEST_ADS_ENFORCED', 'Development builds must keep Google AdMob in test mode.');
    }
    db.run(
      `INSERT INTO system_settings (setting_key, setting_value, updated_by, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      [key, JSON.stringify(body.value), session.user.id, nowIso()]
    );
    writeAdminAction(db, { adminUserId: session.user.id, actionType: 'UPDATE_SETTING', targetType: 'system_setting', targetId: key, newState: { value: body.value } });
    return sendJson(res, 200, { updated: true, key, value: body.value });
  }

  // Audit logs & Admin actions history
  if (pathname === '/admin/audit-logs' && method === 'GET') {
    const adminActions = db.all(
      `SELECT aa.*, u.email AS admin_email FROM admin_actions aa JOIN users u ON u.id = aa.admin_user_id ORDER BY aa.created_at DESC LIMIT 200`
    );
    const auditLogs = db.all(`SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 200`);
    return sendJson(res, 200, { adminActions, auditLogs });
  }

  return false;
}
