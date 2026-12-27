import { loadConfig } from '../src/config.js';
import { createSqliteDatabase, newId, nowIso } from '../src/db.js';
import { encryptSecret, generateTotpSecret, hashPassword } from '../src/security/auth.js';

// Provision an admin account securely from environment variables — NO hardcoded passwords or secrets.
const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD || '';
const fullName = (process.env.ADMIN_FULL_NAME || 'AEROVANT Administrator').trim();

if (!email || !password || password.length < 12) {
  console.error('Usage: ADMIN_EMAIL=admin@yourdomain.com ADMIN_PASSWORD=<12+ chars> node scripts/create-admin.js');
  process.exit(1);
}

const config = loadConfig();
const db = createSqliteDatabase(config.sqlitePath);
const existing = db.one('SELECT id FROM users WHERE email = ?', [email]);
if (existing) {
  console.error(`Account ${email} already exists.`);
  db.close();
  process.exit(1);
}

const userId = newId();
const adminId = newId();
const totpSecret = generateTotpSecret();
const now = nowIso();

db.transaction(() => {
  db.run(
    `INSERT INTO users (id, email, password_hash, full_name, role, auth_provider, email_verified, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'SUPER_ADMIN', 'EMAIL', 1, 'ACTIVE', ?, ?)`,
    [userId, email, hashPassword(password), fullName, now, now]
  );
  db.run(
    `INSERT INTO admin_users (id, user_id, role_name, permissions_json, totp_secret_enc, totp_enabled, created_at, updated_at)
     VALUES (?, ?, 'SUPER_ADMIN', ?, ?, 1, ?, ?)`,
    [adminId, userId, JSON.stringify(['*']), encryptSecret(totpSecret, config.totpEncryptionKey), now, now]
  );
});

db.close();
console.log(`Admin account created for ${email} (role: SUPER_ADMIN).`);
console.log(`Save this TOTP 2FA secret in your authenticator app (shown ONCE):`);
console.log(`otpauth://totp/AEROVANT:${encodeURIComponent(email)}?secret=${totpSecret}&issuer=AEROVANT`);
