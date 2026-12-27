-- AEROVANT Store - SQLite schema matching PostgreSQL migrations/001_initial_schema.sql
-- Enables zero-external-dependency local development & automated integration tests on Node 22.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT,
  full_name TEXT NOT NULL,
  avatar_url TEXT,
  role TEXT NOT NULL DEFAULT 'USER' CHECK (role IN ('USER','DEVELOPER','ADMIN','SUPER_ADMIN','REVIEWER')),
  auth_provider TEXT NOT NULL DEFAULT 'EMAIL' CHECK (auth_provider IN ('EMAIL','GOOGLE')),
  google_sub TEXT UNIQUE,
  email_verified INTEGER NOT NULL DEFAULT 0,
  email_verify_token_hash TEXT,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','SUSPENDED','DELETED')),
  deletion_requested_at TEXT,
  last_login_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS developer_profiles (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  developer_name TEXT NOT NULL UNIQUE,
  account_type TEXT NOT NULL CHECK (account_type IN ('INDIVIDUAL','ORGANIZATION')),
  organization_name TEXT,
  website_url TEXT,
  support_email TEXT NOT NULL,
  phone_number TEXT,
  phone_verified INTEGER NOT NULL DEFAULT 0,
  bio TEXT,
  country_code TEXT,
  agreement_accepted INTEGER NOT NULL DEFAULT 0 CHECK (agreement_accepted = 1),
  agreement_accepted_at TEXT,
  agreement_version TEXT NOT NULL DEFAULT '1.0',
  verification_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (verification_status IN ('PENDING','UNDER_REVIEW','VERIFIED','REJECTED','SUSPENDED')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS developer_verifications (
  id TEXT PRIMARY KEY,
  developer_id TEXT NOT NULL REFERENCES developer_profiles(id) ON DELETE CASCADE,
  verification_type TEXT NOT NULL CHECK (verification_type IN ('EMAIL','PHONE','IDENTITY','OWNERSHIP','ORGANIZATION')),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','VERIFIED','REJECTED')),
  evidence_ref TEXT,
  token_hash TEXT,
  reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  reviewer_notes TEXT,
  verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  description TEXT,
  icon_name TEXT,
  kind TEXT NOT NULL DEFAULT 'APP' CHECK (kind IN ('APP','GAME')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS apps (
  id TEXT PRIMARY KEY,
  developer_id TEXT NOT NULL REFERENCES developer_profiles(id) ON DELETE RESTRICT,
  package_name TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  short_description TEXT,
  description TEXT NOT NULL,
  category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  app_type TEXT NOT NULL DEFAULT 'APP' CHECK (app_type IN ('APP','GAME')),
  privacy_policy_url TEXT NOT NULL,
  content_rating TEXT NOT NULL DEFAULT 'EVERYONE',
  icon_url TEXT,
  banner_url TEXT,
  current_version_id TEXT,
  current_version_name TEXT,
  current_version_code INTEGER,
  approval_status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (approval_status IN (
    'DRAFT','SUBMITTED','UNDER_REVIEW','APPROVED','PUBLISHED',
    'REJECTED','SUSPENDED','REMOVED','UPDATE_UNDER_REVIEW'
  )),
  security_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (security_status IN (
    'PENDING','LOCAL_CHECKS_PASSED','PENDING_EXTERNAL_SCAN','PASSED','FLAGGED','BLOCKED'
  )),
  is_featured INTEGER NOT NULL DEFAULT 0,
  is_trending INTEGER NOT NULL DEFAULT 0,
  download_count INTEGER NOT NULL DEFAULT 0,
  average_rating REAL NOT NULL DEFAULT 0.0,
  rating_count INTEGER NOT NULL DEFAULT 0,
  published_at TEXT,
  suspended_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS app_versions (
  id TEXT PRIMARY KEY,
  app_id TEXT NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  version_name TEXT NOT NULL,
  version_code INTEGER NOT NULL CHECK (version_code > 0),
  artifact_type TEXT NOT NULL DEFAULT 'APK' CHECK (artifact_type IN ('APK','AAB')),
  is_directly_installable INTEGER NOT NULL DEFAULT 1,
  storage_key TEXT NOT NULL,
  file_name TEXT NOT NULL,
  file_size_bytes INTEGER NOT NULL CHECK (file_size_bytes > 0),
  sha256_checksum TEXT NOT NULL,
  signing_cert_sha256 TEXT,
  min_android_sdk INTEGER NOT NULL DEFAULT 24,
  target_android_sdk INTEGER,
  supported_abis TEXT NOT NULL DEFAULT '["arm64-v8a"]',
  declared_permissions TEXT NOT NULL DEFAULT '[]',
  extracted_permissions TEXT NOT NULL DEFAULT '[]',
  changelog TEXT,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN (
    'DRAFT','SUBMITTED','UNDER_REVIEW','APPROVED','PUBLISHED',
    'REJECTED','SUSPENDED','REMOVED','SUPERSEDED'
  )),
  security_status TEXT NOT NULL DEFAULT 'PENDING',
  approved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  approved_at TEXT,
  published_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (app_id, version_code)
);

CREATE TABLE IF NOT EXISTS app_assets (
  id TEXT PRIMARY KEY,
  app_id TEXT NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  asset_type TEXT NOT NULL CHECK (asset_type IN ('ICON','BANNER','SCREENSHOT','PROMO_VIDEO')),
  storage_key TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size_bytes INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS app_submissions (
  id TEXT PRIMARY KEY,
  app_id TEXT NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  version_id TEXT NOT NULL REFERENCES app_versions(id) ON DELETE CASCADE,
  developer_id TEXT NOT NULL REFERENCES developer_profiles(id) ON DELETE RESTRICT,
  submission_type TEXT NOT NULL CHECK (submission_type IN ('INITIAL_RELEASE','VERSION_UPDATE')),
  status TEXT NOT NULL DEFAULT 'SUBMITTED' CHECK (status IN (
    'SUBMITTED','UNDER_REVIEW','APPROVED','PUBLISHED','REJECTED','SUSPENDED'
  )),
  developer_notes TEXT,
  reviewer_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  reviewer_notes TEXT,
  rejection_reason TEXT,
  submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
  reviewed_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS security_scans (
  id TEXT PRIMARY KEY,
  version_id TEXT NOT NULL REFERENCES app_versions(id) ON DELETE CASCADE,
  app_id TEXT NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  file_type_valid INTEGER NOT NULL DEFAULT 0,
  file_size_valid INTEGER NOT NULL DEFAULT 0,
  structure_valid INTEGER NOT NULL DEFAULT 0,
  manifest_valid INTEGER NOT NULL DEFAULT 0,
  package_name_extracted TEXT,
  version_name_extracted TEXT,
  version_code_extracted INTEGER,
  signing_cert_sha256 TEXT,
  cert_matches_previous INTEGER,
  sha256_checksum TEXT NOT NULL,
  suspicious_permissions TEXT NOT NULL DEFAULT '[]',
  malware_scanner TEXT NOT NULL DEFAULT 'NONE_CONFIGURED',
  malware_status TEXT NOT NULL DEFAULT 'PENDING_EXTERNAL_SCAN' CHECK (malware_status IN (
    'PENDING_EXTERNAL_SCAN','SCANNING','CLEAN','MALICIOUS','ERROR'
  )),
  overall_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (overall_status IN (
    'PENDING','LOCAL_CHECKS_PASSED','PENDING_EXTERNAL_SCAN','PASSED','FLAGGED','BLOCKED'
  )),
  findings_json TEXT NOT NULL DEFAULT '[]',
  scanned_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS app_ratings (
  id TEXT PRIMARY KEY,
  app_id TEXT NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  verified_download INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (app_id, user_id)
);

CREATE TABLE IF NOT EXISTS app_reviews (
  id TEXT PRIMARY KEY,
  app_id TEXT NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating_id TEXT REFERENCES app_ratings(id) ON DELETE SET NULL,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  title TEXT,
  body TEXT NOT NULL,
  verified_download INTEGER NOT NULL DEFAULT 0,
  developer_reply TEXT,
  developer_replied_at TEXT,
  moderation_status TEXT NOT NULL DEFAULT 'PUBLISHED' CHECK (moderation_status IN ('PUBLISHED','FLAGGED','HIDDEN','REMOVED')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (app_id, user_id)
);

CREATE TABLE IF NOT EXISTS app_downloads (
  id TEXT PRIMARY KEY,
  app_id TEXT NOT NULL REFERENCES apps(id) ON DELETE RESTRICT,
  version_id TEXT NOT NULL REFERENCES app_versions(id) ON DELETE RESTRICT,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'INITIATED' CHECK (status IN ('INITIATED','IN_PROGRESS','COMPLETED','FAILED','CANCELLED')),
  expected_sha256 TEXT NOT NULL,
  bytes_served INTEGER NOT NULL DEFAULT 0,
  total_bytes INTEGER NOT NULL,
  token_expires_at TEXT NOT NULL,
  client_android_sdk INTEGER,
  ip_hash TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS download_events (
  id TEXT PRIMARY KEY,
  download_id TEXT NOT NULL REFERENCES app_downloads(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (event_type IN (
    'CREATED','RANGE_REQUEST','COMPLETED','FAILED','CANCELLED','CHECKSUM_VERIFIED','CHECKSUM_FAILED'
  )),
  bytes_transferred INTEGER NOT NULL DEFAULT 0,
  detail TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS wishlists (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  app_id TEXT NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, app_id)
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN (
    'APP_RELEASE','APP_APPROVED','APP_REJECTED','APP_SUSPENDED',
    'NEW_VERSION','UPDATE_AVAILABLE','DOWNLOAD_COMPLETE',
    'SECURITY_WARNING','DEVELOPER_VERIFIED','DEVELOPER_REJECTED','SYSTEM'
  )),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  related_app_id TEXT REFERENCES apps(id) ON DELETE SET NULL,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS app_reports (
  id TEXT PRIMARY KEY,
  reporter_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('APP','REVIEW','DEVELOPER','COPYRIGHT')),
  app_id TEXT REFERENCES apps(id) ON DELETE CASCADE,
  review_id TEXT REFERENCES app_reviews(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  details TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','INVESTIGATING','RESOLVED','DISMISSED')),
  resolved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  resolution_notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  resolved_at TEXT
);

CREATE TABLE IF NOT EXISTS admin_users (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  role_name TEXT NOT NULL CHECK (role_name IN ('SUPER_ADMIN','APP_REVIEWER','SECURITY_ANALYST','MODERATOR')),
  permissions_json TEXT NOT NULL DEFAULT '[]',
  totp_secret_enc TEXT NOT NULL,
  totp_enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS admin_actions (
  id TEXT PRIMARY KEY,
  admin_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  action_type TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  previous_state TEXT,
  new_state TEXT,
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  actor_role TEXT,
  event_type TEXT NOT NULL,
  resource_type TEXT,
  resource_id TEXT,
  ip_address TEXT,
  user_agent TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS system_settings (
  setting_key TEXT PRIMARY KEY,
  setting_value TEXT NOT NULL,
  description TEXT,
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS store_banners (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  subtitle TEXT,
  app_id TEXT REFERENCES apps(id) ON DELETE SET NULL,
  image_url TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS revoked_tokens (
  jti TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
CREATE INDEX IF NOT EXISTS idx_apps_status ON apps(approval_status);
CREATE INDEX IF NOT EXISTS idx_apps_category ON apps(category_id);
CREATE INDEX IF NOT EXISTS idx_apps_developer ON apps(developer_id);
CREATE INDEX IF NOT EXISTS idx_versions_app ON app_versions(app_id, status);
CREATE INDEX IF NOT EXISTS idx_submissions_status ON app_submissions(status, submitted_at);
CREATE INDEX IF NOT EXISTS idx_reviews_app ON app_reviews(app_id, moderation_status, created_at);
CREATE INDEX IF NOT EXISTS idx_downloads_user ON app_downloads(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read, created_at);
CREATE INDEX IF NOT EXISTS idx_audit_event ON audit_logs(event_type, created_at);
CREATE INDEX IF NOT EXISTS idx_admin_actions_target ON admin_actions(target_type, target_id, created_at);
