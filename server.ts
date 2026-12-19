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
const OWNER_ADMIN_PHONE = (process.env.OWNER_ADMIN_PHONE || '01727936180').trim();
const ENV_ADMIN_PASSCODE = (process.env.ADMIN_PASSCODE || '').trim();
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
  likesCount: number;
  commentsCount: number;
  qualityOptions: string[];
  uploadedBy: string;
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
  tagline: string;
  announcement: string;
  ageGateEnabled: boolean;
  ageGateNotice: string;
  defaultAccessMode: 'free' | 'premium' | 'membership';
  copyrightEmail: string;
  contactEmail: string;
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

interface DatabaseSchema {
  users: StoredUser[];
  admins: StoredAdmin[];
  videos: StoredVideo[];
  categories: StoredCategory[];
  likes: StoredLike[];
  favorites: StoredFavorite[];
  comments: StoredComment[];
  views: StoredView[];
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

// ---------------- Session Store (Server Memory) ----------------

interface SessionEntry {
  token: string;
  subjectId: string;
  type: 'admin' | 'user';
  role: 'owner' | 'admin' | 'member' | 'guest';
  phoneOrContact: string;
  expiresAt: number;
}

const sessions = new Map<string, SessionEntry>();
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

function createSession(entry: Omit<SessionEntry, 'token' | 'expiresAt'>): SessionEntry {
  const token = crypto.randomBytes(32).toString('hex');
  const full: SessionEntry = {
    ...entry,
    token,
    expiresAt: Date.now() + SESSION_TTL_MS,
  };
  sessions.set(token, full);
  return full;
}

function getBearerSession(req: Request): SessionEntry | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  if (!token) return null;
  const session = sessions.get(token);
  if (!session) return null;
  if (Date.now() > session.expiresAt) {
    sessions.delete(token);
    return null;
  }
  return session;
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
      likesCount: 0,
      commentsCount: 0,
      qualityOptions: ['1080p HD', '720p', '480p'],
      uploadedBy: 'POM POM Studio',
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
      likesCount: 0,
      commentsCount: 0,
      qualityOptions: ['4K', '1080p HD', '720p'],
      uploadedBy: 'POM POM Studio',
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
      likesCount: 0,
      commentsCount: 0,
      qualityOptions: ['1080p HD', '720p', '480p'],
      uploadedBy: 'POM POM Studio',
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
      likesCount: 0,
      commentsCount: 0,
      qualityOptions: ['1080p HD', '720p'],
      uploadedBy: 'POM POM Studio',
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
      likesCount: 0,
      commentsCount: 0,
      qualityOptions: ['1080p HD', '720p'],
      uploadedBy: 'POM POM Studio',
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
      likesCount: 0,
      commentsCount: 0,
      qualityOptions: ['1080p HD', '720p', '480p'],
      uploadedBy: 'POM POM Studio',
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
    videos,
    categories,
    likes: [],
    favorites: [],
    comments: [],
    views: [],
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

function sanitizeUser(u: StoredUser) {
  return {
    id: u.id,
    username: u.username,
    contact: u.contact,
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
  };
}

function decorateVideo(v: StoredVideo, viewerUserId?: string) {
  const category = db.categories.find((c) => c.id === v.categoryId);
  return {
    ...v,
    categoryName: category?.name || 'Uncategorized',
    likedByMe: viewerUserId
      ? db.likes.some((l) => l.videoId === v.id && l.userId === viewerUserId)
      : false,
    favoritedByMe: viewerUserId
      ? db.favorites.some((f) => f.videoId === v.id && f.userId === viewerUserId)
      : false,
  };
}

function computeOverviewStats() {
  const today = todayBucket();
  const oneDayAgo = Date.now() - 86400000;
  const totalRegisteredUsers = db.users.filter((u) => u.role === 'member').length;
  const activeGuestUsers = db.users.filter(
    (u) => u.role === 'guest' && new Date(u.lastActiveAt).getTime() >= oneDayAgo,
  ).length;
  const totalVideos = db.videos.length;
  const publishedVideos = db.videos.filter((v) => v.isPublished).length;
  const premiumVideos = db.videos.filter((v) => v.isPremium).length;
  const totalViews = db.videos.reduce((acc, v) => acc + v.viewsCount, 0);
  const viewsToday = db.views.filter((v) => v.dayBucket === today).length;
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
    totalRegisteredUsers,
    activeGuestUsers,
    totalVideos,
    publishedVideos,
    premiumVideos,
    totalViews,
    viewsToday,
    totalLikes,
    totalComments,
    pendingReports,
    dailySeries,
    categorySeries,
  };
}

