-- POM POM GROUP — Cloudflare D1 (SQLite) Reference Schema
-- Use this migration if deploying separately to Cloudflare Workers + D1.
-- Apply with: npx wrangler d1 execute <DB_NAME> --file=./cloudflare/schema.sql

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  phone TEXT UNIQUE,
  email TEXT UNIQUE,
  role TEXT NOT NULL DEFAULT 'guest' CHECK (role IN ('guest', 'member')),
  membership TEXT NOT NULL DEFAULT 'free' CHECK (membership IN ('free', 'vip')),
  avatar_url TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL DEFAULT '',
  password_salt TEXT NOT NULL DEFAULT '',
  is_banned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  last_active_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admins (
  id TEXT PRIMARY KEY,
  phone TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  is_owner INTEGER NOT NULL DEFAULT 0,
  password_hash TEXT NOT NULL DEFAULT '',
  password_salt TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  last_login_at TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  subject_id TEXT NOT NULL,
  session_type TEXT NOT NULL CHECK (session_type IN ('admin', 'user')),
  role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'member', 'guest')),
  phone_or_contact TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_subject ON sessions (subject_id, session_type);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS videos (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  video_url TEXT NOT NULL DEFAULT '',
  thumbnail_url TEXT NOT NULL DEFAULT '',
  duration TEXT NOT NULL DEFAULT '00:00',
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  is_hd INTEGER NOT NULL DEFAULT 1,
  is_premium INTEGER NOT NULL DEFAULT 0,
  access_rule TEXT NOT NULL DEFAULT 'free' CHECK (access_rule IN ('free', 'premium', 'membership')),
  pre_roll_ad_enabled INTEGER NOT NULL DEFAULT 0,
  is_published INTEGER NOT NULL DEFAULT 1,
  is_featured INTEGER NOT NULL DEFAULT 0,
  owner_consent_verified INTEGER NOT NULL DEFAULT 0,
  views_count INTEGER NOT NULL DEFAULT 0,
  downloads_count INTEGER NOT NULL DEFAULT 0,
  likes_count INTEGER NOT NULL DEFAULT 0,
  comments_count INTEGER NOT NULL DEFAULT 0,
  uploaded_by TEXT NOT NULL,
  upload_date TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS video_parts (
  id TEXT PRIMARY KEY,
  video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  part_number INTEGER NOT NULL,
  title TEXT NOT NULL,
  thumbnail_url TEXT NOT NULL DEFAULT '',
  video_url TEXT NOT NULL DEFAULT '',
  download_url TEXT NOT NULL DEFAULT '',
  quality TEXT NOT NULL DEFAULT 'HD' CHECK (quality IN ('HD', 'SD')),
  enabled INTEGER NOT NULL DEFAULT 1,
  is_published INTEGER NOT NULL DEFAULT 1,
  access_method TEXT NOT NULL DEFAULT 'free' CHECK (access_method IN ('free', 'premium', 'admin_approved', 'verified_reward')),
  access_duration_hours INTEGER NOT NULL DEFAULT 0,
  downloads_count INTEGER NOT NULL DEFAULT 0,
  unlocks_count INTEGER NOT NULL DEFAULT 0,
  UNIQUE (video_id, part_number)
);

CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY,
  video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  parent_id TEXT REFERENCES comments(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  is_hidden INTEGER NOT NULL DEFAULT 0,
  likes_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS likes (
  id TEXT PRIMARY KEY,
  video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  UNIQUE (video_id, user_id)
);

CREATE TABLE IF NOT EXISTS downloads (
  id TEXT PRIMARY KEY,
  video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  part_id TEXT REFERENCES video_parts(id) ON DELETE SET NULL,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS views (
  id TEXT PRIMARY KEY,
  video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  viewer_key TEXT NOT NULL,
  day_bucket TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (video_id, viewer_key, day_bucket)
);

CREATE TABLE IF NOT EXISTS advertisements (
  id TEXT PRIMARY KEY,
  placement TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  format TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  smartlink_url TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 1,
  show_desktop INTEGER NOT NULL DEFAULT 1,
  show_mobile INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  target_video_id TEXT REFERENCES videos(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS website_settings (
  id TEXT PRIMARY KEY CHECK (id = 'default'),
  site_name TEXT NOT NULL,
  logo_url TEXT NOT NULL DEFAULT '',
  tagline TEXT NOT NULL DEFAULT '',
  announcement TEXT NOT NULL DEFAULT '',
  age_gate_enabled INTEGER NOT NULL DEFAULT 1,
  age_gate_notice TEXT NOT NULL DEFAULT '',
  default_access_mode TEXT NOT NULL DEFAULT 'free',
  contact_email TEXT NOT NULL DEFAULT '',
  copyright_email TEXT NOT NULL DEFAULT '',
  social_links_json TEXT NOT NULL DEFAULT '{}',
  about_us TEXT NOT NULL DEFAULT '',
  privacy_policy TEXT NOT NULL DEFAULT '',
  terms_of_service TEXT NOT NULL DEFAULT '',
  promo_banner_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_activity_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  actor_label TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

-- Reserve initial owner administrator record exclusively for 01727936180 (no default password)
INSERT OR IGNORE INTO admins (id, phone, display_name, is_owner, password_hash, password_salt, created_at)
VALUES ('admin-owner', '01727936180', 'Platform Owner', 1, '', '', datetime('now'));
