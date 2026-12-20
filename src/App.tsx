import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Clock,
  Crown,
  Flame,
  Grid2x2,
  Home,
  Info,
  Mail,
  Menu,
  Search,
  Shield,
  TrendingUp,
  User,
  X,
} from 'lucide-react';
import type {
  Advertisement,
  AppSection,
  Category,
  CommentItem,
  NotificationItem,
  UserProfile,
  VideoItem,
  WebsiteSettings,
} from './types';
import { apiRequest, setGuestIdHeader, setUserToken } from './lib/api';
import { formatRelativeDate } from './lib/format';
import { AdSlot } from './components/AdSlot';
import { AdminDashboard } from './components/AdminDashboard';
import { AgeGateModal } from './components/AgeGateModal';
import { AuthModal } from './components/AuthModal';
import { BrandMark } from './components/BrandMark';
import { HeroSlider } from './components/HeroSlider';
import { InfoPages } from './components/InfoPages';
import { ProfileView } from './components/ProfileView';
import { ReportModal } from './components/ReportModal';
import { VideoCard } from './components/VideoCard';
import { VideoWatchView } from './components/VideoWatchView';

const AGE_CONFIRMED_KEY = 'ppg_age_confirmed_v1';
const GUEST_ID_KEY = 'ppg_guest_id_v1';

// Deduplicates automatic guest creation across concurrent mounts (e.g., React StrictMode)
let inFlightGuestPromise: Promise<{ user: UserProfile; token: string | null }> | null = null;

function ensureGuestSession(legacyGuestId: string | null): Promise<{ user: UserProfile; token: string | null }> {
  if (!inFlightGuestPromise) {
    inFlightGuestPromise = apiRequest<{ user: UserProfile; token: string | null }>('/api/auth/guest', {
      method: 'POST',
      body: JSON.stringify(legacyGuestId ? { guestId: legacyGuestId } : {}),
    }).finally(() => {
      inFlightGuestPromise = null;
    });
  }
  return inFlightGuestPromise;
}

