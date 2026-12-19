export type AccessRule = 'free' | 'premium' | 'membership';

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
  likesCount: number;
  commentsCount: number;
  qualityOptions: string[];
  uploadedBy: string;
  likedByMe?: boolean;
  favoritedByMe?: boolean;
}

export interface UserProfile {
  id: string;
  username: string;
  contact: string;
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
  tagline: string;
  announcement: string;
  ageGateEnabled: boolean;
  ageGateNotice: string;
  defaultAccessMode: AccessRule;
  copyrightEmail: string;
  contactEmail: string;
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
  totalRegisteredUsers: number;
  activeGuestUsers: number;
  totalVideos: number;
  publishedVideos: number;
  premiumVideos: number;
  totalViews: number;
  viewsToday: number;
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
