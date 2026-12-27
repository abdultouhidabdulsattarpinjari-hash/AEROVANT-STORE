import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const OFFICIAL_CATEGORIES = [
  ['games', 'Games', 'Action, strategy, puzzle, arcade and multiplayer Android games', 'sports_esports', 'GAME', 1],
  ['education', 'Education', 'Learning, courses, study tools and reference applications', 'school', 'APP', 2],
  ['entertainment', 'Entertainment', 'Streaming, discovery and digital entertainment apps', 'movie', 'APP', 3],
  ['photography', 'Photography', 'Camera, editing, RAW processing and visual capture tools', 'photo_camera', 'APP', 4],
  ['productivity', 'Productivity', 'Notes, tasks, calendars, documents and focus utilities', 'task_alt', 'APP', 5],
  ['business', 'Business', 'Team collaboration, finance, CRM and workplace applications', 'business_center', 'APP', 6],
  ['social-media', 'Social Media', 'Communities, messaging and social networking apps', 'forum', 'APP', 7],
  ['music', 'Music', 'Audio players, synthesizers, podcasts and music production', 'music_note', 'APP', 8],
  ['video', 'Video', 'Video editors, players, recorders and casting apps', 'videocam', 'APP', 9],
  ['tools', 'Tools', 'System utilities, file managers, diagnostics and dev tools', 'build', 'APP', 10],
  ['lifestyle', 'Lifestyle', 'Health, travel, recipes, routines and daily living apps', 'explore', 'APP', 11],
  ['personalization', 'Personalization', 'Launchers, wallpapers, icon packs and widget customization', 'palette', 'APP', 12],
  ['security', 'Security', 'Password managers, authenticators, VPNs and privacy utilities', 'shield', 'APP', 13],
];

export const DEFAULT_SETTINGS = [
  ['upload.max_apk_size_bytes', 524288000, 'Maximum APK/AAB upload size in bytes (default 500 MB)'],
  ['upload.max_icon_size_bytes', 5242880, 'Maximum app icon size in bytes (default 5 MB)'],
  ['upload.max_screenshot_size_bytes', 10485760, 'Maximum screenshot image size in bytes (default 10 MB)'],
  ['upload.max_screenshots_count', 8, 'Maximum number of screenshots per app listing'],
  ['upload.allowed_artifact_types', ['APK', 'AAB'], 'Supported binary package formats'],
  ['security.require_external_malware_scan', true, 'Block publishing until external malware scanner returns CLEAN'],
  ['security.block_mismatched_signing_cert', true, 'Reject version updates signed with a different certificate'],
  ['downloads.signed_url_ttl_seconds', 300, 'Lifetime of short-lived authorized APK download URLs'],
  ['ads.mode', 'test', 'AdMob environment mode; must remain test during development'],
];

export function createSqliteDatabase(sqlitePath) {
  fs.mkdirSync(path.dirname(sqlitePath), { recursive: true });
  const db = new DatabaseSync(sqlitePath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 5000;');

  const schemaSql = fs.readFileSync(path.join(__dirname, 'schema-sqlite.sql'), 'utf8');
  db.exec(schemaSql);

  seedTaxonomyAndSettings(db);

  return {
    dialect: 'sqlite',
    raw: db,
    one(sql, params = []) {
      return db.prepare(sql).get(...params) || null;
    },
    all(sql, params = []) {
      return db.prepare(sql).all(...params);
    },
    run(sql, params = []) {
      return db.prepare(sql).run(...params);
    },
    transaction(fn) {
      db.exec('BEGIN IMMEDIATE;');
      try {
        const result = fn();
        db.exec('COMMIT;');
        return result;
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      }
    },
    getSetting(key, fallback = null) {
      const row = db.prepare('SELECT setting_value FROM system_settings WHERE setting_key = ?').get(key);
      if (!row) return fallback;
      try {
        return JSON.parse(row.setting_value);
      } catch {
        return row.setting_value;
      }
    },
    close() {
      db.close();
    },
  };
}

function seedTaxonomyAndSettings(db) {
  const insertCat = db.prepare(`
    INSERT OR IGNORE INTO categories (id, slug, name, description, icon_name, kind, sort_order, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1)
  `);
  for (const [slug, name, description, iconName, kind, sortOrder] of OFFICIAL_CATEGORIES) {
    // Deterministic UUID-like ID for slug idempotency
    const hash = crypto.createHash('sha256').update(`aerovant:cat:${slug}`).digest('hex');
    const id = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
    insertCat.run(id, slug, name, description, iconName, kind, sortOrder);
  }

  const insertSetting = db.prepare(`
    INSERT OR IGNORE INTO system_settings (setting_key, setting_value, description)
    VALUES (?, ?, ?)
  `);
  for (const [key, value, desc] of DEFAULT_SETTINGS) {
    insertSetting.run(key, JSON.stringify(value), desc);
  }
}

export function newId() {
  return crypto.randomUUID();
}

export function nowIso() {
  return new Date().toISOString();
}
