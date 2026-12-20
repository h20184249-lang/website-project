/**
 * POM POM GROUP — Production Cloudflare Workers Backend
 *
 * Uses Cloudflare native free-tier bindings:
 *   - DB     (D1 SQLite database)
 *   - MEDIA  (R2 bucket for uploaded thumbnails/videos)
 *   - ASSETS (Workers Static Assets serving ./dist with SPA fallback)
 *
 * Zero paid services, zero Firebase, zero Google OAuth, zero in-memory permanent state.
 */

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ success: boolean; meta: Record<string, unknown> }>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
}

interface R2ObjectBody {
  body: ReadableStream<Uint8Array> | null;
  size: number;
  etag: string;
  httpMetadata?: { contentType?: string };
}

interface R2Bucket {
  put(key: string, value: ArrayBuffer | Uint8Array | string, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  get(key: string, options?: { range?: { offset: number; length: number } }): Promise<R2ObjectBody | null>;
  delete(key: string): Promise<void>;
}

interface Fetcher {
  fetch(request: Request | string): Promise<Response>;
}

export interface Env {
  DB: D1Database;
  MEDIA?: R2Bucket;
  ASSETS: Fetcher;
  OWNER_ADMIN_PHONE?: string;
  ADMIN_PASSCODE?: string;
  ADMIN_SETUP_CODE?: string;
}

const USER_COOKIE_NAME = 'ppg_user_sid';
const ADMIN_COOKIE_NAME = 'ppg_admin_sid';
const USER_SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 365; // 365 days
const ADMIN_SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours
const RATE_LIMIT_WINDOW_MS = 1000 * 60 * 15;
const RATE_LIMIT_MAX = 20;

const encoder = new TextEncoder();

function toHex(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(input));
  return toHex(digest);
}

async function hashPassword(password: string, existingSalt?: string): Promise<{ hash: string; salt: string }> {
  const saltBytes = existingSalt ? fromHex(existingSalt) : crypto.getRandomValues(new Uint8Array(16));
  const salt = existingSalt || toHex(saltBytes);
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes as BufferSource, iterations: 100000, hash: 'SHA-256' },
    key,
    256,
  );
  return { hash: `pbkdf2:${toHex(derived)}`, salt };
}

async function verifyPassword(password: string, storedHash: string, salt: string): Promise<boolean> {
  if (!password || !storedHash || !salt) return false;
  if (!storedHash.startsWith('pbkdf2:')) {
    // Legacy scrypt hash from Node server.ts cannot run natively on Workers Web Crypto without migration
    return false;
  }
  const { hash } = await hashPassword(password, salt);
  return constantTimeEqual(hash, storedHash);
}

function randomToken(bytes = 32): string {
  return toHex(crypto.getRandomValues(new Uint8Array(bytes)));
}

function clampString(raw: unknown, max: number): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, max);
}

function normalizePhone(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let cleaned = raw.replace(/[\s\-().]/g, '').trim();
  if (cleaned.startsWith('+88')) cleaned = cleaned.slice(3);
  else if (cleaned.startsWith('0088')) cleaned = cleaned.slice(4);
  else if (cleaned.startsWith('880') && cleaned.length === 13) cleaned = cleaned.slice(2);
  return cleaned;
}

function isValidPhone(phone: string): boolean {
  return /^\+?\d{7,15}$/.test(phone);
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

function isSafeUrl(url: string): boolean {
  if (!url) return true;
  if (url.startsWith('/') && !url.startsWith('//')) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function safeJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function todayBucket(): string {
  return new Date().toISOString().slice(0, 10);
}

function getCorsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get('Origin') || '';
  const url = new URL(request.url);
  if (origin && origin === url.origin) {
    return {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With, x-guest-id',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      Vary: 'Origin',
    };
  }
  return {
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With, x-guest-id',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  };
}

function jsonResponse(request: Request, data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
    ...getCorsHeaders(request),
    ...extraHeaders,
  });
  return new Response(JSON.stringify(data), { status, headers });
}

