import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import express, { type Request, type Response, type NextFunction } from 'express';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const OWNER_ADMIN_PHONE_RAW = (process.env.OWNER_ADMIN_PHONE || '01727936180').trim();
const ENV_ADMIN_PASSCODE = (process.env.ADMIN_PASSCODE || '').trim();
const ENV_ADMIN_SETUP_CODE = (process.env.ADMIN_SETUP_CODE || '').trim();
const SMS_WEBHOOK_URL = (process.env.SMS_WEBHOOK_URL || '').trim();
const SMS_WEBHOOK_TOKEN = (process.env.SMS_WEBHOOK_TOKEN || '').trim();
const REWARD_WEBHOOK_SECRET = (process.env.REWARD_WEBHOOK_SECRET || '').trim();
const DATA_DIR = path.resolve(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'db.json');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');

// Ensure data & uploads directories exist
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// ---------------- Types ----------------

interface StoredUser {
  id: string;
  username: string;
  contact: string;
  email?: string;
  phone?: string;
  role: 'guest' | 'member';
  membership: 'free' | 'vip';
  avatarUrl: string;
  passwordHash: string;
  passwordSalt: string;
  createdAt: string;
  lastActiveAt: string;
  isBanned: boolean;
  watchHistory: string[];
}

interface StoredAdmin {
  id: string;
  phone: string;
  displayName: string;
  isOwner: boolean;
  passwordHash: string;
  passwordSalt: string;
  createdAt: string;
  lastLoginAt: string | null;
}

type PartAccessMethod = 'free' | 'premium' | 'admin_approved' | 'verified_reward';
type PartAccessStatus = 'in_progress' | 'pending_approval' | 'unlocked' | 'revoked' | 'expired';

interface StoredUnlockStep {
  id: string;
  stepNumber: number;
  label: string;
  description: string;
  kind: 'confirm_free' | 'membership' | 'admin_approval' | 'provider_callback';
}

interface StoredVideoPart {
  id: string;
  partNumber: number;
  title: string;
  thumbnailUrl: string;
  videoUrl: string;
  downloadUrl: string;
  quality: 'HD' | 'SD';
  enabled: boolean;
  isPublished: boolean;
  accessMethod: PartAccessMethod;
  accessDurationHours: number;
  requiredSteps: StoredUnlockStep[];
  downloadsCount: number;
  unlocksCount: number;
  attemptsCount: number;
}

interface StoredVideo {
  id: string;
  title: string;
  description: string;
  categoryId: string;
  videoUrl: string;
  thumbnailUrl: string;
  duration: string;
  durationSeconds: number;
  isHD: boolean;
  isPremium: boolean;
  accessRule: 'free' | 'premium' | 'membership';
  preRollAdEnabled: boolean;
  isPublished: boolean;
  isFeatured: boolean;
  ownerConsentVerified: boolean;
  uploadDate: string;
  viewsCount: number;
  downloadsCount: number;
  likesCount: number;
  commentsCount: number;
  qualityOptions: string[];
  uploadedBy: string;
  parts: StoredVideoPart[];
}

interface StoredCategory {
  id: string;
  name: string;
  slug: string;
  description: string;
  sortOrder: number;
}

interface StoredLike {
  videoId: string;
  userId: string;
  createdAt: string;
}

interface StoredFavorite {
  videoId: string;
  userId: string;
  createdAt: string;
}

interface StoredComment {
  id: string;
  videoId: string;
  userId: string;
  username: string;
  avatarUrl: string;
  text: string;
  parentId: string | null;
  createdAt: string;
  isHidden: boolean;
  likesCount: number;
}

interface StoredCommentLike {
  commentId: string;
  userId: string;
  createdAt: string;
}

interface StoredPartAccess {
  id: string;
  videoId: string;
  partId: string;
  userId: string;
  completedStepIds: string[];
  status: PartAccessStatus;
  unlockedAt: string | null;
  expiresAt: string | null;
  grantedBy: string | null;
  source: PartAccessMethod;
  updatedAt: string;
}

interface StoredRewardClaim {
  claimId: string;
  videoId: string;
  partId: string;
  stepId: string;
  userId: string;
  provider: string;
  createdAt: string;
}

interface StoredDownloadLog {
  id: string;
  videoId: string;
  partId: string;
  userId: string;
  createdAt: string;
}

interface StoredView {
  id: string;
  videoId: string;
  viewerKey: string;
  dayBucket: string;
  createdAt: string;
}

interface StoredAd {
  id: string;
  placement: 'homepage_banner' | 'between_sections' | 'video_detail' | 'sidebar' | 'footer';
  label: string;
  format: 'banner' | 'native_banner' | 'social_bar' | 'popunder' | 'smartlink';
  code: string;
  smartlinkUrl: string;
  enabled: boolean;
  position: number;
  showDesktop: boolean;
  showMobile: boolean;
  updatedAt: string;
}

interface StoredReport {
  id: string;
  videoId: string;
  videoTitle: string;
  commentId?: string;
  commentSnippet?: string;
  category: 'copyright' | 'non_consensual' | 'underage' | 'illegal' | 'spam' | 'other';
  reason: string;
  details: string;
  reporterId: string;
  contactInfo: string;
  status: 'pending' | 'reviewed' | 'resolved' | 'takedown';
  createdAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
}

interface StoredSettings {
  siteName: string;
  logoUrl?: string;
  tagline: string;
  announcement: string;
  ageGateEnabled: boolean;
  ageGateNotice: string;
  defaultAccessMode: 'free' | 'premium' | 'membership';
  copyrightEmail: string;
  contactEmail: string;
  socialLinks?: {
    twitter?: string;
    telegram?: string;
    instagram?: string;
    youtube?: string;
  };
  aboutUs: string;
  privacyPolicy: string;
  termsOfService: string;
  promoBanner: {
    enabled: boolean;
    title: string;
    subtitle: string;
    ctaLabel: string;
    ctaTarget: 'premium' | 'categories' | 'latest' | 'url';
    ctaUrl: string;
    imageUrl: string;
  };
}

interface StoredLog {
  id: string;
  actorId: string;
  actorRole: 'owner' | 'admin' | 'system';
  actorLabel: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  createdAt: string;
}

interface StoredNotification {
  id: string;
  title: string;
  message: string;
  createdAt: string;
  targetVideoId?: string;
}

interface StoredSession {
  tokenHash: string;
  subjectId: string;
  type: 'admin' | 'user';
  role: 'owner' | 'admin' | 'member' | 'guest';
  phoneOrContact: string;
  createdAt: string;
  expiresAt: number;
}

interface StoredOtpChallenge {
  phone: string;
  codeHash: string;
  codeSalt: string;
  expiresAt: number;
  attempts: number;
  createdAt: string;
}

interface DatabaseSchema {
  users: StoredUser[];
  admins: StoredAdmin[];
  sessions: StoredSession[];
  otpChallenges: StoredOtpChallenge[];
  videos: StoredVideo[];
  categories: StoredCategory[];
  likes: StoredLike[];
  favorites: StoredFavorite[];
  comments: StoredComment[];
  commentLikes: StoredCommentLike[];
  views: StoredView[];
  partAccessRecords: StoredPartAccess[];
  rewardClaims: StoredRewardClaim[];
  downloads: StoredDownloadLog[];
  advertisements: StoredAd[];
  reports: StoredReport[];
  settings: StoredSettings;
  activityLogs: StoredLog[];
  notifications: StoredNotification[];
}

// ---------------- Security Helpers ----------------

function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, actualSalt, 64).toString('hex');
  return { hash: derived, salt: actualSalt };
}

function verifyPassword(password: string, expectedHash: string, salt: string): boolean {
  if (!expectedHash || !salt || !password) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isSafeHttpOrLocalUrl(url: string, allowEmpty = false): boolean {
  if (!url) return allowEmpty;
  const trimmed = url.trim();
  if (trimmed.startsWith('/src/assets/') || trimmed.startsWith('/uploads/')) {
    return !trimmed.includes('..');
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function clampString(input: unknown, maxLen: number): string {
  if (typeof input !== 'string') return '';
  return input.trim().slice(0, maxLen);
}

function parseDurationToSeconds(duration: string): number {
  const parts = duration.split(':').map((p) => Number(p.trim()));
  if (parts.some((n) => Number.isNaN(n) || n < 0)) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 1) return parts[0];
  return 0;
}

function todayBucket(): string {
  return new Date().toISOString().slice(0, 10);
}

function normalizePhone(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let cleaned = raw.replace(/[\s\-().]/g, '').trim();
  if (cleaned.startsWith('+88')) cleaned = cleaned.slice(3);
  else if (cleaned.startsWith('0088')) cleaned = cleaned.slice(4);
  else if (cleaned.startsWith('880') && cleaned.length === 13) cleaned = cleaned.slice(2);
  return cleaned;
}

function isValidPhone(normalized: string): boolean {
  return /^\+?\d{7,15}$/.test(normalized);
}

const OWNER_ADMIN_PHONE = normalizePhone(OWNER_ADMIN_PHONE_RAW) || '01727936180';

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

// ---------------- Persistent Session & Cookie Helpers ----------------

const USER_COOKIE_NAME = 'ppg_user_sid';
const ADMIN_COOKIE_NAME = 'ppg_admin_sid';
const ADMIN_SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours
const USER_SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 365; // 365 days permanent session

interface SessionEntry {
  tokenHash: string;
  subjectId: string;
  type: 'admin' | 'user';
  role: 'owner' | 'admin' | 'member' | 'guest';
  phoneOrContact: string;
  expiresAt: number;
  authSource: 'bearer' | 'cookie';
}

function parseCookies(req: Request): Record<string, string> {
  const raw = req.headers.cookie;
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== 'string') return out;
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

function isSecureRequest(req: Request): boolean {
  if (req.secure) return true;
  const xfProto = req.headers['x-forwarded-proto'];
  if (typeof xfProto === 'string' && xfProto.split(',')[0].trim().toLowerCase() === 'https') {
    return true;
  }
  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin.startsWith('https://')) {
    return true;
  }
  return false;
}

function appendSetCookie(res: Response, cookieStr: string): void {
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', [cookieStr]);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, cookieStr]);
  } else {
    res.setHeader('Set-Cookie', [String(existing), cookieStr]);
  }
}

