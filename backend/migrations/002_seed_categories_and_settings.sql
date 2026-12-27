-- AEROVANT Store - Seed ONLY real store taxonomy categories and default system settings.
-- ZERO fake apps, ZERO fake developers, ZERO fake reviews, ZERO fake downloads.

INSERT INTO categories (slug, name, description, icon_name, kind, sort_order) VALUES
  ('games',           'Games',           'Action, strategy, puzzle, arcade and multiplayer Android games', 'sports_esports', 'GAME', 1),
  ('education',       'Education',       'Learning, courses, study tools and reference applications',      'school',         'APP',  2),
  ('entertainment',   'Entertainment',   'Streaming, discovery and digital entertainment apps',            'movie',          'APP',  3),
  ('photography',     'Photography',     'Camera, editing, RAW processing and visual capture tools',       'photo_camera',   'APP',  4),
  ('productivity',    'Productivity',    'Notes, tasks, calendars, documents and focus utilities',         'task_alt',       'APP',  5),
  ('business',        'Business',        'Team collaboration, finance, CRM and workplace applications',    'business_center','APP',  6),
  ('social-media',    'Social Media',    'Communities, messaging and social networking apps',              'forum',          'APP',  7),
  ('music',           'Music',           'Audio players, synthesizers, podcasts and music production',     'music_note',     'APP',  8),
  ('video',           'Video',           'Video editors, players, recorders and casting apps',             'videocam',       'APP',  9),
  ('tools',           'Tools',           'System utilities, file managers, diagnostics and dev tools',     'build',          'APP',  10),
  ('lifestyle',       'Lifestyle',       'Health, travel, recipes, routines and daily living apps',        'explore',        'APP',  11),
  ('personalization', 'Personalization', 'Launchers, wallpapers, icon packs and widget customization',     'palette',        'APP',  12),
  ('security',        'Security',        'Password managers, authenticators, VPNs and privacy utilities',  'shield',         'APP',  13)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO system_settings (setting_key, setting_value, description) VALUES
  ('upload.max_apk_size_bytes',     '524288000',   'Maximum APK/AAB upload size in bytes (default 500 MB)'),
  ('upload.max_icon_size_bytes',    '5242880',     'Maximum app icon size in bytes (default 5 MB)'),
  ('upload.max_screenshot_size_bytes', '10485760', 'Maximum screenshot image size in bytes (default 10 MB)'),
  ('upload.max_screenshots_count',  '8',           'Maximum number of screenshots per app listing'),
  ('upload.allowed_artifact_types', '["APK","AAB"]','Supported binary package formats'),
  ('security.require_external_malware_scan', 'true', 'Block publishing until external malware scanner returns CLEAN'),
  ('security.block_mismatched_signing_cert', 'true', 'Reject version updates signed with a different certificate than the published release'),
  ('downloads.signed_url_ttl_seconds', '300',      'Lifetime of short-lived authorized APK download URLs'),
  ('ads.mode',                      '"test"',      'AdMob environment mode; must stay test during development')
ON CONFLICT (setting_key) DO NOTHING;