// ---------------- Auth Middleware ----------------

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const session = getBearerSession(req);
  if (!session || session.type !== 'admin') {
    res.status(401).json({ error: 'Admin authentication required.' });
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
  const session = getBearerSession(req);
  if (session && session.type === 'user') {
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
app.disable('x-powered-by');
app.use(express.json({ limit: '50mb' }));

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
    .map((v) => decorateVideo(v, user?.id));

  const ads = db.advertisements
    .filter((a) => a.enabled)
    .sort((a, b) => a.position - b.position);

  res.json({
    settings: db.settings,
    categories,
    videos: publishedVideos,
    advertisements: ads,
    notifications: db.notifications.slice(0, 12),
    currentUser: user ? sanitizeUser(user) : null,
  });
});

// ---------------- Guest & User Accounts ----------------

app.post('/api/auth/guest', async (req, res) => {
  const requestedId = clampString(req.body?.guestId, 80);
  const result = await withDbLock((database) => {
    let guest = requestedId
      ? database.users.find((u) => u.id === requestedId && u.role === 'guest')
      : undefined;

    const now = new Date().toISOString();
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
    } else {
      guest.lastActiveAt = now;
    }
    return guest;
  });

  const session = createSession({
    subjectId: result.id,
    type: 'user',
    role: 'guest',
    phoneOrContact: result.username,
  });

  res.json({
    user: sanitizeUser(result),
    token: session.token,
  });
});