function setSessionCookie(
  req: Request,
  res: Response,
  name: string,
  token: string,
  maxAgeSeconds: number,
): void {
  const attrs = [
    `${name}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
  ];
  if (isSecureRequest(req)) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  appendSetCookie(res, attrs.join('; '));
}

function clearSessionCookie(req: Request, res: Response, name: string): void {
  setSessionCookie(req, res, name, '', 0);
}

function pruneExpiredSessions(database: DatabaseSchema): void {
  const now = Date.now();
  if (!Array.isArray(database.sessions)) database.sessions = [];
  database.sessions = database.sessions.filter((s) => s.expiresAt > now);
  if (database.sessions.length > 5000) {
    database.sessions = database.sessions.slice(-5000);
  }
}

async function createPersistentSession(
  entry: Omit<StoredSession, 'tokenHash' | 'createdAt' | 'expiresAt'>,
): Promise<{ token: string; session: StoredSession }> {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const ttl = entry.type === 'admin' ? ADMIN_SESSION_TTL_MS : USER_SESSION_TTL_MS;
  const full: StoredSession = {
    ...entry,
    tokenHash,
    createdAt: new Date().toISOString(),
    expiresAt: Date.now() + ttl,
  };
  await withDbLock((database) => {
    pruneExpiredSessions(database);
    database.sessions.push(full);
  });
  return { token, session: full };
}

function lookupStoredSession(token: string, expectedType?: 'admin' | 'user'): StoredSession | null {
  if (!token) return null;
  const tokenHash = hashToken(token);
  const found = db.sessions.find((s) => s.tokenHash === tokenHash);
  if (!found) return null;
  if (expectedType && found.type !== expectedType) return null;
  if (Date.now() > found.expiresAt) return null;
  return found;
}

function getSessionFromRequest(req: Request, expectedType: 'admin' | 'user'): SessionEntry | null {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    const token = auth.slice(7).trim();
    const found = lookupStoredSession(token, expectedType);
    if (found) {
      return {
        tokenHash: found.tokenHash,
        subjectId: found.subjectId,
        type: found.type,
        role: found.role,
        phoneOrContact: found.phoneOrContact,
        expiresAt: found.expiresAt,
        authSource: 'bearer',
      };
    }
  }
  const cookies = parseCookies(req);
  const cookieName = expectedType === 'admin' ? ADMIN_COOKIE_NAME : USER_COOKIE_NAME;
  const cookieToken = cookies[cookieName];
  if (cookieToken) {
    const found = lookupStoredSession(cookieToken, expectedType);
    if (found) {
      return {
        tokenHash: found.tokenHash,
        subjectId: found.subjectId,
        type: found.type,
        role: found.role,
        phoneOrContact: found.phoneOrContact,
        expiresAt: found.expiresAt,
        authSource: 'cookie',
      };
    }
  }
  return null;
}

function isSameOriginHeader(req: Request): boolean {
  const origin = req.headers.origin;
  if (!origin || typeof origin !== 'string') return false;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const forwardedHost = typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim().toLowerCase()
      : '';
    const hostHeader = typeof req.headers.host === 'string'
      ? req.headers.host.trim().toLowerCase()
      : '';
    return (
      (Boolean(forwardedHost) && originHost === forwardedHost) ||
      (Boolean(hostHeader) && originHost === hostHeader)
    );
  } catch {
    return false;
  }
}

function passesCsrfCheck(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  if (isSameOriginHeader(req)) return true;
  const xrw = req.headers['x-requested-with'];
  if (typeof xrw === 'string' && xrw.trim().length > 0) return true;
  return false;
}

// ---------------- Atomic JSON Database & Lock ----------------

function createInitialDb(): DatabaseSchema {
  const now = new Date();
  const daysAgo = (n: number) => new Date(now.getTime() - n * 86400000).toISOString();

  const categories: StoredCategory[] = [
    {
      id: 'cat-originals',
      name: 'Originals',
      slug: 'originals',
      description: 'Flagship in-house studio productions crafted in high definition.',
      sortOrder: 1,
    },
    {
      id: 'cat-cinema',
      name: 'Late Night Cinema',
      slug: 'late-night-cinema',
      description: 'Atmospheric noir visuals and widescreen soundstage sessions.',
      sortOrder: 2,
    },
    {
      id: 'cat-backstage',
      name: 'Backstage & Studio',
      slug: 'backstage-studio',
      description: 'Color grading rooms, sound design breakdowns, and production reels.',
      sortOrder: 3,
    },
    {
      id: 'cat-editorial',
      name: 'Editorial & Fashion',
      slug: 'editorial-fashion',
      description: 'High-contrast luxury visual essays and lighting showcases.',
      sortOrder: 4,
    },
    {
      id: 'cat-vip',
      name: 'VIP Vault',
      slug: 'vip-vault',
      description: 'Premium member-exclusive releases and director cuts.',
      sortOrder: 5,
    },
  ];

  // Clean, strictly SFW luxury dark cinema demo catalog with zero fabricated stats
  const videos: StoredVideo[] = [
    {
      id: 'vid-crimson-stage',
      title: 'Crimson Soundstage: Director Opening Reel',
      description:
        'An atmospheric widescreen showcase filmed inside our flagship obsidian stage with volumetric crimson lighting and spatial studio audio.',
      categoryId: 'cat-originals',
      videoUrl: '',
      thumbnailUrl: '/src/assets/images/hero_crimson_studio_1797665936190.jpg',
      duration: '08:42',
      durationSeconds: 522,
      isHD: true,
      isPremium: false,
      accessRule: 'free',
      preRollAdEnabled: false,
      isPublished: true,
      isFeatured: true,
      ownerConsentVerified: true,
      uploadDate: daysAgo(1),
      viewsCount: 0,
      downloadsCount: 0,
      likesCount: 0,
      commentsCount: 0,
      qualityOptions: ['1080p HD', '720p', '480p'],
      uploadedBy: 'POM POM Studio',
      parts: buildDefaultParts(
        'vid-crimson-stage',
        '/src/assets/images/hero_crimson_studio_1797665936190.jpg',
        '',
        'HD',
        'free',
      ),
    },
    {
      id: 'vid-velvet-lounge',
      title: 'Private Screening Lounge — After Hours',
      description:
        'A slow-panning architectural study of our velvet screening suite lit with warm brass chandeliers and deep red stage accents.',
      categoryId: 'cat-vip',
      videoUrl: '',
      thumbnailUrl: '/src/assets/images/thumb_velvet_stage_1797665937076.jpg',
      duration: '12:15',
      durationSeconds: 735,
      isHD: true,
      isPremium: true,
      accessRule: 'premium',
      preRollAdEnabled: false,
      isPublished: true,
      isFeatured: true,
      ownerConsentVerified: true,
      uploadDate: daysAgo(2),
      viewsCount: 0,
      downloadsCount: 0,
      likesCount: 0,
      commentsCount: 0,
      qualityOptions: ['4K', '1080p HD', '720p'],
      uploadedBy: 'POM POM Studio',
      parts: buildDefaultParts(
        'vid-velvet-lounge',
        '/src/assets/images/thumb_velvet_stage_1797665937076.jpg',
        '',
        'HD',
        'premium',
      ),
    },
    {
      id: 'vid-penthouse-rain',
      title: 'Noir Horizon: Midnight Penthouse Study',
      description:
        'Rain-streaked skyline silhouettes and anamorphic bokeh captured from forty floors above the city lights after midnight.',
      categoryId: 'cat-cinema',
      videoUrl: '',
      thumbnailUrl: '/src/assets/images/thumb_noir_city_1797665937483.jpg',
      duration: '06:28',
      durationSeconds: 388,
      isHD: true,
      isPremium: false,
      accessRule: 'free',
      preRollAdEnabled: true,
      isPublished: true,
      isFeatured: true,
      ownerConsentVerified: true,
      uploadDate: daysAgo(3),
      viewsCount: 0,
      downloadsCount: 0,
      likesCount: 0,
      commentsCount: 0,
      qualityOptions: ['1080p HD', '720p', '480p'],
      uploadedBy: 'POM POM Studio',
      parts: buildDefaultParts(
        'vid-penthouse-rain',
        '/src/assets/images/thumb_noir_city_1797665937483.jpg',
        '',
        'HD',
        'free',
      ),
    },
    {
      id: 'vid-grading-suite',
      title: 'Inside the Color Suite: Obsidian & Gold',
      description:
        'A behind-the-scenes tour of the matte-black mastering desk where every POM POM GROUP release receives its signature contrast curve.',
      categoryId: 'cat-backstage',
      videoUrl: '',
      thumbnailUrl: '/src/assets/images/thumb_golden_sound_1797665936148.jpg',
      duration: '09:54',
      durationSeconds: 594,
      isHD: true,
      isPremium: false,
      accessRule: 'free',
      preRollAdEnabled: false,
      isPublished: true,
      isFeatured: false,
      ownerConsentVerified: true,
      uploadDate: daysAgo(4),
      viewsCount: 0,
      downloadsCount: 0,
      likesCount: 0,
      commentsCount: 0,
      qualityOptions: ['1080p HD', '720p'],
      uploadedBy: 'POM POM Studio',
      parts: buildDefaultParts(
        'vid-grading-suite',
        '/src/assets/images/thumb_golden_sound_1797665936148.jpg',
        '',
        'HD',
        'free',
      ),
    },
    {
      id: 'vid-silk-motion',
      title: 'Silk in Chiaroscuro — High-Speed Essay',
      description:
        'Suspended crimson satin and midnight silk sculpted with single-source rim light and captured at 120 frames per second.',
      categoryId: 'cat-editorial',
      videoUrl: '',
      thumbnailUrl: '/src/assets/images/thumb_silk_shadow_1797665937739.jpg',
      duration: '05:18',
      durationSeconds: 318,
      isHD: true,
      isPremium: true,
      accessRule: 'membership',
      preRollAdEnabled: false,
      isPublished: true,
      isFeatured: false,
      ownerConsentVerified: true,
      uploadDate: daysAgo(5),
      viewsCount: 0,
      downloadsCount: 0,
      likesCount: 0,
      commentsCount: 0,
      qualityOptions: ['1080p HD', '720p'],
      uploadedBy: 'POM POM Studio',
      parts: buildDefaultParts(
        'vid-silk-motion',
        '/src/assets/images/thumb_silk_shadow_1797665937739.jpg',
        '',
        'HD',
        'admin_approved',
      ),
    },
    {
      id: 'vid-prism-corridor',
      title: 'Corridor of Light: Architectural Finale',
      description:
        'Geometric crimson and rose light bars mirrored across dark stone create an uninterrupted visual journey through the gallery wing.',
      categoryId: 'cat-originals',
      videoUrl: '',
      thumbnailUrl: '/src/assets/images/thumb_prism_lights_1797665938344.jpg',
      duration: '07:04',
      durationSeconds: 424,
      isHD: true,
      isPremium: false,
      accessRule: 'free',
      preRollAdEnabled: false,
      isPublished: true,
      isFeatured: false,
      ownerConsentVerified: true,
      uploadDate: daysAgo(6),
      viewsCount: 0,
      downloadsCount: 0,
      likesCount: 0,
      commentsCount: 0,
      qualityOptions: ['1080p HD', '720p', '480p'],
      uploadedBy: 'POM POM Studio',
      parts: buildDefaultParts(
        'vid-prism-corridor',
        '/src/assets/images/thumb_prism_lights_1797665938344.jpg',
        '',
        'HD',
        'verified_reward',
      ),
    },
  ];

  const ads: StoredAd[] = [
    {
      id: 'ad-home-banner',
      placement: 'homepage_banner',
      label: 'Homepage Top Banner',
      format: 'banner',
      code: '',
      smartlinkUrl: '',
      enabled: false,
      position: 1,
      showDesktop: true,
      showMobile: true,
      updatedAt: now.toISOString(),
    },
    {
      id: 'ad-between-sections',
      placement: 'between_sections',
      label: 'Between Video Sections',
      format: 'native_banner',
      code: '',
      smartlinkUrl: '',
      enabled: false,
      position: 2,
      showDesktop: true,
      showMobile: true,
      updatedAt: now.toISOString(),
    },
    {
      id: 'ad-video-detail',
      placement: 'video_detail',
      label: 'Video Detail Page',
      format: 'banner',
      code: '',
      smartlinkUrl: '',
      enabled: false,
      position: 3,
      showDesktop: true,
      showMobile: true,
      updatedAt: now.toISOString(),
    },
    {
      id: 'ad-sidebar',
      placement: 'sidebar',
      label: 'Sidebar Placement',
      format: 'social_bar',
      code: '',
      smartlinkUrl: '',
      enabled: false,
      position: 4,
      showDesktop: true,
      showMobile: false,
      updatedAt: now.toISOString(),
    },
    {
      id: 'ad-footer',
      placement: 'footer',
      label: 'Footer Smartlink & Banner',
      format: 'smartlink',
      code: '',
      smartlinkUrl: '',
      enabled: false,
      position: 5,
      showDesktop: true,
      showMobile: true,
      updatedAt: now.toISOString(),
    },
  ];

  return {
    users: [],
    admins: [
      {
        id: 'admin-owner',
        phone: OWNER_ADMIN_PHONE,
        displayName: 'Platform Owner',
        isOwner: true,
        passwordHash: '',
        passwordSalt: '',
        createdAt: now.toISOString(),
        lastLoginAt: null,
      },
    ],
    sessions: [],
    otpChallenges: [],
    videos,
    categories,
    likes: [],
    favorites: [],
    comments: [],
    commentLikes: [],
    views: [],
    partAccessRecords: [],
    rewardClaims: [],
    downloads: [],
    advertisements: ads,
    reports: [],
    settings: {
      siteName: 'POM POM GROUP',
      tagline: 'Curated widescreen 18+ streaming cinema.',
      announcement: 'Only verified, authorized, and legally compliant content is permitted on POM POM GROUP.',
      ageGateEnabled: true,
      ageGateNotice:
        'This website is intended for adults aged 18 and older (or the age of majority in your jurisdiction). Self-confirmation is an entry notice only and does not replace age verification required under applicable local law.',
      defaultAccessMode: 'free',
      copyrightEmail: 'legal@pompomgroup.example',
      contactEmail: 'support@pompomgroup.example',
      aboutUs:
        'POM POM GROUP is a dark-luxury, mobile-first streaming platform engineered for authorized creators, studios, and verified 18+ catalogs. We prioritize fast playback, strict consent verification, transparent moderation, and clean viewer controls.',
      privacyPolicy:
        'We store only the data required to maintain your session, viewing history, saved favorites, comments, and moderation reports. Guest browsing requires no account registration. You may request deletion of account data or submit privacy inquiries at any time through the Contact page. Third-party ad placements, when configured by an administrator, run inside isolated sandboxed frames to protect your session.',
      termsOfService:
        'Only verified, authorized, and legally compliant content may be uploaded or linked. Illegal, non-consensual, exploitative, or underage material is strictly prohibited and subject to immediate removal and reporting. Copyright owners may submit takedown complaints using the Report dialog on any video page. Adsterra or third-party placements are never used for incentivized viewing or forced click rewards.',
      promoBanner: {
        enabled: true,
        title: 'Elevate Your Screening Experience',
        subtitle:
          'Unlock VIP Vault releases, ad-free playback, and director-grade HD collections with membership access.',
        ctaLabel: 'Explore Premium',
        ctaTarget: 'premium',
        ctaUrl: '',
        imageUrl: '/src/assets/images/thumb_silk_shadow_1797665937739.jpg',
      },
    },
    activityLogs: [
      {
        id: `log-${crypto.randomUUID().slice(0, 8)}`,
        actorId: 'system',
        actorRole: 'system',
        actorLabel: 'System',
        action: 'PLATFORM_INITIALIZED',
        targetType: 'system',
        targetId: 'bootstrap',
        details: 'Initialized POM POM GROUP database collections and allowlisted owner admin identifier.',
        createdAt: now.toISOString(),
      },
    ],
    notifications: [
      {
        id: 'notif-welcome',
        title: 'Welcome to POM POM GROUP',
        message: 'Guest browsing is ready. Save favorites, like videos, and join discussions anytime.',
        createdAt: now.toISOString(),
      },
      {
        id: 'notif-stage',
        title: 'Featured Release',
        message: 'Crimson Soundstage: Director Opening Reel is now featured on the homepage.',
        createdAt: now.toISOString(),
        targetVideoId: 'vid-crimson-stage',
      },
    ],
  };
}

let db: DatabaseSchema;
let writeQueue: Promise<unknown> = Promise.resolve();

function loadDb(): DatabaseSchema {
  try {
    if (fs.existsSync(DB_PATH)) {
      const raw = fs.readFileSync(DB_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as DatabaseSchema;
      // Guarantee allowlisted owner entry exists
      if (!parsed.admins.some((a) => a.phone === OWNER_ADMIN_PHONE)) {
        parsed.admins.unshift({
          id: 'admin-owner',
          phone: OWNER_ADMIN_PHONE,
          displayName: 'Platform Owner',
          isOwner: true,
          passwordHash: '',
          passwordSalt: '',
          createdAt: new Date().toISOString(),
          lastLoginAt: null,
        });
      }
      // Backfill new multi-part & persistent session collections on existing databases
      if (!Array.isArray(parsed.sessions)) parsed.sessions = [];
      if (!Array.isArray(parsed.otpChallenges)) parsed.otpChallenges = [];
      pruneExpiredSessions(parsed);
      if (!Array.isArray(parsed.commentLikes)) parsed.commentLikes = [];
      if (!Array.isArray(parsed.partAccessRecords)) parsed.partAccessRecords = [];
      if (!Array.isArray(parsed.rewardClaims)) parsed.rewardClaims = [];
      if (!Array.isArray(parsed.downloads)) parsed.downloads = [];
      parsed.comments.forEach((c) => {
        if (typeof c.likesCount !== 'number') c.likesCount = 0;
      });
      parsed.videos.forEach((v) => {
        if (typeof v.downloadsCount !== 'number') v.downloadsCount = 0;
        if (!Array.isArray(v.parts) || v.parts.length === 0) {
          const method: PartAccessMethod =
            v.accessRule === 'premium' || v.accessRule === 'membership' ? 'premium' : 'free';
          v.parts = buildDefaultParts(v.id, v.thumbnailUrl, v.videoUrl, v.isHD ? 'HD' : 'SD', method);
        }
      });
      return parsed;
    }
  } catch (err) {
    console.error('Failed to load db.json, initializing fresh database:', err);
  }
  const initial = createInitialDb();
  saveDbSync(initial);
  return initial;
}

function saveDbSync(data: DatabaseSchema): void {
  const tmpPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmpPath, DB_PATH);
}

function withDbLock<T>(fn: (database: DatabaseSchema) => T | Promise<T>): Promise<T> {
  const next = writeQueue.then(async () => {
    const result = await fn(db);
    saveDbSync(db);
    return result;
  });
  writeQueue = next.catch(() => {});
  return next;
}

function addActivityLog(
  database: DatabaseSchema,
  session: SessionEntry | { subjectId: string; role: 'owner' | 'admin'; phoneOrContact: string },
  action: string,
  targetType: string,
  targetId: string,
  details: string,
): void {
  database.activityLogs.unshift({
    id: `log-${crypto.randomUUID().slice(0, 8)}`,
    actorId: session.subjectId,
    actorRole: session.role === 'owner' ? 'owner' : 'admin',
    actorLabel: session.phoneOrContact,
    action,
    targetType,
    targetId,
    details: details.slice(0, 500),
    createdAt: new Date().toISOString(),
  });
  if (database.activityLogs.length > 500) {
    database.activityLogs = database.activityLogs.slice(0, 500);
  }
}

function getUserEmail(u: StoredUser): string {
  if (u.email) return u.email.toLowerCase();
  return u.contact && u.contact.includes('@') ? u.contact.toLowerCase() : '';
}

function getUserPhone(u: StoredUser): string {
  if (u.phone) return normalizePhone(u.phone) || u.phone;
  if (u.contact && !u.contact.includes('@')) return normalizePhone(u.contact) || u.contact;
  return '';
}

function sanitizeUser(u: StoredUser) {
  return {
    id: u.id,
    username: u.username,
    contact: u.contact || getUserPhone(u) || getUserEmail(u),
    email: getUserEmail(u),
    phone: getUserPhone(u),
    role: u.role,
    membership: u.membership,
    avatarUrl: u.avatarUrl,
    createdAt: u.createdAt,
    lastActiveAt: u.lastActiveAt,
    isBanned: u.isBanned,
    watchHistory: u.watchHistory,
    likedCount: db.likes.filter((l) => l.userId === u.id).length,
    commentCount: db.comments.filter((c) => c.userId === u.id).length,
    savedCount: db.favorites.filter((f) => f.userId === u.id).length,
    downloadCount: db.downloads.filter((d) => d.userId === u.id).length,
  };
}

function buildUnlockSteps(partId: string, method: PartAccessMethod, count = 4): StoredUnlockStep[] {
  const safeCount = Math.max(1, Math.min(4, count));
  const templates: Record<PartAccessMethod, Array<{ label: string; description: string; kind: StoredUnlockStep['kind'] }>> = {
    free: [
      { label: 'Confirm Access', description: 'Verify your session to unlock this free part.', kind: 'confirm_free' },
    ],
    premium: [
      { label: 'VIP Membership Check', description: 'Server verifies your account holds an active VIP membership.', kind: 'membership' },
    ],
    admin_approved: [
      { label: 'Submit Access Request', description: 'Request manual approval from the moderation team.', kind: 'admin_approval' },
      { label: 'Owner Review', description: 'An administrator approves your request in the dashboard.', kind: 'admin_approval' },
    ],
    verified_reward: [
      { label: 'Session Verification', description: 'Prepare your verified session record for this part.', kind: 'provider_callback' },
      { label: 'Partner Completion Signal', description: 'Requires a signed server-to-server callback from an approved reward provider.', kind: 'provider_callback' },
      { label: 'Duplicate Claim Check', description: 'Server ensures the provider transaction ID has not been reused.', kind: 'provider_callback' },
      { label: 'Grant Timed Access', description: 'Unlocks this part with server-enforced expiration time.', kind: 'provider_callback' },
    ],
  };

  const base = templates[method];
  const steps: StoredUnlockStep[] = [];
  const total = method === 'verified_reward' ? safeCount : base.length;
  for (let i = 0; i < total; i++) {
    const tpl = base[i] || base[base.length - 1];
    steps.push({
      id: `${partId}-step-${i + 1}`,
      stepNumber: i + 1,
      label: tpl.label,
      description: tpl.description,
      kind: tpl.kind,
    });
  }
  return steps;
}

function buildDefaultParts(
  videoId: string,
  thumbnailUrl: string,
  videoUrl: string,
  quality: 'HD' | 'SD',
  secondaryMethod: PartAccessMethod,
): StoredVideoPart[] {
  const part1Id = `${videoId}-p1`;
  const part2Id = `${videoId}-p2`;
  const part3Id = `${videoId}-p3`;
  const part4Id = `${videoId}-p4`;
  return [
    {
      id: part1Id,
      partNumber: 1,
      title: 'Part 1 — Full Opening',
      thumbnailUrl,
      videoUrl,
      downloadUrl: videoUrl,
      quality,
      enabled: true,
      isPublished: true,
      accessMethod: 'free',
      accessDurationHours: 0,
      requiredSteps: buildUnlockSteps(part1Id, 'free', 1),
      downloadsCount: 0,
      unlocksCount: 0,
      attemptsCount: 0,
    },
    {
      id: part2Id,
      partNumber: 2,
      title: 'Part 2 — Extended Cut',
      thumbnailUrl,
      videoUrl,
      downloadUrl: videoUrl,
      quality,
      enabled: true,
      isPublished: true,
      accessMethod: secondaryMethod,
      accessDurationHours: 24,
      requiredSteps: buildUnlockSteps(part2Id, secondaryMethod, secondaryMethod === 'verified_reward' ? 4 : 2),
      downloadsCount: 0,
      unlocksCount: 0,
      attemptsCount: 0,
    },
    {
      id: part3Id,
      partNumber: 3,
      title: 'Part 3 — Director Vault',
      thumbnailUrl,
      videoUrl,
      downloadUrl: videoUrl,
      quality: 'HD',
      enabled: true,
      isPublished: true,
      accessMethod: secondaryMethod === 'free' ? 'admin_approved' : secondaryMethod,
      accessDurationHours: 48,
      requiredSteps: buildUnlockSteps(
        part3Id,
        secondaryMethod === 'free' ? 'admin_approved' : secondaryMethod,
        secondaryMethod === 'verified_reward' ? 4 : 2,
      ),
      downloadsCount: 0,
      unlocksCount: 0,
      attemptsCount: 0,
    },
    {
      id: part4Id,
      partNumber: 4,
      title: 'Part 4 — Collector Finale',
      thumbnailUrl,
      videoUrl,
      downloadUrl: videoUrl,
      quality: 'HD',
      enabled: true,
      isPublished: true,
      accessMethod: 'premium',
      accessDurationHours: 72,
      requiredSteps: buildUnlockSteps(part4Id, 'premium', 1),
      downloadsCount: 0,
      unlocksCount: 0,
      attemptsCount: 0,
    },
  ];
}

function evaluatePartAccess(video: StoredVideo, part: StoredVideoPart, user?: StoredUser | null) {
  const totalSteps = Math.max(1, part.requiredSteps.length);
  const record = user
    ? db.partAccessRecords.find(
        (r) => r.videoId === video.id && r.partId === part.id && r.userId === user.id,
      )
    : undefined;

  // Free enabled published parts are immediately accessible
  if (part.accessMethod === 'free' && record?.status !== 'revoked') {
    return {
      unlocked: true,
      status: 'unlocked' as PartAccessStatus,
      completedStepIds: part.requiredSteps.map((s) => s.id),
      completedStepsCount: totalSteps,
      totalSteps,
      expiresAt: null,
      remainingSeconds: null,
      canDownload: true,
      accessMethod: part.accessMethod,
      message: 'Free access enabled.',
    };
  }

  // VIP members automatically unlock premium parts (unless explicitly revoked)
  if (part.accessMethod === 'premium' && user?.membership === 'vip' && record?.status !== 'revoked') {
    return {
      unlocked: true,
      status: 'unlocked' as PartAccessStatus,
      completedStepIds: part.requiredSteps.map((s) => s.id),
      completedStepsCount: totalSteps,
      totalSteps,
      expiresAt: null,
      remainingSeconds: null,
      canDownload: true,
      accessMethod: part.accessMethod,
      message: 'Unlocked via active VIP membership.',
    };
  }

  if (!record) {
    const defaultMsg: Record<PartAccessMethod, string> = {
      free: 'Ready to unlock.',
      premium: 'Requires an active VIP membership.',
      admin_approved: 'Requires administrator approval.',
      verified_reward: 'Requires verified server-side reward callback completion.',
    };
    return {
      unlocked: false,
      status: 'in_progress' as PartAccessStatus,
      completedStepIds: [],
      completedStepsCount: 0,
      totalSteps,
      expiresAt: null,
      remainingSeconds: null,
      canDownload: false,
      accessMethod: part.accessMethod,
      message: defaultMsg[part.accessMethod],
    };
  }

  if (record.status === 'revoked') {
    return {
      unlocked: false,
      status: 'revoked' as PartAccessStatus,
      completedStepIds: [],
      completedStepsCount: 0,
      totalSteps,
      expiresAt: null,
      remainingSeconds: null,
      canDownload: false,
      accessMethod: part.accessMethod,
      message: 'Access was revoked by an administrator.',
    };
  }

  if (record.status === 'unlocked') {
    if (record.expiresAt) {
      const remainingMs = new Date(record.expiresAt).getTime() - Date.now();
      if (remainingMs <= 0) {
        return {
          unlocked: false,
          status: 'expired' as PartAccessStatus,
          completedStepIds: [],
          completedStepsCount: 0,
          totalSteps,
          expiresAt: record.expiresAt,
          remainingSeconds: 0,
          canDownload: false,
          accessMethod: part.accessMethod,
          message: 'Your access window has expired. Unlock again to continue.',
        };
      }
      return {
        unlocked: true,
        status: 'unlocked' as PartAccessStatus,
        completedStepIds: record.completedStepIds,
        completedStepsCount: totalSteps,
        totalSteps,
        expiresAt: record.expiresAt,
        remainingSeconds: Math.floor(remainingMs / 1000),
        canDownload: true,
        accessMethod: part.accessMethod,
        message: 'Unlocked with timed access.',
      };
    }

    return {
      unlocked: true,
      status: 'unlocked' as PartAccessStatus,
      completedStepIds: record.completedStepIds,
      completedStepsCount: totalSteps,
      totalSteps,
      expiresAt: null,
      remainingSeconds: null,
      canDownload: true,
      accessMethod: part.accessMethod,
      message: 'Unlocked permanently.',
    };
  }

  const completed = record.completedStepIds.filter((id) =>
    part.requiredSteps.some((s) => s.id === id),
  );
  return {
    unlocked: false,
    status: record.status,
    completedStepIds: completed,
    completedStepsCount: completed.length,
    totalSteps,
    expiresAt: record.expiresAt,
    remainingSeconds: null,
    canDownload: false,
    accessMethod: part.accessMethod,
    message:
      record.status === 'pending_approval'
        ? 'Request submitted. Waiting for administrator approval.'
        : 'Complete the required steps to unlock this part.',
  };
}

function sanitizePartForPublic(video: StoredVideo, part: StoredVideoPart, user?: StoredUser | null) {
  const accessState = evaluatePartAccess(video, part, user);
  return {
    id: part.id,
    partNumber: part.partNumber,
    title: part.title,
    thumbnailUrl: part.thumbnailUrl,
    // Strictly hide protected URLs until server verifies valid access
    videoUrl: accessState.unlocked ? part.videoUrl : '',
    downloadUrl: accessState.unlocked ? part.downloadUrl || part.videoUrl : '',
    quality: part.quality,
    enabled: part.enabled,
    isPublished: part.isPublished,
    accessMethod: part.accessMethod,
    accessDurationHours: part.accessDurationHours,
    requiredSteps: part.requiredSteps,
    downloadsCount: part.downloadsCount,
    unlocksCount: part.unlocksCount,
    attemptsCount: part.attemptsCount,
    accessState,
  };
}

function decorateVideo(v: StoredVideo, viewerUser?: StoredUser | null, includeParts = false) {
  const category = db.categories.find((c) => c.id === v.categoryId);
  const visibleParts = (v.parts || [])
    .filter((p) => p.enabled && p.isPublished)
    .sort((a, b) => a.partNumber - b.partNumber);
  return {
    ...v,
    downloadsCount: v.downloadsCount || 0,
    partsCount: visibleParts.length,
    parts: includeParts ? visibleParts.map((p) => sanitizePartForPublic(v, p, viewerUser)) : undefined,
    categoryName: category?.name || 'Uncategorized',
    likedByMe: viewerUser
      ? db.likes.some((l) => l.videoId === v.id && l.userId === viewerUser.id)
      : false,
    favoritedByMe: viewerUser
      ? db.favorites.some((f) => f.videoId === v.id && f.userId === viewerUser.id)
      : false,
  };
}

function computeMultiPartStats() {
  const totalViews = db.videos.reduce((acc, v) => acc + v.viewsCount, 0);
  const totalDownloads = db.videos.reduce((acc, v) => acc + (v.downloadsCount || 0), 0);
  const totalLikes = db.likes.length;
  const totalComments = db.comments.length;

  let totalUnlockedParts = 0;
  let totalUnlockAttempts = 0;
  const popularParts: Array<{
    videoId: string;
    videoTitle: string;
    partId: string;
    partTitle: string;
    quality: 'HD' | 'SD';
    unlocksCount: number;
    downloadsCount: number;
    accessMethod: PartAccessMethod;
  }> = [];

  for (const v of db.videos) {
    for (const p of v.parts || []) {
      totalUnlockedParts += p.unlocksCount || 0;
      totalUnlockAttempts += p.attemptsCount || 0;
      popularParts.push({
        videoId: v.id,
        videoTitle: v.title,
        partId: p.id,
        partTitle: p.title,
        quality: p.quality,
        unlocksCount: p.unlocksCount || 0,
        downloadsCount: p.downloadsCount || 0,
        accessMethod: p.accessMethod,
      });
    }
  }

  const unlockSuccessRate =
    totalUnlockAttempts > 0 ? Math.min(100, Math.round((totalUnlockedParts / totalUnlockAttempts) * 100)) : 0;

  const mostDownloadedVideos = [...db.videos]
    .sort((a, b) => (b.downloadsCount || 0) - (a.downloadsCount || 0))
    .slice(0, 8)
    .map((v) => ({
      id: v.id,
      title: v.title,
      downloadsCount: v.downloadsCount || 0,
      viewsCount: v.viewsCount,
      partsCount: (v.parts || []).length,
    }));

  const mostPopularParts = popularParts
    .sort((a, b) => b.unlocksCount + b.downloadsCount - (a.unlocksCount + a.downloadsCount))
    .slice(0, 10);

  const accessRecords = db.partAccessRecords
    .slice()
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 120)
    .map((r) => {
      const video = db.videos.find((v) => v.id === r.videoId);
      const part = video?.parts?.find((p) => p.id === r.partId);
      const user = db.users.find((u) => u.id === r.userId);
      return {
        ...r,
        videoTitle: video?.title || 'Deleted Video',
        partTitle: part?.title || r.partId,
        username: user?.username || r.userId,
      };
    });

  return {
    totalViews,
    totalDownloads,
    totalLikes,
    totalComments,
    totalUnlockedParts,
    totalUnlockAttempts,
    unlockSuccessRate,
    mostDownloadedVideos,
    mostPopularParts,
    accessRecords,
  };
}

function computeOverviewStats() {
  const today = todayBucket();
  const oneDayAgo = Date.now() - 86400000;
  const totalUsers = db.users.length;
  const totalRegisteredUsers = db.users.filter((u) => u.role === 'member').length;
  const totalGuestUsers = db.users.filter((u) => u.role === 'guest').length;
  const activeGuestUsers = db.users.filter(
    (u) => u.role === 'guest' && new Date(u.lastActiveAt).getTime() >= oneDayAgo,
  ).length;
  const totalVideos = db.videos.length;
  const publishedVideos = db.videos.filter((v) => v.isPublished).length;
  const premiumVideos = db.videos.filter((v) => v.isPremium).length;
  const totalViews = db.videos.reduce((acc, v) => acc + v.viewsCount, 0);
  const viewsToday = db.views.filter((v) => v.dayBucket === today).length;
  const totalDownloads = db.videos.reduce((acc, v) => acc + (v.downloadsCount || 0), 0);
  const totalLikes = db.likes.length;
  const totalComments = db.comments.length;
  const pendingReports = db.reports.filter((r) => r.status === 'pending').length;

  // Build real 7-day series from recorded DB timestamps
  const dailySeries: Array<{ date: string; views: number; likes: number; comments: number }> = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
    dailySeries.push({
      date: d.slice(5),
      views: db.views.filter((v) => v.dayBucket === d).length,
      likes: db.likes.filter((l) => l.createdAt.slice(0, 10) === d).length,
      comments: db.comments.filter((c) => c.createdAt.slice(0, 10) === d).length,
    });
  }

  const categorySeries = db.categories.map((cat) => {
    const vids = db.videos.filter((v) => v.categoryId === cat.id);
    return {
      name: cat.name,
      videos: vids.length,
      views: vids.reduce((sum, v) => sum + v.viewsCount, 0),
    };
  });

  return {
    totalUsers,
    totalRegisteredUsers,
    totalGuestUsers,
    activeGuestUsers,
    totalVideos,
    publishedVideos,
    premiumVideos,
    totalViews,
    viewsToday,
    totalDownloads,
    totalLikes,
    totalComments,
    pendingReports,
    dailySeries,
    categorySeries,
  };
}

// ---------------- Auth Middleware ----------------

// Sliding-window rate limiter for auth endpoints (anti-brute-force)
const authRateBuckets = new Map<string, number[]>();
const AUTH_RATE_LIMIT_MAX = 15;
const AUTH_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;

function checkAuthRateLimit(req: Request, res: Response, bucketName: string): boolean {
  const key = `${bucketName}:${req.ip || 'unknown'}`;
  const now = Date.now();
  const recent = (authRateBuckets.get(key) || []).filter((t) => now - t < AUTH_RATE_LIMIT_WINDOW_MS);
  if (recent.length >= AUTH_RATE_LIMIT_MAX) {
    const retryAfterSec = Math.max(1, Math.ceil((AUTH_RATE_LIMIT_WINDOW_MS - (now - recent[0])) / 1000));
    res.setHeader('Retry-After', String(retryAfterSec));
    res.status(429).json({
      error: 'Too many authentication attempts. Please wait a few minutes and try again.',
    });
    return false;
  }
  recent.push(now);
  authRateBuckets.set(key, recent);
  return true;
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const session = getSessionFromRequest(req, 'admin');
  if (!session || session.type !== 'admin') {
    // Return HTTP 403 when a normal guest/member user tries to access admin routes
    const userSession = getSessionFromRequest(req, 'user');
    if (userSession) {
      res.status(403).json({ error: 'Forbidden: Administrator access required.' });
      return;
    }
    res.status(401).json({ error: 'Admin authentication required.' });
    return;
  }
  if (session.authSource === 'cookie' && !passesCsrfCheck(req)) {
    res.status(403).json({ error: 'Cross-origin request rejected.' });
    return;
  }
  const admin = db.admins.find((a) => a.id === session.subjectId);
  if (!admin) {
    res.status(401).json({ error: 'Admin account not found.' });
    return;
  }
  (req as Request & { adminSession: SessionEntry; adminUser: StoredAdmin }).adminSession = session;
  (req as Request & { adminSession: SessionEntry; adminUser: StoredAdmin }).adminUser = admin;
  next();
}

function getOptionalUser(req: Request): StoredUser | null {
  const session = getSessionFromRequest(req, 'user');
  if (session && session.type === 'user') {
    if (session.authSource === 'cookie' && !passesCsrfCheck(req)) {
      return null;
    }
    const found = db.users.find((u) => u.id === session.subjectId);
    if (found && !found.isBanned) return found;
  }
  const guestId = typeof req.headers['x-guest-id'] === 'string' ? req.headers['x-guest-id'].trim() : '';
  if (guestId) {
    const guest = db.users.find((u) => u.id === guestId && u.role === 'guest');
    if (guest && !guest.isBanned) return guest;
  }
  return null;
}

// ---------------- App Setup ----------------

db = loadDb();

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

// Strict same-origin CORS & preflight handling for /api/* (never wildcard on auth)
app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  if (origin && isSameOriginHeader(req)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Guest-Id, X-Requested-With, Accept',
    );
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

app.use(express.json({ limit: '50mb' }));

// Return clean JSON on malformed JSON request bodies
app.use((err: Error & { status?: number }, _req: Request, res: Response, next: NextFunction) => {
  if (err && (err instanceof SyntaxError || err.status === 400)) {
    res.status(400).json({ error: 'Invalid JSON request body.' });
    return;
  }
  next(err);
});

// Security headers for uploaded files
app.use(
  '/uploads',
  express.static(UPLOAD_DIR, {
    setHeaders: (res) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=86400');
    },
  }),
);

// Health
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, name: db.settings.siteName });
});

// ---------------- Public Bootstrap & Settings ----------------

app.get('/api/bootstrap', (req, res) => {
  const user = getOptionalUser(req);
  const categories = [...db.categories]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((c) => ({
      ...c,
      videoCount: db.videos.filter((v) => v.categoryId === c.id && v.isPublished).length,
    }));

  const publishedVideos = db.videos
    .filter((v) => v.isPublished)
    .map((v) => decorateVideo(v, user));

  const ads = db.advertisements
    .filter((a) => a.enabled)
    .sort((a, b) => a.position - b.position);

  const adminSession = getSessionFromRequest(req, 'admin');
  const verifiedAdmin = Boolean(
    adminSession &&
      adminSession.type === 'admin' &&
      db.admins.some(
        (a) =>
          a.id === adminSession.subjectId &&
          (normalizePhone(a.phone) === OWNER_ADMIN_PHONE || adminSession.role === 'admin'),
      ),
  );

  res.json({
    settings: db.settings,
    categories,
    videos: publishedVideos,
    advertisements: ads,
    notifications: db.notifications.slice(0, 12),
    currentUser: user ? sanitizeUser(user) : null,
    isAdmin: verifiedAdmin,
  });
});

// ---------------- Guest & User Accounts ----------------

app.post('/api/auth/guest', async (req, res) => {
  // Reuse active persistent user/member session from cookie or Bearer header first (no duplicates!)
  const existingSession = getSessionFromRequest(req, 'user');
  if (existingSession) {
    const existingUser = db.users.find((u) => u.id === existingSession.subjectId);
    if (existingUser && !existingUser.isBanned) {
      await withDbLock((database) => {
        const target = database.users.find((u) => u.id === existingUser.id);
        if (target) target.lastActiveAt = new Date().toISOString();
      });
      res.json({
        user: sanitizeUser(existingUser),
        token: null,
        restored: true,
      });
      return;
    }
  }

  const requestedId =
    clampString(req.body?.guestId, 80) ||
    (typeof req.headers['x-guest-id'] === 'string' ? req.headers['x-guest-id'].trim().slice(0, 80) : '');

  const result = await withDbLock((database) => {
    let guest = requestedId
      ? database.users.find((u) => u.id === requestedId && u.role === 'guest')
      : undefined;

    const now = new Date().toISOString();
    let createdNew = false;
    if (!guest) {
      const short = crypto.randomBytes(3).toString('hex').toUpperCase();
      guest = {
        id: `guest-${crypto.randomUUID().slice(0, 12)}`,
        username: `Guest_${short}`,
        contact: '',
        role: 'guest',
        membership: 'free',
        avatarUrl: '',
        passwordHash: '',
        passwordSalt: '',
        createdAt: now,
        lastActiveAt: now,
        isBanned: false,
        watchHistory: [],
      };
      database.users.push(guest);
      createdNew = true;
    } else {
      guest.lastActiveAt = now;
    }
    return { guest, createdNew };
  });

  const { token } = await createPersistentSession({
    subjectId: result.guest.id,
    type: 'user',
    role: 'guest',
    phoneOrContact: result.guest.username,
  });

  setSessionCookie(req, res, USER_COOKIE_NAME, token, USER_SESSION_TTL_MS / 1000);

  res.json({
    user: sanitizeUser(result.guest),
    token,
    restored: !result.createdNew,
  });
});

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

function findMemberByIdentifier(database: DatabaseSchema, identifier: string): StoredUser | undefined {
  const trimmed = identifier.trim();
  if (!trimmed) return undefined;
  if (trimmed.includes('@')) {
    const emailLower = trimmed.toLowerCase();
    return database.users.find(
      (u) => u.role === 'member' && getUserEmail(u) === emailLower,
    );
  }
  const normalized = normalizePhone(trimmed);
  const rawLower = trimmed.toLowerCase();
  return database.users.find((u) => {
    if (u.role !== 'member') return false;
    const uPhone = getUserPhone(u);
    if (normalized && uPhone && uPhone === normalized) return true;
    return u.contact.toLowerCase() === rawLower;
  });
}

app.post('/api/auth/register', async (req, res) => {
  if (!checkAuthRateLimit(req, res, 'user_register')) return;
  const username = clampString(req.body?.fullName ?? req.body?.username, 60);
  const rawEmail = clampString(req.body?.email, 120).toLowerCase();
  const rawPhone = clampString(req.body?.phone, 40);
  const rawContact = clampString(req.body?.contact, 120);

  let email = rawEmail;
  let phone = rawPhone ? normalizePhone(rawPhone) || rawPhone : '';

  // Backward compatibility for callers submitting a single `contact` field
  if (!email && !phone && rawContact) {
    if (rawContact.includes('@')) email = rawContact.toLowerCase();
    else phone = normalizePhone(rawContact) || rawContact;
  }

  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const confirmPassword =
    typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : undefined;
  const upgradeGuestId =
    clampString(req.body?.guestId, 80) || getSessionFromRequest(req, 'user')?.subjectId || '';

  if (username.length < 2) {
    res.status(400).json({ error: 'অনুগ্রহ করে আপনার পুরো নাম লিখুন (কমপক্ষে ২ অক্ষর)।' });
    return;
  }
  if (!email && !phone) {
    res.status(400).json({ error: 'কমপক্ষে একটি ইমেইল ঠিকানা অথবা মোবাইল নম্বর দিন।' });
    return;
  }
  if (email && !isValidEmail(email)) {
    res.status(400).json({ error: 'সঠিক ইমেইল ঠিকানা দিন (যেমন: name@example.com)।' });
    return;
  }
  if (phone && !isValidPhone(phone)) {
    res.status(400).json({ error: 'সঠিক মোবাইল নম্বর দিন (যেমন: 01XXXXXXXXX)।' });
    return;
  }
  if (password.length < 6) {
    res.status(400).json({ error: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' });
    return;
  }
  if (confirmPassword !== undefined && password !== confirmPassword) {
    res.status(400).json({ error: 'পাসওয়ার্ড এবং কনফার্ম পাসওয়ার্ড মিলছে না।' });
    return;
  }

  const primaryContact = phone || email;

  try {
    const user = await withDbLock((database) => {
      if (email && findMemberByIdentifier(database, email)) {
        throw new Error('EMAIL_EXISTS');
      }
      if (phone && findMemberByIdentifier(database, phone)) {
        throw new Error('PHONE_EXISTS');
      }

      const { hash, salt } = hashPassword(password);
      const now = new Date().toISOString();

      // Never grant admin role during normal user registration
      const guest = upgradeGuestId
        ? database.users.find((u) => u.id === upgradeGuestId && u.role === 'guest')
        : undefined;

      if (guest) {
        guest.username = username;
        guest.contact = primaryContact;
        guest.email = email;
        guest.phone = phone;
        guest.role = 'member';
        guest.passwordHash = hash;
        guest.passwordSalt = salt;
        guest.lastActiveAt = now;
        return guest;
      }

      const created: StoredUser = {
        id: `usr-${crypto.randomUUID().slice(0, 12)}`,
        username,
        contact: primaryContact,
        email,
        phone,
        role: 'member',
        membership: 'free',
        avatarUrl: '',
        passwordHash: hash,
        passwordSalt: salt,
        createdAt: now,
        lastActiveAt: now,
        isBanned: false,
        watchHistory: [],
      };
      database.users.push(created);
      return created;
    });

    const { token } = await createPersistentSession({
      subjectId: user.id,
      type: 'user',
      role: 'member',
      phoneOrContact: user.contact,
    });

    setSessionCookie(req, res, USER_COOKIE_NAME, token, USER_SESSION_TTL_MS / 1000);

    res.status(201).json({
      user: sanitizeUser(user),
      token,
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'EMAIL_EXISTS') {
      res.status(409).json({ error: 'এই ইমেইল ঠিকানা দিয়ে আগেই একটি অ্যাকাউন্ট খোলা হয়েছে।' });
      return;
    }
    if (err instanceof Error && err.message === 'PHONE_EXISTS') {
      res.status(409).json({ error: 'এই মোবাইল নম্বর দিয়ে আগেই একটি অ্যাকাউন্ট খোলা হয়েছে।' });
      return;
    }
    res.status(500).json({ error: 'অ্যাকাউন্ট তৈরি করতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  if (!checkAuthRateLimit(req, res, 'user_login')) return;
  const rawEmail = clampString(req.body?.email, 120);
  const rawPhone = clampString(req.body?.phone, 40);
  const rawContact = clampString(req.body?.contact, 120);
  const identifier = rawEmail || rawPhone || rawContact;
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!identifier) {
    res.status(400).json({ error: 'অনুগ্রহ করে ইমেইল অথবা মোবাইল নম্বর দিন।' });
    return;
  }
  if (!password) {
    res.status(400).json({ error: 'অনুগ্রহ করে পাসওয়ার্ড দিন।' });
    return;
  }

  const user = findMemberByIdentifier(db, identifier);
  if (!user) {
    res.status(401).json({
      error: identifier.includes('@')
        ? 'এই ইমেইল ঠিকানায় কোনো অ্যাকাউন্ট পাওয়া যায়নি।'
        : 'এই মোবাইল নম্বরে কোনো অ্যাকাউন্ট পাওয়া যায়নি।',
    });
    return;
  }
  if (!verifyPassword(password, user.passwordHash, user.passwordSalt)) {
    res.status(401).json({ error: 'পাসওয়ার্ড সঠিক নয়। অনুগ্রহ করে আবার চেষ্টা করুন।' });
    return;
  }
  if (user.isBanned) {
    res.status(403).json({ error: 'আপনার অ্যাকাউন্টটি সাময়িকভাবে স্থগিত করা হয়েছে।' });
    return;
  }

  await withDbLock((database) => {
    const target = database.users.find((u) => u.id === user.id);
    if (target) target.lastActiveAt = new Date().toISOString();
  });

  const { token } = await createPersistentSession({
    subjectId: user.id,
    type: 'user',
    role: 'member',
    phoneOrContact: user.contact,
  });

  setSessionCookie(req, res, USER_COOKIE_NAME, token, USER_SESSION_TTL_MS / 1000);

  res.json({
    user: sanitizeUser(user),
    token,
  });
});

app.post('/api/auth/logout', async (req, res) => {
  const session = getSessionFromRequest(req, 'user');
  if (session) {
    await withDbLock((database) => {
      database.sessions = database.sessions.filter((s) => s.tokenHash !== session.tokenHash);
    });
  }
  clearSessionCookie(req, res, USER_COOKIE_NAME);
  res.json({ ok: true });
});

app.patch('/api/profile', async (req, res) => {
  const user = getOptionalUser(req);
  if (!user) {
    res.status(401).json({ error: 'অনুগ্রহ করে প্রথমে লগইন করুন।' });
    return;
  }

  const username =
    req.body?.fullName !== undefined || req.body?.username !== undefined
      ? clampString(req.body?.fullName ?? req.body?.username, 60)
      : undefined;
  const avatarUrl = req.body?.avatarUrl !== undefined ? clampString(req.body.avatarUrl, 500) : undefined;
  const rawEmail = req.body?.email !== undefined ? clampString(req.body.email, 120).toLowerCase() : undefined;
  const rawPhone = req.body?.phone !== undefined ? clampString(req.body.phone, 40) : undefined;
  const normalizedPhone =
    rawPhone !== undefined ? (rawPhone === '' ? '' : normalizePhone(rawPhone) || rawPhone) : undefined;

  if (avatarUrl !== undefined && avatarUrl !== '' && !isSafeHttpOrLocalUrl(avatarUrl)) {
    res.status(400).json({ error: 'সঠিক প্রোফাইল ছবির লিংক দিন।' });
    return;
  }
  if (rawEmail !== undefined && rawEmail !== '' && !isValidEmail(rawEmail)) {
    res.status(400).json({ error: 'সঠিক ইমেইল ঠিকানা দিন।' });
    return;
  }
  if (normalizedPhone !== undefined && normalizedPhone !== '' && !isValidPhone(normalizedPhone)) {
    res.status(400).json({ error: 'সঠিক মোবাইল নম্বর দিন।' });
    return;
  }

  try {
    const updated = await withDbLock((database) => {
      const target = database.users.find((u) => u.id === user.id);
      if (!target) return null;

      if (target.role === 'member') {
        if (rawEmail) {
          const dupEmail = database.users.find(
            (u) => u.id !== target.id && u.role === 'member' && getUserEmail(u) === rawEmail,
          );
          if (dupEmail) throw new Error('EMAIL_EXISTS');
        }
        if (normalizedPhone) {
          const dupPhone = database.users.find(
            (u) => u.id !== target.id && u.role === 'member' && getUserPhone(u) === normalizedPhone,
          );
          if (dupPhone) throw new Error('PHONE_EXISTS');
        }
      }

      if (username !== undefined && username.length >= 2) target.username = username;
      if (avatarUrl !== undefined) target.avatarUrl = avatarUrl;
      if (target.role === 'member') {
        const nextEmail = rawEmail !== undefined ? rawEmail : getUserEmail(target);
        const nextPhone = normalizedPhone !== undefined ? normalizedPhone : getUserPhone(target);
        if (!nextEmail && !nextPhone) {
          throw new Error('CONTACT_REQUIRED');
        }
        target.email = nextEmail;
        target.phone = nextPhone;
        target.contact = nextPhone || nextEmail;
      }
      target.lastActiveAt = new Date().toISOString();
      return target;
    });

    if (!updated) {
      res.status(404).json({ error: 'ব্যবহারকারী পাওয়া যায়নি।' });
      return;
    }

    res.json({ user: sanitizeUser(updated) });
  } catch (err) {
    if (err instanceof Error && err.message === 'EMAIL_EXISTS') {
      res.status(409).json({ error: 'এই ইমেইল ঠিকানাটি অন্য একটি অ্যাকাউন্টে ব্যবহৃত হচ্ছে।' });
      return;
    }
    if (err instanceof Error && err.message === 'PHONE_EXISTS') {
      res.status(409).json({ error: 'এই মোবাইল নম্বরটি অন্য একটি অ্যাকাউন্টে ব্যবহৃত হচ্ছে।' });
      return;
    }
    if (err instanceof Error && err.message === 'CONTACT_REQUIRED') {
      res.status(400).json({ error: 'কমপক্ষে একটি ইমেইল অথবা মোবাইল নম্বর রাখতে হবে।' });
      return;
    }
    res.status(500).json({ error: 'প্রোফাইল আপডেট করতে সমস্যা হয়েছে।' });
  }
});

app.post('/api/profile/change-password', async (req, res) => {
  const user = getOptionalUser(req);
  if (!user || user.role !== 'member') {
    res.status(401).json({ error: 'পাসওয়ার্ড পরিবর্তনের জন্য লগইন থাকা আবশ্যক।' });
    return;
  }

  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  const confirmPassword = typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';

  if (!currentPassword || !verifyPassword(currentPassword, user.passwordHash, user.passwordSalt)) {
    res.status(401).json({ error: 'বর্তমান পাসওয়ার্ড সঠিক নয়।' });
    return;
  }
  if (newPassword.length < 6) {
    res.status(400).json({ error: 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' });
    return;
  }
  if (newPassword !== confirmPassword) {
    res.status(400).json({ error: 'নতুন পাসওয়ার্ড এবং কনফার্ম পাসওয়ার্ড মিলছে না।' });
    return;
  }

  await withDbLock((database) => {
    const target = database.users.find((u) => u.id === user.id);
    if (!target) return;
    const { hash, salt } = hashPassword(newPassword);
    target.passwordHash = hash;
    target.passwordSalt = salt;
    target.lastActiveAt = new Date().toISOString();
  });

  res.json({ ok: true, message: 'পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে।' });
});

app.get('/api/profile/activity', (req, res) => {
  const user = getOptionalUser(req);
  if (!user) {
    res.status(401).json({ error: 'Session required.' });
    return;
  }

  const likedIds = new Set(db.likes.filter((l) => l.userId === user.id).map((l) => l.videoId));
  const savedIds = new Set(db.favorites.filter((f) => f.userId === user.id).map((f) => f.videoId));
  const historyVideos = user.watchHistory
    .map((id) => db.videos.find((v) => v.id === id && v.isPublished))
    .filter((v): v is StoredVideo => Boolean(v))
    .map((v) => decorateVideo(v, user));

  const likedVideos = db.videos
    .filter((v) => likedIds.has(v.id) && v.isPublished)
    .map((v) => decorateVideo(v, user));

  const savedVideos = db.videos
    .filter((v) => savedIds.has(v.id) && v.isPublished)
    .map((v) => decorateVideo(v, user));

  const comments = db.comments
    .filter((c) => c.userId === user.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((c) => ({
      ...c,
      videoTitle: db.videos.find((v) => v.id === c.videoId)?.title || 'Unknown Video',
    }));

  const downloads = db.downloads
    .filter((d) => d.userId === user.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((d) => {
      const video = db.videos.find((v) => v.id === d.videoId);
      const part = video?.parts?.find((p) => p.id === d.partId);
      return {
        id: d.id,
        videoId: d.videoId,
        videoTitle: video?.title || 'Deleted Video',
        thumbnailUrl: part?.thumbnailUrl || video?.thumbnailUrl || '',
        partId: d.partId,
        partTitle: part?.title || `Part ${part?.partNumber || 1}`,
        quality: part?.quality || 'HD',
        createdAt: d.createdAt,
      };
    });

  res.json({
    likedVideos,
    savedVideos,
    historyVideos,
    comments,
    downloads,
  });
});

// ---------------- Public Videos & Social ----------------

app.get('/api/videos/:id', (req, res) => {
  const user = getOptionalUser(req);
  const video = db.videos.find((v) => v.id === req.params.id && v.isPublished);
  if (!video) {
    res.status(404).json({ error: 'Video not found.' });
    return;
  }

  const comments = db.comments
    .filter((c) => c.videoId === video.id && !c.isHidden)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((c) => ({
      ...c,
      likesCount: c.likesCount || 0,
      likedByMe: user
        ? db.commentLikes.some((cl) => cl.commentId === c.id && cl.userId === user.id)
        : false,
    }));

  const related = db.videos
    .filter((v) => v.isPublished && v.id !== video.id)
    .sort((a, b) => (a.categoryId === video.categoryId ? -1 : 1) - (b.categoryId === video.categoryId ? -1 : 1))
    .slice(0, 6)
    .map((v) => decorateVideo(v, user));

  res.json({
    video: decorateVideo(video, user, true),
    comments,
    related,
  });
});

// Request or advance access for a specific video part (STRICT server-side validation)
app.post('/api/videos/:videoId/parts/:partId/request-access', async (req, res) => {
  const user = getOptionalUser(req);
  if (!user) {
    res.status(401).json({ error: 'Active session required to unlock parts.' });
    return;
  }

  const result = await withDbLock((database) => {
    const video = database.videos.find((v) => v.id === req.params.videoId && v.isPublished);
    if (!video) return { status: 404, body: { error: 'Video not found.' } };
    const part = (video.parts || []).find((p) => p.id === req.params.partId && p.enabled && p.isPublished);
    if (!part) return { status: 404, body: { error: 'Video part not available.' } };

    let record = database.partAccessRecords.find(
      (r) => r.videoId === video.id && r.partId === part.id && r.userId === user.id,
    );
    const now = new Date().toISOString();

    if (record?.status === 'revoked') {
      return {
        status: 403,
        body: {
          error: 'Access to this part was revoked by an administrator.',
          accessState: evaluatePartAccess(video, part, user),
        },
      };
    }

    if (!record) {
      record = {
        id: `acc-${crypto.randomUUID().slice(0, 10)}`,
        videoId: video.id,
        partId: part.id,
        userId: user.id,
        completedStepIds: [],
        status: 'in_progress',
        unlockedAt: null,
        expiresAt: null,
        grantedBy: null,
        source: part.accessMethod,
        updatedAt: now,
      };
      database.partAccessRecords.push(record);
      part.attemptsCount = (part.attemptsCount || 0) + 1;
    }

    if (part.accessMethod === 'free') {
      record.completedStepIds = part.requiredSteps.map((s) => s.id);
      record.status = 'unlocked';
      record.unlockedAt = now;
      record.expiresAt = part.accessDurationHours > 0
        ? new Date(Date.now() + part.accessDurationHours * 3600000).toISOString()
        : null;
      record.updatedAt = now;
      part.unlocksCount = (part.unlocksCount || 0) + 1;
      return { status: 200, body: { part: sanitizePartForPublic(video, part, user) } };
    }

    if (part.accessMethod === 'premium') {
      if (user.membership === 'vip') {
        record.completedStepIds = part.requiredSteps.map((s) => s.id);
        record.status = 'unlocked';
        record.unlockedAt = now;
        record.expiresAt = part.accessDurationHours > 0
          ? new Date(Date.now() + part.accessDurationHours * 3600000).toISOString()
          : null;
        record.updatedAt = now;
        part.unlocksCount = (part.unlocksCount || 0) + 1;
        return { status: 200, body: { part: sanitizePartForPublic(video, part, user) } };
      }
      return {
        status: 403,
        body: {
          error: 'VIP membership required. Contact an administrator or upgrade your membership.',
          accessState: evaluatePartAccess(video, part, user),
        },
      };
    }

    if (part.accessMethod === 'admin_approved') {
      const firstStep = part.requiredSteps[0];
      if (firstStep && !record.completedStepIds.includes(firstStep.id)) {
        record.completedStepIds.push(firstStep.id);
      }
      record.status = 'pending_approval';
      record.updatedAt = now;
      return {
        status: 202,
        body: {
          message: 'Access request submitted for administrator review.',
          part: sanitizePartForPublic(video, part, user),
        },
      };
    }

    // verified_reward: NEVER unlock based on client timer or ordinary ad visits!
    return {
      status: 202,
      body: {
        message:
          'Reward verification requires a signed server-to-server callback from an approved incentivized provider. Ordinary Adsterra impressions, clicks, popunders, and Smartlinks cannot unlock parts.',
        rewardCallbackConfigured: REWARD_WEBHOOK_SECRET.length > 0,
        part: sanitizePartForPublic(video, part, user),
      },
    };
  });

  res.status(result.status).json(result.body);
});

// Server-to-server reward callback endpoint (HMAC-SHA256 verified, fail-closed)
app.post('/api/rewards/callback', async (req, res) => {
  if (!REWARD_WEBHOOK_SECRET) {
    res.status(503).json({
      error: 'Approved reward callback secret (REWARD_WEBHOOK_SECRET) is not configured on the server.',
    });
    return;
  }

  const signature = typeof req.headers['x-reward-signature'] === 'string'
    ? req.headers['x-reward-signature'].trim()
    : '';
  const payloadStr = JSON.stringify(req.body || {});
  const expectedSig = crypto
    .createHmac('sha256', REWARD_WEBHOOK_SECRET)
    .update(payloadStr)
    .digest('hex');

  if (!signature || !constantTimeEquals(signature, expectedSig)) {
    res.status(401).json({ error: 'Invalid callback signature.' });
    return;
  }

  const claimId = clampString(req.body?.claimId, 120);
  const videoId = clampString(req.body?.videoId, 80);
  const partId = clampString(req.body?.partId, 80);
  const stepId = clampString(req.body?.stepId, 80);
  const userId = clampString(req.body?.userId, 80);
  const provider = clampString(req.body?.provider, 80) || 'approved_provider';

  if (!claimId || !videoId || !partId || !userId) {
    res.status(400).json({ error: 'Missing required callback fields.' });
    return;
  }

  const result = await withDbLock((database) => {
    if (database.rewardClaims.some((c) => c.claimId === claimId)) {
      return { status: 409, body: { error: 'Duplicate claim ID rejected.' } };
    }

    const video = database.videos.find((v) => v.id === videoId);
    const part = video?.parts?.find((p) => p.id === partId && p.accessMethod === 'verified_reward');
    if (!video || !part) {
      return { status: 404, body: { error: 'Target reward-gated part not found.' } };
    }

    const now = new Date().toISOString();
    database.rewardClaims.push({
      claimId,
      videoId,
      partId,
      stepId: stepId || part.requiredSteps[0]?.id || '',
      userId,
      provider,
      createdAt: now,
    });

    let record = database.partAccessRecords.find(
      (r) => r.videoId === videoId && r.partId === partId && r.userId === userId,
    );
    if (!record) {
      record = {
        id: `acc-${crypto.randomUUID().slice(0, 10)}`,
        videoId,
        partId,
        userId,
        completedStepIds: [],
        status: 'in_progress',
        unlockedAt: null,
        expiresAt: null,
        grantedBy: null,
        source: 'verified_reward',
        updatedAt: now,
      };
      database.partAccessRecords.push(record);
      part.attemptsCount = (part.attemptsCount || 0) + 1;
    }

    const nextStepId = stepId && part.requiredSteps.some((s) => s.id === stepId)
      ? stepId
      : part.requiredSteps.find((s) => !record!.completedStepIds.includes(s.id))?.id;

    if (nextStepId && !record.completedStepIds.includes(nextStepId)) {
      record.completedStepIds.push(nextStepId);
    }

    if (record.completedStepIds.length >= part.requiredSteps.length) {
      record.status = 'unlocked';
      record.unlockedAt = now;
      record.expiresAt = part.accessDurationHours > 0
        ? new Date(Date.now() + part.accessDurationHours * 3600000).toISOString()
        : null;
      part.unlocksCount = (part.unlocksCount || 0) + 1;
    }
    record.updatedAt = now;

    return { status: 200, body: { ok: true, unlocked: record.status === 'unlocked' } };
  });

  res.status(result.status).json(result.body);
});

// Protected Part Download (verifies authorization strictly server-side & counts completed downloads)
app.post('/api/videos/:videoId/parts/:partId/download', async (req, res) => {
  const user = getOptionalUser(req);
  const video = db.videos.find((v) => v.id === req.params.videoId && v.isPublished);
  if (!video) {
    res.status(404).json({ error: 'Video not found.' });
    return;
  }
  const part = (video.parts || []).find((p) => p.id === req.params.partId && p.enabled && p.isPublished);
  if (!part) {
    res.status(404).json({ error: 'Video part not found.' });
    return;
  }

  const access = evaluatePartAccess(video, part, user);
  if (!access.unlocked) {
    res.status(403).json({ error: 'Unlock this video part before downloading.' });
    return;
  }

  const targetUrl = part.downloadUrl || part.videoUrl;
  if (!targetUrl || !isSafeHttpOrLocalUrl(targetUrl)) {
    res.status(404).json({ error: 'No authorized download file is attached to this part yet.' });
    return;
  }

  const counts = await withDbLock((database) => {
    const dbVideo = database.videos.find((v) => v.id === video.id);
    const dbPart = dbVideo?.parts?.find((p) => p.id === part.id);
    if (!dbVideo || !dbPart) return { downloadsCount: 0, partDownloadsCount: 0 };

    dbVideo.downloadsCount = (dbVideo.downloadsCount || 0) + 1;
    dbPart.downloadsCount = (dbPart.downloadsCount || 0) + 1;
    database.downloads.push({
      id: `dl-${crypto.randomUUID().slice(0, 10)}`,
      videoId: dbVideo.id,
      partId: dbPart.id,
      userId: user?.id || 'anonymous',
      createdAt: new Date().toISOString(),
    });
    return {
      downloadsCount: dbVideo.downloadsCount,
      partDownloadsCount: dbPart.downloadsCount,
    };
  });

  res.json({
    downloadUrl: targetUrl,
    filename: `${part.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.mp4`,
    ...counts,
  });
});

// Stream local uploaded file safely only if authorized
app.get('/api/videos/:videoId/parts/:partId/file', (req, res) => {
  const user = getOptionalUser(req);
  const video = db.videos.find((v) => v.id === req.params.videoId && v.isPublished);
  const part = video?.parts?.find((p) => p.id === req.params.partId && p.enabled && p.isPublished);
  if (!video || !part) {
    res.status(404).json({ error: 'Part not found.' });
    return;
  }
  const access = evaluatePartAccess(video, part, user);
  if (!access.unlocked) {
    res.status(403).json({ error: 'Unauthorized download.' });
    return;
  }
  const targetUrl = part.downloadUrl || part.videoUrl;
  if (!targetUrl.startsWith('/uploads/')) {
    res.status(400).json({ error: 'External URL — use POST download endpoint.' });
    return;
  }
  const fileName = path.basename(targetUrl);
  const resolved = path.resolve(UPLOAD_DIR, fileName);
  if (!resolved.startsWith(UPLOAD_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'File missing.' });
    return;
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.download(resolved);
});

app.post('/api/videos/:id/view', async (req, res) => {
  const user = getOptionalUser(req);
  const playedSeconds = Number(req.body?.playedSeconds) || 0;
  // Require genuine playback threshold (>= 5 seconds)
  if (playedSeconds < 5) {
    res.status(400).json({ error: 'Playback threshold not met for genuine view.' });
    return;
  }

  const viewerKey = user ? `u:${user.id}` : `ip:${req.ip || 'anon'}`;
  const day = todayBucket();

  const result = await withDbLock((database) => {
    const video = database.videos.find((v) => v.id === req.params.id && v.isPublished);
    if (!video) return null;

    // Record watch history
    if (user) {
      const targetUser = database.users.find((u) => u.id === user.id);
      if (targetUser) {
        targetUser.watchHistory = [
          video.id,
          ...targetUser.watchHistory.filter((id) => id !== video.id),
        ].slice(0, 50);
        targetUser.lastActiveAt = new Date().toISOString();
      }
    }

    // Prevent duplicate views on the same day from the same viewer
    const exists = database.views.some(
      (vw) => vw.videoId === video.id && vw.viewerKey === viewerKey && vw.dayBucket === day,
    );
    if (!exists) {
      database.views.push({
        id: `vw-${crypto.randomUUID().slice(0, 10)}`,
        videoId: video.id,
        viewerKey,
        dayBucket: day,
        createdAt: new Date().toISOString(),
      });
      video.viewsCount += 1;
    }

    return { viewsCount: video.viewsCount, counted: !exists };
  });

  if (!result) {
    res.status(404).json({ error: 'Video not found.' });
    return;
  }

  res.json(result);
});

app.post('/api/videos/:id/like', async (req, res) => {
  const user = getOptionalUser(req);
  if (!user) {
    res.status(401).json({ error: 'Session required to like videos.' });
    return;
  }

  const result = await withDbLock((database) => {
    const video = database.videos.find((v) => v.id === req.params.id && v.isPublished);
    if (!video) return null;

    const idx = database.likes.findIndex((l) => l.videoId === video.id && l.userId === user.id);
    let liked = false;
    if (idx >= 0) {
      database.likes.splice(idx, 1);
      video.likesCount = Math.max(0, video.likesCount - 1);
      liked = false;
    } else {
      database.likes.push({
        videoId: video.id,
        userId: user.id,
        createdAt: new Date().toISOString(),
      });
      video.likesCount += 1;
      liked = true;
    }
    return { liked, likesCount: video.likesCount };
  });

  if (!result) {
    res.status(404).json({ error: 'Video not found.' });
    return;
  }
  res.json(result);
});

app.post('/api/videos/:id/favorite', async (req, res) => {
  const user = getOptionalUser(req);
  if (!user) {
    res.status(401).json({ error: 'Session required to save videos.' });
    return;
  }

  const result = await withDbLock((database) => {
    const video = database.videos.find((v) => v.id === req.params.id && v.isPublished);
    if (!video) return null;

    const idx = database.favorites.findIndex((f) => f.videoId === video.id && f.userId === user.id);
    let favorited = false;
    if (idx >= 0) {
      database.favorites.splice(idx, 1);
      favorited = false;
    } else {
      database.favorites.push({
        videoId: video.id,
        userId: user.id,
        createdAt: new Date().toISOString(),
      });
      favorited = true;
    }
    return { favorited };
  });

  if (!result) {
    res.status(404).json({ error: 'Video not found.' });
    return;
  }
  res.json(result);
});

app.post('/api/videos/:id/comments', async (req, res) => {
  const user = getOptionalUser(req);
  if (!user) {
    res.status(401).json({ error: 'Session required to comment.' });
    return;
  }
  const text = clampString(req.body?.text, 800);
  const parentId = req.body?.parentId ? clampString(req.body.parentId, 60) : null;

  if (text.length < 1) {
    res.status(400).json({ error: 'Comment text cannot be empty.' });
    return;
  }

  const result = await withDbLock((database) => {
    const video = database.videos.find((v) => v.id === req.params.id && v.isPublished);
    if (!video) return null;

    if (parentId) {
      const parentExists = database.comments.some((c) => c.id === parentId && c.videoId === video.id);
      if (!parentExists) return null;
    }

    const comment: StoredComment = {
      id: `cmt-${crypto.randomUUID().slice(0, 10)}`,
      videoId: video.id,
      userId: user.id,
      username: user.username,
      avatarUrl: user.avatarUrl,
      text,
      parentId,
      createdAt: new Date().toISOString(),
      isHidden: false,
      likesCount: 0,
    };
    database.comments.push(comment);
    video.commentsCount += 1;
    return { comment: { ...comment, likedByMe: false }, commentsCount: video.commentsCount };
  });

  if (!result) {
    res.status(404).json({ error: 'Video or parent comment not found.' });
    return;
  }
  res.status(201).json(result);
});

app.post('/api/comments/:id/like', async (req, res) => {
  const user = getOptionalUser(req);
  if (!user) {
    res.status(401).json({ error: 'Session required to like comments.' });
    return;
  }
  const result = await withDbLock((database) => {
    const comment = database.comments.find((c) => c.id === req.params.id && !c.isHidden);
    if (!comment) return null;
    const idx = database.commentLikes.findIndex(
      (cl) => cl.commentId === comment.id && cl.userId === user.id,
    );
    let liked = false;
    if (idx >= 0) {
      database.commentLikes.splice(idx, 1);
      comment.likesCount = Math.max(0, (comment.likesCount || 0) - 1);
      liked = false;
    } else {
      database.commentLikes.push({
        commentId: comment.id,
        userId: user.id,
        createdAt: new Date().toISOString(),
      });
      comment.likesCount = (comment.likesCount || 0) + 1;
      liked = true;
    }
    return { liked, likesCount: comment.likesCount };
  });
  if (!result) {
    res.status(404).json({ error: 'Comment not found.' });
    return;
  }
  res.json(result);
});

app.delete('/api/comments/:id', async (req, res) => {
  const user = getOptionalUser(req);
  if (!user) {
    res.status(401).json({ error: 'Session required.' });
    return;
  }

  const result = await withDbLock((database) => {
    const idx = database.comments.findIndex((c) => c.id === req.params.id);
    if (idx < 0) return 'NOT_FOUND';
    const comment = database.comments[idx];
    if (comment.userId !== user.id) return 'FORBIDDEN';

    // Delete comment and its direct replies
    const removedIds = new Set([comment.id]);
    database.comments = database.comments.filter((c) => {
      if (c.id === comment.id || c.parentId === comment.id) {
        removedIds.add(c.id);
        return false;
      }
      return true;
    });

    const video = database.videos.find((v) => v.id === comment.videoId);
    if (video) {
      video.commentsCount = Math.max(0, video.commentsCount - removedIds.size);
    }
    return { deletedCount: removedIds.size, videoId: comment.videoId };
  });

  if (result === 'NOT_FOUND') {
    res.status(404).json({ error: 'Comment not found.' });
    return;
  }
  if (result === 'FORBIDDEN') {
    res.status(403).json({ error: 'You can only delete your own comments.' });
    return;
  }
  res.json(result);
});

app.post('/api/reports', async (req, res) => {
  const user = getOptionalUser(req);
  const videoId = clampString(req.body?.videoId, 80);
  const category = clampString(req.body?.category, 40) as StoredReport['category'];
  const reason = clampString(req.body?.reason, 140);
  const details = clampString(req.body?.details, 1500);
  const contactInfo = clampString(req.body?.contactInfo, 160);

  const allowedCategories: StoredReport['category'][] = [
    'copyright',
    'non_consensual',
    'underage',
    'illegal',
    'spam',
    'other',
  ];
  if (!allowedCategories.includes(category)) {
    res.status(400).json({ error: 'Invalid report category.' });
    return;
  }
  if (!reason) {
    res.status(400).json({ error: 'Please provide a brief reason for your report.' });
    return;
  }

  const report = await withDbLock((database) => {
    const video = database.videos.find((v) => v.id === videoId);
    const commentId = clampString(req.body?.commentId, 80) || undefined;
    const comment = commentId ? database.comments.find((c) => c.id === commentId) : undefined;
    const entry: StoredReport = {
      id: `rpt-${crypto.randomUUID().slice(0, 10)}`,
      videoId,
      videoTitle: video?.title || 'Platform / General',
      commentId,
      commentSnippet: comment?.text.slice(0, 180),
      category,
      reason,
      details,
      reporterId: user?.id || 'anonymous',
      contactInfo,
      status: 'pending',
      createdAt: new Date().toISOString(),
      resolvedAt: null,
      resolvedBy: null,
    };
    database.reports.unshift(entry);
    return entry;
  });

  res.status(201).json({ report });
});

// ---------------- Admin Auth & Exclusive Owner Registration ----------------

function isSafeWebhookUrl(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

app.get('/api/admin/auth/status', (req, res) => {
  const owner = db.admins.find((a) => normalizePhone(a.phone) === OWNER_ADMIN_PHONE);
  const hasEnvPasscode = ENV_ADMIN_PASSCODE.length > 0;
  const hasSavedHash = Boolean(owner?.passwordHash);
  const smsConfigured = SMS_WEBHOOK_URL.length > 0 && isSafeWebhookUrl(SMS_WEBHOOK_URL);
  const setupCodeConfigured = ENV_ADMIN_SETUP_CODE.length > 0;
  const session = getSessionFromRequest(req, 'admin');
  const activeAdmin =
    session && session.type === 'admin'
      ? db.admins.find((a) => a.id === session.subjectId)
      : undefined;

  res.json({
    setupRequired: !hasEnvPasscode && !hasSavedHash,
    ownerRegistered: hasEnvPasscode || hasSavedHash,
    ownerHasPassword: hasSavedHash,
    ownerRecordIncomplete: Boolean(owner) && !hasSavedHash && !hasEnvPasscode,
    envPasscodeActive: hasEnvPasscode,
    otpRequired: smsConfigured,
    smsDeliveryConfigured: smsConfigured,
    setupCodeRequired: setupCodeConfigured,
    recoveryAvailable: !hasEnvPasscode && (smsConfigured || setupCodeConfigured),
    authenticated: Boolean(activeAdmin),
    admin: activeAdmin
      ? {
          id: activeAdmin.id,
          phone: activeAdmin.phone,
          displayName: activeAdmin.displayName,
          isOwner: activeAdmin.isOwner,
        }
      : null,
  });
});

// Optional real SMS OTP dispatch (never leaks OTP code in HTTP response)
app.post('/api/admin/auth/request-otp', async (req, res) => {
  if (!checkAuthRateLimit(req, res, 'admin_otp')) return;
  const phone = normalizePhone(req.body?.phone);
  if (!isValidPhone(phone)) {
    res.status(400).json({ error: 'Invalid phone number.' });
    return;
  }
  if (phone !== OWNER_ADMIN_PHONE) {
    res.status(403).json({ error: 'Unauthorized phone number. Only the allowlisted owner number can register as administrator.' });
    return;
  }
  if (ENV_ADMIN_PASSCODE.length > 0) {
    res.status(403).json({ error: 'Administrator credentials are managed via server environment settings.' });
    return;
  }
  const owner = db.admins.find((a) => normalizePhone(a.phone) === OWNER_ADMIN_PHONE);
  if (owner?.passwordHash) {
    res.status(409).json({ error: 'Owner administrator account is already registered.' });
    return;
  }
  if (!SMS_WEBHOOK_URL || !isSafeWebhookUrl(SMS_WEBHOOK_URL)) {
    res.status(503).json({
      error: 'Real SMS OTP provider is not configured on this server yet. Set SMS_WEBHOOK_URL to enable SMS delivery.',
    });
    return;
  }

  const otpCode = String(crypto.randomInt(100000, 1000000));
  const { hash, salt } = hashPassword(otpCode);
  const expiresAt = Date.now() + 10 * 60 * 1000;

  try {
    const webhookRes = await fetch(SMS_WEBHOOK_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(SMS_WEBHOOK_TOKEN ? { Authorization: `Bearer ${SMS_WEBHOOK_TOKEN}` } : {}),
      },
      body: JSON.stringify({
        to: OWNER_ADMIN_PHONE,
        message: `POM POM GROUP owner verification code: ${otpCode}. Expires in 10 minutes.`,
      }),
    });
    if (!webhookRes.ok) {
      res.status(502).json({ error: 'Failed to deliver OTP via SMS provider.' });
      return;
    }
  } catch {
    res.status(502).json({ error: 'Unable to reach SMS verification provider.' });
    return;
  }

  await withDbLock((database) => {
    database.otpChallenges = database.otpChallenges.filter((c) => c.phone !== OWNER_ADMIN_PHONE);
    database.otpChallenges.push({
      phone: OWNER_ADMIN_PHONE,
      codeHash: hash,
      codeSalt: salt,
      expiresAt,
      attempts: 0,
      createdAt: new Date().toISOString(),
    });
  });

  res.json({
    sent: true,
    expiresInSeconds: 600,
    message: 'Verification code dispatched to the allowlisted owner phone number.',
  });
});

async function handleOwnerAdminRegistration(req: Request, res: Response): Promise<void> {
  if (!checkAuthRateLimit(req, res, 'admin_register')) return;
  if (ENV_ADMIN_PASSCODE.length > 0) {
    res.status(403).json({
      error: 'Administrator credentials are managed via server environment settings.',
    });
    return;
  }

  const phone = normalizePhone(req.body?.phone);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const displayName = clampString(req.body?.displayName, 60) || 'Platform Owner';
  const verificationCode = clampString(req.body?.verificationCode, 128);

  if (!isValidPhone(phone)) {
    res.status(400).json({ error: 'Invalid phone number.' });
    return;
  }
  if (phone !== OWNER_ADMIN_PHONE) {
    res.status(403).json({
      error: 'Unauthorized phone number. Only the allowlisted owner phone number can register as administrator.',
    });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: 'Admin password must be at least 8 characters.' });
    return;
  }

  // Enforce optional server-side setup code if configured
  if (ENV_ADMIN_SETUP_CODE.length > 0) {
    if (!verificationCode || !constantTimeEquals(verificationCode, ENV_ADMIN_SETUP_CODE)) {
      res.status(403).json({ error: 'Invalid owner verification code.' });
      return;
    }
  }

  const smsConfigured = SMS_WEBHOOK_URL.length > 0 && isSafeWebhookUrl(SMS_WEBHOOK_URL);

  try {
    const owner = await withDbLock((database) => {
      const target = database.admins.find((a) => normalizePhone(a.phone) === OWNER_ADMIN_PHONE);
      if (!target) throw new Error('OWNER_MISSING');
      if (target.passwordHash) throw new Error('ALREADY_REGISTERED');

      // Enforce real OTP verification whenever SMS webhook is configured
      if (smsConfigured) {
        const challenge = database.otpChallenges.find((c) => c.phone === OWNER_ADMIN_PHONE);
        if (!challenge || Date.now() > challenge.expiresAt) {
          throw new Error('OTP_MISSING');
        }
        if (challenge.attempts >= 5) {
          throw new Error('OTP_LOCKED');
        }
        challenge.attempts += 1;
        if (!verifyPassword(verificationCode, challenge.codeHash, challenge.codeSalt)) {
          throw new Error('OTP_INVALID');
        }
        database.otpChallenges = database.otpChallenges.filter((c) => c.phone !== OWNER_ADMIN_PHONE);
      }

      const { hash, salt } = hashPassword(password);
      target.phone = OWNER_ADMIN_PHONE;
      target.passwordHash = hash;
      target.passwordSalt = salt;
      target.displayName = displayName;
      target.isOwner = true;

      addActivityLog(
        database,
        { subjectId: target.id, role: 'owner', phoneOrContact: target.phone },
        'OWNER_ADMIN_REGISTERED',
        'admin',
        target.id,
        'Owner administrator registered and locked exclusively to allowlisted phone.',
      );
      return target;
    });

    // Redirect explicitly to Admin Login page after registration (do not auto-login)
    res.status(201).json({
      registered: true,
      redirectTo: 'login',
      message: 'Owner administrator account registered successfully. Please sign in to access the dashboard.',
      admin: {
        id: owner.id,
        phone: owner.phone,
        displayName: owner.displayName,
        isOwner: owner.isOwner,
      },
    });
  } catch (err) {
    if (err instanceof Error) {
      if (err.message === 'ALREADY_REGISTERED') {
        res.status(409).json({
          error: 'Owner administrator account is already registered. Duplicate registration is blocked.',
        });
        return;
      }
      if (err.message === 'OTP_MISSING') {
        res.status(400).json({ error: 'Verification code expired or not requested.' });
        return;
      }
      if (err.message === 'OTP_LOCKED') {
        res.status(429).json({ error: 'Too many invalid verification attempts. Request a new code.' });
        return;
      }
      if (err.message === 'OTP_INVALID') {
        res.status(403).json({ error: 'Invalid verification code.' });
        return;
      }
    }
    res.status(500).json({ error: 'Failed to register owner administrator account.' });
  }
}

app.post('/api/admin/auth/register', handleOwnerAdminRegistration);
app.post('/api/admin/auth/claim', handleOwnerAdminRegistration);

// Secure Owner Password Recovery (preserves existing admin-owner record; zero duplicates)
app.post('/api/admin/auth/request-recovery-otp', async (req, res) => {
  if (!checkAuthRateLimit(req, res, 'admin_recovery_otp')) return;
  const phone = normalizePhone(req.body?.phone);
  if (!isValidPhone(phone)) {
    res.status(400).json({ error: 'Invalid phone number.' });
    return;
  }
  if (phone !== OWNER_ADMIN_PHONE) {
    res.status(403).json({ error: 'Password recovery is reserved exclusively for the allowlisted owner phone number.' });
    return;
  }
  if (ENV_ADMIN_PASSCODE.length > 0) {
    res.status(403).json({ error: 'Administrator credentials are managed via server environment settings.' });
    return;
  }
  if (!SMS_WEBHOOK_URL || !isSafeWebhookUrl(SMS_WEBHOOK_URL)) {
    res.status(503).json({
      error: 'SMS recovery provider is not configured on this server. Set SMS_WEBHOOK_URL or ADMIN_SETUP_CODE in Secrets.',
    });
    return;
  }
  const otpCode = String(crypto.randomInt(100000, 1000000));
  const { hash, salt } = hashPassword(otpCode);
  const expiresAt = Date.now() + 10 * 60 * 1000;
  try {
    const webhookRes = await fetch(SMS_WEBHOOK_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(SMS_WEBHOOK_TOKEN ? { Authorization: `Bearer ${SMS_WEBHOOK_TOKEN}` } : {}),
      },
      body: JSON.stringify({
        to: OWNER_ADMIN_PHONE,
        message: `POM POM GROUP owner password recovery code: ${otpCode}. Expires in 10 minutes.`,
      }),
    });
    if (!webhookRes.ok) {
      res.status(502).json({ error: 'Failed to deliver recovery OTP via SMS provider.' });
      return;
    }
  } catch {
    res.status(502).json({ error: 'Unable to reach SMS verification provider.' });
    return;
  }
  await withDbLock((database) => {
    database.otpChallenges = database.otpChallenges.filter((c) => c.phone !== OWNER_ADMIN_PHONE);
    database.otpChallenges.push({
      phone: OWNER_ADMIN_PHONE,
      codeHash: hash,
      codeSalt: salt,
      expiresAt,
      attempts: 0,
      createdAt: new Date().toISOString(),
    });
  });
  res.json({ sent: true, expiresInSeconds: 600, message: 'Recovery code sent to the allowlisted owner phone.' });
});

app.post('/api/admin/auth/recover', async (req, res) => {
  if (!checkAuthRateLimit(req, res, 'admin_recover')) return;
  if (ENV_ADMIN_PASSCODE.length > 0) {
    res.status(403).json({ error: 'Administrator credentials are managed via server environment settings.' });
    return;
  }
  const phone = normalizePhone(req.body?.phone);
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  const verificationCode = clampString(req.body?.verificationCode, 128);

  if (!isValidPhone(phone)) {
    res.status(400).json({ error: 'Invalid phone number.' });
    return;
  }
  if (phone !== OWNER_ADMIN_PHONE) {
    res.status(403).json({ error: 'Password recovery is reserved exclusively for the allowlisted owner phone number.' });
    return;
  }
  if (newPassword.length < 8) {
    res.status(400).json({ error: 'New password must be at least 8 characters.' });
    return;
  }

  const smsConfigured = SMS_WEBHOOK_URL.length > 0 && isSafeWebhookUrl(SMS_WEBHOOK_URL);
  const setupCodeConfigured = ENV_ADMIN_SETUP_CODE.length > 0;
  if (!smsConfigured && !setupCodeConfigured) {
    res.status(503).json({
      error: 'Owner password recovery requires ADMIN_SETUP_CODE or SMS_WEBHOOK_URL configured in server Secrets.',
    });
    return;
  }
  if (setupCodeConfigured && (!verificationCode || !constantTimeEquals(verificationCode, ENV_ADMIN_SETUP_CODE))) {
    res.status(403).json({ error: 'Invalid owner verification code.' });
    return;
  }

  try {
    await withDbLock((database) => {
      const target = database.admins.find((a) => normalizePhone(a.phone) === OWNER_ADMIN_PHONE);
      if (!target) throw new Error('OWNER_MISSING');
      if (smsConfigured) {
        const challenge = database.otpChallenges.find((c) => c.phone === OWNER_ADMIN_PHONE);
        if (!challenge || Date.now() > challenge.expiresAt) throw new Error('OTP_MISSING');
        if (challenge.attempts >= 5) throw new Error('OTP_LOCKED');
        challenge.attempts += 1;
        if (!verifyPassword(verificationCode, challenge.codeHash, challenge.codeSalt)) {
          throw new Error('OTP_INVALID');
        }
        database.otpChallenges = database.otpChallenges.filter((c) => c.phone !== OWNER_ADMIN_PHONE);
      }
      const { hash, salt } = hashPassword(newPassword);
      target.passwordHash = hash;
      target.passwordSalt = salt;
      target.phone = OWNER_ADMIN_PHONE;
      target.isOwner = true;
      // Invalidate all prior admin sessions on password recovery
      database.sessions = database.sessions.filter((s) => !(s.type === 'admin' && s.subjectId === target.id));
      addActivityLog(
        database,
        { subjectId: target.id, role: 'owner', phoneOrContact: target.phone },
        'OWNER_PASSWORD_RECOVERED',
        'admin',
        target.id,
        'Owner administrator password updated via verified recovery.',
      );
    });
    clearSessionCookie(req, res, ADMIN_COOKIE_NAME);
    res.json({
      recovered: true,
      redirectTo: 'login',
      message: 'Owner password updated successfully. Please sign in with your new password.',
    });
  } catch (err) {
    if (err instanceof Error) {
      if (err.message === 'OTP_MISSING') {
        res.status(400).json({ error: 'Verification code expired or not requested.' });
        return;
      }
      if (err.message === 'OTP_LOCKED') {
        res.status(429).json({ error: 'Too many invalid attempts. Request a new code.' });
        return;
      }
      if (err.message === 'OTP_INVALID') {
        res.status(403).json({ error: 'Invalid verification code.' });
        return;
      }
    }
    res.status(500).json({ error: 'Failed to recover owner password.' });
  }
});

app.post('/api/admin/auth/login', async (req, res) => {
  if (!checkAuthRateLimit(req, res, 'admin_login')) return;
  const phone = normalizePhone(req.body?.phone);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!isValidPhone(phone)) {
    res.status(400).json({ error: 'Invalid phone number.' });
    return;
  }
  if (!password) {
    res.status(400).json({ error: 'Password is required.' });
    return;
  }

  const admin = db.admins.find((a) => normalizePhone(a.phone) === phone);
  if (!admin) {
    res.status(401).json({ error: 'Account not registered.' });
    return;
  }

  const hasEnvOverride = admin.isOwner && ENV_ADMIN_PASSCODE.length > 0;
  if (!hasEnvOverride && (!admin.passwordHash || !admin.passwordSalt)) {
    res.status(401).json({ error: 'Account not registered. Complete Owner Admin Registration first.' });
    return;
  }

  // Configured process.env.ADMIN_PASSCODE always overrides claimed fallback hash for owner
  const valid = hasEnvOverride
    ? constantTimeEquals(password, ENV_ADMIN_PASSCODE)
    : verifyPassword(password, admin.passwordHash, admin.passwordSalt);

  if (!valid) {
    res.status(401).json({ error: 'Incorrect password.' });
    return;
  }

  await withDbLock((database) => {
    const target = database.admins.find((a) => a.id === admin.id);
    if (target) {
      target.lastLoginAt = new Date().toISOString();
      addActivityLog(
        database,
        { subjectId: target.id, role: target.isOwner ? 'owner' : 'admin', phoneOrContact: target.phone },
        'ADMIN_LOGIN',
        'admin',
        target.id,
        'Admin signed in to dashboard.',
      );
    }
  });

  const { token } = await createPersistentSession({
    subjectId: admin.id,
    type: 'admin',
    role: admin.isOwner ? 'owner' : 'admin',
    phoneOrContact: admin.phone,
  });

  setSessionCookie(req, res, ADMIN_COOKIE_NAME, token, ADMIN_SESSION_TTL_MS / 1000);

  res.json({
    token,
    admin: {
      id: admin.id,
      phone: admin.phone,
      displayName: admin.displayName,
      isOwner: admin.isOwner,
    },
  });
});

app.post('/api/admin/auth/logout', async (req, res) => {
  const session = getSessionFromRequest(req, 'admin');
  if (session) {
    await withDbLock((database) => {
      database.sessions = database.sessions.filter((s) => s.tokenHash !== session.tokenHash);
    });
  }
  clearSessionCookie(req, res, ADMIN_COOKIE_NAME);
  res.json({ ok: true });
});

// Explicit JSON 405 Method Not Allowed on wrong HTTP verbs for auth routes
app.all('/api/admin/auth/login', (_req, res) => {
  res.setHeader('Allow', 'POST, OPTIONS');
  res.status(405).json({ error: 'Method not allowed. Use POST for admin login.' });
});
app.all(['/api/admin/auth/register', '/api/admin/auth/claim', '/api/admin/auth/request-otp', '/api/admin/auth/request-recovery-otp', '/api/admin/auth/recover', '/api/admin/auth/logout'], (_req, res) => {
  res.setHeader('Allow', 'POST, OPTIONS');
  res.status(405).json({ error: 'Method not allowed. Use POST for this authentication endpoint.' });
});
app.all(['/api/auth/guest', '/api/auth/register', '/api/auth/login', '/api/auth/logout', '/api/profile/change-password'], (_req, res) => {
  res.setHeader('Allow', 'POST, OPTIONS');
  res.status(405).json({ error: 'Method not allowed. Use POST for this authentication endpoint.' });
});

// ---------------- Protected Admin Dashboard Routes ----------------

app.get('/api/admin/overview', requireAdmin, (_req, res) => {
  res.json({
    stats: computeOverviewStats(),
    videos: db.videos.map((v) => ({
      ...decorateVideo(v),
      parts: (v.parts || []).sort((a, b) => a.partNumber - b.partNumber),
    })),
    categories: [...db.categories].sort((a, b) => a.sortOrder - b.sortOrder),
    users: db.users.map(sanitizeUser),
    comments: db.comments
      .slice()
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((c) => ({
        ...c,
        videoTitle: db.videos.find((v) => v.id === c.videoId)?.title || 'Unknown Video',
      })),
    advertisements: [...db.advertisements].sort((a, b) => a.position - b.position),
    reports: db.reports,
    notifications: db.notifications.slice(0, 50),
    settings: db.settings,
    activityLogs: db.activityLogs.slice(0, 120),
    admins: db.admins.map((a) => ({
      id: a.id,
      phone: a.phone,
      displayName: a.displayName,
      isOwner: a.isOwner,
      hasPassword: Boolean(a.passwordHash) || (a.isOwner && ENV_ADMIN_PASSCODE.length > 0),
      createdAt: a.createdAt,
      lastLoginAt: a.lastLoginAt,
    })),
  });
});

// Secure file upload (thumbnails & authorized local videos)
app.post('/api/admin/upload', requireAdmin, async (req, res) => {
  const adminSession = (req as Request & { adminSession: SessionEntry }).adminSession;
  const filename = clampString(req.body?.filename, 120);
  const mimeType = clampString(req.body?.mimeType, 60);
  const base64Data = typeof req.body?.data === 'string' ? req.body.data : '';

  const allowedMimes: Record<string, { ext: string; maxBytes: number }> = {
    'image/jpeg': { ext: '.jpg', maxBytes: 8 * 1024 * 1024 },
    'image/png': { ext: '.png', maxBytes: 8 * 1024 * 1024 },
    'image/webp': { ext: '.webp', maxBytes: 8 * 1024 * 1024 },
    'video/mp4': { ext: '.mp4', maxBytes: 40 * 1024 * 1024 },
    'video/webm': { ext: '.webm', maxBytes: 40 * 1024 * 1024 },
  };

  const spec = allowedMimes[mimeType];
  if (!spec) {
    res.status(400).json({ error: 'Unsupported file format. Allowed: JPG, PNG, WebP, MP4, WebM.' });
    return;
  }

  const stripped = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
  const buffer = Buffer.from(stripped, 'base64');
  if (!buffer.length || buffer.length > spec.maxBytes) {
    res.status(400).json({ error: 'File exceeds allowed upload size limit.' });
    return;
  }

  const safeName = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}${spec.ext}`;
  const resolvedPath = path.resolve(UPLOAD_DIR, safeName);
  if (!resolvedPath.startsWith(UPLOAD_DIR + path.sep)) {
    res.status(400).json({ error: 'Invalid upload destination.' });
    return;
  }

  fs.writeFileSync(resolvedPath, buffer);
  const publicUrl = `/uploads/${safeName}`;

  await withDbLock((database) => {
    addActivityLog(
      database,
      adminSession,
      'MEDIA_UPLOADED',
      'upload',
      safeName,
      `Uploaded ${mimeType} (${filename || safeName})`,
    );
  });

  res.status(201).json({ url: publicUrl, filename: safeName });
});

// Admin Video CRUD
app.post('/api/admin/videos', requireAdmin, async (req, res) => {
  const adminSession = (req as Request & { adminSession: SessionEntry }).adminSession;
  const title = clampString(req.body?.title, 160);
  const description = clampString(req.body?.description, 2000);
  const categoryId = clampString(req.body?.categoryId, 80);
  const videoUrl = clampString(req.body?.videoUrl, 600);
  const thumbnailUrl = clampString(req.body?.thumbnailUrl, 600);
  const duration = clampString(req.body?.duration, 20) || '05:00';
  const isHD = Boolean(req.body?.isHD);
  const isPremium = Boolean(req.body?.isPremium);
  const accessRule = (['free', 'premium', 'membership'].includes(req.body?.accessRule)
    ? req.body.accessRule
    : isPremium
      ? 'premium'
      : 'free') as StoredVideo['accessRule'];
  const preRollAdEnabled = Boolean(req.body?.preRollAdEnabled);
  const isPublished = req.body?.isPublished !== false;
  const isFeatured = Boolean(req.body?.isFeatured);
  const ownerConsentVerified = Boolean(req.body?.ownerConsentVerified);

  if (!title) {
    res.status(400).json({ error: 'Video title is required.' });
    return;
  }
  if (!ownerConsentVerified) {
    res.status(400).json({
      error: 'Consent and content ownership verification must be confirmed before publishing.',
    });
    return;
  }
  if (!isSafeHttpOrLocalUrl(videoUrl, true)) {
    res.status(400).json({ error: 'Video URL must be a valid http/https or uploaded URL.' });
    return;
  }
  if (!isSafeHttpOrLocalUrl(thumbnailUrl, true)) {
    res.status(400).json({ error: 'Thumbnail URL must be a valid http/https or uploaded URL.' });
    return;
  }

  const created = await withDbLock((database) => {
    const videoId = `vid-${crypto.randomUUID().slice(0, 10)}`;
    const resolvedThumbnail =
      thumbnailUrl || '/src/assets/images/hero_crimson_studio_1797665936190.jpg';
    const entry: StoredVideo = {
      id: videoId,
      title,
      description,
      categoryId: categoryId || database.categories[0]?.id || 'cat-originals',
      videoUrl,
      thumbnailUrl: resolvedThumbnail,
      duration,
      durationSeconds: parseDurationToSeconds(duration),
      isHD,
      isPremium,
      accessRule,
      preRollAdEnabled,
      isPublished,
      isFeatured,
      ownerConsentVerified,
      uploadDate: new Date().toISOString(),
      viewsCount: 0,
      downloadsCount: 0,
      likesCount: 0,
      commentsCount: 0,
      qualityOptions: isHD ? ['1080p HD', '720p', '480p'] : ['720p', '480p'],
      uploadedBy: adminSession.phoneOrContact,
      parts: buildDefaultParts(
        videoId,
        resolvedThumbnail,
        videoUrl,
        isHD ? 'HD' : 'SD',
        accessRule === 'free' ? 'free' : 'premium',
      ).slice(0, 2),
    };
    database.videos.unshift(entry);
    if (entry.isPublished) {
      database.notifications.unshift({
        id: `notif-${crypto.randomUUID().slice(0, 8)}`,
        title: 'New Release',
        message: `${entry.title} is now available to stream.`,
        createdAt: new Date().toISOString(),
        targetVideoId: entry.id,
      });
    }
    addActivityLog(
      database,
      adminSession,
      'VIDEO_CREATED',
      'video',
      entry.id,
      `Created video "${entry.title}"`,
    );
    return entry;
  });

  res.status(201).json({ video: decorateVideo(created) });
});

app.patch('/api/admin/videos/:id', requireAdmin, async (req, res) => {
  const adminSession = (req as Request & { adminSession: SessionEntry }).adminSession;
  const videoId = req.params.id;

  const updated = await withDbLock((database) => {
    const video = database.videos.find((v) => v.id === videoId);
    if (!video) return null;

    if (req.body?.title !== undefined) video.title = clampString(req.body.title, 160) || video.title;
    if (req.body?.description !== undefined) video.description = clampString(req.body.description, 2000);
    if (req.body?.categoryId !== undefined) video.categoryId = clampString(req.body.categoryId, 80);
    if (req.body?.duration !== undefined) {
      video.duration = clampString(req.body.duration, 20) || video.duration;
      video.durationSeconds = parseDurationToSeconds(video.duration);
    }
    if (req.body?.videoUrl !== undefined) {
      const nextUrl = clampString(req.body.videoUrl, 600);
      if (isSafeHttpOrLocalUrl(nextUrl, true)) video.videoUrl = nextUrl;
    }
    if (req.body?.thumbnailUrl !== undefined) {
      const nextThumb = clampString(req.body.thumbnailUrl, 600);
      if (isSafeHttpOrLocalUrl(nextThumb, true) && nextThumb) video.thumbnailUrl = nextThumb;
    }
    if (typeof req.body?.isHD === 'boolean') video.isHD = req.body.isHD;
    if (typeof req.body?.isPremium === 'boolean') video.isPremium = req.body.isPremium;
    if (['free', 'premium', 'membership'].includes(req.body?.accessRule)) {
      video.accessRule = req.body.accessRule;
    }
    if (typeof req.body?.preRollAdEnabled === 'boolean') video.preRollAdEnabled = req.body.preRollAdEnabled;
    if (typeof req.body?.isPublished === 'boolean') video.isPublished = req.body.isPublished;
    if (typeof req.body?.isFeatured === 'boolean') video.isFeatured = req.body.isFeatured;

    addActivityLog(
      database,
      adminSession,
      'VIDEO_UPDATED',
      'video',
      video.id,
      `Updated video "${video.title}"`,
    );
    return video;
  });

  if (!updated) {
    res.status(404).json({ error: 'Video not found.' });
    return;
  }
  res.json({ video: decorateVideo(updated) });
});

app.delete('/api/admin/videos/:id', requireAdmin, async (req, res) => {
  const adminSession = (req as Request & { adminSession: SessionEntry }).adminSession;
  const deleted = await withDbLock((database) => {
    const idx = database.videos.findIndex((v) => v.id === req.params.id);
    if (idx < 0) return null;
    const [removed] = database.videos.splice(idx, 1);
    database.likes = database.likes.filter((l) => l.videoId !== removed.id);
    database.favorites = database.favorites.filter((f) => f.videoId !== removed.id);
    database.comments = database.comments.filter((c) => c.videoId !== removed.id);
    database.views = database.views.filter((vw) => vw.videoId !== removed.id);
    addActivityLog(
      database,
      adminSession,
      'VIDEO_DELETED',
      'video',
      removed.id,
      `Deleted video "${removed.title}"`,
    );
    return removed;
  });

  if (!deleted) {
    res.status(404).json({ error: 'Video not found.' });
    return;
  }
  res.json({ ok: true });
});

// Categories CRUD
app.post('/api/admin/categories', requireAdmin, async (req, res) => {
  const adminSession = (req as Request & { adminSession: SessionEntry }).adminSession;
  const name = clampString(req.body?.name, 60);
  const description = clampString(req.body?.description, 240);
  if (!name) {
    res.status(400).json({ error: 'Category name is required.' });
    return;
  }
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  const created = await withDbLock((database) => {
    const entry: StoredCategory = {
      id: `cat-${crypto.randomUUID().slice(0, 8)}`,
      name,
      slug,
      description,
      sortOrder: database.categories.length + 1,
    };
    database.categories.push(entry);
    addActivityLog(database, adminSession, 'CATEGORY_CREATED', 'category', entry.id, `Created "${entry.name}"`);
    return entry;
  });
  res.status(201).json({ category: created });
});

app.delete('/api/admin/categories/:id', requireAdmin, async (req, res) => {
  const adminSession = (req as Request & { adminSession: SessionEntry }).adminSession;
  const result = await withDbLock((database) => {
    if (database.categories.length <= 1) return 'LAST_CATEGORY';
    const idx = database.categories.findIndex((c) => c.id === req.params.id);
    if (idx < 0) return 'NOT_FOUND';
    const [removed] = database.categories.splice(idx, 1);
    const fallbackId = database.categories[0].id;
    database.videos.forEach((v) => {
      if (v.categoryId === removed.id) v.categoryId = fallbackId;
    });
    addActivityLog(database, adminSession, 'CATEGORY_DELETED', 'category', removed.id, `Deleted "${removed.name}"`);
    return 'OK';
  });
  if (result === 'LAST_CATEGORY') {
    res.status(400).json({ error: 'At least one category must remain.' });
    return;
  }
  if (result === 'NOT_FOUND') {
    res.status(404).json({ error: 'Category not found.' });
    return;
  }
  res.json({ ok: true });
});

// Users Management
app.patch('/api/admin/users/:id', requireAdmin, async (req, res) => {
  const adminSession = (req as Request & { adminSession: SessionEntry }).adminSession;
  const updated = await withDbLock((database) => {
    const user = database.users.find((u) => u.id === req.params.id);
    if (!user) return null;
    if (typeof req.body?.isBanned === 'boolean') user.isBanned = req.body.isBanned;
    if (req.body?.membership === 'free' || req.body?.membership === 'vip') {
      user.membership = req.body.membership;
    }
    addActivityLog(
      database,
      adminSession,
      'USER_UPDATED',
      'user',
      user.id,
      `Updated user ${user.username} (membership=${user.membership}, banned=${user.isBanned})`,
    );
    return user;
  });
  if (!updated) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  res.json({ user: sanitizeUser(updated) });
});

// Comments Moderation
app.patch('/api/admin/comments/:id', requireAdmin, async (req, res) => {
  const adminSession = (req as Request & { adminSession: SessionEntry }).adminSession;
  const updated = await withDbLock((database) => {
    const comment = database.comments.find((c) => c.id === req.params.id);
    if (!comment) return null;
    if (typeof req.body?.isHidden === 'boolean') comment.isHidden = req.body.isHidden;
    addActivityLog(
      database,
      adminSession,
      'COMMENT_MODERATED',
      'comment',
      comment.id,
      `${comment.isHidden ? 'Hid' : 'Restored'} comment on ${comment.videoId}`,
    );
    return comment;
  });
  if (!updated) {
    res.status(404).json({ error: 'Comment not found.' });
    return;
  }
  res.json({ comment: updated });
});

app.delete('/api/admin/comments/:id', requireAdmin, async (req, res) => {
  const adminSession = (req as Request & { adminSession: SessionEntry }).adminSession;
  const ok = await withDbLock((database) => {
    const target = database.comments.find((c) => c.id === req.params.id);
    if (!target) return false;
    const removedIds = new Set([target.id]);
    database.comments = database.comments.filter((c) => {
      if (c.id === target.id || c.parentId === target.id) {
        removedIds.add(c.id);
        return false;
      }
      return true;
    });
    const video = database.videos.find((v) => v.id === target.videoId);
    if (video) video.commentsCount = Math.max(0, video.commentsCount - removedIds.size);
    addActivityLog(database, adminSession, 'COMMENT_DELETED', 'comment', target.id, 'Admin deleted comment.');
    return true;
  });
  if (!ok) {
    res.status(404).json({ error: 'Comment not found.' });
    return;
  }
  res.json({ ok: true });
});

// Adsterra Management
app.patch('/api/admin/ads/:id', requireAdmin, async (req, res) => {
  const adminSession = (req as Request & { adminSession: SessionEntry }).adminSession;
  const smartlinkUrl = req.body?.smartlinkUrl !== undefined ? clampString(req.body.smartlinkUrl, 500) : undefined;
  if (smartlinkUrl !== undefined && smartlinkUrl !== '' && !isSafeHttpOrLocalUrl(smartlinkUrl)) {
    res.status(400).json({ error: 'Smartlink URL must start with http:// or https://.' });
    return;
  }

  const updated = await withDbLock((database) => {
    const ad = database.advertisements.find((a) => a.id === req.params.id);
    if (!ad) return null;
    if (req.body?.label !== undefined) ad.label = clampString(req.body.label, 80) || ad.label;
    if (['banner', 'native_banner', 'social_bar', 'popunder', 'smartlink'].includes(req.body?.format)) {
      ad.format = req.body.format;
    }
    if (req.body?.code !== undefined) ad.code = typeof req.body.code === 'string' ? req.body.code.slice(0, 12000) : '';
    if (smartlinkUrl !== undefined) ad.smartlinkUrl = smartlinkUrl;
    if (typeof req.body?.enabled === 'boolean') ad.enabled = req.body.enabled;
    if (typeof req.body?.showDesktop === 'boolean') ad.showDesktop = req.body.showDesktop;
    if (typeof req.body?.showMobile === 'boolean') ad.showMobile = req.body.showMobile;
    if (typeof req.body?.position === 'number' && Number.isFinite(req.body.position)) {
      ad.position = Math.max(1, Math.min(20, Math.round(req.body.position)));
    }
    ad.updatedAt = new Date().toISOString();
    addActivityLog(
      database,
      adminSession,
      'AD_UPDATED',
      'advertisement',
      ad.id,
      `Updated ${ad.placement} (${ad.format}, enabled=${ad.enabled})`,
    );
    return ad;
  });

  if (!updated) {
    res.status(404).json({ error: 'Ad placement not found.' });
    return;
  }
  res.json({ advertisement: updated });
});

// Reports & Takedown
app.patch('/api/admin/reports/:id', requireAdmin, async (req, res) => {
  const adminSession = (req as Request & { adminSession: SessionEntry }).adminSession;
  const status = req.body?.status as StoredReport['status'];
  if (!['pending', 'reviewed', 'resolved', 'takedown'].includes(status)) {
    res.status(400).json({ error: 'Invalid report status.' });
    return;
  }

  const updated = await withDbLock((database) => {
    const report = database.reports.find((r) => r.id === req.params.id);
    if (!report) return null;
    report.status = status;
    report.resolvedAt = status === 'pending' ? null : new Date().toISOString();
    report.resolvedBy = status === 'pending' ? null : adminSession.phoneOrContact;

    // Takedown automatically unpublishes the reported video
    if (status === 'takedown' && report.videoId) {
      const video = database.videos.find((v) => v.id === report.videoId);
      if (video) video.isPublished = false;
    }

    addActivityLog(
      database,
      adminSession,
      'REPORT_UPDATED',
      'report',
      report.id,
      `Marked report "${report.reason}" as ${status}`,
    );
    return report;
  });

  if (!updated) {
    res.status(404).json({ error: 'Report not found.' });
    return;
  }
  res.json({ report: updated });
});

// Website Settings & Promo Banner
app.patch('/api/admin/settings', requireAdmin, async (req, res) => {
  const adminSession = (req as Request & { adminSession: SessionEntry }).adminSession;
  const updated = await withDbLock((database) => {
    const s = database.settings;
    if (req.body?.siteName !== undefined) s.siteName = clampString(req.body.siteName, 80) || s.siteName;
    if (req.body?.logoUrl !== undefined && isSafeHttpOrLocalUrl(clampString(req.body.logoUrl, 400), true)) {
      s.logoUrl = clampString(req.body.logoUrl, 400);
    }
    if (req.body?.tagline !== undefined) s.tagline = clampString(req.body.tagline, 200);
    if (req.body?.announcement !== undefined) s.announcement = clampString(req.body.announcement, 300);
    if (typeof req.body?.ageGateEnabled === 'boolean') s.ageGateEnabled = req.body.ageGateEnabled;
    if (req.body?.ageGateNotice !== undefined) s.ageGateNotice = clampString(req.body.ageGateNotice, 1000);
    if (['free', 'premium', 'membership'].includes(req.body?.defaultAccessMode)) {
      s.defaultAccessMode = req.body.defaultAccessMode;
    }
    if (req.body?.copyrightEmail !== undefined) s.copyrightEmail = clampString(req.body.copyrightEmail, 160);
    if (req.body?.contactEmail !== undefined) s.contactEmail = clampString(req.body.contactEmail, 160);
    if (req.body?.socialLinks && typeof req.body.socialLinks === 'object') {
      const sl = req.body.socialLinks;
      s.socialLinks = {
        twitter: isSafeHttpOrLocalUrl(clampString(sl.twitter, 300), true) ? clampString(sl.twitter, 300) : '',
        telegram: isSafeHttpOrLocalUrl(clampString(sl.telegram, 300), true) ? clampString(sl.telegram, 300) : '',
        instagram: isSafeHttpOrLocalUrl(clampString(sl.instagram, 300), true) ? clampString(sl.instagram, 300) : '',
        youtube: isSafeHttpOrLocalUrl(clampString(sl.youtube, 300), true) ? clampString(sl.youtube, 300) : '',
      };
    }
    if (req.body?.aboutUs !== undefined) s.aboutUs = clampString(req.body.aboutUs, 4000);
    if (req.body?.privacyPolicy !== undefined) s.privacyPolicy = clampString(req.body.privacyPolicy, 6000);
    if (req.body?.termsOfService !== undefined) s.termsOfService = clampString(req.body.termsOfService, 6000);
    if (req.body?.promoBanner && typeof req.body.promoBanner === 'object') {
      const pb = req.body.promoBanner;
      if (typeof pb.enabled === 'boolean') s.promoBanner.enabled = pb.enabled;
      if (pb.title !== undefined) s.promoBanner.title = clampString(pb.title, 120);
      if (pb.subtitle !== undefined) s.promoBanner.subtitle = clampString(pb.subtitle, 300);
      if (pb.ctaLabel !== undefined) s.promoBanner.ctaLabel = clampString(pb.ctaLabel, 40);
      if (['premium', 'categories', 'latest', 'url'].includes(pb.ctaTarget)) {
        s.promoBanner.ctaTarget = pb.ctaTarget;
      }
      if (pb.ctaUrl !== undefined && isSafeHttpOrLocalUrl(clampString(pb.ctaUrl, 400), true)) {
        s.promoBanner.ctaUrl = clampString(pb.ctaUrl, 400);
      }
      if (pb.imageUrl !== undefined && isSafeHttpOrLocalUrl(clampString(pb.imageUrl, 400), true)) {
        s.promoBanner.imageUrl = clampString(pb.imageUrl, 400);
      }
    }
    addActivityLog(database, adminSession, 'SETTINGS_UPDATED', 'settings', 'site', 'Updated website settings.');
    return s;
  });

  res.json({ settings: updated });
});

// Notifications Management
app.post('/api/admin/notifications', requireAdmin, async (req, res) => {
  const adminSession = (req as Request & { adminSession: SessionEntry }).adminSession;
  const title = clampString(req.body?.title, 100);
  const message = clampString(req.body?.message, 400);
  if (!title || !message) {
    res.status(400).json({ error: 'Notification title and message are required.' });
    return;
  }
  const entry = await withDbLock((database) => {
    const item: StoredNotification = {
      id: `notif-${crypto.randomUUID().slice(0, 8)}`,
      title,
      message,
      createdAt: new Date().toISOString(),
    };
    database.notifications.unshift(item);
    addActivityLog(database, adminSession, 'NOTIFICATION_CREATED', 'notification', item.id, `Sent notification "${title}"`);
    return item;
  });
  res.status(201).json({ notification: entry });
});

app.delete('/api/admin/notifications/:id', requireAdmin, async (req, res) => {
  const adminSession = (req as Request & { adminSession: SessionEntry }).adminSession;
  const deleted = await withDbLock((database) => {
    const idx = database.notifications.findIndex((n) => n.id === req.params.id);
    if (idx < 0) return false;
    const [removed] = database.notifications.splice(idx, 1);
    addActivityLog(database, adminSession, 'NOTIFICATION_DELETED', 'notification', removed.id, `Deleted notification "${removed.title}"`);
    return true;
  });
  if (!deleted) {
    res.status(404).json({ error: 'Notification not found.' });
    return;
  }
  res.json({ ok: true });
});

// Admin Security: ONLY owner can create additional admins
app.post('/api/admin/admins', requireAdmin, async (req, res) => {
  const adminUser = (req as Request & { adminUser: StoredAdmin }).adminUser;
  const adminSession = (req as Request & { adminSession: SessionEntry }).adminSession;

  if (!adminUser.isOwner) {
    res.status(403).json({ error: 'Only the platform owner can create additional administrators.' });
    return;
  }

  const phone = normalizePhone(req.body?.phone);
  const displayName = clampString(req.body?.displayName, 60);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!isValidPhone(phone)) {
    res.status(400).json({ error: 'Invalid phone number.' });
    return;
  }
  if (!displayName) {
    res.status(400).json({ error: 'Display name is required.' });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: 'Admin password must be at least 8 characters.' });
    return;
  }

  try {
    const created = await withDbLock((database) => {
      if (database.admins.some((a) => normalizePhone(a.phone) === phone)) {
        throw new Error('EXISTS');
      }
      const { hash, salt } = hashPassword(password);
      const entry: StoredAdmin = {
        id: `adm-${crypto.randomUUID().slice(0, 8)}`,
        phone,
        displayName,
        isOwner: false,
        passwordHash: hash,
        passwordSalt: salt,
        createdAt: new Date().toISOString(),
        lastLoginAt: null,
      };
      database.admins.push(entry);
      addActivityLog(
        database,
        adminSession,
        'ADMIN_CREATED',
        'admin',
        entry.id,
        `Owner created admin ${entry.displayName} (${entry.phone})`,
      );
      return entry;
    });

    res.status(201).json({
      admin: {
        id: created.id,
        phone: created.phone,
        displayName: created.displayName,
        isOwner: created.isOwner,
        hasPassword: true,
        createdAt: created.createdAt,
        lastLoginAt: null,
      },
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'EXISTS') {
      res.status(409).json({ error: 'An admin with this phone identifier already exists.' });
      return;
    }
    res.status(500).json({ error: 'Failed to create administrator.' });
  }
});

