export type AccessRule = 'free' | 'premium' | 'membership';

export type PartAccessMethod =
  | 'free'
  | 'premium'
  | 'admin_approved'
  | 'verified_reward';

export type PartAccessStatus =
  | 'in_progress'
  | 'pending_approval'
  | 'unlocked'
  | 'revoked'
  | 'expired';

export interface UnlockStep {
  id: string;
  stepNumber: number;
  label: string;
  description: string;
  kind: 'confirm_free' | 'membership' | 'admin_approval' | 'provider_callback';
}

export interface PartAccessState {
  unlocked: boolean;
  status: PartAccessStatus;
  completedStepIds: string[];
  completedStepsCount: number;
  totalSteps: number;
  expiresAt: string | null;
  remainingSeconds: number | null;
  canDownload: boolean;
  accessMethod: PartAccessMethod;
  message: string;
}

export interface VideoPart {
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
  requiredSteps: UnlockStep[];
  downloadsCount: number;
  unlocksCount: number;
  attemptsCount: number;
  accessState?: PartAccessState;
}

export interface PartAccessRecord {
  id: string;
  videoId: string;
  videoTitle?: string;
  partId: string;
  partTitle?: string;
  userId: string;
  username?: string;
  completedStepIds: string[];
  status: PartAccessStatus;
  unlockedAt: string | null;
  expiresAt: string | null;
  grantedBy: string | null;
  source: PartAccessMethod;
  updatedAt: string;
}

export interface MultiPartStats {
  totalViews: number;
  totalDownloads: number;
  totalLikes: number;
  totalComments: number;
  totalUnlockedParts: number;
  totalUnlockAttempts: number;
  unlockSuccessRate: number;
  mostDownloadedVideos: Array<{
    id: string;
    title: string;
    downloadsCount: number;
    viewsCount: number;
    partsCount: number;
  }>;
  mostPopularParts: Array<{
    videoId: string;
    videoTitle: string;
    partId: string;
    partTitle: string;
    quality: 'HD' | 'SD';
    unlocksCount: number;
    downloadsCount: number;
    accessMethod: PartAccessMethod;
  }>;
  accessRecords: PartAccessRecord[];
}

export type AdPlacementKey =
  | 'homepage_banner'
  | 'between_sections'
  | 'video_detail'
  | 'sidebar'
  | 'footer';

export type AdFormat =
  | 'banner'
  | 'native_banner'
  | 'social_bar'
  | 'popunder'
  | 'smartlink';

export type ReportCategory =
  | 'copyright'
  | 'non_consensual'
  | 'underage'
  | 'illegal'
  | 'spam'
  | 'other';

export type ReportStatus = 'pending' | 'reviewed' | 'resolved' | 'takedown';

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string;
  sortOrder: number;
  videoCount?: number;
}

export interface VideoItem {
  id: string;
  title: string;
  description: string;
  categoryId: string;
  categoryName?: string;
  videoUrl: string;
  thumbnailUrl: string;
  duration: string;
  durationSeconds: number;
  isHD: boolean;
  isPremium: boolean;
  accessRule: AccessRule;
  preRollAdEnabled: boolean;
  isPublished: boolean;
  isFeatured: boolean;
  ownerConsentVerified: boolean;
  uploadDate: string;
  viewsCount: number;
  downloadsCount?: number;
  likesCount: number;
  commentsCount: number;
  qualityOptions: string[];
  uploadedBy: string;
  likedByMe?: boolean;
  favoritedByMe?: boolean;
  parts?: VideoPart[];
  partsCount?: number;
}

export interface UserProfile {
  id: string;
  username: string;
  contact: string;
  email?: string;
  phone?: string;
  role: 'guest' | 'member';
  membership: 'free' | 'vip';
  avatarUrl: string;
  createdAt: string;
  lastActiveAt: string;
  isBanned: boolean;
  watchHistory: string[];
  likedCount?: number;
  commentCount?: number;
  savedCount?: number;
  downloadCount?: number;
}

export interface DownloadHistoryItem {
  id: string;
  videoId: string;
  videoTitle: string;
  thumbnailUrl: string;
  partId: string;
  partTitle: string;
  quality: 'HD' | 'SD';
  createdAt: string;
}

export interface CommentItem {
  id: string;
  videoId: string;
  videoTitle?: string;
  userId: string;
  username: string;
  avatarUrl: string;
  text: string;
  parentId: string | null;
  createdAt: string;
  isHidden: boolean;
  likesCount?: number;
  likedByMe?: boolean;
}

export interface Advertisement {
  id: string;
  placement: AdPlacementKey;
  label: string;
  format: AdFormat;
  code: string;
  smartlinkUrl: string;
  enabled: boolean;
  position: number;
  showDesktop: boolean;
  showMobile: boolean;
  updatedAt: string;
}

export interface ReportItem {
  id: string;
  videoId: string;
  videoTitle: string;
  commentId?: string;
  commentSnippet?: string;
  category: ReportCategory;
  reason: string;
  details: string;
  reporterId: string;
  contactInfo: string;
  status: ReportStatus;
  createdAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
}

export interface PromoBannerSettings {
  enabled: boolean;
  title: string;
  subtitle: string;
  ctaLabel: string;
  ctaTarget: 'premium' | 'categories' | 'latest' | 'url';
  ctaUrl: string;
  imageUrl: string;
}

export interface WebsiteSettings {
  siteName: string;
  logoUrl?: string;
  tagline: string;
  announcement: string;
  ageGateEnabled: boolean;
  ageGateNotice: string;
  defaultAccessMode: AccessRule;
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
  promoBanner: PromoBannerSettings;
}

export interface ActivityLog {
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

export interface AdminUserSummary {
  id: string;
  phone: string;
  displayName: string;
  isOwner: boolean;
  hasPassword: boolean;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface AdminOverviewStats {
  totalUsers: number;
  totalRegisteredUsers: number;
  totalGuestUsers: number;
  activeGuestUsers: number;
  totalVideos: number;
  publishedVideos: number;
  premiumVideos: number;
  totalViews: number;
  viewsToday: number;
  totalDownloads: number;
  totalLikes: number;
  totalComments: number;
  pendingReports: number;
  dailySeries: Array<{
    date: string;
    views: number;
    likes: number;
    comments: number;
  }>;
  categorySeries: Array<{
    name: string;
    videos: number;
    views: number;
  }>;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  createdAt: string;
  targetVideoId?: string;
}

export type AppSection =
  | 'home'
  | 'trending'
  | 'new'
  | 'most-viewed'
  | 'categories'
  | 'premium'
  | 'watch'
  | 'profile'
  | 'about'
  | 'contact'
  | 'privacy'
  | 'terms'
  | 'admin';

export type AdminTab =
  | 'overview'
  | 'videos'
  | 'multipart'
  | 'upload'
  | 'categories'
  | 'users'
  | 'comments'
  | 'analytics'
  | 'adsterra'
  | 'slider'
  | 'banners'
  | 'premium'
  | 'reports'
  | 'settings'
  | 'security';
