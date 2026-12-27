-- AEROVANT Store - PostgreSQL Initial Schema (Production / Supabase)
-- Implements all 20 required marketplace entities with foreign keys, constraints, and indexes.

BEGIN;

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. users
CREATE TABLE IF NOT EXISTS users (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email             VARCHAR(320) NOT NULL UNIQUE,
  password_hash     TEXT,
  full_name         VARCHAR(150) NOT NULL,
  avatar_url        TEXT,
  role              VARCHAR(32) NOT NULL DEFAULT 'USER'
                    CHECK (role IN ('USER', 'DEVELOPER', 'ADMIN', 'SUPER_ADMIN', 'REVIEWER')),
  auth_provider     VARCHAR(32) NOT NULL DEFAULT 'EMAIL'
                    CHECK (auth_provider IN ('EMAIL', 'GOOGLE')),
  google_sub        VARCHAR(255) UNIQUE,
  email_verified    BOOLEAN NOT NULL DEFAULT FALSE,
  email_verify_token_hash TEXT,
  status            VARCHAR(24) NOT NULL DEFAULT 'ACTIVE'
                    CHECK (status IN ('ACTIVE', 'SUSPENDED', 'DELETED')),
  deletion_requested_at TIMESTAMPTZ,
  last_login_at     TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
CREATE INDEX IF NOT EXISTS idx_users_status ON users(status);

-- 2. developer_profiles
CREATE TABLE IF NOT EXISTS developer_profiles (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  developer_name    VARCHAR(120) NOT NULL UNIQUE,
  account_type      VARCHAR(24) NOT NULL CHECK (account_type IN ('INDIVIDUAL', 'ORGANIZATION')),
  organization_name VARCHAR(200),
  website_url       TEXT,
  support_email     VARCHAR(320) NOT NULL,
  phone_number      VARCHAR(40),
  phone_verified    BOOLEAN NOT NULL DEFAULT FALSE,
  bio               TEXT,
  country_code      CHAR(2),
  agreement_accepted BOOLEAN NOT NULL DEFAULT FALSE CHECK (agreement_accepted = TRUE),
  agreement_accepted_at TIMESTAMPTZ,
  agreement_version VARCHAR(32) NOT NULL DEFAULT '1.0',
  verification_status VARCHAR(32) NOT NULL DEFAULT 'PENDING'
                    CHECK (verification_status IN ('PENDING', 'UNDER_REVIEW', 'VERIFIED', 'REJECTED', 'SUSPENDED')),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_dev_profiles_status ON developer_profiles(verification_status);

-- 3. developer_verifications
CREATE TABLE IF NOT EXISTS developer_verifications (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  developer_id      UUID NOT NULL REFERENCES developer_profiles(id) ON DELETE CASCADE,
  verification_type VARCHAR(40) NOT NULL
                    CHECK (verification_type IN ('EMAIL', 'PHONE', 'IDENTITY', 'OWNERSHIP', 'ORGANIZATION')),
  status            VARCHAR(24) NOT NULL DEFAULT 'PENDING'
                    CHECK (status IN ('PENDING', 'VERIFIED', 'REJECTED')),
  evidence_ref      TEXT,
  token_hash        TEXT,
  reviewed_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewer_notes    TEXT,
  verified_at       TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_dev_verif_dev_id ON developer_verifications(developer_id);

-- 4. categories
CREATE TABLE IF NOT EXISTS categories (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug              VARCHAR(64) NOT NULL UNIQUE,
  name              VARCHAR(80) NOT NULL UNIQUE,
  description       TEXT,
  icon_name         VARCHAR(64),
  kind              VARCHAR(16) NOT NULL DEFAULT 'APP' CHECK (kind IN ('APP', 'GAME')),
  sort_order        INTEGER NOT NULL DEFAULT 0,
  is_active         BOOLEAN NOT NULL DEFAULT TRUE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. apps
CREATE TABLE IF NOT EXISTS apps (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  developer_id      UUID NOT NULL REFERENCES developer_profiles(id) ON DELETE RESTRICT,
  package_name      VARCHAR(255) NOT NULL UNIQUE,
  name              VARCHAR(120) NOT NULL,
  short_description VARCHAR(240),
  description       TEXT NOT NULL,
  category_id       UUID NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  app_type          VARCHAR(16) NOT NULL DEFAULT 'APP' CHECK (app_type IN ('APP', 'GAME')),
  privacy_policy_url TEXT NOT NULL,
  content_rating    VARCHAR(32) NOT NULL DEFAULT 'EVERYONE',
  icon_url          TEXT,
  banner_url        TEXT,
  current_version_id UUID,
  current_version_name VARCHAR(64),
  current_version_code INTEGER,
  approval_status   VARCHAR(32) NOT NULL DEFAULT 'DRAFT'
                    CHECK (approval_status IN (
                      'DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'PUBLISHED',
                      'REJECTED', 'SUSPENDED', 'REMOVED', 'UPDATE_UNDER_REVIEW'
                    )),
  security_status   VARCHAR(32) NOT NULL DEFAULT 'PENDING'
                    CHECK (security_status IN (
                      'PENDING', 'LOCAL_CHECKS_PASSED', 'PENDING_EXTERNAL_SCAN',
                      'PASSED', 'FLAGGED', 'BLOCKED'
                    )),
  is_featured       BOOLEAN NOT NULL DEFAULT FALSE,
  is_trending       BOOLEAN NOT NULL DEFAULT FALSE,
  download_count    BIGINT NOT NULL DEFAULT 0,
  average_rating    NUMERIC(3,2) NOT NULL DEFAULT 0.00,
  rating_count      INTEGER NOT NULL DEFAULT 0,
  published_at      TIMESTAMPTZ,
  suspended_reason  TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_apps_status ON apps(approval_status);
CREATE INDEX IF NOT EXISTS idx_apps_category ON apps(category_id);
CREATE INDEX IF NOT EXISTS idx_apps_developer ON apps(developer_id);
CREATE INDEX IF NOT EXISTS idx_apps_discovery ON apps(approval_status, app_type, download_count DESC, published_at DESC);

-- 6. app_versions
CREATE TABLE IF NOT EXISTS app_versions (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  app_id            UUID NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  version_name      VARCHAR(64) NOT NULL,
  version_code      INTEGER NOT NULL CHECK (version_code > 0),
  artifact_type     VARCHAR(8) NOT NULL DEFAULT 'APK' CHECK (artifact_type IN ('APK', 'AAB')),
  is_directly_installable BOOLEAN NOT NULL DEFAULT TRUE,
  storage_key       TEXT NOT NULL,
  file_name         VARCHAR(255) NOT NULL,
  file_size_bytes   BIGINT NOT NULL CHECK (file_size_bytes > 0),
  sha256_checksum   CHAR(64) NOT NULL,
  signing_cert_sha256 VARCHAR(128),
  min_android_sdk   INTEGER NOT NULL DEFAULT 24,
  target_android_sdk INTEGER,
  supported_abis    TEXT[] NOT NULL DEFAULT ARRAY['arm64-v8a'],
  declared_permissions JSONB NOT NULL DEFAULT '[]'::jsonb,
  extracted_permissions JSONB NOT NULL DEFAULT '[]'::jsonb,
  changelog         TEXT,
  status            VARCHAR(32) NOT NULL DEFAULT 'DRAFT'
                    CHECK (status IN (
                      'DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'PUBLISHED',
                      'REJECTED', 'SUSPENDED', 'REMOVED', 'SUPERSEDED'
                    )),
  security_status   VARCHAR(32) NOT NULL DEFAULT 'PENDING',
  approved_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  approved_at       TIMESTAMPTZ,
  published_at      TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (app_id, version_code)
);
CREATE INDEX IF NOT EXISTS idx_app_versions_app_status ON app_versions(app_id, status);

ALTER TABLE apps
  DROP CONSTRAINT IF EXISTS fk_apps_current_version,
  ADD CONSTRAINT fk_apps_current_version
  FOREIGN KEY (current_version_id) REFERENCES app_versions(id) ON DELETE SET NULL;

-- 7. app_assets
CREATE TABLE IF NOT EXISTS app_assets (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  app_id            UUID NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  asset_type        VARCHAR(24) NOT NULL CHECK (asset_type IN ('ICON', 'BANNER', 'SCREENSHOT', 'PROMO_VIDEO')),
  storage_key       TEXT NOT NULL,
  mime_type         VARCHAR(80) NOT NULL,
  file_size_bytes   BIGINT NOT NULL,
  width             INTEGER,
  height            INTEGER,
  sort_order        INTEGER NOT NULL DEFAULT 0,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_app_assets_app ON app_assets(app_id, asset_type, sort_order);

-- 8. app_submissions
CREATE TABLE IF NOT EXISTS app_submissions (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  app_id            UUID NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  version_id        UUID NOT NULL REFERENCES app_versions(id) ON DELETE CASCADE,
  developer_id      UUID NOT NULL REFERENCES developer_profiles(id) ON DELETE RESTRICT,
  submission_type   VARCHAR(24) NOT NULL CHECK (submission_type IN ('INITIAL_RELEASE', 'VERSION_UPDATE')),
  status            VARCHAR(32) NOT NULL DEFAULT 'SUBMITTED'
                    CHECK (status IN (
                      'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'PUBLISHED', 'REJECTED', 'SUSPENDED'
                    )),
  developer_notes   TEXT,
  reviewer_id       UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewer_notes    TEXT,
  rejection_reason  TEXT,
  submitted_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at       TIMESTAMPTZ,
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_submissions_status ON app_submissions(status, submitted_at);

-- 9. security_scans
CREATE TABLE IF NOT EXISTS security_scans (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  version_id        UUID NOT NULL REFERENCES app_versions(id) ON DELETE CASCADE,
  app_id            UUID NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  file_type_valid   BOOLEAN NOT NULL DEFAULT FALSE,
  file_size_valid   BOOLEAN NOT NULL DEFAULT FALSE,
  structure_valid   BOOLEAN NOT NULL DEFAULT FALSE,
  manifest_valid    BOOLEAN NOT NULL DEFAULT FALSE,
  package_name_extracted VARCHAR(255),
  version_name_extracted VARCHAR(64),
  version_code_extracted INTEGER,
  signing_cert_sha256 VARCHAR(128),
  cert_matches_previous BOOLEAN,
  sha256_checksum   CHAR(64) NOT NULL,
  suspicious_permissions JSONB NOT NULL DEFAULT '[]'::jsonb,
  malware_scanner   VARCHAR(64) NOT NULL DEFAULT 'NONE_CONFIGURED',
  malware_status    VARCHAR(32) NOT NULL DEFAULT 'PENDING_EXTERNAL_SCAN'
                    CHECK (malware_status IN ('PENDING_EXTERNAL_SCAN', 'SCANNING', 'CLEAN', 'MALICIOUS', 'ERROR')),
  overall_status    VARCHAR(32) NOT NULL DEFAULT 'PENDING'
                    CHECK (overall_status IN ('PENDING', 'LOCAL_CHECKS_PASSED', 'PENDING_EXTERNAL_SCAN', 'PASSED', 'FLAGGED', 'BLOCKED')),
  findings_json     JSONB NOT NULL DEFAULT '[]'::jsonb,
  scanned_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_security_scans_version ON security_scans(version_id);

-- 10. app_ratings
CREATE TABLE IF NOT EXISTS app_ratings (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  app_id            UUID NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  user_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating            SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  verified_download BOOLEAN NOT NULL DEFAULT FALSE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (app_id, user_id)
);

-- 11. app_reviews
CREATE TABLE IF NOT EXISTS app_reviews (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  app_id            UUID NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  user_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating_id         UUID REFERENCES app_ratings(id) ON DELETE SET NULL,
  rating            SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  title             VARCHAR(120),
  body              TEXT NOT NULL,
  verified_download BOOLEAN NOT NULL DEFAULT FALSE,
  developer_reply   TEXT,
  developer_replied_at TIMESTAMPTZ,
  moderation_status VARCHAR(24) NOT NULL DEFAULT 'PUBLISHED'
                    CHECK (moderation_status IN ('PUBLISHED', 'FLAGGED', 'HIDDEN', 'REMOVED')),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (app_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_reviews_app_status ON app_reviews(app_id, moderation_status, created_at DESC);

-- 12. app_downloads
CREATE TABLE IF NOT EXISTS app_downloads (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  app_id            UUID NOT NULL REFERENCES apps(id) ON DELETE RESTRICT,
  version_id        UUID NOT NULL REFERENCES app_versions(id) ON DELETE RESTRICT,
  user_id           UUID REFERENCES users(id) ON DELETE SET NULL,
  status            VARCHAR(24) NOT NULL DEFAULT 'INITIATED'
                    CHECK (status IN ('INITIATED', 'IN_PROGRESS', 'COMPLETED', 'FAILED', 'CANCELLED')),
  expected_sha256   CHAR(64) NOT NULL,
  bytes_served      BIGINT NOT NULL DEFAULT 0,
  total_bytes       BIGINT NOT NULL,
  token_expires_at  TIMESTAMPTZ NOT NULL,
  client_android_sdk INTEGER,
  ip_hash           CHAR(64),
  completed_at      TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_downloads_user ON app_downloads(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_downloads_app ON app_downloads(app_id, status);

-- 13. download_events
CREATE TABLE IF NOT EXISTS download_events (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  download_id       UUID NOT NULL REFERENCES app_downloads(id) ON DELETE CASCADE,
  event_type        VARCHAR(32) NOT NULL
                    CHECK (event_type IN ('CREATED', 'RANGE_REQUEST', 'COMPLETED', 'FAILED', 'CANCELLED', 'CHECKSUM_VERIFIED', 'CHECKSUM_FAILED')),
  bytes_transferred BIGINT NOT NULL DEFAULT 0,
  detail            TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 14. wishlists
CREATE TABLE IF NOT EXISTS wishlists (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  app_id            UUID NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, app_id)
);

-- 15. notifications
CREATE TABLE IF NOT EXISTS notifications (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type              VARCHAR(40) NOT NULL
                    CHECK (type IN (
                      'APP_RELEASE', 'APP_APPROVED', 'APP_REJECTED', 'APP_SUSPENDED',
                      'NEW_VERSION', 'UPDATE_AVAILABLE', 'DOWNLOAD_COMPLETE',
                      'SECURITY_WARNING', 'DEVELOPER_VERIFIED', 'DEVELOPER_REJECTED', 'SYSTEM'
                    )),
  title             VARCHAR(160) NOT NULL,
  body              TEXT NOT NULL,
  related_app_id    UUID REFERENCES apps(id) ON DELETE SET NULL,
  is_read           BOOLEAN NOT NULL DEFAULT FALSE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(user_id, is_read, created_at DESC);

-- 16. app_reports
CREATE TABLE IF NOT EXISTS app_reports (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_user_id  UUID REFERENCES users(id) ON DELETE SET NULL,
  target_type       VARCHAR(24) NOT NULL CHECK (target_type IN ('APP', 'REVIEW', 'DEVELOPER', 'COPYRIGHT')),
  app_id            UUID REFERENCES apps(id) ON DELETE CASCADE,
  review_id         UUID REFERENCES app_reviews(id) ON DELETE CASCADE,
  reason            VARCHAR(80) NOT NULL,
  details           TEXT NOT NULL,
  status            VARCHAR(24) NOT NULL DEFAULT 'OPEN'
                    CHECK (status IN ('OPEN', 'INVESTIGATING', 'RESOLVED', 'DISMISSED')),
  resolved_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  resolution_notes  TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at       TIMESTAMPTZ
);

-- 17. admin_users
CREATE TABLE IF NOT EXISTS admin_users (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  role_name         VARCHAR(32) NOT NULL CHECK (role_name IN ('SUPER_ADMIN', 'APP_REVIEWER', 'SECURITY_ANALYST', 'MODERATOR')),
  permissions_json  JSONB NOT NULL DEFAULT '[]'::jsonb,
  totp_secret_enc   TEXT NOT NULL,
  totp_enabled      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 18. admin_actions
CREATE TABLE IF NOT EXISTS admin_actions (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id     UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  action_type       VARCHAR(64) NOT NULL,
  target_type       VARCHAR(32) NOT NULL,
  target_id         TEXT NOT NULL,
  previous_state    JSONB,
  new_state         JSONB,
  reason            TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_admin_actions_target ON admin_actions(target_type, target_id, created_at DESC);

-- 19. audit_logs
CREATE TABLE IF NOT EXISTS audit_logs (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id     UUID REFERENCES users(id) ON DELETE SET NULL,
  actor_role        VARCHAR(32),
  event_type        VARCHAR(80) NOT NULL,
  resource_type     VARCHAR(40),
  resource_id       TEXT,
  ip_address        VARCHAR(64),
  user_agent        TEXT,
  metadata_json     JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_event ON audit_logs(event_type, created_at DESC);

-- 20. system_settings
CREATE TABLE IF NOT EXISTS system_settings (
  setting_key       VARCHAR(100) PRIMARY KEY,
  setting_value     JSONB NOT NULL,
  description       TEXT,
  updated_by        UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Store banners (companion table for Store Management)
CREATE TABLE IF NOT EXISTS store_banners (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title             VARCHAR(140) NOT NULL,
  subtitle          VARCHAR(240),
  app_id            UUID REFERENCES apps(id) ON DELETE SET NULL,
  image_url         TEXT,
  sort_order        INTEGER NOT NULL DEFAULT 0,
  is_active         BOOLEAN NOT NULL DEFAULT TRUE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMIT;
