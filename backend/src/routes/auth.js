import crypto from 'node:crypto';
import { newId, nowIso } from '../db.js';
import { HttpError, clientIp, isValidEmail, readJsonBody, sendJson } from '../httpUtils.js';
import {
  decryptSecret,
  hashPassword,
  isAdminRole,
  sha256Hex,
  signJwt,
  verifyPassword,
  verifyTotpCode,
} from '../security/auth.js';
import { createNotification, writeAuditLog } from '../security/audit.js';

function sanitizeUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    avatarUrl: row.avatar_url || null,
    role: row.role,
    authProvider: row.auth_provider,
    emailVerified: Boolean(row.email_verified),
    status: row.status,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at,
  };
}

export async function handleAuthRoutes({ req, res, pathname, method, db, config, auth }) {
  // POST /auth/register
  if (pathname === '/auth/register' && method === 'POST') {
    const body = await readJsonBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const fullName = String(body.fullName || body.full_name || '').trim();

    if (!isValidEmail(email)) throw new HttpError(400, 'INVALID_EMAIL', 'A valid email address is required');
    if (password.length < 8) throw new HttpError(400, 'WEAK_PASSWORD', 'Password must be at least 8 characters long');
    if (fullName.length < 2) throw new HttpError(400, 'INVALID_NAME', 'Full name must be at least 2 characters');

    const existing = db.one('SELECT id FROM users WHERE email = ?', [email]);
    if (existing) throw new HttpError(409, 'EMAIL_EXISTS', 'An account with this email already exists');

    const id = newId();
    const rawVerifyToken = crypto.randomBytes(24).toString('hex');
    const now = nowIso();

    db.run(
      `INSERT INTO users (id, email, password_hash, full_name, role, auth_provider, email_verified, email_verify_token_hash, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'USER', 'EMAIL', 0, ?, 'ACTIVE', ?, ?)`,
      [id, email, hashPassword(password), fullName, sha256Hex(rawVerifyToken), now, now]
    );

    createNotification(db, {
      userId: id,
      type: 'SYSTEM',
      title: 'Welcome to AEROVANT Store',
      body: 'Please verify your email address to unlock reviews, wishlists, and developer registration.',
    });

    writeAuditLog(db, {
      actorUserId: id,
      actorRole: 'USER',
      eventType: 'AUTH_REGISTER',
      resourceType: 'user',
      resourceId: id,
      ipAddress: clientIp(req),
      userAgent: req.headers['user-agent'],
    });

    const user = db.one('SELECT * FROM users WHERE id = ?', [id]);
    const { token, exp } = signJwt({ sub: id, role: 'USER', email }, config.jwtSecret);

    const response = {
      user: sanitizeUser(user),
      accessToken: token,
      expiresAt: exp,
      emailVerificationRequired: true,
    };
    // Expose verification token only in non-production environments when no SMTP webhook is configured
    if (!config.isProd) {
      response.devEmailVerificationToken = rawVerifyToken;
    }
    return sendJson(res, 201, response);
  }

  // POST /auth/login
  if (pathname === '/auth/login' && method === 'POST') {
    const body = await readJsonBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const totpCode = body.totpCode ? String(body.totpCode).trim() : '';

    if (!isValidEmail(email) || !password) {
      throw new HttpError(400, 'INVALID_CREDENTIALS', 'Email and password are required');
    }

    const user = db.one('SELECT * FROM users WHERE email = ?', [email]);
    if (!user || !user.password_hash || !verifyPassword(password, user.password_hash)) {
      writeAuditLog(db, {
        eventType: 'AUTH_LOGIN_FAILED',
        ipAddress: clientIp(req),
        metadata: { email },
      });
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }

    if (user.status === 'SUSPENDED') {
      throw new HttpError(403, 'ACCOUNT_SUSPENDED', 'This account has been suspended. Contact support.');
    }
    if (user.status === 'DELETED') {
      throw new HttpError(403, 'ACCOUNT_DELETED', 'This account has been deleted.');
    }

    // Enforce 2FA (TOTP) for admin accounts when enabled
    let adminMeta = null;
    if (isAdminRole(user.role)) {
      const adminRow = db.one('SELECT * FROM admin_users WHERE user_id = ?', [user.id]);
      if (!adminRow) {
        throw new HttpError(403, 'ADMIN_RECORD_MISSING', 'Admin authorization record is missing');
      }
      if (adminRow.totp_enabled) {
        if (!totpCode) {
          throw new HttpError(401, 'TOTP_REQUIRED', 'Two-factor authentication code (totpCode) is required for admin sign-in');
        }
        const secret = decryptSecret(adminRow.totp_secret_enc, config.totpEncryptionKey);
        if (!verifyTotpCode(secret, totpCode)) {
          writeAuditLog(db, {
            actorUserId: user.id,
            actorRole: user.role,
            eventType: 'ADMIN_TOTP_FAILED',
            ipAddress: clientIp(req),
          });
          throw new HttpError(401, 'INVALID_TOTP', 'Invalid two-factor authentication code');
        }
      }
      adminMeta = {
        adminRole: adminRow.role_name,
        permissions: JSON.parse(adminRow.permissions_json || '[]'),
        totpEnabled: Boolean(adminRow.totp_enabled),
      };
    }

    const now = nowIso();
    db.run('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?', [now, now, user.id]);

    const { token, exp } = signJwt({ sub: user.id, role: user.role, email: user.email }, config.jwtSecret);
    writeAuditLog(db, {
      actorUserId: user.id,
      actorRole: user.role,
      eventType: 'AUTH_LOGIN',
      resourceType: 'user',
      resourceId: user.id,
      ipAddress: clientIp(req),
      userAgent: req.headers['user-agent'],
    });

    const developerProfile = db.one('SELECT id, developer_name, verification_status, account_type FROM developer_profiles WHERE user_id = ?', [user.id]);

    return sendJson(res, 200, {
      user: sanitizeUser({ ...user, last_login_at: now }),
      developerProfile: developerProfile || null,
      admin: adminMeta,
      accessToken: token,
      expiresAt: exp,
    });
  }

  // POST /auth/google (verifies real Google ID token via Google tokeninfo when GOOGLE_CLIENT_ID is set)
  if (pathname === '/auth/google' && method === 'POST') {
    const body = await readJsonBody(req);
    const idToken = String(body.idToken || '').trim();
    if (!idToken) throw new HttpError(400, 'MISSING_ID_TOKEN', 'Google idToken is required');
    if (!config.googleClientId) {
      throw new HttpError(503, 'GOOGLE_AUTH_UNCONFIGURED', 'GOOGLE_CLIENT_ID is not configured on this server. Use email sign-in or configure Google OAuth.');
    }

    const verifyResp = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!verifyResp.ok) throw new HttpError(401, 'INVALID_GOOGLE_TOKEN', 'Google ID token verification failed');
    const info = await verifyResp.json();
    if (info.aud !== config.googleClientId) {
      throw new HttpError(401, 'GOOGLE_AUDIENCE_MISMATCH', 'Google token audience does not match this app');
    }
    if (info.email_verified !== 'true') {
      throw new HttpError(401, 'EMAIL_NOT_VERIFIED', 'Google account email must be verified');
    }

    let user = db.one('SELECT * FROM users WHERE google_sub = ? OR email = ?', [info.sub, info.email.toLowerCase()]);
    const now = nowIso();
    if (!user) {
      const id = newId();
      db.run(
        `INSERT INTO users (id, email, full_name, avatar_url, role, auth_provider, google_sub, email_verified, status, last_login_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'USER', 'GOOGLE', ?, 1, 'ACTIVE', ?, ?, ?)`,
        [id, info.email.toLowerCase(), info.name || info.email.split('@')[0], info.picture || null, info.sub, now, now, now]
      );
      user = db.one('SELECT * FROM users WHERE id = ?', [id]);
    } else {
      if (user.status !== 'ACTIVE') throw new HttpError(403, 'ACCOUNT_UNAVAILABLE', `Account is ${user.status}`);
      db.run('UPDATE users SET google_sub = ?, email_verified = 1, last_login_at = ?, updated_at = ? WHERE id = ?', [info.sub, now, now, user.id]);
    }

    const { token, exp } = signJwt({ sub: user.id, role: user.role, email: user.email }, config.jwtSecret);
    return sendJson(res, 200, { user: sanitizeUser(user), accessToken: token, expiresAt: exp });
  }

  // POST /auth/verify-email
  if (pathname === '/auth/verify-email' && method === 'POST') {
    const body = await readJsonBody(req);
    const rawToken = String(body.token || '').trim();
    if (!rawToken) throw new HttpError(400, 'MISSING_TOKEN', 'Verification token is required');
    const tokenHash = sha256Hex(rawToken);
    const user = db.one('SELECT * FROM users WHERE email_verify_token_hash = ?', [tokenHash]);
    if (!user) throw new HttpError(400, 'INVALID_TOKEN', 'Invalid or already used verification token');

    db.run(
      'UPDATE users SET email_verified = 1, email_verify_token_hash = NULL, updated_at = ? WHERE id = ?',
      [nowIso(), user.id]
    );

    const devProfile = db.one('SELECT id FROM developer_profiles WHERE user_id = ?', [user.id]);
    if (devProfile) {
      db.run(
        `UPDATE developer_verifications SET status = 'VERIFIED', verified_at = ? WHERE developer_id = ? AND verification_type = 'EMAIL'`,
        [nowIso(), devProfile.id]
      );
    }

    writeAuditLog(db, {
      actorUserId: user.id,
      actorRole: user.role,
      eventType: 'AUTH_EMAIL_VERIFIED',
      resourceType: 'user',
      resourceId: user.id,
      ipAddress: clientIp(req),
    });

    return sendJson(res, 200, { verified: true, email: user.email });
  }

  // POST /auth/logout
  if (pathname === '/auth/logout' && method === 'POST') {
    const session = auth.requireUser(req);
    db.run('INSERT OR IGNORE INTO revoked_tokens (jti, expires_at) VALUES (?, ?)', [session.jti, session.exp]);
    writeAuditLog(db, {
      actorUserId: session.user.id,
      actorRole: session.user.role,
      eventType: 'AUTH_LOGOUT',
      ipAddress: clientIp(req),
    });
    return sendJson(res, 200, { loggedOut: true });
  }

  // GET /auth/me
  if (pathname === '/auth/me' && method === 'GET') {
    const session = auth.requireUser(req);
    const developerProfile = db.one('SELECT * FROM developer_profiles WHERE user_id = ?', [session.user.id]);
    const adminRow = isAdminRole(session.user.role)
      ? db.one('SELECT role_name, permissions_json, totp_enabled FROM admin_users WHERE user_id = ?', [session.user.id])
      : null;
    return sendJson(res, 200, {
      user: sanitizeUser(session.user),
      developerProfile: developerProfile || null,
      admin: adminRow
        ? { adminRole: adminRow.role_name, permissions: JSON.parse(adminRow.permissions_json || '[]'), totpEnabled: Boolean(adminRow.totp_enabled) }
        : null,
    });
  }

  // DELETE /auth/account (privacy & compliance: account deletion)
  if (pathname === '/auth/account' && method === 'DELETE') {
    const session = auth.requireUser(req);
    const now = nowIso();
    db.run(
      `UPDATE users SET status = 'DELETED', deletion_requested_at = ?, email = ?, full_name = 'Deleted User', password_hash = NULL, updated_at = ? WHERE id = ?`,
      [now, `deleted+${session.user.id}@aerovant.invalid`, now, session.user.id]
    );
    db.run('INSERT OR IGNORE INTO revoked_tokens (jti, expires_at) VALUES (?, ?)', [session.jti, session.exp]);
    writeAuditLog(db, {
      actorUserId: session.user.id,
      actorRole: session.user.role,
      eventType: 'AUTH_ACCOUNT_DELETED',
      resourceType: 'user',
      resourceId: session.user.id,
      ipAddress: clientIp(req),
    });
    return sendJson(res, 200, { deleted: true });
  }

  // POST /auth/data-deletion-request
  if (pathname === '/auth/data-deletion-request' && method === 'POST') {
    const session = auth.requireUser(req);
    const body = await readJsonBody(req);
    db.run('UPDATE users SET deletion_requested_at = ?, updated_at = ? WHERE id = ?', [nowIso(), nowIso(), session.user.id]);
    writeAuditLog(db, {
      actorUserId: session.user.id,
      actorRole: session.user.role,
      eventType: 'PRIVACY_DATA_DELETION_REQUESTED',
      metadata: { reason: String(body.reason || '').slice(0, 500) },
      ipAddress: clientIp(req),
    });
    return sendJson(res, 202, { requested: true, message: 'Data deletion request recorded for compliance review.' });
  }

  return false;
}