function buildCookie(request: Request, name: string, token: string, maxAgeSeconds: number): string {
  const isHttps = new URL(request.url).protocol === 'https:';
  const parts = [`${name}=${encodeURIComponent(token)}`, 'Path=/', 'HttpOnly', `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`];
  if (isHttps) {
    parts.push('Secure', 'SameSite=Lax');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

function parseCookies(request: Request): Record<string, string> {
  const raw = request.headers.get('Cookie') || '';
  const out: Record<string, string> = {};
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

async function readBody(request: Request): Promise<Record<string, unknown>> {
  try {
    const parsed = await request.json();
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

interface SessionRow {
  token_hash: string;
  subject_id: string;
  session_type: 'admin' | 'user';
  role: 'owner' | 'admin' | 'member' | 'guest';
  phone_or_contact: string;
  expires_at: number;
}

async function getSession(request: Request, env: Env, expectedType: 'admin' | 'user'): Promise<SessionRow | null> {
  const auth = request.headers.get('Authorization') || '';
  let token = '';
  if (auth.startsWith('Bearer ')) {
    token = auth.slice(7).trim();
  } else {
    const cookies = parseCookies(request);
    token = cookies[expectedType === 'admin' ? ADMIN_COOKIE_NAME : USER_COOKIE_NAME] || '';
  }
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const row = await env.DB.prepare(
    'SELECT token_hash, subject_id, session_type, role, phone_or_contact, expires_at FROM sessions WHERE token_hash = ? AND session_type = ?',
  )
    .bind(tokenHash, expectedType)
    .first<SessionRow>();
  if (!row || Date.now() > Number(row.expires_at)) return null;
  return row;
}

async function createSession(
  env: Env,
  subjectId: string,
  sessionType: 'admin' | 'user',
  role: 'owner' | 'admin' | 'member' | 'guest',
  phoneOrContact: string,
): Promise<string> {
  const token = randomToken(32);
  const tokenHash = await sha256Hex(token);
  const ttl = sessionType === 'admin' ? ADMIN_SESSION_TTL_MS : USER_SESSION_TTL_MS;
  await env.DB.prepare(
    'INSERT INTO sessions (token_hash, subject_id, session_type, role, phone_or_contact, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(tokenHash, subjectId, sessionType, role, phoneOrContact, new Date().toISOString(), Date.now() + ttl)
    .run();
  return token;
}

async function checkRateLimit(request: Request, env: Env, bucket: string): Promise<boolean> {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const existing = await env.DB.prepare('SELECT count, window_start FROM rate_limits WHERE bucket_key = ?')
    .bind(key)
    .first<{ count: number; window_start: number }>();

  if (!existing || now - Number(existing.window_start) > RATE_LIMIT_WINDOW_MS) {
    await env.DB.prepare(
      'INSERT OR REPLACE INTO rate_limits (bucket_key, count, window_start) VALUES (?, 1, ?)',
    )
      .bind(key, now)
      .run();
    return true;
  }
  if (Number(existing.count) >= RATE_LIMIT_MAX) {
    return false;
  }
  await env.DB.prepare('UPDATE rate_limits SET count = count + 1 WHERE bucket_key = ?').bind(key).run();
  return true;
}

async function logActivity(
  env: Env,
  actor: SessionRow,
  action: string,
  targetType: string,
  targetId: string,
  details: string,
): Promise<void> {
  await env.DB.prepare(
    'INSERT INTO admin_activity_logs (id, actor_id, actor_role, actor_label, action, target_type, target_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(
      `log-${crypto.randomUUID().slice(0, 8)}`,
      actor.subject_id,
      actor.role === 'owner' ? 'owner' : 'admin',
      actor.phone_or_contact || actor.subject_id,
      action,
      targetType,
      targetId,
      details,
      new Date().toISOString(),
    )
    .run();
}

function mapSettings(row: Record<string, unknown> | null) {
  return {
    siteName: String(row?.site_name || 'POM POM GROUP'),
    logoUrl: String(row?.logo_url || ''),
    tagline: String(row?.tagline || 'Premium 18+ Streaming Platform'),
    announcement: String(row?.announcement || ''),
    ageGateEnabled: row ? Boolean(row.age_gate_enabled) : true,
    ageGateNotice: String(row?.age_gate_notice || 'This website contains age-restricted adult content (18+).'),
    defaultAccessMode: String(row?.default_access_mode || 'free'),
    contactEmail: String(row?.contact_email || 'support@pompomgroup.example'),
    copyrightEmail: String(row?.copyright_email || 'copyright@pompomgroup.example'),
    socialLinks: safeJson<Record<string, string>>(row?.social_links_json, {}),
    aboutUs: String(row?.about_us || ''),
    privacyPolicy: String(row?.privacy_policy || ''),
    termsOfService: String(row?.terms_of_service || ''),
    promoBanner: safeJson<Record<string, unknown>>(row?.promo_banner_json, {
      enabled: false,
      title: '',
      subtitle: '',
      ctaLabel: 'Explore',
      ctaTarget: 'premium',
      ctaUrl: '',
      imageUrl: '',
    }),
  };
}

function mapPart(p: Record<string, unknown>, access?: Record<string, unknown> | null) {
  const accessMethod = String(p.access_method || 'free');
  const requiredSteps = safeJson<Array<Record<string, unknown>>>(p.required_steps_json, []);
  const completedIds = access ? safeJson<string[]>(access.completed_steps_json, []) : [];
  const expiresAt = access?.expires_at ? String(access.expires_at) : null;
  const expired = Boolean(expiresAt && new Date(expiresAt).getTime() <= Date.now());
  const unlocked =
    accessMethod === 'free'
      ? true
      : Boolean(access && access.status === 'unlocked' && !expired);
  const status = unlocked ? 'unlocked' : expired ? 'expired' : String(access?.status || 'in_progress');
  const totalSteps = Math.max(1, requiredSteps.length);
  return {
    id: String(p.id),
    partNumber: Number(p.part_number) || 1,
    title: String(p.title),
    thumbnailUrl: String(p.thumbnail_url || ''),
    videoUrl: unlocked ? String(p.video_url || '') : '',
    downloadUrl: unlocked ? String(p.download_url || p.video_url || '') : '',
    quality: p.quality === 'SD' ? 'SD' : 'HD',
    enabled: Boolean(p.enabled),
    isPublished: Boolean(p.is_published),
    accessMethod,
    accessDurationHours: Number(p.access_duration_hours) || 24,
    requiredSteps,
    downloadsCount: Number(p.downloads_count) || 0,
    unlocksCount: Number(p.unlocks_count) || 0,
    attemptsCount: Number(p.attempts_count) || 0,
    accessState: {
      unlocked,
      status,
      completedStepIds: completedIds,
      completedStepsCount: unlocked ? totalSteps : completedIds.length,
      totalSteps,
      expiresAt,
      remainingSeconds:
        unlocked && expiresAt ? Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000)) : null,
      canDownload: unlocked,
      accessMethod,
      message: unlocked
        ? 'Access unlocked.'
        : accessMethod === 'admin_approved'
          ? 'Pending administrator approval.'
          : 'Complete the steps below to unlock this part.',
    },
  };
}

function mapUser(u: Record<string, unknown>, counts?: { likes: number; comments: number; saved: number; downloads: number }) {
  const email = String(u.email || (String(u.contact || '').includes('@') ? u.contact : ''));
  const phone = String(u.phone || (u.contact && !String(u.contact).includes('@') ? u.contact : ''));
  return {
    id: String(u.id),
    username: String(u.username),
    contact: String(u.contact || phone || email),
    email,
    phone,
    role: u.role === 'member' ? 'member' : 'guest',
    membership: u.membership === 'vip' ? 'vip' : 'free',
    avatarUrl: String(u.avatar_url || ''),
    createdAt: String(u.created_at),
    lastActiveAt: String(u.last_active_at),
    isBanned: Boolean(u.is_banned),
    watchHistory: safeJson<string[]>(u.watch_history_json, []),
    likedCount: counts?.likes ?? 0,
    commentCount: counts?.comments ?? 0,
    savedCount: counts?.saved ?? 0,
    downloadCount: counts?.downloads ?? 0,
  };
}

async function getUserCounts(env: Env, userId: string) {
  const [likes, comments, saved, downloads] = await Promise.all([
    env.DB.prepare('SELECT COUNT(*) AS c FROM likes WHERE user_id = ?').bind(userId).first<{ c: number }>(),
    env.DB.prepare('SELECT COUNT(*) AS c FROM comments WHERE user_id = ?').bind(userId).first<{ c: number }>(),
    env.DB.prepare('SELECT COUNT(*) AS c FROM favorites WHERE user_id = ?').bind(userId).first<{ c: number }>(),
    env.DB.prepare('SELECT COUNT(*) AS c FROM downloads WHERE user_id = ?').bind(userId).first<{ c: number }>(),
  ]);
  return {
    likes: Number(likes?.c || 0),
    comments: Number(comments?.c || 0),
    saved: Number(saved?.c || 0),
    downloads: Number(downloads?.c || 0),
  };
}

async function requireAdmin(request: Request, env: Env): Promise<{ session: SessionRow } | { response: Response }> {
  const adminSession = await getSession(request, env, 'admin');
  if (adminSession) return { session: adminSession };
  const userSession = await getSession(request, env, 'user');
  if (userSession) {
    return { response: jsonResponse(request, { error: 'Forbidden: Administrator access required.' }, 403) };
  }
  return { response: jsonResponse(request, { error: 'Administrator authentication required.' }, 401) };
}

async function findMemberByIdentifier(env: Env, identifier: string): Promise<Record<string, unknown> | null> {
  const trimmed = identifier.trim();
  if (!trimmed) return null;
  if (trimmed.includes('@')) {
    return env.DB.prepare("SELECT * FROM users WHERE role = 'member' AND (lower(email) = ? OR lower(contact) = ?) LIMIT 1")
      .bind(trimmed.toLowerCase(), trimmed.toLowerCase())
      .first();
  }
  const normalized = normalizePhone(trimmed) || trimmed;
  return env.DB.prepare("SELECT * FROM users WHERE role = 'member' AND (phone = ? OR contact = ? OR lower(contact) = ?) LIMIT 1")
    .bind(normalized, normalized, trimmed.toLowerCase())
    .first();
}

async function listDecoratedVideos(env: Env, userId: string | null, publishedOnly: boolean) {
  const [catsRes, vidsRes, partsRes, likesRes, favsRes, accessRes] = await Promise.all([
    env.DB.prepare('SELECT * FROM categories ORDER BY sort_order ASC').all(),
    publishedOnly
      ? env.DB.prepare('SELECT * FROM videos WHERE is_published = 1 ORDER BY upload_date DESC').all()
      : env.DB.prepare('SELECT * FROM videos ORDER BY upload_date DESC').all(),
    env.DB.prepare('SELECT * FROM video_parts ORDER BY part_number ASC').all(),
    userId ? env.DB.prepare('SELECT video_id FROM likes WHERE user_id = ?').bind(userId).all() : Promise.resolve({ results: [] }),
    userId ? env.DB.prepare('SELECT video_id FROM favorites WHERE user_id = ?').bind(userId).all() : Promise.resolve({ results: [] }),
    userId ? env.DB.prepare('SELECT * FROM part_access_records WHERE user_id = ?').bind(userId).all() : Promise.resolve({ results: [] }),
  ]);

  const catMap = new Map(catsRes.results.map((c) => [String(c.id), String(c.name)]));
  const likedSet = new Set(likesRes.results.map((r) => String(r.video_id)));
  const favSet = new Set(favsRes.results.map((r) => String(r.video_id)));
  const accessMap = new Map(accessRes.results.map((r) => [`${r.video_id}:${r.part_id}`, r]));
  const partsByVideo = new Map<string, Array<Record<string, unknown>>>();

  for (const p of partsRes.results) {
    const vid = String(p.video_id);
    if (publishedOnly && (!p.enabled || !p.is_published)) continue;
    const arr = partsByVideo.get(vid) || [];
    arr.push(p);
    partsByVideo.set(vid, arr);
  }

  return vidsRes.results.map((v) => {
    const id = String(v.id);
    const vParts = (partsByVideo.get(id) || []).map((p) =>
      mapPart(p, accessMap.get(`${id}:${p.id}`) || null),
    );
    return {
      id,
      title: String(v.title),
      description: String(v.description || ''),
      categoryId: String(v.category_id),
      categoryName: catMap.get(String(v.category_id)) || 'General',
      videoUrl: String(v.video_url || ''),
      thumbnailUrl: String(v.thumbnail_url || ''),
      duration: String(v.duration || '00:00'),
      durationSeconds: Number(v.duration_seconds) || 0,
      isHD: Boolean(v.is_hd),
      isPremium: Boolean(v.is_premium),
      accessRule: String(v.access_rule || 'free'),
      preRollAdEnabled: Boolean(v.pre_roll_ad_enabled),
      isPublished: Boolean(v.is_published),
      isFeatured: Boolean(v.is_featured),
      ownerConsentVerified: Boolean(v.owner_consent_verified),
      uploadDate: String(v.upload_date),
      viewsCount: Number(v.views_count) || 0,
      downloadsCount: Number(v.downloads_count) || 0,
      likesCount: Number(v.likes_count) || 0,
      commentsCount: Number(v.comments_count) || 0,
      qualityOptions: safeJson<string[]>(v.quality_options_json, ['1080p HD', '720p', '480p']),
      uploadedBy: String(v.uploaded_by || 'admin-owner'),
      likedByMe: likedSet.has(id),
      favoritedByMe: favSet.has(id),
      parts: vParts,
      partsCount: vParts.length,
    };
  });
}

async function handleApi(request: Request, env: Env, url: URL): Promise<Response> {
  const { pathname } = url;
  const method = request.method.toUpperCase();
  const ownerPhone = normalizePhone(env.OWNER_ADMIN_PHONE || '01727936180') || '01727936180';

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: getCorsHeaders(request) });
  }

  // Health
  if (pathname === '/api/health' && method === 'GET') {
    await env.DB.prepare('SELECT 1 AS ok').first();
    return jsonResponse(request, { ok: true, runtime: 'cloudflare-workers', storage: env.MEDIA ? 'r2' : 'none' });
  }

  // Bootstrap
  if (pathname === '/api/bootstrap' && method === 'GET') {
    const userSession = await getSession(request, env, 'user');
    let userRow: Record<string, unknown> | null = null;
    if (userSession) {
      userRow = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(userSession.subject_id).first();
      if (userRow && userRow.is_banned) userRow = null;
    }

    const [settingsRow, catsRes, adsRes, notifsRes, videos] = await Promise.all([
      env.DB.prepare("SELECT * FROM website_settings WHERE id = 'default'").first(),
      env.DB.prepare('SELECT * FROM categories ORDER BY sort_order ASC').all(),
      env.DB.prepare('SELECT * FROM advertisements WHERE enabled = 1 ORDER BY position ASC').all(),
      env.DB.prepare('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 12').all(),
      listDecoratedVideos(env, userRow ? String(userRow.id) : null, true),
    ]);

    const counts = userRow ? await getUserCounts(env, String(userRow.id)) : undefined;

    const adminSession = await getSession(request, env, 'admin');
    const verifiedAdmin = Boolean(
      adminSession &&
        (await env.DB.prepare('SELECT id FROM admins WHERE id = ? LIMIT 1')
          .bind(adminSession.subject_id)
          .first()),
    );

    return jsonResponse(request, {
      settings: mapSettings(settingsRow),
      categories: catsRes.results.map((c) => ({
        id: String(c.id),
        name: String(c.name),
        slug: String(c.slug),
        description: String(c.description || ''),
        sortOrder: Number(c.sort_order) || 0,
        videoCount: videos.filter((v) => v.categoryId === String(c.id)).length,
      })),
      videos,
      advertisements: adsRes.results.map((a) => ({
        id: String(a.id),
        placement: String(a.placement),
        label: String(a.label),
        format: String(a.format),
        code: String(a.code || ''),
        smartlinkUrl: String(a.smartlink_url || ''),
        enabled: Boolean(a.enabled),
        position: Number(a.position) || 1,
        showDesktop: Boolean(a.show_desktop),
        showMobile: Boolean(a.show_mobile),
        updatedAt: String(a.updated_at),
      })),
      notifications: notifsRes.results.map((n) => ({
        id: String(n.id),
        title: String(n.title),
        message: String(n.message),
        createdAt: String(n.created_at),
        targetVideoId: n.target_video_id ? String(n.target_video_id) : undefined,
      })),
      currentUser: userRow ? mapUser(userRow, counts) : null,
      isAdmin: verifiedAdmin,
    });
  }

  // Explicit 405 on wrong HTTP method for auth routes
  const postOnlyAuthPaths = new Set([
    '/api/auth/guest',
    '/api/auth/register',
    '/api/auth/login',
    '/api/auth/logout',
    '/api/profile/change-password',
    '/api/admin/auth/register',
    '/api/admin/auth/claim',
    '/api/admin/auth/login',
    '/api/admin/auth/logout',
    '/api/admin/auth/request-otp',
    '/api/admin/auth/request-recovery-otp',
    '/api/admin/auth/recover',
  ]);
  if (postOnlyAuthPaths.has(pathname) && method !== 'POST') {
    return jsonResponse(
      request,
      { error: 'Method not allowed. Use POST for this authentication endpoint.' },
      405,
      { Allow: 'POST, OPTIONS' },
    );
  }

  // Guest Account
  if (pathname === '/api/auth/guest') {
    const existingSession = await getSession(request, env, 'user');
    if (existingSession) {
      const existingUser = await env.DB.prepare('SELECT * FROM users WHERE id = ?')
        .bind(existingSession.subject_id)
        .first();
      if (existingUser && !existingUser.is_banned) {
        await env.DB.prepare('UPDATE users SET last_active_at = ? WHERE id = ?')
          .bind(new Date().toISOString(), existingUser.id)
          .run();
        const counts = await getUserCounts(env, String(existingUser.id));
        return jsonResponse(request, { user: mapUser(existingUser, counts), token: null, restored: true });
      }
    }

    const body = await readBody(request);
    const requestedId = clampString(body.guestId || request.headers.get('x-guest-id'), 80);
    let guest = requestedId
      ? await env.DB.prepare("SELECT * FROM users WHERE id = ? AND role = 'guest'").bind(requestedId).first()
      : null;
    const now = new Date().toISOString();
    let createdNew = false;

    if (!guest) {
      const short = toHex(crypto.getRandomValues(new Uint8Array(3))).toUpperCase();
      const id = `guest-${crypto.randomUUID().slice(0, 12)}`;
      const username = `Guest_${short}`;
      await env.DB.prepare(
        "INSERT INTO users (id, username, contact, role, membership, avatar_url, password_hash, password_salt, is_banned, watch_history_json, created_at, last_active_at) VALUES (?, ?, '', 'guest', 'free', '', '', '', 0, '[]', ?, ?)",
      )
        .bind(id, username, now, now)
        .run();
      guest = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
      createdNew = true;
    } else {
      await env.DB.prepare('UPDATE users SET last_active_at = ? WHERE id = ?').bind(now, guest.id).run();
    }

    const token = await createSession(env, String(guest!.id), 'user', 'guest', String(guest!.username));
    const counts = await getUserCounts(env, String(guest!.id));
    return jsonResponse(
      request,
      { user: mapUser(guest!, counts), token, restored: !createdNew },
      200,
      { 'Set-Cookie': buildCookie(request, USER_COOKIE_NAME, token, USER_SESSION_TTL_MS / 1000) },
    );
  }

  // Register (simple free Email or Mobile registration + Bengali error messages)
  if (pathname === '/api/auth/register') {
    if (!(await checkRateLimit(request, env, 'user_register'))) {
      return jsonResponse(request, { error: 'অনেকবার চেষ্টা করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' }, 429);
    }
    const body = await readBody(request);
    const username = clampString(body.fullName ?? body.username, 60);
    let email = clampString(body.email, 120).toLowerCase();
    const rawPhone = clampString(body.phone, 40);
    let phone = rawPhone ? normalizePhone(rawPhone) || rawPhone : '';
    const rawContact = clampString(body.contact, 120);
    if (!email && !phone && rawContact) {
      if (rawContact.includes('@')) email = rawContact.toLowerCase();
      else phone = normalizePhone(rawContact) || rawContact;
    }
    const password = typeof body.password === 'string' ? body.password : '';
    const confirmPassword = typeof body.confirmPassword === 'string' ? body.confirmPassword : undefined;
    const activeSession = await getSession(request, env, 'user');
    const upgradeGuestId = clampString(body.guestId, 80) || activeSession?.subject_id || '';

    if (username.length < 2) {
      return jsonResponse(request, { error: 'অনুগ্রহ করে আপনার পুরো নাম লিখুন (কমপক্ষে ২ অক্ষর)।' }, 400);
    }
    if (!email && !phone) {
      return jsonResponse(request, { error: 'কমপক্ষে একটি ইমেইল ঠিকানা অথবা মোবাইল নম্বর দিন।' }, 400);
    }
    if (email && !isValidEmail(email)) {
      return jsonResponse(request, { error: 'সঠিক ইমেইল ঠিকানা দিন (যেমন: name@example.com)।' }, 400);
    }
    if (phone && !isValidPhone(phone)) {
      return jsonResponse(request, { error: 'সঠিক মোবাইল নম্বর দিন (যেমন: 01XXXXXXXXX)।' }, 400);
    }
    if (password.length < 6) {
      return jsonResponse(request, { error: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' }, 400);
    }
    if (confirmPassword !== undefined && password !== confirmPassword) {
      return jsonResponse(request, { error: 'পাসওয়ার্ড এবং কনফার্ম পাসওয়ার্ড মিলছে না।' }, 400);
    }

    if (email && (await findMemberByIdentifier(env, email))) {
      return jsonResponse(request, { error: 'এই ইমেইল ঠিকানা দিয়ে আগেই একটি অ্যাকাউন্ট খোলা হয়েছে।' }, 409);
    }
    if (phone && (await findMemberByIdentifier(env, phone))) {
      return jsonResponse(request, { error: 'এই মোবাইল নম্বর দিয়ে আগেই একটি অ্যাকাউন্ট খোলা হয়েছে।' }, 409);
    }

    const { hash, salt } = await hashPassword(password);
    const now = new Date().toISOString();
    const primaryContact = phone || email;

    let userId = '';
    const guest = upgradeGuestId
      ? await env.DB.prepare("SELECT id FROM users WHERE id = ? AND role = 'guest'").bind(upgradeGuestId).first()
      : null;

    if (guest) {
      userId = String(guest.id);
      await env.DB.prepare(
        "UPDATE users SET username = ?, contact = ?, email = ?, phone = ?, role = 'member', password_hash = ?, password_salt = ?, last_active_at = ? WHERE id = ?",
      )
        .bind(username, primaryContact, email || null, phone || null, hash, salt, now, userId)
        .run();
    } else {
      userId = `usr-${crypto.randomUUID().slice(0, 12)}`;
      await env.DB.prepare(
        "INSERT INTO users (id, username, contact, email, phone, role, membership, avatar_url, password_hash, password_salt, is_banned, watch_history_json, created_at, last_active_at) VALUES (?, ?, ?, ?, ?, 'member', 'free', '', ?, ?, 0, '[]', ?, ?)",
      )
        .bind(userId, username, primaryContact, email || null, phone || null, hash, salt, now, now)
        .run();
    }

    const savedUser = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(userId).first();
    const token = await createSession(env, userId, 'user', 'member', primaryContact);
    const counts = await getUserCounts(env, userId);

    return jsonResponse(
      request,
      { user: mapUser(savedUser!, counts), token },
      201,
      { 'Set-Cookie': buildCookie(request, USER_COOKIE_NAME, token, USER_SESSION_TTL_MS / 1000) },
    );
  }

  // Login (Email or Mobile + Bengali errors)
  if (pathname === '/api/auth/login') {
    if (!(await checkRateLimit(request, env, 'user_login'))) {
      return jsonResponse(request, { error: 'অনেকবার চেষ্টা করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' }, 429);
    }
    const body = await readBody(request);
    const identifier = clampString(body.email || body.phone || body.contact, 120);
    const password = typeof body.password === 'string' ? body.password : '';

    if (!identifier) {
      return jsonResponse(request, { error: 'অনুগ্রহ করে ইমেইল অথবা মোবাইল নম্বর দিন।' }, 400);
    }
    if (!password) {
      return jsonResponse(request, { error: 'অনুগ্রহ করে পাসওয়ার্ড দিন।' }, 400);
    }

    const user = await findMemberByIdentifier(env, identifier);
    if (!user) {
      return jsonResponse(
        request,
        {
          error: identifier.includes('@')
            ? 'এই ইমেইল ঠিকানায় কোনো অ্যাকাউন্ট পাওয়া যায়নি।'
            : 'এই মোবাইল নম্বরে কোনো অ্যাকাউন্ট পাওয়া যায়নি।',
        },
        401,
      );
    }
    const ok = await verifyPassword(password, String(user.password_hash || ''), String(user.password_salt || ''));
    if (!ok) {
      return jsonResponse(request, { error: 'পাসওয়ার্ড সঠিক নয়। অনুগ্রহ করে আবার চেষ্টা করুন।' }, 401);
    }
    if (user.is_banned) {
      return jsonResponse(request, { error: 'আপনার অ্যাকাউন্টটি সাময়িকভাবে স্থগিত করা হয়েছে।' }, 403);
    }

    await env.DB.prepare('UPDATE users SET last_active_at = ? WHERE id = ?')
      .bind(new Date().toISOString(), user.id)
      .run();
    const token = await createSession(env, String(user.id), 'user', 'member', String(user.contact || identifier));
    const counts = await getUserCounts(env, String(user.id));

    return jsonResponse(
      request,
      { user: mapUser(user, counts), token },
      200,
      { 'Set-Cookie': buildCookie(request, USER_COOKIE_NAME, token, USER_SESSION_TTL_MS / 1000) },
    );
  }

  // Logout
  if (pathname === '/api/auth/logout') {
    const session = await getSession(request, env, 'user');
    if (session) {
      await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(session.token_hash).run();
    }
    return jsonResponse(
      request,
      { ok: true },
      200,
      { 'Set-Cookie': buildCookie(request, USER_COOKIE_NAME, '', 0) },
    );
  }

  // Profile
  if (pathname === '/api/profile' && method === 'PATCH') {
    const session = await getSession(request, env, 'user');
    if (!session) return jsonResponse(request, { error: 'অনুগ্রহ করে প্রথমে লগইন করুন।' }, 401);
    const target = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(session.subject_id).first();
    if (!target) return jsonResponse(request, { error: 'ব্যবহারকারী পাওয়া যায়নি।' }, 404);

    const body = await readBody(request);
    const username = body.fullName !== undefined || body.username !== undefined ? clampString(body.fullName ?? body.username, 60) : String(target.username);
    const avatarUrl = body.avatarUrl !== undefined ? clampString(body.avatarUrl, 500) : String(target.avatar_url || '');
    if (!isSafeUrl(avatarUrl)) return jsonResponse(request, { error: 'সঠিক প্রোফাইল ছবির লিংক দিন।' }, 400);

    let email = String(target.email || '');
    let phone = String(target.phone || '');
    let contact = String(target.contact || '');

    if (target.role === 'member') {
      if (body.email !== undefined) email = clampString(body.email, 120).toLowerCase();
      if (body.phone !== undefined) {
        const raw = clampString(body.phone, 40);
        phone = raw ? normalizePhone(raw) || raw : '';
      }
      if (email && !isValidEmail(email)) return jsonResponse(request, { error: 'সঠিক ইমেইল ঠিকানা দিন।' }, 400);
      if (phone && !isValidPhone(phone)) return jsonResponse(request, { error: 'সঠিক মোবাইল নম্বর দিন।' }, 400);
      if (!email && !phone) return jsonResponse(request, { error: 'কমপক্ষে একটি ইমেইল অথবা মোবাইল নম্বর রাখতে হবে।' }, 400);
      contact = phone || email;
    }

    await env.DB.prepare('UPDATE users SET username = ?, avatar_url = ?, email = ?, phone = ?, contact = ?, last_active_at = ? WHERE id = ?')
      .bind(username.length >= 2 ? username : String(target.username), avatarUrl, email || null, phone || null, contact, new Date().toISOString(), target.id)
      .run();
    const updated = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(target.id).first();
    const counts = await getUserCounts(env, String(target.id));
    return jsonResponse(request, { user: mapUser(updated!, counts) });
  }

  // Change Password
  if (pathname === '/api/profile/change-password') {
    const session = await getSession(request, env, 'user');
    if (!session) return jsonResponse(request, { error: 'পাসওয়ার্ড পরিবর্তনের জন্য লগইন থাকা আবশ্যক।' }, 401);
    const target = await env.DB.prepare("SELECT * FROM users WHERE id = ? AND role = 'member'").bind(session.subject_id).first();
    if (!target) return jsonResponse(request, { error: 'পাসওয়ার্ড পরিবর্তনের জন্য লগইন থাকা আবশ্যক।' }, 401);

    const body = await readBody(request);
    const cur = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const next = typeof body.newPassword === 'string' ? body.newPassword : '';
    const confirm = typeof body.confirmPassword === 'string' ? body.confirmPassword : '';
    if (!(await verifyPassword(cur, String(target.password_hash || ''), String(target.password_salt || '')))) {
      return jsonResponse(request, { error: 'বর্তমান পাসওয়ার্ড সঠিক নয়।' }, 401);
    }
    if (next.length < 6) return jsonResponse(request, { error: 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' }, 400);
    if (next !== confirm) return jsonResponse(request, { error: 'নতুন পাসওয়ার্ড এবং কনফার্ম পাসওয়ার্ড মিলছে না।' }, 400);

    const { hash, salt } = await hashPassword(next);
    await env.DB.prepare('UPDATE users SET password_hash = ?, password_salt = ?, last_active_at = ? WHERE id = ?')
      .bind(hash, salt, new Date().toISOString(), target.id)
      .run();
    return jsonResponse(request, { ok: true, message: 'পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে।' });
  }

  // Profile Activity
  if (pathname === '/api/profile/activity' && method === 'GET') {
    const session = await getSession(request, env, 'user');
    if (!session) return jsonResponse(request, { error: 'Session required.' }, 401);
    const userRow = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(session.subject_id).first();
    if (!userRow) return jsonResponse(request, { error: 'User not found.' }, 404);

    const allVideos = await listDecoratedVideos(env, String(userRow.id), true);
    const videoMap = new Map(allVideos.map((v) => [v.id, v]));
    const historyIds = safeJson<string[]>(userRow.watch_history_json, []);
    const [likesRes, favsRes, commentsRes, downloadsRes] = await Promise.all([
      env.DB.prepare('SELECT video_id FROM likes WHERE user_id = ?').bind(userRow.id).all(),
      env.DB.prepare('SELECT video_id FROM favorites WHERE user_id = ?').bind(userRow.id).all(),
      env.DB.prepare('SELECT * FROM comments WHERE user_id = ? ORDER BY created_at DESC').bind(userRow.id).all(),
      env.DB.prepare('SELECT * FROM downloads WHERE user_id = ? ORDER BY created_at DESC').bind(userRow.id).all(),
    ]);

    return jsonResponse(request, {
      historyVideos: historyIds.map((id) => videoMap.get(id)).filter(Boolean),
      likedVideos: likesRes.results.map((r) => videoMap.get(String(r.video_id))).filter(Boolean),
      savedVideos: favsRes.results.map((r) => videoMap.get(String(r.video_id))).filter(Boolean),
      comments: commentsRes.results.map((c) => ({
        id: String(c.id),
        videoId: String(c.video_id),
        videoTitle: videoMap.get(String(c.video_id))?.title || 'Unknown Video',
        userId: String(c.user_id),
        username: String(c.username),
        avatarUrl: String(c.avatar_url || ''),
        text: String(c.text),
        parentId: c.parent_id ? String(c.parent_id) : null,
        createdAt: String(c.created_at),
        isHidden: Boolean(c.is_hidden),
        likesCount: Number(c.likes_count) || 0,
      })),
      downloads: downloadsRes.results.map((d) => {
        const vid = videoMap.get(String(d.video_id));
        const part = vid?.parts?.find((p) => p.id === String(d.part_id));
        return {
          id: String(d.id),
          videoId: String(d.video_id),
          videoTitle: vid?.title || 'Deleted Video',
          thumbnailUrl: part?.thumbnailUrl || vid?.thumbnailUrl || '',
          partId: String(d.part_id || ''),
          partTitle: part?.title || 'Video File',
          quality: part?.quality || 'HD',
          createdAt: String(d.created_at),
        };
      }),
    });
  }

  // Videos: GET /api/videos/:id
  const videoDetailMatch = pathname.match(/^\/api\/videos\/([^/]+)$/);
  if (videoDetailMatch && method === 'GET') {
    const videoId = decodeURIComponent(videoDetailMatch[1]);
    const userSession = await getSession(request, env, 'user');
    const userId = userSession?.subject_id || null;
    const all = await listDecoratedVideos(env, userId, true);
    const video = all.find((v) => v.id === videoId);
    if (!video) return jsonResponse(request, { error: 'Video not found.' }, 404);

    const [commentsRes, myLikesRes] = await Promise.all([
      env.DB.prepare('SELECT * FROM comments WHERE video_id = ? AND is_hidden = 0 ORDER BY created_at ASC').bind(videoId).all(),
      userId
        ? env.DB.prepare('SELECT comment_id FROM comment_likes WHERE user_id = ?').bind(userId).all()
        : Promise.resolve({ results: [] }),
    ]);
    const likedSet = new Set(myLikesRes.results.map((r) => String(r.comment_id)));

    return jsonResponse(request, {
      video,
      comments: commentsRes.results.map((c) => ({
        id: String(c.id),
        videoId: String(c.video_id),
        userId: String(c.user_id),
        username: String(c.username),
        avatarUrl: String(c.avatar_url || ''),
        text: String(c.text),
        parentId: c.parent_id ? String(c.parent_id) : null,
        createdAt: String(c.created_at),
        isHidden: Boolean(c.is_hidden),
        likesCount: Number(c.likes_count) || 0,
        likedByMe: likedSet.has(String(c.id)),
      })),
      relatedVideos: all.filter((v) => v.id !== videoId).slice(0, 6),
    });
  }

  // Views
  const viewMatch = pathname.match(/^\/api\/videos\/([^/]+)\/view$/);
  if (viewMatch && method === 'POST') {
    const videoId = decodeURIComponent(viewMatch[1]);
    const body = await readBody(request);
    const playedSeconds = Number(body.playedSeconds) || 0;
    if (playedSeconds < 5) {
      return jsonResponse(request, { error: 'Playback threshold not met for genuine view.' }, 400);
    }
    const userSession = await getSession(request, env, 'user');
    const viewerKey = userSession ? `u:${userSession.subject_id}` : `ip:${request.headers.get('CF-Connecting-IP') || 'anon'}`;
    const day = todayBucket();

    const video = await env.DB.prepare('SELECT id, views_count FROM videos WHERE id = ? AND is_published = 1').bind(videoId).first();
    if (!video) return jsonResponse(request, { error: 'Video not found.' }, 404);

    if (userSession) {
      const u = await env.DB.prepare('SELECT watch_history_json FROM users WHERE id = ?').bind(userSession.subject_id).first();
      if (u) {
        const hist = [videoId, ...safeJson<string[]>(u.watch_history_json, []).filter((id) => id !== videoId)].slice(0, 50);
        await env.DB.prepare('UPDATE users SET watch_history_json = ? WHERE id = ?').bind(JSON.stringify(hist), userSession.subject_id).run();
      }
    }

    const exists = await env.DB.prepare('SELECT id FROM views WHERE video_id = ? AND viewer_key = ? AND day_bucket = ?')
      .bind(videoId, viewerKey, day)
      .first();
    let counted = false;
    let viewsCount = Number(video.views_count) || 0;
    if (!exists) {
      await env.DB.prepare('INSERT OR IGNORE INTO views (id, video_id, viewer_key, day_bucket, created_at) VALUES (?, ?, ?, ?, ?)')
        .bind(`vw-${crypto.randomUUID().slice(0, 8)}`, videoId, viewerKey, day, new Date().toISOString())
        .run();
      await env.DB.prepare('UPDATE videos SET views_count = views_count + 1 WHERE id = ?').bind(videoId).run();
      viewsCount += 1;
      counted = true;
    }
    return jsonResponse(request, { viewsCount, counted });
  }

  // Likes
  const likeMatch = pathname.match(/^\/api\/videos\/([^/]+)\/like$/);
  if (likeMatch && method === 'POST') {
    const userSession = await getSession(request, env, 'user');
    if (!userSession) return jsonResponse(request, { error: 'Session required.' }, 401);
    const videoId = decodeURIComponent(likeMatch[1]);
    const existing = await env.DB.prepare('SELECT 1 AS x FROM likes WHERE video_id = ? AND user_id = ?')
      .bind(videoId, userSession.subject_id)
      .first();
    let liked = false;
    if (existing) {
      await env.DB.prepare('DELETE FROM likes WHERE video_id = ? AND user_id = ?').bind(videoId, userSession.subject_id).run();
    } else {
      await env.DB.prepare('INSERT OR IGNORE INTO likes (video_id, user_id, created_at) VALUES (?, ?, ?)')
        .bind(videoId, userSession.subject_id, new Date().toISOString())
        .run();
      liked = true;
    }
    const cnt = await env.DB.prepare('SELECT COUNT(*) AS c FROM likes WHERE video_id = ?').bind(videoId).first<{ c: number }>();
    const likesCount = Number(cnt?.c || 0);
    await env.DB.prepare('UPDATE videos SET likes_count = ? WHERE id = ?').bind(likesCount, videoId).run();
    return jsonResponse(request, { liked, likesCount });
  }

  // Favorites / Saved Videos
  const favMatch = pathname.match(/^\/api\/videos\/([^/]+)\/favorite$/);
  if (favMatch && method === 'POST') {
    const userSession = await getSession(request, env, 'user');
    if (!userSession) return jsonResponse(request, { error: 'Session required.' }, 401);
    const videoId = decodeURIComponent(favMatch[1]);
    const existing = await env.DB.prepare('SELECT 1 AS x FROM favorites WHERE video_id = ? AND user_id = ?')
      .bind(videoId, userSession.subject_id)
      .first();
    let favorited = false;
    if (existing) {
      await env.DB.prepare('DELETE FROM favorites WHERE video_id = ? AND user_id = ?').bind(videoId, userSession.subject_id).run();
    } else {
      await env.DB.prepare('INSERT OR IGNORE INTO favorites (video_id, user_id, created_at) VALUES (?, ?, ?)')
        .bind(videoId, userSession.subject_id, new Date().toISOString())
        .run();
      favorited = true;
    }
    return jsonResponse(request, { favorited });
  }

  // Comments create
  const commentPostMatch = pathname.match(/^\/api\/videos\/([^/]+)\/comments$/);
  if (commentPostMatch && method === 'POST') {
    const userSession = await getSession(request, env, 'user');
    if (!userSession) return jsonResponse(request, { error: 'Session required.' }, 401);
    const userRow = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(userSession.subject_id).first();
    if (!userRow || userRow.is_banned) return jsonResponse(request, { error: 'Account unavailable.' }, 403);
    const body = await readBody(request);
    const text = clampString(body.text, 600);
    if (!text) return jsonResponse(request, { error: 'Comment text is required.' }, 400);
    const videoId = decodeURIComponent(commentPostMatch[1]);
    const parentId = body.parentId ? clampString(body.parentId, 80) : null;
    const id = `cmt-${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();

    await env.DB.prepare(
      'INSERT INTO comments (id, video_id, user_id, username, avatar_url, parent_id, text, is_hidden, likes_count, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?)',
    )
      .bind(id, videoId, userRow.id, userRow.username, userRow.avatar_url || '', parentId, text, now)
      .run();
    const cnt = await env.DB.prepare('SELECT COUNT(*) AS c FROM comments WHERE video_id = ? AND is_hidden = 0').bind(videoId).first<{ c: number }>();
    await env.DB.prepare('UPDATE videos SET comments_count = ? WHERE id = ?').bind(Number(cnt?.c || 0), videoId).run();

    return jsonResponse(
      request,
      {
        comment: {
          id,
          videoId,
          userId: String(userRow.id),
          username: String(userRow.username),
          avatarUrl: String(userRow.avatar_url || ''),
          text,
          parentId,
          createdAt: now,
          isHidden: false,
          likesCount: 0,
          likedByMe: false,
        },
        commentsCount: Number(cnt?.c || 0),
      },
      201,
    );
  }

  // Comment like
  const cmtLikeMatch = pathname.match(/^\/api\/comments\/([^/]+)\/like$/);
  if (cmtLikeMatch && method === 'POST') {
    const userSession = await getSession(request, env, 'user');
    if (!userSession) return jsonResponse(request, { error: 'Session required.' }, 401);
    const commentId = decodeURIComponent(cmtLikeMatch[1]);
    const existing = await env.DB.prepare('SELECT 1 AS x FROM comment_likes WHERE comment_id = ? AND user_id = ?')
      .bind(commentId, userSession.subject_id)
      .first();
    let liked = false;
    if (existing) {
      await env.DB.prepare('DELETE FROM comment_likes WHERE comment_id = ? AND user_id = ?').bind(commentId, userSession.subject_id).run();
    } else {
      await env.DB.prepare('INSERT OR IGNORE INTO comment_likes (comment_id, user_id, created_at) VALUES (?, ?, ?)')
        .bind(commentId, userSession.subject_id, new Date().toISOString())
        .run();
      liked = true;
    }
    const cnt = await env.DB.prepare('SELECT COUNT(*) AS c FROM comment_likes WHERE comment_id = ?').bind(commentId).first<{ c: number }>();
    const likesCount = Number(cnt?.c || 0);
    await env.DB.prepare('UPDATE comments SET likes_count = ? WHERE id = ?').bind(likesCount, commentId).run();
    return jsonResponse(request, { liked, likesCount });
  }

  // Comment delete (own or admin)
  const cmtDelMatch = pathname.match(/^\/api\/comments\/([^/]+)$/);
  if (cmtDelMatch && method === 'DELETE') {
    const commentId = decodeURIComponent(cmtDelMatch[1]);
    const existing = await env.DB.prepare('SELECT * FROM comments WHERE id = ?').bind(commentId).first();
    if (!existing) return jsonResponse(request, { error: 'Comment not found.' }, 404);
    const userSession = await getSession(request, env, 'user');
    const adminSession = await getSession(request, env, 'admin');
    if (!adminSession && (!userSession || String(existing.user_id) !== userSession.subject_id)) {
      return jsonResponse(request, { error: 'Forbidden.' }, 403);
    }
    await env.DB.prepare('DELETE FROM comments WHERE id = ?').bind(commentId).run();
    const cnt = await env.DB.prepare('SELECT COUNT(*) AS c FROM comments WHERE video_id = ? AND is_hidden = 0').bind(existing.video_id).first<{ c: number }>();
    await env.DB.prepare('UPDATE videos SET comments_count = ? WHERE id = ?').bind(Number(cnt?.c || 0), existing.video_id).run();
    return jsonResponse(request, { ok: true, deletedCount: 1 });
  }

  // Reports
  if (pathname === '/api/reports' && method === 'POST') {
    const body = await readBody(request);
    const userSession = await getSession(request, env, 'user');
    const id = `rep-${crypto.randomUUID().slice(0, 8)}`;
    await env.DB.prepare(
      "INSERT INTO reports (id, video_id, video_title, comment_id, comment_snippet, category, reason, details, reporter_id, contact_info, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)",
    )
      .bind(
        id,
        clampString(body.videoId, 80),
        clampString(body.videoTitle, 160),
        body.commentId ? clampString(body.commentId, 80) : null,
        body.commentSnippet ? clampString(body.commentSnippet, 200) : null,
        clampString(body.category || 'other', 40),
        clampString(body.reason, 200),
        clampString(body.details, 1000),
        userSession?.subject_id || 'anonymous',
        clampString(body.contactInfo, 120),
        new Date().toISOString(),
      )
      .run();
    return jsonResponse(request, { ok: true, id }, 201);
  }

  // Multi-part unlock: request-access
  const accessMatch = pathname.match(/^\/api\/videos\/([^/]+)\/parts\/([^/]+)\/request-access$/);
  if (accessMatch && method === 'POST') {
    const userSession = await getSession(request, env, 'user');
    if (!userSession) return jsonResponse(request, { error: 'Session required.' }, 401);
    const videoId = decodeURIComponent(accessMatch[1]);
    const partId = decodeURIComponent(accessMatch[2]);
    const part = await env.DB.prepare('SELECT * FROM video_parts WHERE id = ? AND video_id = ? AND enabled = 1 AND is_published = 1')
      .bind(partId, videoId)
      .first();
    if (!part) return jsonResponse(request, { error: 'Video part not found.' }, 404);
    const userRow = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(userSession.subject_id).first();
    const isVip = userRow?.membership === 'vip';
    const methodKind = String(part.access_method || 'free');
    const now = new Date().toISOString();
    const hours = Number(part.access_duration_hours) || 24;
    const expiresAt = new Date(Date.now() + hours * 3600_000).toISOString();
    const status = methodKind === 'free' || (methodKind === 'premium' && isVip) ? 'unlocked' : 'pending_approval';
    const id = `acc-${crypto.randomUUID().slice(0, 10)}`;

    await env.DB.prepare(
      'INSERT OR REPLACE INTO part_access_records (id, video_id, part_id, user_id, completed_steps_json, status, unlocked_at, expires_at, granted_by, source, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
      .bind(id, videoId, partId, userSession.subject_id, '[]', status, status === 'unlocked' ? now : null, status === 'unlocked' ? expiresAt : null, status === 'unlocked' ? 'system' : null, methodKind, now)
      .run();
    if (status === 'unlocked') {
      await env.DB.prepare('UPDATE video_parts SET unlocks_count = unlocks_count + 1 WHERE id = ?').bind(partId).run();
    } else {
      await env.DB.prepare('UPDATE video_parts SET attempts_count = attempts_count + 1 WHERE id = ?').bind(partId).run();
    }
    const rec = await env.DB.prepare('SELECT * FROM part_access_records WHERE video_id = ? AND part_id = ? AND user_id = ?')
      .bind(videoId, partId, userSession.subject_id)
      .first();
    return jsonResponse(request, { part: mapPart(part, rec) });
  }

  // Multi-part download
  const dlMatch = pathname.match(/^\/api\/videos\/([^/]+)\/parts\/([^/]+)\/download$/);
  if (dlMatch && method === 'POST') {
    const userSession = await getSession(request, env, 'user');
    const videoId = decodeURIComponent(dlMatch[1]);
    const partId = decodeURIComponent(dlMatch[2]);
    const part = await env.DB.prepare('SELECT * FROM video_parts WHERE id = ? AND video_id = ? AND enabled = 1 AND is_published = 1')
      .bind(partId, videoId)
      .first();
    if (!part) return jsonResponse(request, { error: 'Video part not found.' }, 404);
    const access = userSession
      ? await env.DB.prepare('SELECT * FROM part_access_records WHERE video_id = ? AND part_id = ? AND user_id = ?')
          .bind(videoId, partId, userSession.subject_id)
          .first()
      : null;
    const mapped = mapPart(part, access);
    if (!mapped.accessState.unlocked) return jsonResponse(request, { error: 'Please unlock this part first.' }, 403);

    await env.DB.prepare('INSERT INTO downloads (id, video_id, part_id, user_id, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(`dl-${crypto.randomUUID().slice(0, 8)}`, videoId, partId, userSession?.subject_id || 'anon', new Date().toISOString())
      .run();
    await env.DB.prepare('UPDATE video_parts SET downloads_count = downloads_count + 1 WHERE id = ?').bind(partId).run();
    await env.DB.prepare('UPDATE videos SET downloads_count = downloads_count + 1 WHERE id = ?').bind(videoId).run();
    return jsonResponse(request, {
      downloadUrl: mapped.downloadUrl || mapped.videoUrl,
      title: mapped.title,
      quality: mapped.quality,
    });
  }

  // R2 part file download
  const fileMatch = pathname.match(/^\/api\/videos\/([^/]+)\/parts\/([^/]+)\/file$/);
  if (fileMatch && method === 'GET') {
    if (!env.MEDIA) return jsonResponse(request, { error: 'R2 MEDIA storage binding not configured.' }, 503);
    const videoId = decodeURIComponent(fileMatch[1]);
    const partId = decodeURIComponent(fileMatch[2]);
    const part = await env.DB.prepare('SELECT * FROM video_parts WHERE id = ? AND video_id = ?').bind(partId, videoId).first();
    if (!part) return jsonResponse(request, { error: 'Part not found.' }, 404);
    const targetUrl = String(part.download_url || part.video_url || '');
    if (!targetUrl.startsWith('/uploads/')) return jsonResponse(request, { error: 'External URL — use POST download endpoint.' }, 400);
    const key = targetUrl.replace(/^\/uploads\//, '');
    const obj = await env.MEDIA.get(key);
    if (!obj || !obj.body) return jsonResponse(request, { error: 'File not found in R2.' }, 404);
    return new Response(obj.body, {
      status: 200,
      headers: {
        'Content-Type': obj.httpMetadata?.contentType || 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${key.split('/').pop()}"`,
      },
    });
  }

  // ---------- Admin Auth Routes ----------
  if (pathname === '/api/admin/auth/status' && method === 'GET') {
    const owner = await env.DB.prepare('SELECT * FROM admins WHERE is_owner = 1 LIMIT 1').first();
    const hasPw = Boolean(owner && String(owner.password_hash || '').length > 0);
    const envPasscodeActive = Boolean((env.ADMIN_PASSCODE || '').trim());
    const setupCodeRequired = Boolean((env.ADMIN_SETUP_CODE || '').trim());
    const session = await getSession(request, env, 'admin');
    let currentAdmin = null;
    if (session) {
      const a = await env.DB.prepare('SELECT id, phone, display_name, is_owner, password_hash, created_at, last_login_at FROM admins WHERE id = ?')
        .bind(session.subject_id)
        .first();
      if (a) {
        currentAdmin = {
          id: String(a.id),
          phone: String(a.phone),
          displayName: String(a.display_name),
          isOwner: Boolean(a.is_owner),
          hasPassword: Boolean(String(a.password_hash || '').length > 0),
          createdAt: String(a.created_at),
          lastLoginAt: a.last_login_at ? String(a.last_login_at) : null,
        };
      }
    }
    return jsonResponse(request, {
      setupRequired: !hasPw && !envPasscodeActive,
      ownerRegistered: hasPw,
      ownerHasPassword: hasPw,
      ownerRecordIncomplete: Boolean(owner && !hasPw),
      recoveryAvailable: setupCodeRequired,
      smsDeliveryConfigured: false,
      setupCodeRequired,
      envPasscodeActive,
      authenticated: Boolean(currentAdmin),
      currentAdmin,
    });
  }

  if (pathname === '/api/admin/auth/request-otp' || pathname === '/api/admin/auth/request-recovery-otp') {
    return jsonResponse(request, { error: 'SMS OTP delivery is not configured on this Worker. Set ADMIN_SETUP_CODE secret for verification.' }, 503);
  }

  if (pathname === '/api/admin/auth/register' || pathname === '/api/admin/auth/claim') {
    if (!(await checkRateLimit(request, env, 'admin_register'))) {
      return jsonResponse(request, { error: 'Too many requests. Please wait before trying again.' }, 429);
    }
    const body = await readBody(request);
    const phone = normalizePhone(body.phone);
    const password = typeof body.password === 'string' ? body.password : '';
    const displayName = clampString(body.displayName || 'Platform Owner', 60);
    const code = clampString(body.verificationCode, 120);

    if (phone !== ownerPhone) {
      return jsonResponse(request, { error: 'Only the authorized owner phone number may register as platform owner.' }, 403);
    }
    if (env.ADMIN_SETUP_CODE && !constantTimeEqual(code, env.ADMIN_SETUP_CODE)) {
      return jsonResponse(request, { error: 'Invalid owner setup verification code.' }, 403);
    }
    if (password.length < 8) {
      return jsonResponse(request, { error: 'Owner password must be at least 8 characters.' }, 400);
    }
    const existing = await env.DB.prepare('SELECT * FROM admins WHERE is_owner = 1 LIMIT 1').first();
    if (existing && String(existing.password_hash || '').length > 0) {
      return jsonResponse(request, { error: 'Owner administrator account is already registered. Use Admin Login or Recover.' }, 409);
    }

    const { hash, salt } = await hashPassword(password);
    const now = new Date().toISOString();
    if (existing) {
      await env.DB.prepare('UPDATE admins SET phone = ?, display_name = ?, password_hash = ?, password_salt = ? WHERE id = ?')
        .bind(ownerPhone, displayName, hash, salt, existing.id)
        .run();
    } else {
      await env.DB.prepare(
        'INSERT INTO admins (id, phone, display_name, is_owner, password_hash, password_salt, created_at) VALUES (?, ?, ?, 1, ?, ?, ?)',
      )
        .bind('admin-owner', ownerPhone, displayName, hash, salt, now)
        .run();
    }
    return jsonResponse(request, { ok: true, registered: true, message: 'Owner account registered. Redirecting to Admin Login.' }, 201);
  }

  if (pathname === '/api/admin/auth/recover') {
    if (!(await checkRateLimit(request, env, 'admin_recover'))) {
      return jsonResponse(request, { error: 'Too many requests.' }, 429);
    }
    if (!env.ADMIN_SETUP_CODE) {
      return jsonResponse(request, { error: 'Configure ADMIN_SETUP_CODE in Cloudflare Worker secrets to recover owner password.' }, 503);
    }
    const body = await readBody(request);
    const phone = normalizePhone(body.phone);
    const code = clampString(body.verificationCode, 120);
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    if (phone !== ownerPhone) return jsonResponse(request, { error: 'Unauthorized phone number.' }, 403);
    if (!constantTimeEqual(code, env.ADMIN_SETUP_CODE)) return jsonResponse(request, { error: 'Invalid verification code.' }, 403);
    if (newPassword.length < 8) return jsonResponse(request, { error: 'New password must be at least 8 characters.' }, 400);

    const { hash, salt } = await hashPassword(newPassword);
    await env.DB.prepare('UPDATE admins SET password_hash = ?, password_salt = ? WHERE is_owner = 1').bind(hash, salt).run();
    await env.DB.prepare("DELETE FROM sessions WHERE session_type = 'admin'").run();
    return jsonResponse(
      request,
      { recovered: true, message: 'Owner password reset successfully.' },
      200,
      { 'Set-Cookie': buildCookie(request, ADMIN_COOKIE_NAME, '', 0) },
    );
  }

  if (pathname === '/api/admin/auth/login') {
    if (!(await checkRateLimit(request, env, 'admin_login'))) {
      return jsonResponse(request, { error: 'Too many login attempts. Please wait 15 minutes.' }, 429);
    }
    const body = await readBody(request);
    const phone = normalizePhone(body.phone);
    const password = typeof body.password === 'string' ? body.password : '';
    if (!phone || !password) return jsonResponse(request, { error: 'Phone number and password are required.' }, 400);

    let admin = await env.DB.prepare('SELECT * FROM admins WHERE phone = ? LIMIT 1').bind(phone).first();
    if (!admin && phone === ownerPhone) {
      admin = await env.DB.prepare('SELECT * FROM admins WHERE is_owner = 1 LIMIT 1').first();
    }
    if (!admin) return jsonResponse(request, { error: 'Account not registered.' }, 401);

    const envOk = Boolean(env.ADMIN_PASSCODE && phone === ownerPhone && constantTimeEqual(password, env.ADMIN_PASSCODE));
    const pwOk = envOk || (await verifyPassword(password, String(admin.password_hash || ''), String(admin.password_salt || '')));
    if (!pwOk) return jsonResponse(request, { error: 'Incorrect password.' }, 401);

    const now = new Date().toISOString();
    await env.DB.prepare('UPDATE admins SET last_login_at = ? WHERE id = ?').bind(now, admin.id).run();
    const token = await createSession(env, String(admin.id), 'admin', admin.is_owner ? 'owner' : 'admin', String(admin.phone));
    return jsonResponse(
      request,
      {
        token,
        admin: {
          id: String(admin.id),
          phone: String(admin.phone),
          displayName: String(admin.display_name),
          isOwner: Boolean(admin.is_owner),
          hasPassword: true,
          createdAt: String(admin.created_at),
          lastLoginAt: now,
        },
      },
      200,
      { 'Set-Cookie': buildCookie(request, ADMIN_COOKIE_NAME, token, ADMIN_SESSION_TTL_MS / 1000) },
    );
  }

  if (pathname === '/api/admin/auth/logout') {
    const session = await getSession(request, env, 'admin');
    if (session) {
      await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(session.token_hash).run();
    }
    return jsonResponse(
      request,
      { ok: true },
      200,
      { 'Set-Cookie': buildCookie(request, ADMIN_COOKIE_NAME, '', 0) },
    );
  }

  // ---------- Protected Admin Routes ----------
  if (pathname.startsWith('/api/admin/')) {
    const auth = await requireAdmin(request, env);
    if ('response' in auth) return auth.response;
    const adminSession = auth.session;

    if (pathname === '/api/admin/overview' && method === 'GET') {
      const [videos, catsRes, usersRes, commentsRes, adsRes, reportsRes, settingsRow, logsRes, adminsRes, notifsRes, viewsRes] =
        await Promise.all([
          listDecoratedVideos(env, null, false),
          env.DB.prepare('SELECT * FROM categories ORDER BY sort_order ASC').all(),
          env.DB.prepare('SELECT * FROM users ORDER BY last_active_at DESC').all(),
          env.DB.prepare('SELECT * FROM comments ORDER BY created_at DESC LIMIT 200').all(),
          env.DB.prepare('SELECT * FROM advertisements ORDER BY position ASC').all(),
          env.DB.prepare('SELECT * FROM reports ORDER BY created_at DESC').all(),
          env.DB.prepare("SELECT * FROM website_settings WHERE id = 'default'").first(),
          env.DB.prepare('SELECT * FROM admin_activity_logs ORDER BY created_at DESC LIMIT 100').all(),
          env.DB.prepare('SELECT id, phone, display_name, is_owner, password_hash, created_at, last_login_at FROM admins').all(),
          env.DB.prepare('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 50').all(),
          env.DB.prepare('SELECT COUNT(*) AS c FROM views WHERE day_bucket = ?').bind(todayBucket()).first<{ c: number }>(),
        ]);

      const totalViews = videos.reduce((s, v) => s + v.viewsCount, 0);
      const totalDownloads = videos.reduce((s, v) => s + (v.downloadsCount || 0), 0);
      const totalLikes = videos.reduce((s, v) => s + v.likesCount, 0);
      const totalComments = videos.reduce((s, v) => s + v.commentsCount, 0);
      const members = usersRes.results.filter((u) => u.role === 'member').length;
      const guests = usersRes.results.filter((u) => u.role === 'guest').length;
      const videoTitleMap = new Map(videos.map((v) => [v.id, v.title]));

      return jsonResponse(request, {
        stats: {
          totalUsers: usersRes.results.length,
          totalRegisteredUsers: members,
          totalGuestUsers: guests,
          activeGuestUsers: guests,
          totalVideos: videos.length,
          publishedVideos: videos.filter((v) => v.isPublished).length,
          premiumVideos: videos.filter((v) => v.isPremium).length,
          totalViews,
          viewsToday: Number(viewsRes?.c || 0),
          totalDownloads,
          totalLikes,
          totalComments,
          pendingReports: reportsRes.results.filter((r) => r.status === 'pending').length,
          dailySeries: [{ date: todayBucket(), views: Number(viewsRes?.c || 0), likes: totalLikes, comments: totalComments }],
          categorySeries: catsRes.results.map((c) => {
            const catVids = videos.filter((v) => v.categoryId === String(c.id));
            return {
              name: String(c.name),
              videos: catVids.length,
              views: catVids.reduce((s, v) => s + v.viewsCount, 0),
            };
          }),
        },
        videos,
        categories: catsRes.results.map((c) => ({
          id: String(c.id),
          name: String(c.name),
          slug: String(c.slug),
          description: String(c.description || ''),
          sortOrder: Number(c.sort_order) || 0,
        })),
        users: usersRes.results.map((u) => mapUser(u)),
        comments: commentsRes.results.map((c) => ({
          id: String(c.id),
          videoId: String(c.video_id),
          videoTitle: videoTitleMap.get(String(c.video_id)) || 'Unknown',
          userId: String(c.user_id),
          username: String(c.username),
          avatarUrl: String(c.avatar_url || ''),
          text: String(c.text),
          parentId: c.parent_id ? String(c.parent_id) : null,
          createdAt: String(c.created_at),
          isHidden: Boolean(c.is_hidden),
          likesCount: Number(c.likes_count) || 0,
        })),
        advertisements: adsRes.results.map((a) => ({
          id: String(a.id),
          placement: String(a.placement),
          label: String(a.label),
          format: String(a.format),
          code: String(a.code || ''),
          smartlinkUrl: String(a.smartlink_url || ''),
          enabled: Boolean(a.enabled),
          position: Number(a.position) || 1,
          showDesktop: Boolean(a.show_desktop),
          showMobile: Boolean(a.show_mobile),
          updatedAt: String(a.updated_at),
        })),
        reports: reportsRes.results.map((r) => ({
          id: String(r.id),
          videoId: String(r.video_id),
          videoTitle: String(r.video_title || ''),
          commentId: r.comment_id ? String(r.comment_id) : undefined,
          commentSnippet: r.comment_snippet ? String(r.comment_snippet) : undefined,
          category: String(r.category || 'other'),
          reason: String(r.reason || ''),
          details: String(r.details || ''),
          reporterId: String(r.reporter_id || ''),
          contactInfo: String(r.contact_info || ''),
          status: String(r.status || 'pending'),
          createdAt: String(r.created_at),
          resolvedAt: r.resolved_at ? String(r.resolved_at) : null,
          resolvedBy: r.resolved_by ? String(r.resolved_by) : null,
        })),
        settings: mapSettings(settingsRow),
        activityLogs: logsRes.results.map((l) => ({
          id: String(l.id),
          actorId: String(l.actor_id),
          actorRole: String(l.actor_role),
          actorLabel: String(l.actor_label),
          action: String(l.action),
          targetType: String(l.target_type),
          targetId: String(l.target_id),
          details: String(l.details || ''),
          createdAt: String(l.created_at),
        })),
        admins: adminsRes.results.map((a) => ({
          id: String(a.id),
          phone: String(a.phone),
          displayName: String(a.display_name),
          isOwner: Boolean(a.is_owner),
          hasPassword: Boolean(String(a.password_hash || '').length > 0),
          createdAt: String(a.created_at),
          lastLoginAt: a.last_login_at ? String(a.last_login_at) : null,
        })),
        notifications: notifsRes.results.map((n) => ({
          id: String(n.id),
          title: String(n.title),
          message: String(n.message),
          createdAt: String(n.created_at),
          targetVideoId: n.target_video_id ? String(n.target_video_id) : undefined,
        })),
      });
    }

    // Upload to R2
    if (pathname === '/api/admin/upload' && method === 'POST') {
      if (!env.MEDIA) {
        return jsonResponse(request, { error: 'R2 storage (MEDIA binding) is not configured in wrangler.toml.' }, 503);
      }
      const body = await readBody(request);
      const dataUrl = typeof body.dataUrl === 'string' ? body.dataUrl : '';
      const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
      if (!match) return jsonResponse(request, { error: 'Invalid upload payload.' }, 400);
      const contentType = match[1];
      const extMap: Record<string, string> = {
        'image/jpeg': 'jpg',
        'image/png': 'png',
        'image/webp': 'webp',
        'video/mp4': 'mp4',
        'video/webm': 'webm',
      };
      const ext = extMap[contentType];
      if (!ext) return jsonResponse(request, { error: 'Unsupported media format.' }, 400);
      const binary = atob(match[2]);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      const key = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
      await env.MEDIA.put(key, bytes, { httpMetadata: { contentType } });
      return jsonResponse(request, { url: `/uploads/${key}`, size: bytes.byteLength });
    }

    // Videos CRUD
    if (pathname === '/api/admin/videos' && method === 'POST') {
      const body = await readBody(request);
      const title = clampString(body.title, 160);
      if (!title) return jsonResponse(request, { error: 'Video title is required.' }, 400);
      if (!body.ownerConsentVerified) {
        return jsonResponse(request, { error: 'Consent and content ownership verification must be confirmed before publishing.' }, 400);
      }
      const id = `vid-${crypto.randomUUID().slice(0, 10)}`;
      const now = new Date().toISOString();
      await env.DB.prepare(
        'INSERT INTO videos (id, title, description, category_id, video_url, thumbnail_url, duration, duration_seconds, is_hd, is_premium, access_rule, pre_roll_ad_enabled, is_published, is_featured, owner_consent_verified, views_count, downloads_count, likes_count, comments_count, quality_options_json, uploaded_by, upload_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, 0, 0, 0, ?, ?, ?)',
      )
        .bind(
          id,
          title,
          clampString(body.description, 2000),
          clampString(body.categoryId || 'cat-originals', 80),
          clampString(body.videoUrl, 500),
          clampString(body.thumbnailUrl, 500),
          clampString(body.duration || '05:00', 20),
          Number(body.durationSeconds) || 300,
          body.isHD !== false ? 1 : 0,
          body.isPremium ? 1 : 0,
          clampString(body.accessRule || 'free', 20),
          body.preRollAdEnabled ? 1 : 0,
          body.isPublished !== false ? 1 : 0,
          body.isFeatured ? 1 : 0,
          JSON.stringify(body.qualityOptions || ['1080p HD', '720p', '480p']),
          adminSession.subject_id,
          now,
        )
        .run();
      await logActivity(env, adminSession, 'VIDEO_CREATED', 'video', id, `Created "${title}"`);
      const all = await listDecoratedVideos(env, null, false);
      return jsonResponse(request, { video: all.find((v) => v.id === id) }, 201);
    }

    const vidMatch = pathname.match(/^\/api\/admin\/videos\/([^/]+)$/);
    if (vidMatch && method === 'PATCH') {
      const id = decodeURIComponent(vidMatch[1]);
      const cur = await env.DB.prepare('SELECT * FROM videos WHERE id = ?').bind(id).first();
      if (!cur) return jsonResponse(request, { error: 'Video not found.' }, 404);
      const b = await readBody(request);
      await env.DB.prepare(
        'UPDATE videos SET title=?, description=?, category_id=?, video_url=?, thumbnail_url=?, duration=?, is_hd=?, is_premium=?, access_rule=?, pre_roll_ad_enabled=?, is_published=?, is_featured=? WHERE id=?',
      )
        .bind(
          b.title !== undefined ? clampString(b.title, 160) : cur.title,
          b.description !== undefined ? clampString(b.description, 2000) : cur.description,
          b.categoryId !== undefined ? clampString(b.categoryId, 80) : cur.category_id,
          b.videoUrl !== undefined ? clampString(b.videoUrl, 500) : cur.video_url,
          b.thumbnailUrl !== undefined ? clampString(b.thumbnailUrl, 500) : cur.thumbnail_url,
          b.duration !== undefined ? clampString(b.duration, 20) : cur.duration,
          b.isHD !== undefined ? (b.isHD ? 1 : 0) : cur.is_hd,
          b.isPremium !== undefined ? (b.isPremium ? 1 : 0) : cur.is_premium,
          b.accessRule !== undefined ? clampString(b.accessRule, 20) : cur.access_rule,
          b.preRollAdEnabled !== undefined ? (b.preRollAdEnabled ? 1 : 0) : cur.pre_roll_ad_enabled,
          b.isPublished !== undefined ? (b.isPublished ? 1 : 0) : cur.is_published,
          b.isFeatured !== undefined ? (b.isFeatured ? 1 : 0) : cur.is_featured,
          id,
        )
        .run();
      await logActivity(env, adminSession, 'VIDEO_UPDATED', 'video', id, `Updated video ${id}`);
      const all = await listDecoratedVideos(env, null, false);
      return jsonResponse(request, { video: all.find((v) => v.id === id) });
    }
    if (vidMatch && method === 'DELETE') {
      const id = decodeURIComponent(vidMatch[1]);
      await env.DB.prepare('DELETE FROM videos WHERE id = ?').bind(id).run();
      await logActivity(env, adminSession, 'VIDEO_DELETED', 'video', id, `Deleted video ${id}`);
      return jsonResponse(request, { ok: true });
    }

    // Categories CRUD
    if (pathname === '/api/admin/categories' && method === 'POST') {
      const body = await readBody(request);
      const name = clampString(body.name, 60);
      if (!name) return jsonResponse(request, { error: 'Category name is required.' }, 400);
      const id = `cat-${crypto.randomUUID().slice(0, 8)}`;
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || id;
      await env.DB.prepare('INSERT INTO categories (id, name, slug, description, sort_order) VALUES (?, ?, ?, ?, ?)')
        .bind(id, name, slug, clampString(body.description, 200), Number(body.sortOrder) || 99)
        .run();
      return jsonResponse(request, { category: { id, name, slug, description: clampString(body.description, 200), sortOrder: Number(body.sortOrder) || 99 } }, 201);
    }
    const catMatch = pathname.match(/^\/api\/admin\/categories\/([^/]+)$/);
    if (catMatch && method === 'DELETE') {
      await env.DB.prepare('DELETE FROM categories WHERE id = ?').bind(decodeURIComponent(catMatch[1])).run();
      return jsonResponse(request, { ok: true });
    }

    // Users PATCH
    const userPatchMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)$/);
    if (userPatchMatch && method === 'PATCH') {
      const id = decodeURIComponent(userPatchMatch[1]);
      const cur = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
      if (!cur) return jsonResponse(request, { error: 'User not found.' }, 404);
      const body = await readBody(request);
      await env.DB.prepare('UPDATE users SET is_banned = ?, membership = ? WHERE id = ?')
        .bind(
          body.isBanned !== undefined ? (body.isBanned ? 1 : 0) : cur.is_banned,
          body.membership === 'vip' || body.membership === 'free' ? body.membership : cur.membership,
          id,
        )
        .run();
      const updated = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
      return jsonResponse(request, { user: mapUser(updated!) });
    }

    // Comments moderation
    const admCmtMatch = pathname.match(/^\/api\/admin\/comments\/([^/]+)$/);
    if (admCmtMatch && method === 'PATCH') {
      const id = decodeURIComponent(admCmtMatch[1]);
      const body = await readBody(request);
      await env.DB.prepare('UPDATE comments SET is_hidden = ? WHERE id = ?').bind(body.isHidden ? 1 : 0, id).run();
      return jsonResponse(request, { ok: true });
    }
    if (admCmtMatch && method === 'DELETE') {
      const id = decodeURIComponent(admCmtMatch[1]);
      await env.DB.prepare('DELETE FROM comments WHERE id = ?').bind(id).run();
      return jsonResponse(request, { ok: true });
    }

    // Ads PATCH
    const adMatch = pathname.match(/^\/api\/admin\/ads\/([^/]+)$/);
    if (adMatch && method === 'PATCH') {
      const id = decodeURIComponent(adMatch[1]);
      const cur = await env.DB.prepare('SELECT * FROM advertisements WHERE id = ?').bind(id).first();
      if (!cur) return jsonResponse(request, { error: 'Ad slot not found.' }, 404);
      const b = await readBody(request);
      await env.DB.prepare(
        'UPDATE advertisements SET label=?, format=?, code=?, smartlink_url=?, enabled=?, show_desktop=?, show_mobile=?, updated_at=? WHERE id=?',
      )
        .bind(
          b.label !== undefined ? clampString(b.label, 80) : cur.label,
          b.format !== undefined ? clampString(b.format, 40) : cur.format,
          b.code !== undefined ? String(b.code).slice(0, 8000) : cur.code,
          b.smartlinkUrl !== undefined ? clampString(b.smartlinkUrl, 500) : cur.smartlink_url,
          b.enabled !== undefined ? (b.enabled ? 1 : 0) : cur.enabled,
          b.showDesktop !== undefined ? (b.showDesktop ? 1 : 0) : cur.show_desktop,
          b.showMobile !== undefined ? (b.showMobile ? 1 : 0) : cur.show_mobile,
          new Date().toISOString(),
          id,
        )
        .run();
      return jsonResponse(request, { ok: true });
    }

    // Reports PATCH
    const repMatch = pathname.match(/^\/api\/admin\/reports\/([^/]+)$/);
    if (repMatch && method === 'PATCH') {
      const id = decodeURIComponent(repMatch[1]);
      const body = await readBody(request);
      await env.DB.prepare('UPDATE reports SET status=?, resolved_at=?, resolved_by=? WHERE id=?')
        .bind(clampString(body.status || 'resolved', 30), new Date().toISOString(), adminSession.subject_id, id)
        .run();
      return jsonResponse(request, { ok: true });
    }

    // Settings PATCH
    if (pathname === '/api/admin/settings' && method === 'PATCH') {
      const cur = await env.DB.prepare("SELECT * FROM website_settings WHERE id = 'default'").first();
      const b = await readBody(request);
      await env.DB.prepare(
        "INSERT OR REPLACE INTO website_settings (id, site_name, logo_url, tagline, announcement, age_gate_enabled, age_gate_notice, default_access_mode, contact_email, copyright_email, social_links_json, about_us, privacy_policy, terms_of_service, promo_banner_json, updated_at) VALUES ('default', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
        .bind(
          b.siteName !== undefined ? clampString(b.siteName, 80) : String(cur?.site_name || 'POM POM GROUP'),
          b.logoUrl !== undefined ? clampString(b.logoUrl, 500) : String(cur?.logo_url || ''),
          b.tagline !== undefined ? clampString(b.tagline, 160) : String(cur?.tagline || ''),
          b.announcement !== undefined ? clampString(b.announcement, 300) : String(cur?.announcement || ''),
          b.ageGateEnabled !== undefined ? (b.ageGateEnabled ? 1 : 0) : cur ? Number(cur.age_gate_enabled) : 1,
          b.ageGateNotice !== undefined ? clampString(b.ageGateNotice, 500) : String(cur?.age_gate_notice || ''),
          b.defaultAccessMode !== undefined ? clampString(b.defaultAccessMode, 20) : String(cur?.default_access_mode || 'free'),
          b.contactEmail !== undefined ? clampString(b.contactEmail, 120) : String(cur?.contact_email || ''),
          b.copyrightEmail !== undefined ? clampString(b.copyrightEmail, 120) : String(cur?.copyright_email || ''),
          b.socialLinks !== undefined ? JSON.stringify(b.socialLinks) : String(cur?.social_links_json || '{}'),
          b.aboutUs !== undefined ? String(b.aboutUs).slice(0, 8000) : String(cur?.about_us || ''),
          b.privacyPolicy !== undefined ? String(b.privacyPolicy).slice(0, 8000) : String(cur?.privacy_policy || ''),
          b.termsOfService !== undefined ? String(b.termsOfService).slice(0, 8000) : String(cur?.terms_of_service || ''),
          b.promoBanner !== undefined ? JSON.stringify(b.promoBanner) : String(cur?.promo_banner_json || '{}'),
          new Date().toISOString(),
        )
        .run();
      const updated = await env.DB.prepare("SELECT * FROM website_settings WHERE id = 'default'").first();
      return jsonResponse(request, { settings: mapSettings(updated) });
    }

    // Notifications CRUD
    if (pathname === '/api/admin/notifications' && method === 'POST') {
      const b = await readBody(request);
      const title = clampString(b.title, 100);
      const message = clampString(b.message, 400);
      if (!title || !message) return jsonResponse(request, { error: 'Notification title and message are required.' }, 400);
      const id = `notif-${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      await env.DB.prepare('INSERT INTO notifications (id, title, message, created_at) VALUES (?, ?, ?, ?)').bind(id, title, message, now).run();
      return jsonResponse(request, { notification: { id, title, message, createdAt: now } }, 201);
    }
    const notifMatch = pathname.match(/^\/api\/admin\/notifications\/([^/]+)$/);
    if (notifMatch && method === 'DELETE') {
      await env.DB.prepare('DELETE FROM notifications WHERE id = ?').bind(decodeURIComponent(notifMatch[1])).run();
      return jsonResponse(request, { ok: true });
    }

    // Multi-part stats & management
    if (pathname === '/api/admin/multipart/stats' && method === 'GET') {
      const videos = await listDecoratedVideos(env, null, false);
      const accessRes = await env.DB.prepare('SELECT * FROM part_access_records ORDER BY updated_at DESC LIMIT 100').all();
      const totalViews = videos.reduce((s, v) => s + v.viewsCount, 0);
      const totalDownloads = videos.reduce((s, v) => s + (v.downloadsCount || 0), 0);
      const totalLikes = videos.reduce((s, v) => s + v.likesCount, 0);
      const totalComments = videos.reduce((s, v) => s + v.commentsCount, 0);
      return jsonResponse(request, {
        totalViews,
        totalDownloads,
        totalLikes,
        totalComments,
        totalUnlockedParts: accessRes.results.filter((r) => r.status === 'unlocked').length,
        totalUnlockAttempts: accessRes.results.length,
        unlockSuccessRate: accessRes.results.length
          ? Math.round((accessRes.results.filter((r) => r.status === 'unlocked').length / accessRes.results.length) * 100)
          : 0,
        mostDownloadedVideos: [...videos].sort((a, b) => (b.downloadsCount || 0) - (a.downloadsCount || 0)).slice(0, 6),
        mostPopularParts: [],
        accessRecords: accessRes.results.map((r) => ({
          id: String(r.id),
          videoId: String(r.video_id),
          partId: String(r.part_id),
          userId: String(r.user_id),
          completedStepIds: safeJson<string[]>(r.completed_steps_json, []),
          status: String(r.status),
          unlockedAt: r.unlocked_at ? String(r.unlocked_at) : null,
          expiresAt: r.expires_at ? String(r.expires_at) : null,
          grantedBy: r.granted_by ? String(r.granted_by) : null,
          source: String(r.source || 'free'),
          updatedAt: String(r.updated_at),
        })),
      });
    }

    const partsReorderMatch = pathname.match(/^\/api\/admin\/videos\/([^/]+)\/parts\/reorder$/);
    if (partsReorderMatch && method === 'POST') {
      const videoId = decodeURIComponent(partsReorderMatch[1]);
      const b = await readBody(request);
      const orderedIds = Array.isArray(b.partIds) ? b.partIds.map(String) : [];
      for (let i = 0; i < orderedIds.length; i++) {
        await env.DB.prepare('UPDATE video_parts SET part_number = ? WHERE id = ? AND video_id = ?')
          .bind(1000 + i, orderedIds[i], videoId)
          .run();
      }
      for (let i = 0; i < orderedIds.length; i++) {
        await env.DB.prepare('UPDATE video_parts SET part_number = ? WHERE id = ? AND video_id = ?')
          .bind(i + 1, orderedIds[i], videoId)
          .run();
      }
      return jsonResponse(request, { ok: true });
    }

    const partsAddMatch = pathname.match(/^\/api\/admin\/videos\/([^/]+)\/parts$/);
    if (partsAddMatch && method === 'POST') {
      const videoId = decodeURIComponent(partsAddMatch[1]);
      const b = await readBody(request);
      const id = `part-${crypto.randomUUID().slice(0, 8)}`;
      const countRes = await env.DB.prepare('SELECT MAX(part_number) AS m FROM video_parts WHERE video_id = ?').bind(videoId).first<{ m: number }>();
      const partNumber = Number(b.partNumber) || Number(countRes?.m || 0) + 1;
      await env.DB.prepare(
        'INSERT INTO video_parts (id, video_id, part_number, title, thumbnail_url, video_url, download_url, quality, enabled, is_published, access_method, access_duration_hours, required_steps_json, downloads_count, unlocks_count, attempts_count) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0)',
      )
        .bind(
          id,
          videoId,
          partNumber,
          clampString(b.title || `Part ${partNumber}`, 120),
          clampString(b.thumbnailUrl, 500),
          clampString(b.videoUrl, 500),
          clampString(b.downloadUrl, 500),
          b.quality === 'SD' ? 'SD' : 'HD',
          b.enabled !== false ? 1 : 0,
          b.isPublished !== false ? 1 : 0,
          clampString(b.accessMethod || 'free', 30),
          Number(b.accessDurationHours) || 24,
          JSON.stringify(b.requiredSteps || []),
        )
        .run();
      return jsonResponse(request, { ok: true, id }, 201);
    }

    const partModMatch = pathname.match(/^\/api\/admin\/videos\/([^/]+)\/parts\/([^/]+)$/);
    if (partModMatch && method === 'PATCH') {
      const partId = decodeURIComponent(partModMatch[2]);
      const cur = await env.DB.prepare('SELECT * FROM video_parts WHERE id = ?').bind(partId).first();
      if (!cur) return jsonResponse(request, { error: 'Part not found.' }, 404);
      const b = await readBody(request);
      await env.DB.prepare(
        'UPDATE video_parts SET title=?, thumbnail_url=?, video_url=?, download_url=?, quality=?, enabled=?, is_published=?, access_method=?, access_duration_hours=? WHERE id=?',
      )
        .bind(
          b.title !== undefined ? clampString(b.title, 120) : cur.title,
          b.thumbnailUrl !== undefined ? clampString(b.thumbnailUrl, 500) : cur.thumbnail_url,
          b.videoUrl !== undefined ? clampString(b.videoUrl, 500) : cur.video_url,
          b.downloadUrl !== undefined ? clampString(b.downloadUrl, 500) : cur.download_url,
          b.quality === 'SD' || b.quality === 'HD' ? b.quality : cur.quality,
          b.enabled !== undefined ? (b.enabled ? 1 : 0) : cur.enabled,
          b.isPublished !== undefined ? (b.isPublished ? 1 : 0) : cur.is_published,
          b.accessMethod !== undefined ? clampString(b.accessMethod, 30) : cur.access_method,
          b.accessDurationHours !== undefined ? Number(b.accessDurationHours) : cur.access_duration_hours,
          partId,
        )
        .run();
      return jsonResponse(request, { ok: true });
    }
    if (partModMatch && method === 'DELETE') {
      await env.DB.prepare('DELETE FROM video_parts WHERE id = ?').bind(decodeURIComponent(partModMatch[2])).run();
      return jsonResponse(request, { ok: true });
    }

    if (pathname === '/api/admin/access/grant' && method === 'POST') {
      const b = await readBody(request);
      const now = new Date().toISOString();
      const hours = Number(b.durationHours) || 24;
      const expiresAt = new Date(Date.now() + hours * 3600_000).toISOString();
      await env.DB.prepare(
        "INSERT OR REPLACE INTO part_access_records (id, video_id, part_id, user_id, completed_steps_json, status, unlocked_at, expires_at, granted_by, source, updated_at) VALUES (?, ?, ?, ?, '[]', 'unlocked', ?, ?, ?, 'admin_approved', ?)",
      )
        .bind(`acc-${crypto.randomUUID().slice(0, 10)}`, clampString(b.videoId, 80), clampString(b.partId, 80), clampString(b.userId, 80), now, expiresAt, adminSession.subject_id, now)
        .run();
      return jsonResponse(request, { ok: true });
    }
    if (pathname === '/api/admin/access/revoke' && method === 'POST') {
      const b = await readBody(request);
      await env.DB.prepare("UPDATE part_access_records SET status='revoked', updated_at=? WHERE video_id=? AND part_id=? AND user_id=?")
        .bind(new Date().toISOString(), clampString(b.videoId, 80), clampString(b.partId, 80), clampString(b.userId, 80))
        .run();
      return jsonResponse(request, { ok: true });
    }
    if (pathname === '/api/admin/admins' && method === 'POST') {
      if (adminSession.role !== 'owner') return jsonResponse(request, { error: 'Only the owner administrator can add admins.' }, 403);
      const b = await readBody(request);
      const phone = normalizePhone(b.phone);
      const password = typeof b.password === 'string' ? b.password : '';
      if (!isValidPhone(phone) || password.length < 8) return jsonResponse(request, { error: 'Valid phone and password (min 8 chars) required.' }, 400);
      const { hash, salt } = await hashPassword(password);
      await env.DB.prepare(
        'INSERT INTO admins (id, phone, display_name, is_owner, password_hash, password_salt, created_at) VALUES (?, ?, ?, 0, ?, ?, ?)',
      )
        .bind(`admin-${crypto.randomUUID().slice(0, 8)}`, phone, clampString(b.displayName || 'Admin', 60), hash, salt, new Date().toISOString())
        .run();
      return jsonResponse(request, { ok: true }, 201);
    }
  }

  return jsonResponse(request, { error: `API endpoint not found: ${method} ${pathname}` }, 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // 1. Worker API routes
    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, env, url);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Internal Worker error.';
        return jsonResponse(request, { error: `Server error: ${message}` }, 500);
      }
    }

    // 2. Uploaded media served from Cloudflare R2
    if (url.pathname.startsWith('/uploads/')) {
      if (!env.MEDIA) {
        return new Response('Media storage not configured.', { status: 503 });
      }
      const key = url.pathname.replace(/^\/uploads\//, '');
      const obj = await env.MEDIA.get(key);
      if (!obj || !obj.body) return new Response('Not Found', { status: 404 });
      return new Response(obj.body, {
        status: 200,
        headers: {
          'Content-Type': obj.httpMetadata?.contentType || 'application/octet-stream',
          'Cache-Control': 'public, max-age=31536000, immutable',
          'Accept-Ranges': 'bytes',
        },
      });
    }

    // 3. Static assets & SPA fallback (served by Workers Static Assets)
    return env.ASSETS.fetch(request);
  },
};