// ---------------- Admin Multi-Part Video Management & Access Control ----------------

app.get('/api/admin/multipart/stats', requireAdmin, (_req, res) => {
  res.json(computeMultiPartStats());
});

app.post('/api/admin/videos/:id/parts', requireAdmin, async (req, res) => {
  const adminSession = (req as Request & { adminSession: SessionEntry }).adminSession;
  const videoId = req.params.id;
  const title = clampString(req.body?.title, 120);
  const thumbnailUrl = clampString(req.body?.thumbnailUrl, 600);
  const videoUrl = clampString(req.body?.videoUrl, 600);
  const downloadUrl = clampString(req.body?.downloadUrl, 600);
  const quality: 'HD' | 'SD' = req.body?.quality === 'SD' ? 'SD' : 'HD';
  const accessMethod: PartAccessMethod = (
    ['free', 'premium', 'admin_approved', 'verified_reward'].includes(req.body?.accessMethod)
      ? req.body.accessMethod
      : 'free'
  ) as PartAccessMethod;
  const accessDurationHours = Math.max(0, Math.min(8760, Number(req.body?.accessDurationHours) || 0));
  const stepCount = Math.max(1, Math.min(4, Number(req.body?.stepCount) || (accessMethod === 'verified_reward' ? 4 : 1)));

  if (!title) {
    res.status(400).json({ error: 'Part title is required.' });
    return;
  }
  if (!isSafeHttpOrLocalUrl(videoUrl, true) || !isSafeHttpOrLocalUrl(downloadUrl, true) || !isSafeHttpOrLocalUrl(thumbnailUrl, true)) {
    res.status(400).json({ error: 'All part URLs must be valid http/https or uploaded paths.' });
    return;
  }

  const result = await withDbLock((database) => {
    const video = database.videos.find((v) => v.id === videoId);
    if (!video) return { status: 404, body: { error: 'Video not found.' } };
    if (!Array.isArray(video.parts)) video.parts = [];
    if (video.parts.length >= 20) {
      return { status: 400, body: { error: 'Maximum of 20 parts per video reached.' } };
    }
    const partId = `${video.id}-p${crypto.randomUUID().slice(0, 6)}`;
    const part: StoredVideoPart = {
      id: partId,
      partNumber: video.parts.length + 1,
      title,
      thumbnailUrl: thumbnailUrl || video.thumbnailUrl,
      videoUrl,
      downloadUrl: downloadUrl || videoUrl,
      quality,
      enabled: req.body?.enabled !== false,
      isPublished: req.body?.isPublished !== false,
      accessMethod,
      accessDurationHours,
      requiredSteps: buildUnlockSteps(partId, accessMethod, stepCount),
      downloadsCount: 0,
      unlocksCount: 0,
      attemptsCount: 0,
    };
    video.parts.push(part);
    addActivityLog(
      database,
      adminSession,
      'PART_CREATED',
      'video_part',
      part.id,
      `Added "${part.title}" to "${video.title}"`,
    );
    return { status: 201, body: { part } };
  });

  res.status(result.status).json(result.body);
});

