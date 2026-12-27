import { newId, nowIso } from '../db.js';
import { HttpError, readJsonBody, safeJsonParse, sendJson } from '../httpUtils.js';

function mapPublicApp(row) {
  return {
    id: row.id,
    packageName: row.package_name,
    name: row.name,
    shortDescription: row.short_description,
    description: row.description,
    categoryId: row.category_id,
    categoryName: row.category_name,
    categorySlug: row.category_slug,
    appType: row.app_type,
    developerId: row.developer_id,
    developerName: row.developer_name,
    developerVerified: row.developer_verification_status === 'VERIFIED',
    iconUrl: row.icon_url,
    bannerUrl: row.banner_url,
    currentVersionId: row.current_version_id,
    currentVersionName: row.current_version_name,
    currentVersionCode: row.current_version_code,
    fileSizeBytes: row.current_file_size_bytes || null,
    minAndroidSdk: row.current_min_android_sdk || null,
    contentRating: row.content_rating,
    privacyPolicyUrl: row.privacy_policy_url,
    securityStatus: row.security_status,
    isFeatured: Boolean(row.is_featured),
    isTrending: Boolean(row.is_trending),
    downloadCount: Number(row.download_count || 0),
    averageRating: Number(row.average_rating || 0),
    ratingCount: Number(row.rating_count || 0),
    publishedAt: row.published_at,
    updatedAt: row.updated_at,
  };
}

const PUBLIC_APP_SELECT = `
  SELECT a.*,
         c.name AS category_name, c.slug AS category_slug,
         d.developer_name, d.verification_status AS developer_verification_status,
         v.file_size_bytes AS current_file_size_bytes, v.min_android_sdk AS current_min_android_sdk
  FROM apps a
  JOIN categories c ON c.id = a.category_id
  JOIN developer_profiles d ON d.id = a.developer_id
  LEFT JOIN app_versions v ON v.id = a.current_version_id
`;

function recalculateAppRating(db, appId) {
  const stats = db.one(
    `SELECT COALESCE(AVG(rating), 0) AS avg_rating, COUNT(*) AS cnt FROM app_ratings WHERE app_id = ?`,
    [appId]
  );
  const avg = Number(Number(stats?.avg_rating || 0).toFixed(2));
  const cnt = Number(stats?.cnt || 0);
  db.run('UPDATE apps SET average_rating = ?, rating_count = ?, updated_at = ? WHERE id = ?', [avg, cnt, nowIso(), appId]);
  return { averageRating: avg, ratingCount: cnt };
}

