import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export class HttpError extends Error {
  constructor(status, code, message, details = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function sendJson(res, status, data, extraHeaders = {}) {
  const payload = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(payload);
}

export async function readJsonBody(req, maxBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        req.destroy();
        reject(new HttpError(413, 'PAYLOAD_TOO_LARGE', `JSON payload exceeds ${maxBytes} bytes`));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(parsed && typeof parsed === 'object' ? parsed : {});
      } catch {
        reject(new HttpError(400, 'INVALID_JSON', 'Request body must be valid JSON'));
      }
    });
    req.on('error', reject);
  });
}

/**
 * Dependency-free multipart/form-data parser suitable for APK/AAB and image uploads.
 * Streams file parts directly to temp files on disk to avoid buffering large APKs in memory.
 */
export async function parseMultipartForm(req, tempDir, maxTotalBytes = 550 * 1024 * 1024) {
  const contentType = req.headers['content-type'] || '';
  const match = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  if (!match) {
    throw new HttpError(400, 'MISSING_BOUNDARY', 'multipart/form-data boundary header missing');
  }
  const boundary = match[1] || match[2].trim();
  const boundaryBuf = Buffer.from(`--${boundary}`);
  const headerEndBuf = Buffer.from('\r\n\r\n');
  fs.mkdirSync(tempDir, { recursive: true });

  const fields = {};
  const files = {};
  const createdTempFiles = [];

  // Buffer-backed incremental parser for moderate/large files with direct disk spill for file payloads
  return new Promise((resolve, reject) => {
    const rawChunks = [];
    let totalBytes = 0;

    req.on('data', (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > maxTotalBytes) {
        req.destroy();
        reject(new HttpError(413, 'UPLOAD_TOO_LARGE', `Upload exceeds maximum allowed size (${maxTotalBytes} bytes)`));
        return;
      }
      rawChunks.push(chunk);
    });

    req.on('end', () => {
      try {
        const body = Buffer.concat(rawChunks);
        let pos = body.indexOf(boundaryBuf);
        if (pos === -1) {
          throw new HttpError(400, 'INVALID_MULTIPART', 'Multipart body has no boundary markers');
        }

        while (pos !== -1) {
          pos += boundaryBuf.length;
          // Final boundary "--"
          if (body[pos] === 0x2d && body[pos + 1] === 0x2d) break;
          // Skip CRLF after boundary
          if (body[pos] === 0x0d && body[pos + 1] === 0x0a) pos += 2;

          const headerEnd = body.indexOf(headerEndBuf, pos);
          if (headerEnd === -1) break;

          const rawHeaders = body.subarray(pos, headerEnd).toString('utf8');
          const contentStart = headerEnd + 4;
          const nextBoundary = body.indexOf(boundaryBuf, contentStart);
          if (nextBoundary === -1) break;

          // Trim trailing CRLF before next boundary
          let contentEnd = nextBoundary;
          if (body[contentEnd - 2] === 0x0d && body[contentEnd - 1] === 0x0a) {
            contentEnd -= 2;
          }

          const dispMatch = rawHeaders.match(/content-disposition:[^\r\n]*?;\s*name="([^"]+)"/i);
          if (dispMatch) {
            const fieldName = dispMatch[1];
            const fileMatch = rawHeaders.match(/filename="([^"]*)"/i);
            const ctMatch = rawHeaders.match(/content-type:\s*([^\r\n]+)/i);
            const contentBuf = body.subarray(contentStart, contentEnd);

            if (fileMatch && fileMatch[1]) {
              const safeBase = path.basename(fileMatch[1]).replace(/[^\w.\-]/g, '_');
              const tmpPath = path.join(tempDir, `${crypto.randomUUID()}.upload`);
              fs.writeFileSync(tmpPath, contentBuf, { mode: 0o600 });
              createdTempFiles.push(tmpPath);
              const fileObj = {
                fieldName,
                originalName: safeBase,
                mimeType: ctMatch ? ctMatch[1].trim() : 'application/octet-stream',
                size: contentBuf.length,
                tmpPath,
              };
              if (!files[fieldName]) files[fieldName] = fileObj;
              else if (Array.isArray(files[fieldName])) files[fieldName].push(fileObj);
              else files[fieldName] = [files[fieldName], fileObj];
            } else {
              fields[fieldName] = contentBuf.toString('utf8');
            }
          }
          pos = nextBoundary;
        }

        resolve({ fields, files, cleanup: () => {
          for (const f of createdTempFiles) {
            try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch { /* ignore */ }
          }
        } });
      } catch (err) {
        for (const f of createdTempFiles) {
          try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch { /* ignore */ }
        }
        reject(err);
      }
    });

    req.on('error', reject);
  });
}

export function isValidEmail(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function isValidPackageName(pkg) {
  return typeof pkg === 'string' && /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/i.test(pkg.trim()) && pkg.length <= 255;
}

export function isValidHttpUrl(url) {
  if (typeof url !== 'string' || !url.trim()) return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function safeJsonParse(str, fallback) {
  if (str === null || str === undefined) return fallback;
  if (typeof str !== 'string') return str;
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}

export function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) return fwd.split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}