app.patch('/api/admin/videos/:id/parts/:partId', requireAdmin, async (req, res) => {
  const adminSession = (req as Request & { adminSession: SessionEntry }).adminSession;
  const result = await withDbLock((database) => {
    const video = database.videos.find((v) => v.id === req.params.id);
    const part = video?.parts?.find((p) => p.id === req.params.partId);
    if (!video || !part) return { status: 404, body: { error: 'Part not found.' } };

    if (req.body?.title !== undefined) part.title = clampString(req.body.title, 120) || part.title;
    if (req.body?.thumbnailUrl !== undefined && isSafeHttpOrLocalUrl(clampString(req.body.thumbnailUrl, 600), true)) {
      part.thumbnailUrl = clampString(req.body.thumbnailUrl, 600) || video.thumbnailUrl;
    }
    if (req.body?.videoUrl !== undefined && isSafeHttpOrLocalUrl(clampString(req.body.videoUrl, 600), true)) {
      part.videoUrl = clampString(req.body.videoUrl, 600);
    }
    if (req.body?.downloadUrl !== undefined && isSafeHttpOrLocalUrl(clampString(req.body.downloadUrl, 600), true)) {
      part.downloadUrl = clampString(req.body.downloadUrl, 600);
    }
    if (req.body?.quality === 'HD' || req.body?.quality === 'SD') part.quality = req.body.quality;
    if (typeof req.body?.enabled === 'boolean') part.enabled = req.body.enabled;
    if (typeof req.body?.isPublished === 'boolean') part.isPublished = req.body.isPublished;
    if (typeof req.body?.accessDurationHours === 'number' && Number.isFinite(req.body.accessDurationHours)) {
      part.accessDurationHours = Math.max(0, Math.min(8760, Math.round(req.body.accessDurationHours)));
    }
    if (['free', 'premium', 'admin_approved', 'verified_reward'].includes(req.body?.accessMethod)) {
      const nextMethod = req.body.accessMethod as PartAccessMethod;
      const stepCount = Number(req.body?.stepCount) || (nextMethod === 'verified_reward' ? 4 : part.requiredSteps.length);
      part.accessMethod = nextMethod;
      part.requiredSteps = buildUnlockSteps(part.id, nextMethod, stepCount);
    }
    if (Array.isArray(req.body?.requiredSteps) && req.body.requiredSteps.length > 0 && req.body.requiredSteps.length <= 4) {
      part.requiredSteps = req.body.requiredSteps.map((s: StoredUnlockStep, idx: number) => ({
        id: s.id || `${part.id}-step-${idx + 1}`,
        stepNumber: idx + 1,
        label: clampString(s.label, 80) || `Step ${idx + 1}`,
        description: clampString(s.description, 220),
        kind: (['confirm_free', 'membership', 'admin_approval', 'provider_callback'].includes(s.kind)
          ? s.kind
          : 'admin_approval') as StoredUnlockStep['kind'],
      }));
    }

    addActivityLog(
      database,
      adminSession,
      'PART_UPDATED',
      'video_part',
      part.id,
      `Updated part "${part.title}" (${part.quality}, ${part.accessMethod})`,
    );
    return { status: 200, body: { part } };
  });

  res.status(result.status).json(result.body);
});