export async function handleStoreRoutes({ req, res, pathname, method, searchParams, db, auth, storage }) {
  // Public asset serving for APPROVED/PUBLISHED app icons/screenshots only
  const assetMatch = pathname.match(/^\/store\/assets\/([^/]+)$/);
  if (assetMatch && method === 'GET') {
    const asset = db.one(
      `SELECT aa.*, a.approval_status FROM app_assets aa JOIN apps a ON a.id = aa.app_id WHERE aa.id = ?`,
      [assetMatch[1]]
    );
    if (!asset) throw new HttpError(404, 'ASSET_NOT_FOUND', 'Asset not found');
    // Allow public access only for published apps unless requester is admin or owning developer
    if (asset.approval_status !== 'PUBLISHED') {
      const session = auth.optionalUser(req);
      const isOwner = session && db.one('SELECT id FROM developer_profiles WHERE user_id = ? AND id = (SELECT developer_id FROM apps WHERE id = ?)', [session.user.id, asset.app_id]);
      const isAdmin = session && ['ADMIN', 'SUPER_ADMIN', 'REVIEWER'].includes(session.user.role);
      if (!isOwner && !isAdmin) throw new HttpError(403, 'FORBIDDEN', 'Asset is not publicly available before app approval');
    }
    const stat = storage.stat(asset.storage_key);
    res.writeHead(200, {
      'Content-Type': asset.mime_type,
      'Content-Length': stat.size,
      'Cache-Control': 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    });
    storage.createReadStream(asset.storage_key).pipe(res);
    return true;
  }

  // GET /store/categories
  if (pathname === '/store/categories' && method === 'GET') {
    const rows = db.all(
      `SELECT c.*, (SELECT COUNT(*) FROM apps a WHERE a.category_id = c.id AND a.approval_status = 'PUBLISHED') AS app_count
       FROM categories c WHERE c.is_active = 1 ORDER BY c.sort_order ASC, c.name ASC`
    );
    return sendJson(res, 200, { categories: rows });
  }

  // GET /store/home
  if (pathname === '/store/home' && method === 'GET') {
    const featured = db.all(`${PUBLIC_APP_SELECT} WHERE a.approval_status = 'PUBLISHED' AND a.is_featured = 1 ORDER BY a.download_count DESC LIMIT 12`).map(mapPublicApp);
    const trending = db.all(`${PUBLIC_APP_SELECT} WHERE a.approval_status = 'PUBLISHED' AND (a.is_trending = 1 OR a.download_count > 0) ORDER BY a.is_trending DESC, a.download_count DESC LIMIT 12`).map(mapPublicApp);
    const newReleases = db.all(`${PUBLIC_APP_SELECT} WHERE a.approval_status = 'PUBLISHED' ORDER BY a.published_at DESC LIMIT 12`).map(mapPublicApp);
    const popularGames = db.all(`${PUBLIC_APP_SELECT} WHERE a.approval_status = 'PUBLISHED' AND a.app_type = 'GAME' ORDER BY a.download_count DESC LIMIT 12`).map(mapPublicApp);
    const banners = db.all(`SELECT b.*, a.name AS app_name FROM store_banners b LEFT JOIN apps a ON a.id = b.app_id WHERE b.is_active = 1 AND (b.app_id IS NULL OR a.approval_status = 'PUBLISHED') ORDER BY b.sort_order ASC`);
    const categories = db.all(`SELECT * FROM categories WHERE is_active = 1 ORDER BY sort_order ASC`);
    return sendJson(res, 200, {
      banners,
      featured,
      trending,
      newReleases,
      popularGames,
      categories,
      admobMode: db.getSetting('ads.mode', 'test'),
    });
  }

  // GET /store/apps & GET /store/games & GET /store/search
  if ((pathname === '/store/apps' || pathname === '/store/games' || pathname === '/store/search') && method === 'GET') {
    const q = (searchParams.get('q') || '').trim();
    const category = (searchParams.get('category') || '').trim();
    const sort = (searchParams.get('sort') || 'latest').toLowerCase();
    const filterType = pathname === '/store/games' ? 'GAME' : (searchParams.get('type') || '').toUpperCase();
    const limit = Math.min(100, Math.max(1, Number.parseInt(searchParams.get('limit') || '30', 10)));
    const offset = Math.max(0, Number.parseInt(searchParams.get('offset') || '0', 10));

    // MANDATORY RULE: Only PUBLISHED apps may ever appear in listings or search
    const where = [`a.approval_status = 'PUBLISHED'`];
    const params = [];

    if (filterType === 'APP' || filterType === 'GAME') {
      where.push('a.app_type = ?');
      params.push(filterType);
    }
    if (category) {
      where.push('(c.slug = ? OR c.id = ?)');
      params.push(category, category);
    }
    if (q) {
      const like = `%${q}%`;
      where.push('(a.name LIKE ? OR a.short_description LIKE ? OR a.description LIKE ? OR a.package_name LIKE ? OR d.developer_name LIKE ?)');
      params.push(like, like, like, like, like);
    }

    let orderBy = 'a.published_at DESC';
    if (sort === 'popular' || sort === 'most_downloaded') orderBy = 'a.download_count DESC, a.published_at DESC';
    else if (sort === 'rating' || sort === 'highest_rated') orderBy = 'a.average_rating DESC, a.rating_count DESC';
    else if (sort === 'updated' || sort === 'recently_updated') orderBy = 'a.updated_at DESC';
    else if (sort === 'trending') orderBy = 'a.is_trending DESC, a.download_count DESC';

    const whereSql = `WHERE ${where.join(' AND ')}`;
    const totalRow = db.one(`SELECT COUNT(*) AS cnt FROM apps a JOIN categories c ON c.id = a.category_id JOIN developer_profiles d ON d.id = a.developer_id ${whereSql}`, params);
    const items = db.all(`${PUBLIC_APP_SELECT} ${whereSql} ORDER BY ${orderBy} LIMIT ? OFFSET ?`, [...params, limit, offset]).map(mapPublicApp);

    return sendJson(res, 200, { items, total: Number(totalRow?.cnt || 0), limit, offset });
  }

  // GET /store/apps/:id
  const detailMatch = pathname.match(/^\/store\/apps\/([^/]+)$/);
  if (detailMatch && method === 'GET') {
    const appRow = db.one(`${PUBLIC_APP_SELECT} WHERE a.id = ? AND a.approval_status = 'PUBLISHED'`, [detailMatch[1]]);
    if (!appRow) throw new HttpError(404, 'APP_NOT_FOUND', 'Published application not found');

    const version = appRow.current_version_id
      ? db.one('SELECT id, version_name, version_code, artifact_type, is_directly_installable, file_size_bytes, sha256_checksum, signing_cert_sha256, min_android_sdk, target_android_sdk, supported_abis, declared_permissions, extracted_permissions, changelog, published_at FROM app_versions WHERE id = ?', [appRow.current_version_id])
      : null;

    const assets = db.all('SELECT id, asset_type, mime_type, width, height, sort_order FROM app_assets WHERE app_id = ? ORDER BY sort_order ASC', [appRow.id])
      .map((a) => ({ ...a, url: `/store/assets/${a.id}` }));

    const reviews = db.all(
      `SELECT r.id, r.rating, r.title, r.body, r.verified_download, r.developer_reply, r.developer_replied_at, r.created_at, u.full_name AS author_name
       FROM app_reviews r JOIN users u ON u.id = r.user_id
       WHERE r.app_id = ? AND r.moderation_status = 'PUBLISHED'
       ORDER BY r.created_at DESC LIMIT 20`,
      [appRow.id]
    );

    const ratingDistribution = {};
    for (let s = 1; s <= 5; s++) {
      const r = db.one('SELECT COUNT(*) AS cnt FROM app_ratings WHERE app_id = ? AND rating = ?', [appRow.id, s]);
      ratingDistribution[s] = Number(r?.cnt || 0);
    }

    return sendJson(res, 200, {
      app: mapPublicApp(appRow),
      currentVersion: version
        ? {
            ...version,
            supportedAbis: safeJsonParse(version.supported_abis, []),
            declaredPermissions: safeJsonParse(version.declared_permissions, []),
            extractedPermissions: safeJsonParse(version.extracted_permissions, []),
          }
        : null,
      screenshots: assets.filter((a) => a.asset_type === 'SCREENSHOT'),
      reviews,
      ratingDistribution,
    });
  }

  // GET /store/developers/:id
  const devMatch = pathname.match(/^\/store\/developers\/([^/]+)$/);
  if (devMatch && method === 'GET') {
    const dev = db.one(
      `SELECT id, developer_name, account_type, organization_name, website_url, support_email, bio, country_code, verification_status, created_at
       FROM developer_profiles WHERE id = ?`,
      [devMatch[1]]
    );
    if (!dev) throw new HttpError(404, 'DEVELOPER_NOT_FOUND', 'Developer not found');
    const apps = db.all(`${PUBLIC_APP_SELECT} WHERE a.developer_id = ? AND a.approval_status = 'PUBLISHED' ORDER BY a.download_count DESC`, [dev.id]).map(mapPublicApp);
    return sendJson(res, 200, { developer: dev, apps });
  }

  // POST /store/apps/:id/reviews (prevent duplicate reviews per user/app, compute verified download flag)
  const reviewMatch = pathname.match(/^\/store\/apps\/([^/]+)\/reviews$/);
  if (reviewMatch && method === 'POST') {
    const session = auth.requireUser(req);
    const appId = reviewMatch[1];
    const app = db.one(`SELECT id FROM apps WHERE id = ? AND approval_status = 'PUBLISHED'`, [appId]);
    if (!app) throw new HttpError(404, 'APP_NOT_FOUND', 'Published application not found');

    const body = await readJsonBody(req);
    const rating = Number.parseInt(body.rating, 10);
    const title = body.title ? String(body.title).trim().slice(0, 120) : null;
    const reviewBody = String(body.body || '').trim().slice(0, 2000);
    if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
      throw new HttpError(400, 'INVALID_RATING', 'Rating must be an integer between 1 and 5');
    }
    if (reviewBody.length < 3) {
      throw new HttpError(400, 'INVALID_REVIEW', 'Review text must be at least 3 characters');
    }

    const existing = db.one('SELECT id FROM app_reviews WHERE app_id = ? AND user_id = ?', [appId, session.user.id]);
    if (existing) {
      throw new HttpError(409, 'DUPLICATE_REVIEW', 'You have already submitted a review for this app');
    }

    // Verified download flag strictly reflects server-recorded COMPLETED downloads for this user
    const completedDl = db.one(
      `SELECT id FROM app_downloads WHERE app_id = ? AND user_id = ? AND status = 'COMPLETED' LIMIT 1`,
      [appId, session.user.id]
    );
    const verified = completedDl ? 1 : 0;
    const now = nowIso();
    const ratingId = newId();
    const reviewId = newId();

    const totals = db.transaction(() => {
      db.run(
        `INSERT INTO app_ratings (id, app_id, user_id, rating, verified_download, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(app_id, user_id) DO UPDATE SET rating = excluded.rating, verified_download = MAX(verified_download, excluded.verified_download), updated_at = excluded.updated_at`,
        [ratingId, appId, session.user.id, rating, verified, now, now]
      );
      const savedRating = db.one('SELECT id FROM app_ratings WHERE app_id = ? AND user_id = ?', [appId, session.user.id]);
      db.run(
        `INSERT INTO app_reviews (id, app_id, user_id, rating_id, rating, title, body, verified_download, moderation_status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PUBLISHED', ?, ?)`,
        [reviewId, appId, session.user.id, savedRating.id, rating, title, reviewBody, verified, now, now]
      );
      return recalculateAppRating(db, appId);
    });

    return sendJson(res, 201, {
      review: { id: reviewId, appId, rating, title, body: reviewBody, verifiedDownload: Boolean(verified), createdAt: now },
      appRating: totals,
    });
  }

  // POST /store/apps/:id/report (app/review/copyright complaint)
  const reportMatch = pathname.match(/^\/store\/apps\/([^/]+)\/report$/);
  if (reportMatch && method === 'POST') {
    const session = auth.optionalUser(req);
    const body = await readJsonBody(req);
    const targetType = ['APP', 'REVIEW', 'DEVELOPER', 'COPYRIGHT'].includes(body.targetType) ? body.targetType : 'APP';
    const reason = String(body.reason || '').trim().slice(0, 80);
    const details = String(body.details || '').trim().slice(0, 2000);
    if (!reason || !details) throw new HttpError(400, 'MISSING_FIELDS', 'reason and details are required');

    const id = newId();
    db.run(
      `INSERT INTO app_reports (id, reporter_user_id, target_type, app_id, review_id, reason, details, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'OPEN', ?)`,
      [id, session?.user?.id || null, targetType, reportMatch[1], body.reviewId || null, reason, details, nowIso()]
    );
    return sendJson(res, 201, { reportId: id, status: 'OPEN' });
  }

  // POST /store/updates/check
  if (pathname === '/store/updates/check' && method === 'POST') {
    const body = await readJsonBody(req);
    const installed = Array.isArray(body.installedPackages) ? body.installedPackages : [];
    const updates = [];

    for (const item of installed.slice(0, 500)) {
      const pkg = String(item.packageName || '').trim();
      const installedVersionCode = Number.parseInt(item.versionCode, 10);
      if (!pkg || !Number.isFinite(installedVersionCode)) continue;

      const app = db.one(
        `SELECT a.id, a.name, a.package_name, a.icon_url, a.current_version_id, a.current_version_name, a.current_version_code,
                v.file_size_bytes, v.sha256_checksum, v.signing_cert_sha256, v.changelog, v.min_android_sdk, v.published_at
         FROM apps a
         JOIN app_versions v ON v.id = a.current_version_id
         WHERE a.package_name = ? AND a.approval_status = 'PUBLISHED' AND v.status = 'PUBLISHED'`,
        [pkg]
      );
      if (app && app.current_version_code > installedVersionCode) {
        const signatureCompatible = item.signingCertSha256 && app.signing_cert_sha256
          ? String(item.signingCertSha256).toLowerCase() === String(app.signing_cert_sha256).toLowerCase()
          : null;
        updates.push({
          appId: app.id,
          name: app.name,
          packageName: app.package_name,
          iconUrl: app.icon_url,
          installedVersionCode,
          latestVersionId: app.current_version_id,
          latestVersionName: app.current_version_name,
          latestVersionCode: app.current_version_code,
          fileSizeBytes: app.file_size_bytes,
          sha256Checksum: app.sha256_checksum,
          signingCertSha256: app.signing_cert_sha256,
          signatureCompatible,
          changelog: app.changelog,
          minAndroidSdk: app.min_android_sdk,
          publishedAt: app.published_at,
        });
      }
    }
    return sendJson(res, 200, { updates });
  }

  // Wishlist routes
  if (pathname === '/store/wishlist' && method === 'GET') {
    const session = auth.requireUser(req);
    const items = db.all(
      `${PUBLIC_APP_SELECT} JOIN wishlists w ON w.app_id = a.id WHERE w.user_id = ? AND a.approval_status = 'PUBLISHED' ORDER BY w.created_at DESC`,
      [session.user.id]
    ).map(mapPublicApp);
    return sendJson(res, 200, { items });
  }

  const wishMatch = pathname.match(/^\/store\/wishlist\/([^/]+)$/);
  if (wishMatch && method === 'POST') {
    const session = auth.requireUser(req);
    const app = db.one(`SELECT id FROM apps WHERE id = ? AND approval_status = 'PUBLISHED'`, [wishMatch[1]]);
    if (!app) throw new HttpError(404, 'APP_NOT_FOUND', 'Published app not found');
    db.run(`INSERT OR IGNORE INTO wishlists (id, user_id, app_id, created_at) VALUES (?, ?, ?, ?)`, [newId(), session.user.id, app.id, nowIso()]);
    return sendJson(res, 201, { saved: true });
  }
  if (wishMatch && method === 'DELETE') {
    const session = auth.requireUser(req);
    db.run('DELETE FROM wishlists WHERE user_id = ? AND app_id = ?', [session.user.id, wishMatch[1]]);
    return sendJson(res, 200, { removed: true });
  }

  // Notifications
  if (pathname === '/store/notifications' && method === 'GET') {
    const session = auth.requireUser(req);
    const items = db.all('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 100', [session.user.id]);
    return sendJson(res, 200, { items });
  }

  const notifReadMatch = pathname.match(/^\/store\/notifications\/([^/]+)\/read$/);
  if (notifReadMatch && method === 'POST') {
    const session = auth.requireUser(req);
    db.run('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?', [notifReadMatch[1], session.user.id]);
    return sendJson(res, 200, { read: true });
  }

  // Download History
  if (pathname === '/store/history' && method === 'GET') {
    const session = auth.requireUser(req);
    const items = db.all(
      `SELECT d.id, d.app_id, d.version_id, d.status, d.total_bytes, d.bytes_served, d.expected_sha256, d.created_at, d.completed_at,
              a.name AS app_name, a.package_name, a.icon_url, v.version_name, v.version_code
       FROM app_downloads d
       JOIN apps a ON a.id = d.app_id
       JOIN app_versions v ON v.id = d.version_id
       WHERE d.user_id = ? ORDER BY d.created_at DESC LIMIT 100`,
      [session.user.id]
    );
    return sendJson(res, 200, { items });
  }

  return false;
}