export default function App() {
  const [section, setSection] = useState<AppSection>('home');
  const [selectedVideoId, setSelectedVideoId] = useState<string | null>(null);
  const [activeCategoryId, setActiveCategoryId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Backend data
  const [settings, setSettings] = useState<WebsiteSettings | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [advertisements, setAdvertisements] = useState<Advertisement[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [isVerifiedAdmin, setIsVerifiedAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Modals
  const [ageConfirmed, setAgeConfirmed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(AGE_CONFIRMED_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register' | null>(null);
  const [reportTarget, setReportTarget] = useState<{ video: VideoItem; comment?: CommentItem } | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const loadBootstrap = useCallback(async () => {
    try {
      const savedGuestId = (() => {
        try {
          return localStorage.getItem(GUEST_ID_KEY);
        } catch {
          return null;
        }
      })();
      if (savedGuestId) {
        setGuestIdHeader(savedGuestId);
      }

      // 1. Check existing persistent session (HttpOnly cookie or legacy guest ID) first
      let data = await apiRequest<{
        settings: WebsiteSettings;
        categories: Category[];
        videos: VideoItem[];
        advertisements: Advertisement[];
        notifications: NotificationItem[];
        currentUser: UserProfile | null;
        isAdmin?: boolean;
      }>('/api/bootstrap');

      let activeUser = data.currentUser;

      // 2. Only create a guest account if no active session exists yet (never duplicates on refresh)
      if (!activeUser) {
        const guestRes = await ensureGuestSession(savedGuestId);
        activeUser = guestRes.user;
        setGuestIdHeader(guestRes.user.id);
        if (guestRes.token) {
          setUserToken(guestRes.token);
        }
        try {
          localStorage.setItem(GUEST_ID_KEY, guestRes.user.id);
        } catch {
          // Ignore storage restrictions
        }
        // Refresh bootstrap with the newly bound guest session so liked/saved flags match
        data = await apiRequest<typeof data>('/api/bootstrap');
        activeUser = data.currentUser || activeUser;
      } else if (activeUser.role === 'guest') {
        setGuestIdHeader(activeUser.id);
        try {
          localStorage.setItem(GUEST_ID_KEY, activeUser.id);
        } catch {
          // Ignore storage restrictions
        }
      } else {
        // Permanent member session restored via HttpOnly cookie; clear stale guest fallback
        setGuestIdHeader(null);
      }

      setSettings(data.settings);
      setCategories(data.categories);
      setVideos(data.videos);
      setAdvertisements(data.advertisements);
      setNotifications(data.notifications);
      setCurrentUser(activeUser);
      setIsVerifiedAdmin(Boolean(data.isAdmin));
      setLoadError('');
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to connect to server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBootstrap();
    const syncRoute = () => {
      const p = window.location.pathname.toLowerCase().replace(/\/+$/, '') || '/';
      if (p === '/admin' || p.startsWith('/admin/')) {
        setSection('admin');
        return;
      }
      const params = new URLSearchParams(window.location.search);
      const vParam = params.get('v');
      if (vParam) {
        setSelectedVideoId(vParam);
        setSection('watch');
        return;
      }
      if (p === '/login') {
        setSection('home');
        setAuthModalMode('login');
        return;
      }
      if (p === '/register') {
        setSection('home');
        setAuthModalMode('register');
        return;
      }
      if (p === '/profile' || p === '/dashboard') {
        setSection('profile');
        return;
      }
      const routeMap: Record<string, AppSection> = {
        '/trending': 'trending',
        '/new': 'new',
        '/most-viewed': 'most-viewed',
        '/categories': 'categories',
        '/premium': 'premium',
        '/about': 'about',
        '/contact': 'contact',
        '/privacy': 'privacy',
        '/terms': 'terms',
      };
      if (routeMap[p]) {
        setSection(routeMap[p]);
        return;
      }
      setSection((prev) => (prev === 'admin' ? 'home' : prev));
    };
    syncRoute();
    window.addEventListener('popstate', syncRoute);
    return () => window.removeEventListener('popstate', syncRoute);
  }, [loadBootstrap]);

  function openVideo(video: VideoItem) {
    setSelectedVideoId(video.id);
    setSection('watch');
    setMobileDrawerOpen(false);
    window.history.pushState({}, '', `/?v=${encodeURIComponent(video.id)}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function navigateTo(next: AppSection) {
    setSection(next);
    setMobileDrawerOpen(false);
    setNotifOpen(false);
    if (next === 'admin') {
      if (!window.location.pathname.startsWith('/admin')) {
        window.history.pushState({}, '', '/admin/login');
      }
    } else {
      const targetPath = next === 'home' ? '/' : `/${next}`;
      if (window.location.pathname !== targetPath || window.location.search.includes('v=')) {
        window.history.pushState({}, '', targetPath);
      }
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleVideoUpdated(updated: VideoItem) {
    setVideos((prev) => prev.map((v) => (v.id === updated.id ? { ...v, ...updated } : v)));
  }

  async function handleLogoutUser() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Non-blocking
    }
    setUserToken(null);
    setGuestIdHeader(null);
    try {
      localStorage.removeItem(GUEST_ID_KEY);
    } catch {
      // Ignore
    }
    try {
      const guestRes = await apiRequest<{ user: UserProfile; token: string | null }>('/api/auth/guest', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setCurrentUser(guestRes.user);
      setGuestIdHeader(guestRes.user.id);
      if (guestRes.token) setUserToken(guestRes.token);
      try {
        localStorage.setItem(GUEST_ID_KEY, guestRes.user.id);
      } catch {
        // Ignore
      }
    } catch {
      setCurrentUser(null);
    }
    showToast('Signed out. Switched back to guest browsing.');
    loadBootstrap();
  }

  // Ad slots by placement
  const adsByPlacement = useMemo(() => {
    const map: Record<string, Advertisement | undefined> = {};
    advertisements.forEach((a) => {
      map[a.placement] = a;
    });
    return map;
  }, [advertisements]);

  // Filtered and ranked lists
  const searchFiltered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return videos.filter((v) => {
      if (!q) return true;
      return (
        v.title.toLowerCase().includes(q) ||
        v.description.toLowerCase().includes(q) ||
        (v.categoryName || '').toLowerCase().includes(q)
      );
    });
  }, [videos, searchQuery]);

  const featuredVideos = useMemo(
    () => videos.filter((v) => v.isFeatured),
    [videos],
  );

  const trendingVideos = useMemo(
    () =>
      [...searchFiltered].sort(
        (a, b) =>
          b.viewsCount * 2 + b.likesCount * 3 + b.commentsCount * 4 -
          (a.viewsCount * 2 + a.likesCount * 3 + a.commentsCount * 4),
      ),
    [searchFiltered],
  );

  const latestVideos = useMemo(
    () => [...searchFiltered].sort((a, b) => b.uploadDate.localeCompare(a.uploadDate)),
    [searchFiltered],
  );

  const mostViewedVideos = useMemo(
    () => [...searchFiltered].sort((a, b) => b.viewsCount - a.viewsCount),
    [searchFiltered],
  );

  const premiumVideos = useMemo(
    () => searchFiltered.filter((v) => v.isPremium || v.accessRule !== 'free'),
    [searchFiltered],
  );

  const categoryVideos = useMemo(
    () =>
      activeCategoryId === 'all'
        ? searchFiltered
        : searchFiltered.filter((v) => v.categoryId === activeCategoryId),
    [searchFiltered, activeCategoryId],
  );

  // Admin panel renders as its own dedicated, server-authorized workspace
  if (section === 'admin') {
    return (
      <>
        <AdminDashboard
          currentUser={currentUser}
          isVerifiedAdmin={isVerifiedAdmin}
          onGoToUserDashboard={() => navigateTo('profile')}
          onExitToSite={() => navigateTo('home')}
          onDataChanged={loadBootstrap}
          onToast={showToast}
        />
        {toast && <ToastBar message={toast} />}
      </>
    );
  }

  const sidebarItems: Array<{ key: AppSection; label: string; icon: typeof Home }> = [
    { key: 'home', label: 'Home', icon: Home },
    { key: 'trending', label: 'Trending', icon: Flame },
    { key: 'new', label: 'New Videos', icon: Clock },
    { key: 'most-viewed', label: 'Most Viewed', icon: TrendingUp },
    { key: 'categories', label: 'Categories', icon: Grid2x2 },
    { key: 'premium', label: 'Premium', icon: Crown },
  ];

  const secondaryLinks: Array<{ key: AppSection; label: string; icon: typeof Info }> = [
    { key: 'about', label: 'About Us', icon: Info },
    { key: 'contact', label: 'Contact', icon: Mail },
    { key: 'privacy', label: 'Privacy Policy', icon: Shield },
  ];

  const renderSidebar = () => (
    <div className="flex flex-col h-full">
      <nav aria-label="Primary navigation" className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {sidebarItems.map((item) => {
          const Icon = item.icon;
          const active = section === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => navigateTo(item.key)}
              className={`w-full flex items-center gap-3 px-3.5 h-11 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-[#ed003b] text-white'
                  : 'text-neutral-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}

        <div className="my-4 border-t border-white/[0.08]" />

        {secondaryLinks.map((item) => {
          const Icon = item.icon;
          const active = section === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => navigateTo(item.key)}
              className={`w-full flex items-center gap-3 px-3.5 h-10 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-white/10 text-white'
                  : 'text-neutral-400 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}

        {/* Sidebar Ad Placement */}
        <div className="pt-4">
          <AdSlot ad={adsByPlacement.sidebar} />
        </div>
      </nav>

      {isVerifiedAdmin && (
        <div className="p-3 border-t border-white/[0.08]">
          <button
            type="button"
            onClick={() => navigateTo('admin')}
            className="w-full h-10 px-3 rounded-xl bg-white/[0.04] hover:bg-white/10 border border-white/10 text-xs font-medium text-neutral-300 flex items-center justify-center gap-2 cursor-pointer"
          >
            <Shield className="w-3.5 h-3.5 text-[#e5b94c]" />
            Admin Dashboard
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-[#050505] text-[#f5f5f5] flex flex-col">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-40 h-14 sm:h-16 bg-[#050505]/95 backdrop-blur-md border-b border-white/[0.08] px-3 sm:px-5 flex items-center justify-between gap-3 sm:gap-6">
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            aria-label="Open menu"
            className="lg:hidden min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-neutral-300 hover:bg-white/10 cursor-pointer"
          >
            <Menu className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => navigateTo('home')}
            className="cursor-pointer whitespace-nowrap"
          >
            <BrandMark compact />
          </button>
          <span className="hidden sm:inline-block px-1.5 py-0.5 rounded border border-[#ed003b]/50 text-[#ff4588] text-[10px] font-bold tracking-wider">
            18+
          </span>
        </div>

        {/* Search Bar */}
        <div className="hidden sm:flex flex-1 max-w-md relative">
          <Search className="w-4 h-4 text-neutral-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              if (section === 'watch' || section === 'profile' || section === 'about' || section === 'contact' || section === 'privacy' || section === 'terms') {
                setSection('home');
              }
            }}
            placeholder="Search videos or categories..."
            className="w-full h-10 pl-10 pr-4 rounded-xl bg-[#121216] border border-white/10 focus:border-[#ed003b]/60 text-sm text-white placeholder:text-neutral-500 outline-none"
          />
        </div>

        {/* Header Actions */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <div className="relative">
            <button
              type="button"
              onClick={() => setNotifOpen((o) => !o)}
              aria-label="Notifications"
              className="relative min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-neutral-300 hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <Bell className="w-5 h-5" />
              {notifications.length > 0 && (
                <span className="sr-only">{notifications.length} notifications</span>
              )}
            </button>

            {notifOpen && (
              <div className="absolute right-0 top-12 w-72 sm:w-80 rounded-2xl bg-[#111116] border border-white/15 shadow-2xl p-3 z-50 space-y-2">
                <div className="flex items-center justify-between px-1 pb-2 border-b border-white/10">
                  <span className="text-xs font-semibold text-white">Notifications</span>
                  <button
                    type="button"
                    onClick={() => setNotifOpen(false)}
                    className="text-neutral-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                {notifications.length === 0 ? (
                  <p className="text-xs text-neutral-500 py-4 text-center">No notifications yet.</p>
                ) : (
                  <div className="max-h-64 overflow-y-auto space-y-1.5">
                    {notifications.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => {
                          if (n.targetVideoId) {
                            const found = videos.find((v) => v.id === n.targetVideoId);
                            if (found) openVideo(found);
                          }
                          setNotifOpen(false);
                        }}
                        className="w-full text-left p-2.5 rounded-xl hover:bg-white/5 cursor-pointer"
                      >
                        <p className="text-xs font-semibold text-white">{n.title}</p>
                        <p className="text-[11px] text-neutral-400 mt-0.5 line-clamp-2">{n.message}</p>
                        <p className="text-[10px] text-neutral-500 mt-1">{formatRelativeDate(n.createdAt)}</p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => navigateTo('profile')}
            aria-label="User profile"
            className="min-w-[40px] min-h-[40px] sm:px-3 rounded-xl bg-[#14141a] hover:bg-white/10 border border-white/10 flex items-center justify-center gap-2 text-xs font-medium text-white cursor-pointer whitespace-nowrap"
          >
            <User className="w-4 h-4 text-[#ff4588]" />
            <span className="hidden md:inline max-w-[110px] truncate">
              {currentUser?.username || 'Account'}
            </span>
          </button>
        </div>
      </header>

      {/* Mobile Search Bar */}
      {section !== 'watch' && (
        <div className="sm:hidden px-3 pt-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search videos..."
              className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#121216] border border-white/10 text-sm text-white placeholder:text-neutral-500 outline-none"
            />
          </div>
        </div>
      )}

      {/* Body Layout: Sidebar + Main */}
      <div className="flex-1 flex min-w-0">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:block w-60 shrink-0 bg-[#08080a] border-r border-white/[0.06] sticky top-16 h-[calc(100vh-4rem)]">
          {renderSidebar()}
        </aside>

        {/* Mobile Drawer */}
        {mobileDrawerOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div className="fixed inset-0 bg-black/80" onClick={() => setMobileDrawerOpen(false)} />
            <aside className="relative z-10 w-64 max-w-[82vw] bg-[#08080a] border-r border-white/10 h-full flex flex-col">
              <div className="h-14 px-4 border-b border-white/10 flex items-center justify-between">
                <BrandMark compact />
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(false)}
                  aria-label="Close navigation"
                  className="p-2 text-neutral-400 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="flex-1 min-h-0">{renderSidebar()}</div>
            </aside>
          </div>
        )}

        {/* Main Viewport */}
        <main className="flex-1 min-w-0 px-3 sm:px-6 lg:px-8 py-5 sm:py-6 pb-24 lg:pb-10">
          <div className="max-w-7xl mx-auto space-y-8">
            {loading ? (
              <div className="space-y-6">
                <div className="aspect-[16/8] rounded-2xl bg-[#111115] animate-pulse" />
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <div key={n} className="aspect-video rounded-xl bg-[#111115] animate-pulse" />
                  ))}
                </div>
              </div>
            ) : loadError ? (
              <div className="rounded-2xl border border-white/10 bg-[#0e0e11] p-8 text-center">
                <p className="text-neutral-300 mb-4">{loadError}</p>
                <button
                  type="button"
                  onClick={loadBootstrap}
                  className="px-5 h-10 rounded-xl bg-[#ed003b] text-white text-sm font-semibold cursor-pointer"
                >
                  Retry
                </button>
              </div>
            ) : (
              <>
                {/* HOME */}
                {section === 'home' && (
                  <>
                    {!searchQuery && (
                      <HeroSlider
                        videos={featuredVideos.length ? featuredVideos : videos.slice(0, 3)}
                        onPlay={openVideo}
                      />
                    )}

                    <AdSlot ad={adsByPlacement.homepage_banner} />

                    {searchQuery ? (
                      <SectionGrid
                        title={`Search results for "${searchQuery}"`}
                        videos={searchFiltered}
                        onSelect={openVideo}
                        emptyText="No videos matched your search."
                      />
                    ) : (
                      <>
                        <SectionGrid
                          title="Trending Videos"
                          videos={trendingVideos.slice(0, 6)}
                          onSelect={openVideo}
                          onViewAll={() => navigateTo('trending')}
                        />

                        <AdSlot ad={adsByPlacement.between_sections} />

                        <SectionGrid
                          title="Latest Videos"
                          videos={latestVideos.slice(0, 6)}
                          onSelect={openVideo}
                          onViewAll={() => navigateTo('new')}
                        />

                        <SectionGrid
                          title="Most Viewed"
                          videos={mostViewedVideos.slice(0, 3)}
                          onSelect={openVideo}
                          onViewAll={() => navigateTo('most-viewed')}
                        />

                        {/* Categories Strip */}
                        <section className="space-y-4">
                          <div className="flex items-center justify-between">
                            <h2 className="text-lg sm:text-xl font-bold text-white">Categories</h2>
                            <button
                              type="button"
                              onClick={() => navigateTo('categories')}
                              className="text-xs font-medium text-[#ff4588] hover:text-white cursor-pointer"
                            >
                              Explore all
                            </button>
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                            {categories.map((cat) => (
                              <button
                                key={cat.id}
                                type="button"
                                onClick={() => {
                                  setActiveCategoryId(cat.id);
                                  navigateTo('categories');
                                }}
                                className="text-left p-4 rounded-xl bg-[#0e0e11] hover:bg-[#16161d] border border-white/[0.06] hover:border-[#ed003b]/40 transition-colors cursor-pointer"
                              >
                                <p className="text-sm font-semibold text-white mb-1">{cat.name}</p>
                                <p className="text-xs text-neutral-400 tabular-nums">
                                  {cat.videoCount || 0} videos
                                </p>
                              </button>
                            ))}
                          </div>
                        </section>

                        {premiumVideos.length > 0 && (
                          <SectionGrid
                            title="Premium Videos"
                            videos={premiumVideos.slice(0, 3)}
                            onSelect={openVideo}
                            onViewAll={() => navigateTo('premium')}
                            goldAccent
                          />
                        )}

                        {/* Promotional Banner */}
                        {settings?.promoBanner.enabled && (
                          <section className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#0e0e11]">
                            {settings.promoBanner.imageUrl && (
                              <img
                                src={settings.promoBanner.imageUrl}
                                alt={settings.promoBanner.title}
                                referrerPolicy="no-referrer"
                                className="absolute inset-0 w-full h-full object-cover opacity-35"
                              />
                            )}
                            <div className="absolute inset-0 bg-gradient-to-r from-[#050505] via-[#050505]/85 to-transparent" />
                            <div className="relative z-10 p-6 sm:p-10 max-w-xl space-y-3">
                              <h2 className="text-2xl sm:text-3xl font-bold text-white" style={{ textWrap: 'balance' }}>
                                {settings.promoBanner.title}
                              </h2>
                              <p className="text-sm text-neutral-300 leading-relaxed">
                                {settings.promoBanner.subtitle}
                              </p>
                              <button
                                type="button"
                                onClick={() =>
                                  navigateTo(
                                    settings.promoBanner.ctaTarget === 'categories'
                                      ? 'categories'
                                      : settings.promoBanner.ctaTarget === 'latest'
                                        ? 'new'
                                        : 'premium',
                                  )
                                }
                                className="mt-2 px-5 h-11 rounded-xl bg-[#ed003b] hover:bg-[#ff1680] text-white text-sm font-semibold cursor-pointer"
                              >
                                {settings.promoBanner.ctaLabel || 'Explore Premium'}
                              </button>
                            </div>
                          </section>
                        )}
                      </>
                    )}
                  </>
                )}

                {section === 'trending' && (
                  <SectionGrid title="Trending Videos" videos={trendingVideos} onSelect={openVideo} />
                )}

                {section === 'new' && (
                  <SectionGrid title="New Videos" videos={latestVideos} onSelect={openVideo} />
                )}

                {section === 'most-viewed' && (
                  <SectionGrid title="Most Viewed" videos={mostViewedVideos} onSelect={openVideo} />
                )}

                {section === 'premium' && (
                  <SectionGrid
                    title="Premium & VIP Vault"
                    videos={premiumVideos}
                    onSelect={openVideo}
                    goldAccent
                    emptyText="No premium titles published yet."
                  />
                )}

                {section === 'categories' && (
                  <div className="space-y-5">
                    <h1 className="text-2xl font-bold text-white">Browse by Category</h1>
                    <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                      <button
                        type="button"
                        onClick={() => setActiveCategoryId('all')}
                        className={`px-4 h-10 rounded-xl text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                          activeCategoryId === 'all'
                            ? 'bg-[#ed003b] text-white'
                            : 'bg-[#121216] text-neutral-300 hover:bg-white/10'
                        }`}
                      >
                        All Categories
                      </button>
                      {categories.map((cat) => (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setActiveCategoryId(cat.id)}
                          className={`px-4 h-10 rounded-xl text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                            activeCategoryId === cat.id
                              ? 'bg-[#ed003b] text-white'
                              : 'bg-[#121216] text-neutral-300 hover:bg-white/10'
                          }`}
                        >
                          {cat.name}
                        </button>
                      ))}
                    </div>
                    <SectionGrid
                      title={
                        activeCategoryId === 'all'
                          ? 'All Published Videos'
                          : categories.find((c) => c.id === activeCategoryId)?.name || 'Category'
                      }
                      videos={categoryVideos}
                      onSelect={openVideo}
                      emptyText="No videos in this category yet."
                    />
                  </div>
                )}

                {section === 'watch' && selectedVideoId && (
                  <VideoWatchView
                    videoId={selectedVideoId}
                    currentUser={currentUser}
                    detailAd={adsByPlacement.video_detail}
                    onBack={() => navigateTo('home')}
                    onSelectVideo={openVideo}
                    onOpenReport={(vid, cmt) => setReportTarget({ video: vid, comment: cmt })}
                    onOpenAuth={() => setAuthModalMode('login')}
                    onVideoUpdated={handleVideoUpdated}
                    onToast={showToast}
                  />
                )}

                {section === 'profile' && currentUser && (
                  <ProfileView
                    user={currentUser}
                    settings={settings}
                    onUserUpdated={(u) => setCurrentUser(u)}
                    onOpenAuth={(mode) => setAuthModalMode(mode)}
                    onLogout={handleLogoutUser}
                    onSelectVideo={openVideo}
                    onNavigate={navigateTo}
                    onToast={showToast}
                  />
                )}

                {(section === 'about' ||
                  section === 'contact' ||
                  section === 'privacy' ||
                  section === 'terms') &&
                  settings && (
                    <InfoPages page={section} settings={settings} onToast={showToast} />
                  )}

                {/* Footer Ad & Professional Footer */}
                <div className="pt-4 space-y-6">
                  <AdSlot ad={adsByPlacement.footer} />

                  <footer className="border-t border-white/[0.08] pt-8 pb-4 space-y-5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <BrandMark compact />
                        <p className="text-xs text-neutral-500 mt-1.5 max-w-md">
                          {settings?.announcement ||
                            'Only verified, authorized, and legally compliant content is permitted.'}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-neutral-400">
                        <button
                          type="button"
                          onClick={() => navigateTo('about')}
                          className="hover:text-white cursor-pointer"
                        >
                          About Us
                        </button>
                        <button
                          type="button"
                          onClick={() => navigateTo('contact')}
                          className="hover:text-white cursor-pointer"
                        >
                          Contact
                        </button>
                        <button
                          type="button"
                          onClick={() => navigateTo('privacy')}
                          className="hover:text-white cursor-pointer"
                        >
                          Privacy Policy
                        </button>
                        <button
                          type="button"
                          onClick={() => navigateTo('terms')}
                          className="hover:text-white cursor-pointer"
                        >
                          Terms of Service
                        </button>
                      </div>
                    </div>
                    <div className="text-[11px] text-neutral-600 flex flex-wrap items-center justify-between gap-2">
                      <span>© {new Date().getFullYear()} {settings?.siteName || 'POM POM GROUP'}. All rights reserved.</span>
                      <span>18+ Restricted Platform · Consent & Ownership Verified</span>
                    </div>
                  </footer>
                </div>
              </>
            )}
          </div>
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 h-15 pb-safe bg-[#08080a]/95 backdrop-blur-md border-t border-white/10 grid grid-cols-5"
      >
        {[
          { key: 'home' as AppSection, label: 'Home', icon: Home },
          { key: 'trending' as AppSection, label: 'Trending', icon: Flame },
          { key: 'categories' as AppSection, label: 'Categories', icon: Grid2x2 },
          { key: 'premium' as AppSection, label: 'Premium', icon: Crown },
          { key: 'profile' as AppSection, label: 'Profile', icon: User },
        ].map((item) => {
          const Icon = item.icon;
          const active = section === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => navigateTo(item.key)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
                active ? 'text-[#ff1680]' : 'text-neutral-400'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Age Gate Modal */}
      {settings?.ageGateEnabled && !ageConfirmed && (
        <AgeGateModal
          notice={settings.ageGateNotice}
          onConfirm={() => {
            setAgeConfirmed(true);
            try {
              localStorage.setItem(AGE_CONFIRMED_KEY, 'true');
            } catch {
              // Ignore
            }
          }}
          onExit={() => {
            showToast('You must confirm you are 18 or older to enter this site.');
          }}
        />
      )}

      {/* Optional Account Modal */}
      {authModalMode && (
        <AuthModal
          currentUser={currentUser}
          initialMode={authModalMode}
          onClose={() => setAuthModalMode(null)}
          onAuthenticated={(u, authMode) => {
            setCurrentUser(u);
            setGuestIdHeader(null);
            showToast(
              authMode === 'register'
                ? `স্বাগতম ${u.username}! আপনার অ্যাকাউন্ট তৈরি হয়েছে।`
                : `Signed in as ${u.username}.`,
            );
            navigateTo('profile');
            loadBootstrap();
          }}
        />
      )}

      {/* Report / Copyright Takedown / Comment Report Modal */}
      {reportTarget && (
        <ReportModal
          videoId={reportTarget.video.id}
          videoTitle={reportTarget.video.title}
          commentId={reportTarget.comment?.id}
          commentSnippet={reportTarget.comment?.text}
          onClose={() => setReportTarget(null)}
          onSubmitted={() => showToast('Report received by moderation team.')}
        />
      )}

      {toast && <ToastBar message={toast} />}
    </div>
  );
}

function SectionGrid({
  title,
  videos,
  onSelect,
  onViewAll,
  emptyText = 'No videos available right now.',
  goldAccent = false,
}: {
  title: string;
  videos: VideoItem[];
  onSelect: (video: VideoItem) => void;
  onViewAll?: () => void;
  emptyText?: string;
  goldAccent?: boolean;
}) {
  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className={`text-lg sm:text-xl font-bold flex items-center gap-2 ${goldAccent ? 'text-[#f3d279]' : 'text-white'}`}>
          {goldAccent && <Crown className="w-5 h-5 text-[#e5b94c]" />}
          {title}
        </h2>
        {onViewAll && (
          <button
            type="button"
            onClick={onViewAll}
            className="text-xs font-medium text-[#ff4588] hover:text-white cursor-pointer whitespace-nowrap"
          >
            View all
          </button>
        )}
      </div>

      {videos.length === 0 ? (
        <p className="text-sm text-neutral-500 py-8 text-center rounded-xl border border-dashed border-white/10">
          {emptyText}
        </p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
          {videos.map((v) => (
            <VideoCard key={v.id} video={v} onSelect={onSelect} />
          ))}
        </div>
      )}
    </section>
  );
}

function ToastBar({ message }: { message: string }) {
  return (
    <div
      role="status"
      className="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-50 px-5 py-2.5 rounded-xl bg-[#18181f] border border-white/15 text-sm text-white shadow-2xl max-w-[92vw] truncate"
    >
      {message}
    </div>
  );
}