app.delete('/api/admin/videos/:id/parts/:partId', requireAdmin, async (req, res) => {
  const adminSession = (req as Request & { adminSession: SessionEntry }).adminSession;
  const result = await withDbLock((database) => {
    const video = database.videos.find((v) => v.id === req.params.id);
    if (!video || !Array.isArray(video.parts)) return { status: 404, body: { error: 'Video not found.' } };
    const idx = video.parts.findIndex((p) => p.id === req.params.partId);
    if (idx < 0) return { status: 404, body: { error: 'Part not found.' } };
    const [removed] = video.parts.splice(idx, 1);
    video.parts.forEach((p, i) => {
      p.partNumber = i + 1;
    });
    database.partAccessRecords = database.partAccessRecords.filter((r) => r.partId !== removed.id);
    addActivityLog(
      database,
      adminSession,
      'PART_DELETED',
      'video_part',
      removed.id,
      `Removed part "${removed.title}" from "${video.title}"`,
    );
    return { status: 200, body: { ok: true } };
  });
  res.status(result.status).json(result.body);
});

app.post('/api/admin/videos/:id/parts/reorder', requireAdmin, async (req, res) => {
  const adminSession = (req as Request & { adminSession: SessionEntry }).adminSession;
  const orderedIds = Array.isArray(req.body?.orderedIds) ? req.body.orderedIds.map(String) : [];
  const result = await withDbLock((database) => {
    const video = database.videos.find((v) => v.id === req.params.id);
    if (!video || !Array.isArray(video.parts)) return { status: 404, body: { error: 'Video not found.' } };
    const map = new Map(video.parts.map((p) => [p.id, p]));
    const next: StoredVideoPart[] = [];
    for (const id of orderedIds) {
      const p = map.get(id);
      if (p) {
        next.push(p);
        map.delete(id);
      }
    }
    for (const leftover of map.values()) next.push(leftover);
    next.forEach((p, i) => {
      p.partNumber = i + 1;
    });
    video.parts = next;
    addActivityLog(database, adminSession, 'PARTS_REORDERED', 'video', video.id, `Reordered parts for "${video.title}"`);
    return { status: 200, body: { parts: video.parts } };
  });
  res.status(result.status).json(result.body);
});

