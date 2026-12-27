import crypto from 'node:crypto';

export function signDownloadToken({ downloadId, versionId, expectedSha256, ttlSeconds }, secret) {
  const expiresAt = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = `${downloadId}.${versionId}.${expectedSha256}.${expiresAt}`;
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return {
    token: `${expiresAt}.${sig}`,
    expiresAtIso: new Date(expiresAt * 1000).toISOString(),
  };
}

export function verifyDownloadToken({ downloadId, versionId, expectedSha256, token }, secret) {
  if (!token || typeof token !== 'string') return false;
  const dot = token.indexOf('.');
  if (dot === -1) return false;
  const expStr = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expiresAt = Number.parseInt(expStr, 10);
  if (!Number.isFinite(expiresAt) || expiresAt < Math.floor(Date.now() / 1000)) return false;

  const payload = `${downloadId}.${versionId}.${expectedSha256}.${expiresAt}`;
  const expectedSig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
