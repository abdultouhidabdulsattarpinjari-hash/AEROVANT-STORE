import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const BACKEND_ROOT = path.resolve(__dirname, '..');

function loadDotEnv() {
  const envPath = path.join(BACKEND_ROOT, '.env');
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
    if (!(key in process.env)) process.env[key] = val;
  }
}

loadDotEnv();

function resolveSecret(envKey, fallbackName) {
  if (process.env[envKey] && process.env[envKey].length >= 24) {
    return process.env[envKey];
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error(`Missing or weak required secret environment variable: ${envKey} (min 24 chars)`);
  }
  // Ephemeral runtime secret persisted only in gitignored local runtime dir for dev restart continuity
  const secretFile = path.join(BACKEND_ROOT, 'data', `.dev_${fallbackName}`);
  fs.mkdirSync(path.dirname(secretFile), { recursive: true });
  if (fs.existsSync(secretFile)) {
    return fs.readFileSync(secretFile, 'utf8').trim();
  }
  const generated = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(secretFile, generated, { mode: 0o600 });
  return generated;
}

function detectAndroidBuildTools() {
  if (process.env.ANDROID_BUILD_TOOLS_DIR && fs.existsSync(process.env.ANDROID_BUILD_TOOLS_DIR)) {
    return process.env.ANDROID_BUILD_TOOLS_DIR;
  }
  const sdkRoot = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || '/opt/android-sdk';
  const btDir = path.join(sdkRoot, 'build-tools');
  if (!fs.existsSync(btDir)) return null;
  const versions = fs.readdirSync(btDir).filter((v) => /^\d+\.\d+\.\d+/.test(v)).sort().reverse();
  for (const v of versions) {
    const candidate = path.join(btDir, v);
    if (fs.existsSync(path.join(candidate, 'aapt2'))) return candidate;
  }
  return null;
}

export function loadConfig() {
  const isProd = process.env.NODE_ENV === 'production';
  const port = Number.parseInt(process.env.PORT || '4000', 10);
  const host = process.env.HOST || (isProd || process.env.PORT ? '0.0.0.0' : '127.0.0.1');
  const databaseUrl = process.env.DATABASE_URL || '';
  const sqlitePath = path.resolve(BACKEND_ROOT, process.env.SQLITE_PATH || './data/aerovant.db');
  const storageDir = path.resolve(BACKEND_ROOT, process.env.STORAGE_DIR || './storage');
  const corsOrigins = (process.env.CORS_ORIGINS || 'http://localhost:5173,http://localhost:5174,http://127.0.0.1:5173,http://127.0.0.1:5174')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    isProd,
    port,
    host,
    databaseUrl,
    sqlitePath,
    storageDir,
    corsOrigins,
    jwtSecret: resolveSecret('JWT_SECRET', 'jwt_secret'),
    downloadSigningSecret: resolveSecret('DOWNLOAD_SIGNING_SECRET', 'dl_secret'),
    totpEncryptionKey: crypto
      .createHash('sha256')
      .update(resolveSecret('TOTP_ENC_KEY', 'totp_key'))
      .digest(),
    virusTotalApiKey: process.env.VIRUSTOTAL_API_KEY || '',
    clamAvHost: process.env.CLAMAV_HOST || '',
    clamAvPort: Number.parseInt(process.env.CLAMAV_PORT || '3310', 10),
    androidBuildToolsDir: detectAndroidBuildTools(),
    googleClientId: process.env.GOOGLE_CLIENT_ID || '',
    admobMode: process.env.ADMOB_MODE || 'test',
  };
}