app.post('/api/admin/access/grant', requireAdmin, async (req, res) => {
  const adminSession = (req as Request & { adminSession: SessionEntry }).adminSession;
  const videoId = clampString(req.body?.videoId, 80);
  const partId = clampString(req.body?.partId, 80);
  const userId = clampString(req.body?.userId, 80);
  const durationHours = Number(req.body?.durationHours);

  const result = await withDbLock((database) => {
    const video = database.videos.find((v) => v.id === videoId);
    const part = video?.parts?.find((p) => p.id === partId);
    if (!video || !part || !userId) return { status: 404, body: { error: 'Video, part, or user not found.' } };

    const hours = Number.isFinite(durationHours) && durationHours >= 0 ? durationHours : part.accessDurationHours;
    const now = new Date().toISOString();
    const expiresAt = hours > 0 ? new Date(Date.now() + hours * 3600000).toISOString() : null;

    let record = database.partAccessRecords.find(
      (r) => r.videoId === videoId && r.partId === partId && r.userId === userId,
    );
    if (!record) {
      record = {
        id: `acc-${crypto.randomUUID().slice(0, 10)}`,
        videoId,
        partId,
        userId,
        completedStepIds: part.requiredSteps.map((s) => s.id),
        status: 'unlocked',
        unlockedAt: now,
        expiresAt,
        grantedBy: adminSession.phoneOrContact,
        source: 'admin_approved',
        updatedAt: now,
      };
      database.partAccessRecords.push(record);
    } else {
      record.completedStepIds = part.requiredSteps.map((s) => s.id);
      record.status = 'unlocked';
      record.unlockedAt = now;
      record.expiresAt = expiresAt;
      record.grantedBy = adminSession.phoneOrContact;
      record.updatedAt = now;
    }
    part.unlocksCount = (part.unlocksCount || 0) + 1;
    addActivityLog(
      database,
      adminSession,
      'ACCESS_GRANTED',
      'part_access',
      record.id,
      `Granted ${userId} access to "${part.title}" (${hours > 0 ? `${hours}h` : 'permanent'})`,
    );
    return { status: 200, body: { record } };
  });
  res.status(result.status).json(result.body);
});

app.post('/api/admin/access/revoke', requireAdmin, async (req, res) => {
  const adminSession = (req as Request & { adminSession: SessionEntry }).adminSession;
  const recordId = clampString(req.body?.recordId, 80);
  const result = await withDbLock((database) => {
    const record = database.partAccessRecords.find((r) => r.id === recordId);
    if (!record) return { status: 404, body: { error: 'Access record not found.' } };
    record.status = 'revoked';
    record.completedStepIds = [];
    record.expiresAt = null;
    record.updatedAt = new Date().toISOString();
    addActivityLog(
      database,
      adminSession,
      'ACCESS_REVOKED',
      'part_access',
      record.id,
      `Revoked access for ${record.userId} on part ${record.partId}`,
    );
    return { status: 200, body: { record } };
  });
  res.status(result.status).json(result.body);
});

// Unknown API routes
app.all('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// ---------------- Vite / Static Serving ----------------

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`POM POM GROUP server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