app.post('/api/auth/register', async (req, res) => {
  const username = clampString(req.body?.username, 40);
  const contact = clampString(req.body?.contact, 120).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const upgradeGuestId = clampString(req.body?.guestId, 80);

  if (username.length < 2) {
    res.status(400).json({ error: 'Username must be at least 2 characters.' });
    return;
  }
  if (!contact || contact.length < 5) {
    res.status(400).json({ error: 'Please enter a valid email or phone number.' });
    return;
  }
  if (password.length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters.' });
    return;
  }

  try {
    const user = await withDbLock((database) => {
      const existing = database.users.find(
        (u) => u.role === 'member' && u.contact.toLowerCase() === contact,
      );
      if (existing) {
        throw new Error('ACCOUNT_EXISTS');
      }

      const { hash, salt } = hashPassword(password);
      const now = new Date().toISOString();

      const guest = upgradeGuestId
        ? database.users.find((u) => u.id === upgradeGuestId && u.role === 'guest')
        : undefined;

      if (guest) {
        guest.username = username;
        guest.contact = contact;
        guest.role = 'member';
        guest.passwordHash = hash;
        guest.passwordSalt = salt;
        guest.lastActiveAt = now;
        return guest;
      }

      const created: StoredUser = {
        id: `usr-${crypto.randomUUID().slice(0, 12)}`,
        username,
        contact,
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

    const session = createSession({
      subjectId: user.id,
      type: 'user',
      role: 'member',
      phoneOrContact: user.contact,
    });

    res.status(201).json({
      user: sanitizeUser(user),
      token: session.token,
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'ACCOUNT_EXISTS') {
      res.status(409).json({ error: 'An account with this email or phone already exists.' });
      return;
    }
    res.status(500).json({ error: 'Failed to create account.' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  const contact = clampString(req.body?.contact, 120).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  const user = db.users.find(
    (u) => u.role === 'member' && u.contact.toLowerCase() === contact,
  );
  if (!user || !verifyPassword(password, user.passwordHash, user.passwordSalt)) {
    res.status(401).json({ error: 'Invalid credentials.' });
    return;
  }
  if (user.isBanned) {
    res.status(403).json({ error: 'This account has been suspended.' });
    return;
  }

  await withDbLock((database) => {
    const target = database.users.find((u) => u.id === user.id);
    if (target) target.lastActiveAt = new Date().toISOString();
  });

  const session = createSession({
    subjectId: user.id,
    type: 'user',
    role: 'member',
    phoneOrContact: user.contact,
  });

  res.json({
    user: sanitizeUser(user),
    token: session.token,
  });
});

app.post('/api/auth/logout', (req, res) => {
  const session = getBearerSession(req);
  if (session) sessions.delete(session.token);
  res.json({ ok: true });
});

app.patch('/api/profile', async (req, res) => {
  const user = getOptionalUser(req);
  if (!user) {
    res.status(401).json({ error: 'Session required.' });
    return;
  }

  const username = req.body?.username !== undefined ? clampString(req.body.username, 40) : undefined;
  const avatarUrl = req.body?.avatarUrl !== undefined ? clampString(req.body.avatarUrl, 500) : undefined;

  if (avatarUrl !== undefined && avatarUrl !== '' && !isSafeHttpOrLocalUrl(avatarUrl)) {
    res.status(400).json({ error: 'Invalid avatar URL.' });
    return;
  }

  const updated = await withDbLock((database) => {
    const target = database.users.find((u) => u.id === user.id);
    if (!target) return null;
    if (username && username.length >= 2) target.username = username;
    if (avatarUrl !== undefined) target.avatarUrl = avatarUrl;
    target.lastActiveAt = new Date().toISOString();
    return target;
  });

  if (!updated) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  res.json({ user: sanitizeUser(updated) });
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
    .map((v) => decorateVideo(v, user.id));

  const likedVideos = db.videos
    .filter((v) => likedIds.has(v.id) && v.isPublished)
    .map((v) => decorateVideo(v, user.id));

  const savedVideos = db.videos
    .filter((v) => savedIds.has(v.id) && v.isPublished)
    .map((v) => decorateVideo(v, user.id));

  const comments = db.comments
    .filter((c) => c.userId === user.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((c) => ({
      ...c,
      videoTitle: db.videos.find((v) => v.id === c.videoId)?.title || 'Unknown Video',
    }));

  res.json({
    likedVideos,
    savedVideos,
    historyVideos,
    comments,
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
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const related = db.videos
    .filter((v) => v.isPublished && v.id !== video.id)
    .sort((a, b) => (a.categoryId === video.categoryId ? -1 : 1) - (b.categoryId === video.categoryId ? -1 : 1))
    .slice(0, 6)
    .map((v) => decorateVideo(v, user?.id));

  res.json({
    video: decorateVideo(video, user?.id),
    comments,
    related,
  });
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
    };
    database.comments.push(comment);
    video.commentsCount += 1;
    return { comment, commentsCount: video.commentsCount };
  });

  if (!result) {
    res.status(404).json({ error: 'Video or parent comment not found.' });
    return;
  }
  res.status(201).json(result);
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
    const entry: StoredReport = {
      id: `rpt-${crypto.randomUUID().slice(0, 10)}`,
      videoId,
      videoTitle: video?.title || 'Platform / General',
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

// ---------------- Admin Auth & First-Run Setup ----------------

app.get('/api/admin/auth/status', (req, res) => {
  const owner = db.admins.find((a) => a.phone === OWNER_ADMIN_PHONE);
  const hasEnvPasscode = ENV_ADMIN_PASSCODE.length > 0;
  const hasSavedHash = Boolean(owner?.passwordHash);
  const session = getBearerSession(req);
  const activeAdmin =
    session && session.type === 'admin'
      ? db.admins.find((a) => a.id === session.subjectId)
      : undefined;

  res.json({
    setupRequired: !hasEnvPasscode && !hasSavedHash,
    envPasscodeActive: hasEnvPasscode,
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

app.post('/api/admin/auth/claim', async (req, res) => {
  if (ENV_ADMIN_PASSCODE.length > 0) {
    res.status(403).json({
      error: 'Admin passcode is managed via server environment settings.',
    });
    return;
  }

  const phone = clampString(req.body?.phone, 32);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const displayName = clampString(req.body?.displayName, 60) || 'Platform Owner';

  if (phone !== OWNER_ADMIN_PHONE) {
    res.status(403).json({ error: 'Phone number is not allowlisted as owner.' });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: 'Admin password must be at least 8 characters.' });
    return;
  }

  try {
    const owner = await withDbLock((database) => {
      const target = database.admins.find((a) => a.phone === OWNER_ADMIN_PHONE);
      if (!target) throw new Error('OWNER_MISSING');
      if (target.passwordHash) throw new Error('ALREADY_CLAIMED');

      const { hash, salt } = hashPassword(password);
      target.passwordHash = hash;
      target.passwordSalt = salt;
      target.displayName = displayName;
      target.lastLoginAt = new Date().toISOString();

      addActivityLog(
        database,
        { subjectId: target.id, role: 'owner', phoneOrContact: target.phone },
        'OWNER_PASSWORD_CLAIMED',
        'admin',
        target.id,
        'Owner admin password configured via first-run setup.',
      );
      return target;
    });

    const session = createSession({
      subjectId: owner.id,
      type: 'admin',
      role: 'owner',
      phoneOrContact: owner.phone,
    });

    res.status(201).json({
      token: session.token,
      admin: {
        id: owner.id,
        phone: owner.phone,
        displayName: owner.displayName,
        isOwner: owner.isOwner,
      },
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'ALREADY_CLAIMED') {
      res.status(403).json({ error: 'Owner admin account has already been claimed.' });
      return;
    }
    res.status(500).json({ error: 'Failed to claim owner admin account.' });
  }
});

app.post('/api/admin/auth/login', async (req, res) => {
  const phone = clampString(req.body?.phone, 32);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!phone || !password) {
    res.status(400).json({ error: 'Phone number and password are required.' });
    return;
  }

  const admin = db.admins.find((a) => a.phone === phone);
  if (!admin) {
    res.status(401).json({ error: 'Invalid admin credentials.' });
    return;
  }

  // Configured process.env.ADMIN_PASSCODE always overrides claimed fallback hash for owner
  let valid = false;
  if (admin.isOwner && ENV_ADMIN_PASSCODE.length > 0) {
    valid = constantTimeEquals(password, ENV_ADMIN_PASSCODE);
  } else if (admin.passwordHash && admin.passwordSalt) {
    valid = verifyPassword(password, admin.passwordHash, admin.passwordSalt);
  }

  if (!valid) {
    res.status(401).json({ error: 'Invalid admin credentials.' });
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

  const session = createSession({
    subjectId: admin.id,
    type: 'admin',
    role: admin.isOwner ? 'owner' : 'admin',
    phoneOrContact: admin.phone,
  });

  res.json({
    token: session.token,
    admin: {
      id: admin.id,
      phone: admin.phone,
      displayName: admin.displayName,
      isOwner: admin.isOwner,
    },
  });
});

// ---------------- Protected Admin Dashboard Routes ----------------

app.get('/api/admin/overview', requireAdmin, (_req, res) => {
  res.json({
    stats: computeOverviewStats(),
    videos: db.videos.map((v) => decorateVideo(v)),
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
    const entry: StoredVideo = {
      id: `vid-${crypto.randomUUID().slice(0, 10)}`,
      title,
      description,
      categoryId: categoryId || database.categories[0]?.id || 'cat-originals',
      videoUrl,
      thumbnailUrl: thumbnailUrl || '/src/assets/images/hero_crimson_studio_1797665936190.jpg',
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
      likesCount: 0,
      commentsCount: 0,
      qualityOptions: isHD ? ['1080p HD', '720p', '480p'] : ['720p', '480p'],
      uploadedBy: adminSession.phoneOrContact,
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
    if (req.body?.tagline !== undefined) s.tagline = clampString(req.body.tagline, 200);
    if (req.body?.announcement !== undefined) s.announcement = clampString(req.body.announcement, 300);
    if (typeof req.body?.ageGateEnabled === 'boolean') s.ageGateEnabled = req.body.ageGateEnabled;
    if (req.body?.ageGateNotice !== undefined) s.ageGateNotice = clampString(req.body.ageGateNotice, 1000);
    if (['free', 'premium', 'membership'].includes(req.body?.defaultAccessMode)) {
      s.defaultAccessMode = req.body.defaultAccessMode;
    }
    if (req.body?.copyrightEmail !== undefined) s.copyrightEmail = clampString(req.body.copyrightEmail, 160);
    if (req.body?.contactEmail !== undefined) s.contactEmail = clampString(req.body.contactEmail, 160);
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

// Admin Security: ONLY owner can create additional admins
app.post('/api/admin/admins', requireAdmin, async (req, res) => {
  const adminUser = (req as Request & { adminUser: StoredAdmin }).adminUser;
  const adminSession = (req as Request & { adminSession: SessionEntry }).adminSession;

  if (!adminUser.isOwner) {
    res.status(403).json({ error: 'Only the platform owner can create additional administrators.' });
    return;
  }

  const phone = clampString(req.body?.phone, 32);
  const displayName = clampString(req.body?.displayName, 60);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (phone.length < 6) {
    res.status(400).json({ error: 'Please provide a valid phone identifier.' });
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
      if (database.admins.some((a) => a.phone === phone)) {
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
