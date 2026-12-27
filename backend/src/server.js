import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { loadConfig } from './config.js';
import { createSqliteDatabase } from './db.js';
import { HttpError, clientIp, sendJson } from './httpUtils.js';
import { handleAdminRoutes } from './routes/admin.js';
import { handleAuthRoutes } from './routes/auth.js';
import { handleDeveloperRoutes } from './routes/developer.js';
import { handleDownloadRoutes } from './routes/downloads.js';
import { handleStoreRoutes } from './routes/store.js';
import { isAdminRole, verifyJwt } from './security/auth.js';
import { createRateLimiter } from './security/rateLimiter.js';
import { StorageService } from './storage/storageService.js';

export function createAerovantServer(customConfig = null) {
  const config = customConfig || loadConfig();
  const db = createSqliteDatabase(config.sqlitePath);
  const storage = new StorageService(config.storageDir);
  const globalLimiter = createRateLimiter({ windowMs: 60_000, max: 300 });
  const authLimiter = createRateLimiter({ windowMs: 60_000, max: 30 });

  function extractBearer(req) {
    const hdr = req.headers.authorization || '';
    if (!hdr.startsWith('Bearer ')) return null;
    return hdr.slice(7).trim();
  }

  const auth = {
    optionalUser(req) {
      const token = extractBearer(req);
      if (!token) return null;
      const payload = verifyJwt(token, config.jwtSecret);
      if (!payload || !payload.sub) return null;
      const revoked = db.one('SELECT jti FROM revoked_tokens WHERE jti = ?', [payload.jti]);
      if (revoked) return null;
      const user = db.one('SELECT * FROM users WHERE id = ? AND status = ?', [payload.sub, 'ACTIVE']);
      if (!user) return null;
      return { user, jti: payload.jti, exp: payload.exp };
    },
    requireUser(req) {
      const session = auth.optionalUser(req);
      if (!session) throw new HttpError(401, 'UNAUTHORIZED', 'Valid authentication token required');
      return session;
    },
    requireAdmin(req) {
      const session = auth.requireUser(req);
      if (!isAdminRole(session.user.role)) {
        throw new HttpError(403, 'ADMIN_REQUIRED', 'Administrator privileges are required');
      }
      return session;
    },
  };

  function corsHeaders(req) {
    const origin = req.headers.origin;
    const allowed = origin && config.corsOrigins.includes(origin) ? origin : config.corsOrigins[0] || '*';
    return {
      'Access-Control-Allow-Origin': allowed,
      'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type,Authorization,Range',
      'Access-Control-Expose-Headers': 'Content-Range,Accept-Ranges,Content-Length,X-Aerovant-SHA256',
      Vary: 'Origin',
    };
  }

  const server = http.createServer(async (req, res) => {
    const cors = corsHeaders(req);
    for (const [k, v] of Object.entries(cors)) res.setHeader(k, v);

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      return res.end();
    }

    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const pathname = url.pathname.replace(/\/+$/, '') || '/';
      const method = (req.method || 'GET').toUpperCase();
      const ip = clientIp(req);

      const limiter = pathname.startsWith('/auth/') ? authLimiter : globalLimiter;
      const limitCheck = limiter.check(ip);
      if (!limitCheck.allowed) {
        return sendJson(res, 429, { error: { code: 'RATE_LIMITED', message: 'Too many requests' } }, { 'Retry-After': String(limitCheck.retryAfterSec) });
      }

      if (pathname === '/health' && method === 'GET') {
        return sendJson(res, 200, {
          status: 'ok',
          service: 'AEROVANT Store API',
          database: db.dialect,
          androidSdkToolsDetected: Boolean(config.androidBuildToolsDir),
          admobMode: config.admobMode,
          timestamp: new Date().toISOString(),
        });
      }

      const ctx = { req, res, pathname, method, searchParams: url.searchParams, db, config, storage, auth };

      if ((await handleAuthRoutes(ctx)) !== false) return;
      if ((await handleDeveloperRoutes(ctx)) !== false) return;
      if ((await handleStoreRoutes(ctx)) !== false) return;
      if ((await handleDownloadRoutes(ctx)) !== false) return;
      if ((await handleAdminRoutes(ctx)) !== false) return;

      throw new HttpError(404, 'NOT_FOUND', `Route not found: ${method} ${pathname}`);
    } catch (err) {
      if (res.headersSent) {
        res.end();
        return;
      }
      if (err instanceof HttpError) {
        return sendJson(res, err.status, {
          error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) },
        });
      }
      console.error('[AEROVANT API ERROR]', err);
      return sendJson(res, 500, {
        error: { code: 'INTERNAL_ERROR', message: 'An unexpected server error occurred' },
      });
    }
  });

  return { server, db, storage, config };
}

// Start server only when executed directly
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { server, config } = createAerovantServer();
  server.listen(config.port, config.host, () => {
    console.log(`AEROVANT Store API running at http://${config.host}:${config.port}`);
    console.log(`Android SDK build-tools: ${config.androidBuildToolsDir || 'not detected'}`);
    console.log(`AdMob mode: ${config.admobMode}`);
  });
}
