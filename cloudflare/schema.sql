-- POM POM GROUP — Complete Cloudflare D1 (SQLite) Production Schema
-- Apply with: npx wrangler d1 execute pom-pom-group-db --remote --file=./cloudflare/schema.sql

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  contact TEXT NOT NULL DEFAULT '',
  phone TEXT,
  email TEXT,
  role TEXT NOT NULL DEFAULT 'guest' CHECK (role IN ('guest', 'member')),
  membership TEXT NOT NULL DEFAULT 'free' CHECK (membership IN ('free', 'vip')),
  avatar_url TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL DEFAULT '',
  password_salt TEXT NOT NULL DEFAULT '',
  is_banned INTEGER NOT NULL DEFAULT 0,
  watch_history_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  last_active_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users (email);
CREATE INDEX IF NOT EXISTS idx_users_phone ON users (phone);
CREATE INDEX IF NOT EXISTS idx_users_role ON users (role);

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
  quality_options_json TEXT NOT NULL DEFAULT '["1080p HD","720p","480p"]',
  uploaded_by TEXT NOT NULL,
  upload_date TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_videos_category ON videos (category_id);
CREATE INDEX IF NOT EXISTS idx_videos_published ON videos (is_published, upload_date);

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
  access_duration_hours INTEGER NOT NULL DEFAULT 24,
  required_steps_json TEXT NOT NULL DEFAULT '[]',
  downloads_count INTEGER NOT NULL DEFAULT 0,
  unlocks_count INTEGER NOT NULL DEFAULT 0,
  attempts_count INTEGER NOT NULL DEFAULT 0,
  UNIQUE (video_id, part_number)
);

CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY,
  video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  username TEXT NOT NULL DEFAULT '',
  avatar_url TEXT NOT NULL DEFAULT '',
  parent_id TEXT REFERENCES comments(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  is_hidden INTEGER NOT NULL DEFAULT 0,
  likes_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_comments_video ON comments (video_id, created_at);

CREATE TABLE IF NOT EXISTS comment_likes (
  comment_id TEXT NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (comment_id, user_id)
);

CREATE TABLE IF NOT EXISTS likes (
  video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (video_id, user_id)
);

CREATE TABLE IF NOT EXISTS favorites (
  video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (video_id, user_id)
);

CREATE TABLE IF NOT EXISTS downloads (
  id TEXT PRIMARY KEY,
  video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  part_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_downloads_user ON downloads (user_id, created_at);

CREATE TABLE IF NOT EXISTS views (
  id TEXT PRIMARY KEY,
  video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  viewer_key TEXT NOT NULL,
  day_bucket TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (video_id, viewer_key, day_bucket)
);

CREATE TABLE IF NOT EXISTS part_access_records (
  id TEXT PRIMARY KEY,
  video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  part_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  completed_steps_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'pending_approval', 'unlocked', 'revoked', 'expired')),
  unlocked_at TEXT,
  expires_at TEXT,
  granted_by TEXT,
  source TEXT NOT NULL DEFAULT 'free',
  updated_at TEXT NOT NULL,
  UNIQUE (video_id, part_id, user_id)
);

CREATE TABLE IF NOT EXISTS reward_claims (
  claim_id TEXT PRIMARY KEY,
  video_id TEXT NOT NULL,
  part_id TEXT NOT NULL,
  step_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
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

CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  video_id TEXT NOT NULL,
  video_title TEXT NOT NULL DEFAULT '',
  comment_id TEXT,
  comment_snippet TEXT,
  category TEXT NOT NULL DEFAULT 'other',
  reason TEXT NOT NULL DEFAULT '',
  details TEXT NOT NULL DEFAULT '',
  reporter_id TEXT NOT NULL DEFAULT '',
  contact_info TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'reviewed', 'resolved', 'takedown')),
  created_at TEXT NOT NULL,
  resolved_at TEXT,
  resolved_by TEXT
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  target_video_id TEXT,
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

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket_key TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  window_start INTEGER NOT NULL
);

-- Reserve initial owner administrator record exclusively for 01727936180 (no default password)
INSERT OR IGNORE INTO admins (id, phone, display_name, is_owner, password_hash, password_salt, created_at)
VALUES ('admin-owner', '01727936180', 'Platform Owner', 1, '', '', datetime('now'));
