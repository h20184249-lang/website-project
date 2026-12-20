import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Activity,
  BarChart3,
  Crown,
  Eye,
  EyeOff,
  Film,
  Flag,
  FolderTree,
  Image,
  Layers,
  LayoutDashboard,
  Lock,
  LogOut,
  Megaphone,
  Menu,
  MessageSquare,
  Plus,
  Settings,
  Shield,
  SlidersHorizontal,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  AccessRule,
  ActivityLog,
  AdminOverviewStats,
  AdminTab,
  AdminUserSummary,
  Advertisement,
  AdFormat,
  Category,
  CommentItem,
  NotificationItem,
  ReportItem,
  ReportStatus,
  UserProfile,
  VideoItem,
  WebsiteSettings,
} from '../types';
import { apiRequest, setAdminToken } from '../lib/api';
import { formatCount, formatRelativeDate } from '../lib/format';
import { AdSlot } from './AdSlot';
import { BrandMark } from './BrandMark';
import { MultiPartAdminPanel } from './MultiPartAdminPanel';

interface AdminDashboardProps {
  currentUser?: UserProfile | null;
  isVerifiedAdmin?: boolean;
  onGoToUserDashboard?: () => void;
  onExitToSite: () => void;
  onDataChanged: () => void;
  onToast: (message: string) => void;
}

interface AdminAuthState {
  setupRequired: boolean;
  ownerRegistered: boolean;
  ownerHasPassword?: boolean;
  ownerRecordIncomplete?: boolean;
  envPasscodeActive: boolean;
  otpRequired: boolean;
  smsDeliveryConfigured: boolean;
  setupCodeRequired: boolean;
  recoveryAvailable?: boolean;
  authenticated: boolean;
  admin: { id: string; phone: string; displayName: string; isOwner: boolean } | null;
}

interface AdminOverviewResponse {
  stats: AdminOverviewStats;
  videos: VideoItem[];
  categories: Category[];
  users: UserProfile[];
  comments: CommentItem[];
  advertisements: Advertisement[];
  reports: ReportItem[];
  notifications: NotificationItem[];
  settings: WebsiteSettings;
  activityLogs: ActivityLog[];
  admins: AdminUserSummary[];
}

const ADMIN_NAV: Array<{ key: AdminTab; label: string; icon: typeof LayoutDashboard }> = [
  { key: 'overview', label: 'Dashboard Overview', icon: LayoutDashboard },
  { key: 'videos', label: 'Video Management', icon: Film },
  { key: 'multipart', label: 'Multi-Part Videos', icon: Layers },
  { key: 'upload', label: 'Upload Video', icon: Upload },
  { key: 'categories', label: 'Categories', icon: FolderTree },
  { key: 'users', label: 'User Management', icon: Users },
  { key: 'comments', label: 'Comments Management', icon: MessageSquare },
  { key: 'analytics', label: 'Likes & Views Analytics', icon: BarChart3 },
  { key: 'adsterra', label: 'Adsterra Management', icon: Megaphone },
  { key: 'slider', label: 'Homepage Slider', icon: SlidersHorizontal },
  { key: 'banners', label: 'Banner Management', icon: Image },
  { key: 'premium', label: 'Premium Management', icon: Crown },
  { key: 'reports', label: 'Reports & Moderation', icon: Flag },
  { key: 'settings', label: 'Website Settings', icon: Settings },
  { key: 'security', label: 'Admin Security', icon: Shield },
];

export function AdminDashboard({
  currentUser,
  isVerifiedAdmin = false,
  onGoToUserDashboard,
  onExitToSite,
  onDataChanged,
  onToast,
}: AdminDashboardProps) {
  const [requestedAdminPath] = useState(() =>
    window.location.pathname.toLowerCase().replace(/\/+$/, ''),
  );
  const [authStatus, setAuthStatus] = useState<AdminAuthState | null>(null);
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Login / Exclusive Owner Registration / Recovery form
  const [authMode, setAuthMode] = useState<'login' | 'register' | 'recover'>('login');
  const [phoneInput, setPhoneInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [displayNameInput, setDisplayNameInput] = useState('Platform Owner');
  const [verificationCode, setVerificationCode] = useState('');
  const [otpSentMessage, setOtpSentMessage] = useState('');
  const [otpSending, setOtpSending] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authSuccess, setAuthSuccess] = useState('');
  const [statusError, setStatusError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  // Loaded data
  const [data, setData] = useState<AdminOverviewResponse | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [videoSearch, setVideoSearch] = useState('');
  const [videoSort, setVideoSort] = useState<'date' | 'views' | 'likes'>('date');
  const [editingVideo, setEditingVideo] = useState<VideoItem | null>(null);
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState<'all' | 'member' | 'guest'>('all');
  const [notifTitle, setNotifTitle] = useState('');
  const [notifMessage, setNotifMessage] = useState('');

  // Upload Video form
  const [uploadForm, setUploadForm] = useState({
    title: '',
    description: '',
    categoryId: '',
    videoUrl: '',
    thumbnailUrl: '',
    duration: '06:00',
    isHD: true,
    isPremium: false,
    accessRule: 'free' as AccessRule,
    preRollAdEnabled: false,
    isPublished: true,
    isFeatured: false,
    ownerConsentVerified: false,
  });
  const [uploadingAsset, setUploadingAsset] = useState(false);

  // New Category form
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');

  // New Admin form (Owner only)
  const [newAdminPhone, setNewAdminPhone] = useState('');
  const [newAdminName, setNewAdminName] = useState('');
  const [newAdminPass, setNewAdminPass] = useState('');

  // Report filter
  const [reportFilter, setReportFilter] = useState<'all' | ReportStatus>('all');

  // Local editable settings draft
  const [settingsDraft, setSettingsDraft] = useState<WebsiteSettings | null>(null);

  // Date filter state for Overview
  const [dateRangeDays, setDateRangeDays] = useState<3 | 7>(7);

  async function refreshAuthStatus() {
    setStatusError('');
    try {
      const status = await apiRequest<AdminAuthState>('/api/admin/auth/status', {
        useAdminAuth: true,
      });
      setAuthStatus(status);
      if (status.authenticated) {
        if (window.location.pathname !== '/admin/dashboard') {
          window.history.replaceState({}, '', '/admin/dashboard');
        }
        await loadOverview();
      } else {
        if (window.location.pathname !== '/admin/login') {
          window.history.replaceState({}, '', '/admin/login');
        }
        setAuthMode(status.setupRequired ? 'register' : 'login');
      }
    } catch (err) {
      setStatusError(
        err instanceof Error
          ? err.message
          : 'Server unavailable. Unable to check administrator authentication status.',
      );
      setAuthStatus({
        setupRequired: false,
        ownerRegistered: false,
        envPasscodeActive: false,
        otpRequired: false,
        smsDeliveryConfigured: false,
        setupCodeRequired: false,
        recoveryAvailable: false,
        authenticated: false,
        admin: null,
      });
    }
  }

  async function loadOverview() {
    setLoadingData(true);
    try {
      const res = await apiRequest<AdminOverviewResponse>('/api/admin/overview', {
        useAdminAuth: true,
      });
      setData(res);
      setSettingsDraft(res.settings);
      setUploadForm((prev) => ({
        ...prev,
        categoryId: prev.categoryId || res.categories[0]?.id || '',
      }));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load admin data.');
    } finally {
      setLoadingData(false);
    }
  }

  useEffect(() => {
    refreshAuthStatus();
  }, []);

  async function handleRequestOtp() {
    setAuthError('');
    setOtpSentMessage('');
    setOtpSending(true);
    try {
      const res = await apiRequest<{ sent: boolean; message: string }>('/api/admin/auth/request-otp', {
        method: 'POST',
        body: JSON.stringify({ phone: phoneInput.trim() }),
      });
      setOtpSentMessage(res.message);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to send verification code.');
    } finally {
      setOtpSending(false);
    }
  }

  async function handleRegisterOwner(e: FormEvent) {
    e.preventDefault();
    setAuthError('');
    setAuthSuccess('');
    setAuthLoading(true);
    try {
      const res = await apiRequest<{
        registered: boolean;
        redirectTo: 'login';
        message: string;
        admin: { id: string; phone: string; displayName: string; isOwner: boolean };
      }>('/api/admin/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          phone: phoneInput.trim(),
          password: passwordInput,
          displayName: displayNameInput.trim() || 'Platform Owner',
          verificationCode: verificationCode.trim() || undefined,
        }),
      });
      setPasswordInput('');
      setVerificationCode('');
      setOtpSentMessage('');
      setPhoneInput(res.admin.phone);
      setAuthStatus((prev) =>
        prev
          ? { ...prev, setupRequired: false, ownerRegistered: true, authenticated: false, admin: null }
          : null,
      );
      // Explicitly redirect to Admin Login page after registration
      setAuthMode('login');
      window.history.replaceState({}, '', '/admin/login');
      setAuthSuccess(res.message || 'Owner administrator registered. Please sign in.');
      onToast('Owner admin registered. Please sign in to continue.');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleRequestRecoveryOtp() {
    setAuthError('');
    setOtpSentMessage('');
    setOtpSending(true);
    try {
      const res = await apiRequest<{ sent: boolean; message: string }>('/api/admin/auth/request-recovery-otp', {
        method: 'POST',
        body: JSON.stringify({ phone: phoneInput.trim() }),
      });
      setOtpSentMessage(res.message);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to send recovery code.');
    } finally {
      setOtpSending(false);
    }
  }

  async function handleRecoverOwner(e: FormEvent) {
    e.preventDefault();
    setAuthError('');
    setAuthSuccess('');
    setAuthLoading(true);
    try {
      const res = await apiRequest<{ recovered: boolean; message: string }>('/api/admin/auth/recover', {
        method: 'POST',
        body: JSON.stringify({
          phone: phoneInput.trim(),
          newPassword: passwordInput,
          verificationCode: verificationCode.trim(),
        }),
      });
      setPasswordInput('');
      setVerificationCode('');
      setOtpSentMessage('');
      setAuthMode('login');
      window.history.replaceState({}, '', '/admin/login');
      setAuthSuccess(res.message);
      onToast('Owner password reset. Please sign in.');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Password recovery failed.');
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleAdminLogin(e: FormEvent) {
    e.preventDefault();
    setAuthError('');
    setAuthSuccess('');
    setAuthLoading(true);
    try {
      const res = await apiRequest<{
        token: string;
        admin: { id: string; phone: string; displayName: string; isOwner: boolean };
      }>('/api/admin/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          phone: phoneInput.trim(),
          password: passwordInput,
        }),
      });
      setAdminToken(res.token);
      setPasswordInput('');
      setAuthStatus((prev) => ({
        setupRequired: false,
        ownerRegistered: true,
        ownerHasPassword: true,
        ownerRecordIncomplete: false,
        envPasscodeActive: prev?.envPasscodeActive || false,
        otpRequired: prev?.otpRequired || false,
        smsDeliveryConfigured: prev?.smsDeliveryConfigured || false,
        setupCodeRequired: prev?.setupCodeRequired || false,
        recoveryAvailable: prev?.recoveryAvailable || false,
        authenticated: true,
        admin: res.admin,
      }));
      window.history.pushState({}, '', '/admin/dashboard');
      await loadOverview();
      onDataChanged();
      onToast('Signed in to Admin Dashboard.');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleLogout() {
    try {
      await apiRequest('/api/admin/auth/logout', { method: 'POST', useAdminAuth: true });
    } catch {
      // Ignore network errors
    }
    setAdminToken(null);
    setData(null);
    setAuthMode('login');
    setAuthSuccess('');
    window.history.pushState({}, '', '/admin/login');
    setAuthStatus((prev) => (prev ? { ...prev, authenticated: false, admin: null } : null));
    onDataChanged();
    onToast('Signed out of admin panel.');
  }

  async function handleFileUpload(e: ChangeEvent<HTMLInputElement>, target: 'video' | 'thumbnail') {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAsset(true);
    try {
      const reader = new FileReader();
      const base64 = await new Promise<string>((resolve, reject) => {
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read file.'));
        reader.readAsDataURL(file);
      });
      const res = await apiRequest<{ url: string }>('/api/admin/upload', {
        method: 'POST',
        useAdminAuth: true,
        body: JSON.stringify({
          filename: file.name,
          mimeType: file.type,
          data: base64,
        }),
      });
      setUploadForm((prev) =>
        target === 'video' ? { ...prev, videoUrl: res.url } : { ...prev, thumbnailUrl: res.url },
      );
      onToast(`${target === 'video' ? 'Video' : 'Thumbnail'} uploaded.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploadingAsset(false);
      e.target.value = '';
    }
  }

  async function handleCreateVideo(e: FormEvent) {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/videos', {
        method: 'POST',
        useAdminAuth: true,
        body: JSON.stringify(uploadForm),
      });
      onToast('Video saved to catalog.');
      setUploadForm({
        title: '',
        description: '',
        categoryId: data?.categories[0]?.id || '',
        videoUrl: '',
        thumbnailUrl: '',
        duration: '06:00',
        isHD: true,
        isPremium: false,
        accessRule: 'free',
        preRollAdEnabled: false,
        isPublished: true,
        isFeatured: false,
        ownerConsentVerified: false,
      });
      await loadOverview();
      onDataChanged();
      setActiveTab('videos');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create video.');
    }
  }

  async function handlePatchVideo(videoId: string, patch: Partial<VideoItem>) {
    try {
      await apiRequest(`/api/admin/videos/${videoId}`, {
        method: 'PATCH',
        useAdminAuth: true,
        body: JSON.stringify(patch),
      });
      await loadOverview();
      onDataChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Update failed.');
    }
  }

  async function handleDeleteVideo(videoId: string) {
    try {
      await apiRequest(`/api/admin/videos/${videoId}`, {
        method: 'DELETE',
        useAdminAuth: true,
      });
      onToast('Video deleted.');
      await loadOverview();
      onDataChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Delete failed.');
    }
  }

  async function handleCreateCategory(e: FormEvent) {
    e.preventDefault();
    if (!catName.trim()) return;
    try {
      await apiRequest('/api/admin/categories', {
        method: 'POST',
        useAdminAuth: true,
        body: JSON.stringify({ name: catName.trim(), description: catDesc.trim() }),
      });
      setCatName('');
      setCatDesc('');
      onToast('Category created.');
      await loadOverview();
      onDataChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to add category.');
    }
  }

  async function handleDeleteCategory(id: string) {
    try {
      await apiRequest(`/api/admin/categories/${id}`, { method: 'DELETE', useAdminAuth: true });
      onToast('Category removed.');
      await loadOverview();
      onDataChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Cannot delete category.');
    }
  }

  async function handleSaveAd(ad: Advertisement, patch: Partial<Advertisement>) {
    try {
      await apiRequest(`/api/admin/ads/${ad.id}`, {
        method: 'PATCH',
        useAdminAuth: true,
        body: JSON.stringify(patch),
      });
      onToast(`Saved ${ad.label}.`);
      await loadOverview();
      onDataChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save ad placement.');
    }
  }

  async function handleSaveSettings() {
    if (!settingsDraft) return;
    try {
      await apiRequest('/api/admin/settings', {
        method: 'PATCH',
        useAdminAuth: true,
        body: JSON.stringify(settingsDraft),
      });
      onToast('Settings saved.');
      await loadOverview();
      onDataChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save settings.');
    }
  }

  async function handleCreateAdmin(e: FormEvent) {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/admins', {
        method: 'POST',
        useAdminAuth: true,
        body: JSON.stringify({
          phone: newAdminPhone.trim(),
          displayName: newAdminName.trim(),
          password: newAdminPass,
        }),
      });
      setNewAdminPhone('');
      setNewAdminName('');
      setNewAdminPass('');
      onToast('New administrator account added.');
      await loadOverview();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to create admin.');
    }
  }

  // ---------------- Unauthenticated Gate ----------------
  if (!authStatus) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#050505] text-neutral-400 text-sm">
        Checking admin session...
      </div>
    );
  }

  if (!authStatus.authenticated) {
    const isNormalMember = currentUser?.role === 'member' && !isVerifiedAdmin;
    const isDirectDashboardAttempt = requestedAdminPath === '/admin/dashboard';

    // Block normal logged-in users and direct unauthenticated /admin/dashboard hits with Access Denied
    if (isNormalMember || isDirectDashboardAttempt) {
      return (
        <div className="min-h-screen bg-[#050505] flex flex-col items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#0e0e11] border border-[#ed003b]/30 p-7 text-center space-y-4">
            <div className="mx-auto w-14 h-14 rounded-2xl bg-[#ed003b]/15 border border-[#ed003b]/35 flex items-center justify-center">
              <Lock className="w-7 h-7 text-[#ed003b]" />
            </div>
            <h1 className="text-2xl font-bold text-white">Access Denied</h1>
            <p className="text-sm text-neutral-400 leading-relaxed">
              You do not have administrator permission to access the Admin Dashboard. Only the verified authorized administrator account is allowed.
            </p>
            <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
              {currentUser?.role === 'member' && onGoToUserDashboard && (
                <button
                  type="button"
                  onClick={onGoToUserDashboard}
                  className="flex-1 h-11 rounded-xl bg-[#ed003b] hover:bg-[#ff1680] text-white text-sm font-semibold cursor-pointer"
                >
                  Go to My Dashboard
                </button>
              )}
              <button
                type="button"
                onClick={onExitToSite}
                className="flex-1 h-11 rounded-xl bg-white/10 hover:bg-white/15 text-neutral-200 text-sm font-medium cursor-pointer"
              >
                Back to Home
              </button>
            </div>
          </div>
        </div>
      );
    }

    const isRegister = authMode === 'register';
    const isRecover = authMode === 'recover';
    // Only report owner as registered when status check succeeded AND server confirmed it!
    const registrationLocked = !statusError && authStatus.ownerRegistered;
    return (
      <div className="min-h-screen bg-[#050505] flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl bg-[#0e0e11] border border-white/10 p-6 sm:p-8">
          <div className="flex justify-center mb-5">
            <BrandMark />
          </div>

          <div className="flex items-center justify-center gap-2 text-xs text-neutral-400 mb-3">
            <Lock className="w-4 h-4 text-[#ed003b]" />
            <span>
              {isRecover
                ? 'Owner Password Recovery'
                : isRegister
                  ? 'Exclusive Owner Registration'
                  : 'Restricted Admin Access'}
            </span>
          </div>

          {/* Separate Admin Login & Owner Registration Tabs */}
          <div className="flex gap-1 p-1 rounded-xl bg-[#15151a] border border-white/[0.06] mb-5">
            <button
              type="button"
              onClick={() => {
                setAuthMode('login');
                setAuthError('');
              }}
              className={`flex-1 h-9 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                authMode === 'login' ? 'bg-[#ed003b] text-white' : 'text-neutral-400 hover:text-white'
              }`}
            >
              Admin Login
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode('register');
                setAuthError('');
                setAuthSuccess('');
              }}
              className={`flex-1 h-9 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                isRegister ? 'bg-[#ed003b] text-white' : 'text-neutral-400 hover:text-white'
              }`}
            >
              Owner Register
            </button>
            {registrationLocked && !authStatus.envPasscodeActive && (
              <button
                type="button"
                onClick={() => {
                  setAuthMode('recover');
                  setAuthError('');
                  setAuthSuccess('');
                }}
                className={`flex-1 h-9 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  isRecover ? 'bg-[#ed003b] text-white' : 'text-neutral-400 hover:text-white'
                }`}
              >
                Recover
              </button>
            )}
          </div>

          {statusError && (
            <div className="mb-4 rounded-xl bg-[#ed003b]/10 border border-[#ed003b]/40 p-3 text-xs text-[#ff6b93] space-y-2">
              <p>{statusError}</p>
              <button
                type="button"
                onClick={refreshAuthStatus}
                className="underline font-semibold text-white cursor-pointer"
              >
                Retry Connection
              </button>
            </div>
          )}

          <h1 className="text-xl font-bold text-white text-center mb-2">
            {isRecover
              ? 'Reset Owner Password'
              : isRegister
                ? 'Register Owner Administrator'
                : 'Administrator Sign In'}
          </h1>

          <p className="text-xs text-neutral-400 text-center leading-relaxed mb-5">
            {isRecover
              ? 'Recover access to the existing owner account (01727936180) without creating a duplicate account. Server verification via ADMIN_SETUP_CODE or SMS OTP is required.'
              : isRegister
                ? statusError
                  ? 'Unable to verify registration status while the server is unreachable.'
                  : authStatus.envPasscodeActive
                    ? 'Administrator credentials are managed via server environment settings.'
                    : registrationLocked
                      ? 'Owner administrator account is already registered. Use Admin Login or Recover to reset your password.'
                      : 'Only the allowlisted owner phone number (01727936180) may register as platform owner. Choose a strong password (min 8 chars). After registering, you will be redirected to Admin Login.'
                : 'Sign in with your authorized administrator phone number and password.'}
          </p>

          {authSuccess && (
            <div className="mb-4 rounded-xl bg-emerald-500/10 border border-emerald-500/35 p-3 text-xs text-emerald-300">
              {authSuccess}
            </div>
          )}

          {isRegister && registrationLocked ? (
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => setAuthMode('login')}
                className="w-full h-11 rounded-xl bg-[#ed003b] hover:bg-[#ff1680] text-white font-semibold text-sm cursor-pointer"
              >
                Go to Admin Login
              </button>
              {!authStatus.envPasscodeActive && (
                <button
                  type="button"
                  onClick={() => setAuthMode('recover')}
                  className="w-full h-10 rounded-xl bg-white/5 hover:bg-white/10 text-neutral-200 text-xs font-medium cursor-pointer"
                >
                  Forgot Password? Recover Owner Account
                </button>
              )}
            </div>
          ) : isRecover && !authStatus.recoveryAvailable ? (
            <div className="space-y-3">
              <div className="rounded-xl bg-[#15151a] border border-white/10 p-3.5 text-xs text-neutral-300 leading-relaxed">
                Owner password recovery is locked until either <span className="font-mono text-white">ADMIN_SETUP_CODE</span> or <span className="font-mono text-white">SMS_WEBHOOK_URL</span> is configured in server Secrets. You can also set <span className="font-mono text-white">ADMIN_PASSCODE</span> in Secrets to override owner login directly.
              </div>
              <button
                type="button"
                onClick={() => setAuthMode('login')}
                className="w-full h-10 rounded-xl bg-white/5 hover:bg-white/10 text-xs text-neutral-200 cursor-pointer"
              >
                Back to Admin Login
              </button>
            </div>
          ) : (
            <form
              onSubmit={
                isRecover ? handleRecoverOwner : isRegister ? handleRegisterOwner : handleAdminLogin
              }
              className="space-y-4"
            >
              {isRegister && (
                <div>
                  <label className="block text-xs font-medium text-neutral-300 mb-1.5">Display Name</label>
                  <input
                    type="text"
                    value={displayNameInput}
                    onChange={(e) => setDisplayNameInput(e.target.value)}
                    required
                    className="w-full h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-neutral-300 mb-1.5">Admin Phone Number</label>
                <input
                  type="tel"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  required
                  placeholder={isRegister || isRecover ? '01727936180' : 'Authorized phone number'}
                  className="w-full h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white placeholder:text-neutral-500"
                />
              </div>

              {(isRegister || isRecover) && (authStatus.smsDeliveryConfigured || authStatus.setupCodeRequired) && (
                <div className="space-y-2">
                  <label className="block text-xs font-medium text-neutral-300">
                    {authStatus.smsDeliveryConfigured ? 'SMS OTP Verification Code' : 'Owner Verification Code'}
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={verificationCode}
                      onChange={(e) => setVerificationCode(e.target.value)}
                      required
                      placeholder="Enter verification code"
                      className="flex-1 h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white placeholder:text-neutral-500"
                    />
                    {authStatus.smsDeliveryConfigured && (
                      <button
                        type="button"
                        onClick={isRecover ? handleRequestRecoveryOtp : handleRequestOtp}
                        disabled={otpSending}
                        className="px-3.5 h-11 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white whitespace-nowrap cursor-pointer disabled:opacity-50"
                      >
                        {otpSending ? 'Sending...' : 'Send OTP'}
                      </button>
                    )}
                  </div>
                  {otpSentMessage && <p className="text-[11px] text-emerald-300">{otpSentMessage}</p>}
                </div>
              )}

              {isRegister && !statusError && !authStatus.smsDeliveryConfigured && !authStatus.setupCodeRequired && (
                <p className="text-[11px] text-neutral-500 rounded-lg bg-[#14141a] border border-white/[0.06] px-3 py-2">
                  SMS OTP delivery is not configured yet on this server. First-run registration is locked exclusively to the allowlisted owner number on the backend and permanently locks after setup.
                </p>
              )}

              <div>
                <label className="block text-xs font-medium text-neutral-300 mb-1.5">
                  {isRecover
                    ? 'New Strong Password (min 8 chars)'
                    : isRegister
                      ? 'Create Strong Password (min 8 chars)'
                      : 'Admin Password'}
                </label>
                <input
                  type="password"
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  required
                  minLength={isRegister || isRecover ? 8 : 1}
                  placeholder="Enter secure password"
                  className="w-full h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white placeholder:text-neutral-500"
                />
              </div>

              {authError && (
                <div className="rounded-xl bg-[#ed003b]/10 border border-[#ed003b]/35 px-3 py-2 text-xs text-[#ff6b93]">
                  {authError}
                </div>
              )}

              <button
                type="submit"
                disabled={authLoading}
                className="w-full h-11 rounded-xl bg-[#ed003b] hover:bg-[#ff1680] disabled:opacity-60 text-white font-semibold text-sm cursor-pointer"
              >
                {authLoading
                  ? 'Verifying...'
                  : isRecover
                    ? 'Reset Owner Password'
                    : isRegister
                      ? 'Register Owner Account'
                      : 'Sign In to Dashboard'}
              </button>
            </form>
          )}

          <button
            type="button"
            onClick={onExitToSite}
            className="w-full mt-4 h-10 rounded-xl bg-white/5 hover:bg-white/10 text-xs text-neutral-300 cursor-pointer"
          >
            Back to Public Site
          </button>
        </div>
      </div>
    );
  }

  // ---------------- Authenticated Dashboard ----------------
  const filteredVideos = (data?.videos || [])
    .filter((v) => {
      const q = videoSearch.trim().toLowerCase();
      if (!q) return true;
      return v.title.toLowerCase().includes(q) || (v.categoryName || '').toLowerCase().includes(q);
    })
    .sort((a, b) => {
      if (videoSort === 'views') return b.viewsCount - a.viewsCount;
      if (videoSort === 'likes') return b.likesCount - a.likesCount;
      return b.uploadDate.localeCompare(a.uploadDate);
    });

  const filteredReports = (data?.reports || []).filter((r) =>
    reportFilter === 'all' ? true : r.status === reportFilter,
  );

  const visibleSeries = (data?.stats.dailySeries || []).slice(-dateRangeDays);

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      <div className="p-4 border-b border-white/10 flex items-center justify-between">
        <BrandMark compact />
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          className="lg:hidden p-1.5 text-neutral-400 hover:text-white cursor-pointer"
          aria-label="Close menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto p-3 space-y-1">
        {ADMIN_NAV.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                setActiveTab(item.key);
                setMobileNavOpen(false);
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-[#ed003b] text-white'
                  : 'text-neutral-400 hover:text-white hover:bg-white/5'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
              {item.key === 'reports' && (data?.stats.pendingReports || 0) > 0 && (
                <span className="ml-auto text-[11px] font-mono tabular-nums text-[#ffdf8a]">
                  {data?.stats.pendingReports}
                </span>
              )}
            </button>
          );
        })}

        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium text-neutral-400 hover:text-[#ff4d7d] hover:bg-white/5 cursor-pointer mt-2"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          <span>Logout</span>
        </button>
      </nav>

      <div className="p-3 border-t border-white/10">
        <button
          type="button"
          onClick={onExitToSite}
          className="w-full h-10 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-medium text-neutral-200 cursor-pointer"
        >
          Return to Site
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#050505] text-white flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 bg-[#0a0a0d] border-r border-white/10 sticky top-0 h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/75" onClick={() => setMobileNavOpen(false)} />
          <aside className="relative z-10 w-64 max-w-[82vw] bg-[#0a0a0d] border-r border-white/10 h-full">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-14 px-4 sm:px-6 bg-[#0a0a0d]/95 backdrop-blur-md border-b border-white/10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open admin navigation"
              className="lg:hidden p-2 rounded-lg text-neutral-300 hover:bg-white/10 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-sm sm:text-base font-bold text-white truncate">
              {ADMIN_NAV.find((n) => n.key === activeTab)?.label || 'Dashboard'}
            </h1>
          </div>

          <div className="flex items-center gap-3 text-xs text-neutral-400 shrink-0">
            <span className="hidden sm:inline">
              {authStatus.admin?.displayName} ({authStatus.admin?.isOwner ? 'Owner' : 'Admin'})
            </span>
            <button
              type="button"
              onClick={() => setActiveTab('upload')}
              className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg bg-[#ed003b] hover:bg-[#ff1680] text-white font-semibold cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Add Video
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 space-y-6 max-w-7xl w-full mx-auto">
          {loadingData && !data ? (
            <div className="py-16 text-center text-sm text-neutral-400">Loading dashboard data...</div>
          ) : (
            data && (
              <>
                {/* 1. OVERVIEW */}
                {activeTab === 'overview' && (
                  <div className="space-y-6">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="text-xs text-neutral-400">
                        Live metrics aggregated directly from database collections.
                      </p>
                      <div className="flex gap-1 p-1 bg-[#121216] rounded-lg">
                        {[3, 7].map((d) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => setDateRangeDays(d as 3 | 7)}
                            className={`px-3 py-1 rounded text-xs font-medium cursor-pointer ${
                              dateRangeDays === d
                                ? 'bg-[#ed003b] text-white'
                                : 'text-neutral-400 hover:text-white'
                            }`}
                          >
                            Last {d} Days
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                      {[
                        { label: 'Total Users', value: data.stats.totalUsers },
                        { label: 'Guest Users', value: data.stats.totalGuestUsers },
                        { label: 'Registered Users', value: data.stats.totalRegisteredUsers },
                        { label: 'Total Videos', value: data.stats.totalVideos },
                        { label: 'Published Videos', value: data.stats.publishedVideos },
                        { label: 'Total Views', value: data.stats.totalViews },
                        { label: 'Total Downloads', value: data.stats.totalDownloads },
                        { label: 'Total Likes', value: data.stats.totalLikes },
                        { label: 'Total Comments', value: data.stats.totalComments },
                        { label: 'Views Today', value: data.stats.viewsToday },
                        { label: 'Premium Videos', value: data.stats.premiumVideos },
                        { label: 'Pending Reports', value: data.stats.pendingReports },
                      ].map((kpi) => (
                        <div
                          key={kpi.label}
                          className="rounded-xl bg-[#0e0e11] border border-white/10 p-4"
                        >
                          <p className="text-xs text-neutral-400 mb-1.5">{kpi.label}</p>
                          <p className="text-2xl font-bold text-white tabular-nums font-mono">
                            {formatCount(kpi.value)}
                          </p>
                        </div>
                      ))}
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                      <div className="rounded-xl bg-[#0e0e11] border border-white/10 p-5">
                        <h2 className="text-sm font-semibold text-white mb-4">Daily Activity (Views, Likes, Comments)</h2>
                        <div className="h-64">
                          <ResponsiveContainer width="100%" height="100%">
                            <LineChart data={visibleSeries}>
                              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                              <XAxis dataKey="date" stroke="#737373" fontSize={11} />
                              <YAxis stroke="#737373" fontSize={11} allowDecimals={false} />
                              <Tooltip
                                contentStyle={{
                                  backgroundColor: '#111116',
                                  borderColor: 'rgba(255,255,255,0.1)',
                                  borderRadius: 10,
                                  fontSize: 12,
                                }}
                              />
                              <Line type="monotone" dataKey="views" stroke="#ed003b" strokeWidth={2} />
                              <Line type="monotone" dataKey="likes" stroke="#ff1680" strokeWidth={2} />
                              <Line type="monotone" dataKey="comments" stroke="#e5b94c" strokeWidth={2} />
                            </LineChart>
                          </ResponsiveContainer>
                        </div>
                      </div>

                      <div className="rounded-xl bg-[#0e0e11] border border-white/10 p-5">
                        <h2 className="text-sm font-semibold text-white mb-4">Videos & Views by Category</h2>
                        <div className="h-64">
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={data.stats.categorySeries}>
                              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                              <XAxis dataKey="name" stroke="#737373" fontSize={11} />
                              <YAxis stroke="#737373" fontSize={11} allowDecimals={false} />
                              <Tooltip
                                contentStyle={{
                                  backgroundColor: '#111116',
                                  borderColor: 'rgba(255,255,255,0.1)',
                                  borderRadius: 10,
                                  fontSize: 12,
                                }}
                              />
                              <Bar dataKey="videos" fill="#ed003b" radius={[6, 6, 0, 0]} />
                              <Bar dataKey="views" fill="#ff1680" radius={[6, 6, 0, 0]} />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                      <div className="rounded-xl bg-[#0e0e11] border border-white/10 p-5 space-y-3">
                        <h2 className="text-sm font-semibold text-white">Most Viewed Videos</h2>
                        <div className="divide-y divide-white/[0.06]">
                          {[...data.videos]
                            .sort((a, b) => b.viewsCount - a.viewsCount)
                            .slice(0, 5)
                            .map((v) => (
                              <div key={v.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                                <span className="text-neutral-200 truncate">{v.title}</span>
                                <span className="font-mono tabular-nums text-[#ff4588] shrink-0">
                                  {formatCount(v.viewsCount)} views
                                </span>
                              </div>
                            ))}
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#0e0e11] border border-white/10 p-5 space-y-3">
                        <h2 className="text-sm font-semibold text-white">Most Downloaded Videos</h2>
                        <div className="divide-y divide-white/[0.06]">
                          {[...data.videos]
                            .sort((a, b) => (b.downloadsCount || 0) - (a.downloadsCount || 0))
                            .slice(0, 5)
                            .map((v) => (
                              <div key={v.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                                <span className="text-neutral-200 truncate">{v.title}</span>
                                <span className="font-mono tabular-nums text-[#e5b94c] shrink-0">
                                  {formatCount(v.downloadsCount || 0)} downloads
                                </span>
                              </div>
                            ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* 2. VIDEO MANAGEMENT */}
                {activeTab === 'videos' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap gap-3 items-center justify-between">
                      <input
                        type="search"
                        value={videoSearch}
                        onChange={(e) => setVideoSearch(e.target.value)}
                        placeholder="Search videos or category..."
                        className="w-full sm:w-72 h-10 px-3.5 rounded-xl bg-[#121216] border border-white/10 text-sm text-white placeholder:text-neutral-500"
                      />
                      <select
                        value={videoSort}
                        onChange={(e) => setVideoSort(e.target.value as typeof videoSort)}
                        className="h-10 px-3 rounded-xl bg-[#121216] border border-white/10 text-sm text-white"
                      >
                        <option value="date">Sort: Newest</option>
                        <option value="views">Sort: Most Viewed</option>
                        <option value="likes">Sort: Most Liked</option>
                      </select>
                    </div>

                    <div className="overflow-x-auto rounded-xl border border-white/10 bg-[#0e0e11]">
                      <table className="w-full text-sm text-left min-w-[780px]">
                        <thead className="text-xs text-neutral-400 border-b border-white/10 bg-[#121216]">
                          <tr>
                            <th className="py-3 px-4">Video</th>
                            <th className="py-3 px-3">Category</th>
                            <th className="py-3 px-3 text-right">Views</th>
                            <th className="py-3 px-3 text-right">Likes</th>
                            <th className="py-3 px-3">Flags</th>
                            <th className="py-3 px-3">Status</th>
                            <th className="py-3 px-4 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.06]">
                          {filteredVideos.map((v) => (
                            <tr key={v.id} className="hover:bg-white/[0.02]">
                              <td className="py-3 px-4">
                                <div className="flex items-center gap-3">
                                  <img
                                    src={v.thumbnailUrl}
                                    alt={v.title}
                                    referrerPolicy="no-referrer"
                                    className="w-16 aspect-video rounded object-cover shrink-0 bg-black"
                                  />
                                  <div className="min-w-0">
                                    <p className="font-medium text-white truncate max-w-[230px]">{v.title}</p>
                                    <p className="text-xs text-neutral-500 font-mono tabular-nums">{v.duration}</p>
                                  </div>
                                </div>
                              </td>
                              <td className="py-3 px-3 text-xs text-neutral-300">{v.categoryName}</td>
                              <td className="py-3 px-3 text-right font-mono tabular-nums text-xs">{v.viewsCount}</td>
                              <td className="py-3 px-3 text-right font-mono tabular-nums text-xs">{v.likesCount}</td>
                              <td className="py-3 px-3">
                                <div className="flex items-center gap-1.5 text-[11px]">
                                  <button
                                    type="button"
                                    onClick={() => handlePatchVideo(v.id, { isHD: !v.isHD })}
                                    className={`px-2 py-0.5 rounded border cursor-pointer ${
                                      v.isHD ? 'border-white/40 text-white' : 'border-white/10 text-neutral-500'
                                    }`}
                                  >
                                    HD
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handlePatchVideo(v.id, {
                                        isPremium: !v.isPremium,
                                        accessRule: !v.isPremium ? 'premium' : 'free',
                                      })
                                    }
                                    className={`px-2 py-0.5 rounded border cursor-pointer ${
                                      v.isPremium
                                        ? 'border-[#e5b94c]/60 text-[#e5b94c]'
                                        : 'border-white/10 text-neutral-500'
                                    }`}
                                  >
                                    VIP
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handlePatchVideo(v.id, { isFeatured: !v.isFeatured })}
                                    className={`px-2 py-0.5 rounded border cursor-pointer ${
                                      v.isFeatured
                                        ? 'border-[#ed003b]/60 text-[#ff4588]'
                                        : 'border-white/10 text-neutral-500'
                                    }`}
                                  >
                                    Hero
                                  </button>
                                </div>
                              </td>
                              <td className="py-3 px-3">
                                <button
                                  type="button"
                                  onClick={() => handlePatchVideo(v.id, { isPublished: !v.isPublished })}
                                  className={`text-xs font-medium cursor-pointer ${
                                    v.isPublished ? 'text-emerald-400' : 'text-neutral-500'
                                  }`}
                                >
                                  {v.isPublished ? 'Published' : 'Hidden'}
                                </button>
                              </td>
                              <td className="py-3 px-4 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => setEditingVideo(v)}
                                  className="text-xs text-neutral-300 hover:text-white mr-3 cursor-pointer"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteVideo(v.id)}
                                  aria-label="Delete video"
                                  className="text-neutral-500 hover:text-[#ff4d7d] cursor-pointer align-middle"
                                >
                                  <Trash2 className="w-4 h-4 inline" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {editingVideo && (
                      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
                        <div className="w-full max-w-lg rounded-2xl bg-[#0e0e11] border border-white/10 p-6 space-y-4">
                          <div className="flex items-center justify-between">
                            <h3 className="text-base font-bold text-white">Edit Video</h3>
                            <button
                              type="button"
                              onClick={() => setEditingVideo(null)}
                              className="p-1.5 text-neutral-400 hover:text-white cursor-pointer"
                            >
                              <X className="w-5 h-5" />
                            </button>
                          </div>
                          <input
                            type="text"
                            value={editingVideo.title}
                            onChange={(e) => setEditingVideo({ ...editingVideo, title: e.target.value })}
                            className="w-full h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white"
                          />
                          <textarea
                            rows={3}
                            value={editingVideo.description}
                            onChange={(e) =>
                              setEditingVideo({ ...editingVideo, description: e.target.value })
                            }
                            className="w-full p-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white"
                          />
                          <div className="grid grid-cols-2 gap-3">
                            <input
                              type="text"
                              value={editingVideo.duration}
                              onChange={(e) =>
                                setEditingVideo({ ...editingVideo, duration: e.target.value })
                              }
                              placeholder="08:30"
                              className="h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white"
                            />
                            <select
                              value={editingVideo.categoryId}
                              onChange={(e) =>
                                setEditingVideo({ ...editingVideo, categoryId: e.target.value })
                              }
                              className="h-11 px-3 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white"
                            >
                              {data.categories.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          </div>
                          <input
                            type="text"
                            value={editingVideo.videoUrl}
                            onChange={(e) =>
                              setEditingVideo({ ...editingVideo, videoUrl: e.target.value })
                            }
                            placeholder="Authorized MP4/WebM URL"
                            className="w-full h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingVideo(null)}
                              className="px-4 h-10 rounded-xl bg-white/5 text-sm text-neutral-300 cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await handlePatchVideo(editingVideo.id, {
                                  title: editingVideo.title,
                                  description: editingVideo.description,
                                  duration: editingVideo.duration,
                                  categoryId: editingVideo.categoryId,
                                  videoUrl: editingVideo.videoUrl,
                                });
                                setEditingVideo(null);
                                onToast('Video changes saved.');
                              }}
                              className="px-5 h-10 rounded-xl bg-[#ed003b] text-white text-sm font-semibold cursor-pointer"
                            >
                              Save Changes
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* 2b. MULTI-PART VIDEO MANAGEMENT */}
                {activeTab === 'multipart' && (
                  <MultiPartAdminPanel
                    videos={data.videos}
                    users={data.users}
                    onChanged={async () => {
                      await loadOverview();
                      onDataChanged();
                    }}
                    onToast={onToast}
                  />
                )}

                {/* 3. UPLOAD VIDEO */}
                {activeTab === 'upload' && (
                  <form
                    onSubmit={handleCreateVideo}
                    className="max-w-3xl rounded-2xl bg-[#0e0e11] border border-white/10 p-6 space-y-5"
                  >
                    <h2 className="text-base font-bold text-white">Add or Upload Authorized Video</h2>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs text-neutral-400 mb-1.5">Title</label>
                        <input
                          type="text"
                          required
                          value={uploadForm.title}
                          onChange={(e) => setUploadForm({ ...uploadForm, title: e.target.value })}
                          className="w-full h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-neutral-400 mb-1.5">Category</label>
                        <select
                          value={uploadForm.categoryId}
                          onChange={(e) => setUploadForm({ ...uploadForm, categoryId: e.target.value })}
                          className="w-full h-11 px-3 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white"
                        >
                          {data.categories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs text-neutral-400 mb-1.5">Description</label>
                      <textarea
                        rows={3}
                        value={uploadForm.description}
                        onChange={(e) => setUploadForm({ ...uploadForm, description: e.target.value })}
                        className="w-full p-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <label className="block text-xs text-neutral-400">
                          Authorized Video URL (MP4 / WebM) or Upload
                        </label>
                        <input
                          type="text"
                          value={uploadForm.videoUrl}
                          onChange={(e) => setUploadForm({ ...uploadForm, videoUrl: e.target.value })}
                          placeholder="https://... or /uploads/..."
                          className="w-full h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white"
                        />
                        <label className="inline-flex items-center gap-2 text-xs text-[#ff4588] cursor-pointer">
                          <Upload className="w-3.5 h-3.5" />
                          <span>{uploadingAsset ? 'Uploading...' : 'Upload MP4/WebM File (max 40MB)'}</span>
                          <input
                            type="file"
                            accept="video/mp4,video/webm"
                            onChange={(e) => handleFileUpload(e, 'video')}
                            className="hidden"
                          />
                        </label>
                      </div>

                      <div className="space-y-2">
                        <label className="block text-xs text-neutral-400">Thumbnail URL or Upload</label>
                        <input
                          type="text"
                          value={uploadForm.thumbnailUrl}
                          onChange={(e) =>
                            setUploadForm({ ...uploadForm, thumbnailUrl: e.target.value })
                          }
                          placeholder="https://... or /uploads/..."
                          className="w-full h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white"
                        />
                        <label className="inline-flex items-center gap-2 text-xs text-[#ff4588] cursor-pointer">
                          <Image className="w-3.5 h-3.5" />
                          <span>Upload JPG/PNG/WebP Thumbnail</span>
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            onChange={(e) => handleFileUpload(e, 'thumbnail')}
                            className="hidden"
                          />
                        </label>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-xs text-neutral-400 mb-1.5">Duration (MM:SS)</label>
                        <input
                          type="text"
                          value={uploadForm.duration}
                          onChange={(e) => setUploadForm({ ...uploadForm, duration: e.target.value })}
                          className="w-full h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-neutral-400 mb-1.5">Access Rule</label>
                        <select
                          value={uploadForm.accessRule}
                          onChange={(e) => {
                            const rule = e.target.value as AccessRule;
                            setUploadForm({
                              ...uploadForm,
                              accessRule: rule,
                              isPremium: rule !== 'free',
                            });
                          }}
                          className="w-full h-11 px-3 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white"
                        >
                          <option value="free">Free</option>
                          <option value="premium">Premium Pass</option>
                          <option value="membership">Membership Only</option>
                        </select>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-4 text-xs text-neutral-300">
                      {[
                        { key: 'isHD', label: 'Mark as HD' },
                        { key: 'isFeatured', label: 'Feature on Homepage Slider' },
                        { key: 'isPublished', label: 'Publish Immediately' },
                        { key: 'preRollAdEnabled', label: 'Show Optional Non-Incentivized Pre-Roll Ad' },
                      ].map((opt) => (
                        <label key={opt.key} className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(uploadForm[opt.key as keyof typeof uploadForm])}
                            onChange={(e) =>
                              setUploadForm({ ...uploadForm, [opt.key]: e.target.checked })
                            }
                            className="accent-[#ed003b]"
                          />
                          <span>{opt.label}</span>
                        </label>
                      ))}
                    </div>

                    <label className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#15151a] border border-white/10 text-xs text-neutral-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={uploadForm.ownerConsentVerified}
                        onChange={(e) =>
                          setUploadForm({ ...uploadForm, ownerConsentVerified: e.target.checked })
                        }
                        className="mt-0.5 accent-[#ed003b]"
                      />
                      <span>
                        I confirm this video is legally compliant, authorized, contains no non-consensual or underage material, and that consent/ownership records are verified.
                      </span>
                    </label>

                    <button
                      type="submit"
                      disabled={uploadingAsset}
                      className="px-6 h-11 rounded-xl bg-[#ed003b] hover:bg-[#ff1680] text-white text-sm font-semibold cursor-pointer"
                    >
                      Save Video to Library
                    </button>
                  </form>
                )}

                {/* 4. CATEGORIES */}
                {activeTab === 'categories' && (
                  <div className="space-y-5 max-w-3xl">
                    <form
                      onSubmit={handleCreateCategory}
                      className="rounded-xl bg-[#0e0e11] border border-white/10 p-5 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
                    >
                      <input
                        type="text"
                        required
                        value={catName}
                        onChange={(e) => setCatName(e.target.value)}
                        placeholder="Category name"
                        className="h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white"
                      />
                      <input
                        type="text"
                        value={catDesc}
                        onChange={(e) => setCatDesc(e.target.value)}
                        placeholder="Short description"
                        className="h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white"
                      />
                      <button
                        type="submit"
                        className="h-11 px-5 rounded-xl bg-[#ed003b] text-white text-sm font-semibold cursor-pointer"
                      >
                        Add Category
                      </button>
                    </form>

                    <div className="divide-y divide-white/[0.06] rounded-xl border border-white/10 bg-[#0e0e11]">
                      {data.categories.map((c) => (
                        <div key={c.id} className="p-4 flex items-center justify-between gap-4">
                          <div>
                            <p className="font-semibold text-white text-sm">{c.name}</p>
                            <p className="text-xs text-neutral-400">{c.description}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteCategory(c.id)}
                            aria-label={`Delete ${c.name}`}
                            className="p-2 text-neutral-500 hover:text-[#ff4d7d] cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 5. USERS */}
                {activeTab === 'users' && (() => {
                  const filteredUsers = data.users.filter((u) => {
                    if (userRoleFilter !== 'all' && u.role !== userRoleFilter) return false;
                    const q = userSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      u.username.toLowerCase().includes(q) ||
                      (u.contact || '').toLowerCase().includes(q) ||
                      u.id.toLowerCase().includes(q)
                    );
                  });
                  return (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center gap-3 justify-between">
                      <input
                        type="search"
                        value={userSearch}
                        onChange={(e) => setUserSearch(e.target.value)}
                        placeholder="Search by username, phone, or ID..."
                        className="w-full sm:w-72 h-10 px-3.5 rounded-xl bg-[#121216] border border-white/10 text-sm text-white placeholder:text-neutral-500"
                      />
                      <div className="flex gap-1 p-1 rounded-xl bg-[#121216] border border-white/[0.06]">
                        {(['all', 'member', 'guest'] as const).map((rf) => (
                          <button
                            key={rf}
                            type="button"
                            onClick={() => setUserRoleFilter(rf)}
                            className={`px-3 h-8 rounded-lg text-xs font-medium capitalize cursor-pointer ${
                              userRoleFilter === rf ? 'bg-[#ed003b] text-white' : 'text-neutral-400 hover:text-white'
                            }`}
                          >
                            {rf === 'all' ? 'All Users' : `${rf}s`}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="overflow-x-auto rounded-xl border border-white/10 bg-[#0e0e11]">
                    {filteredUsers.length === 0 ? (
                      <p className="p-8 text-center text-sm text-neutral-500">
                        No matching guest or member accounts found.
                      </p>
                    ) : (
                      <table className="w-full text-sm text-left min-w-[740px]">
                        <thead className="text-xs text-neutral-400 border-b border-white/10 bg-[#121216]">
                          <tr>
                            <th className="py-3 px-4">User</th>
                            <th className="py-3 px-3">Role</th>
                            <th className="py-3 px-3">Activity</th>
                            <th className="py-3 px-3">Membership</th>
                            <th className="py-3 px-3">Last Active</th>
                            <th className="py-3 px-4 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.06]">
                          {filteredUsers.map((u) => (
                            <tr key={u.id}>
                              <td className="py-3 px-4">
                                <p className="font-medium text-white">{u.username}</p>
                                <p className="text-xs text-neutral-500">{u.contact || u.id}</p>
                              </td>
                              <td className="py-3 px-3 text-xs capitalize text-neutral-300">{u.role}</td>
                              <td className="py-3 px-3 text-xs text-neutral-400 font-mono tabular-nums">
                                {u.likedCount || 0}L · {u.commentCount || 0}C · {u.savedCount || 0}S
                              </td>
                              <td className="py-3 px-3 text-xs">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await apiRequest(`/api/admin/users/${u.id}`, {
                                      method: 'PATCH',
                                      useAdminAuth: true,
                                      body: JSON.stringify({
                                        membership: u.membership === 'vip' ? 'free' : 'vip',
                                      }),
                                    });
                                    await loadOverview();
                                  }}
                                  className={`cursor-pointer font-medium ${
                                    u.membership === 'vip' ? 'text-[#e5b94c]' : 'text-neutral-400'
                                  }`}
                                >
                                  {u.membership === 'vip' ? 'VIP (Click to Free)' : 'Free (Grant VIP)'}
                                </button>
                              </td>
                              <td className="py-3 px-3 text-xs text-neutral-400">
                                {formatRelativeDate(u.lastActiveAt)}
                              </td>
                              <td className="py-3 px-4 text-right">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await apiRequest(`/api/admin/users/${u.id}`, {
                                      method: 'PATCH',
                                      useAdminAuth: true,
                                      body: JSON.stringify({ isBanned: !u.isBanned }),
                                    });
                                    await loadOverview();
                                  }}
                                  className={`text-xs font-medium cursor-pointer ${
                                    u.isBanned ? 'text-emerald-400' : 'text-[#ff4d7d]'
                                  }`}
                                >
                                  {u.isBanned ? 'Restore' : 'Suspend'}
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                    </div>
                  </div>
                  );
                })()}

                {/* 6. COMMENTS */}
                {activeTab === 'comments' && (
                  <div className="space-y-3">
                    {data.comments.length === 0 ? (
                      <p className="p-8 text-center text-sm text-neutral-500 rounded-xl border border-white/10 bg-[#0e0e11]">
                        No comments submitted yet.
                      </p>
                    ) : (
                      data.comments.map((c) => (
                        <div
                          key={c.id}
                          className="rounded-xl bg-[#0e0e11] border border-white/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div>
                            <div className="text-xs text-neutral-400 mb-1">
                              <span className="font-semibold text-white">{c.username}</span> on{' '}
                              {c.videoTitle} · {formatRelativeDate(c.createdAt)}
                              {c.isHidden && <span className="ml-2 text-[#ff4d7d]">(Hidden)</span>}
                            </div>
                            <p className="text-sm text-neutral-200">{c.text}</p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={async () => {
                                await apiRequest(`/api/admin/comments/${c.id}`, {
                                  method: 'PATCH',
                                  useAdminAuth: true,
                                  body: JSON.stringify({ isHidden: !c.isHidden }),
                                });
                                await loadOverview();
                              }}
                              className="inline-flex items-center gap-1 px-3 h-9 rounded-lg bg-white/5 hover:bg-white/10 text-xs cursor-pointer"
                            >
                              {c.isHidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                              {c.isHidden ? 'Show' : 'Hide'}
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await apiRequest(`/api/admin/comments/${c.id}`, {
                                  method: 'DELETE',
                                  useAdminAuth: true,
                                });
                                await loadOverview();
                                onDataChanged();
                              }}
                              className="px-3 h-9 rounded-lg bg-[#ed003b]/15 text-[#ff4d7d] text-xs cursor-pointer"
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {/* 7. ANALYTICS */}
                {activeTab === 'analytics' && (
                  <div className="space-y-6">
                    <div className="rounded-xl bg-[#0e0e11] border border-white/10 p-5">
                      <h2 className="text-sm font-semibold text-white mb-4">7-Day Engagement Trend</h2>
                      <div className="h-72">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={data.stats.dailySeries}>
                            <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                            <XAxis dataKey="date" stroke="#737373" fontSize={11} />
                            <YAxis stroke="#737373" fontSize={11} allowDecimals={false} />
                            <Tooltip
                              contentStyle={{
                                backgroundColor: '#111116',
                                borderColor: 'rgba(255,255,255,0.1)',
                                borderRadius: 10,
                                fontSize: 12,
                              }}
                            />
                            <Bar dataKey="views" fill="#ed003b" radius={[6, 6, 0, 0]} />
                            <Bar dataKey="likes" fill="#ff1680" radius={[6, 6, 0, 0]} />
                            <Bar dataKey="comments" fill="#e5b94c" radius={[6, 6, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    <div className="overflow-x-auto rounded-xl border border-white/10 bg-[#0e0e11]">
                      <table className="w-full text-sm text-left min-w-[560px]">
                        <thead className="text-xs text-neutral-400 border-b border-white/10 bg-[#121216]">
                          <tr>
                            <th className="py-3 px-4">Video</th>
                            <th className="py-3 px-3 text-right">Views</th>
                            <th className="py-3 px-3 text-right">Likes</th>
                            <th className="py-3 px-4 text-right">Comments</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.06] font-mono tabular-nums text-xs">
                          {[...data.videos]
                            .sort((a, b) => b.viewsCount + b.likesCount - (a.viewsCount + a.likesCount))
                            .map((v) => (
                              <tr key={v.id}>
                                <td className="py-3 px-4 font-sans text-white text-sm">{v.title}</td>
                                <td className="py-3 px-3 text-right">{v.viewsCount}</td>
                                <td className="py-3 px-3 text-right">{v.likesCount}</td>
                                <td className="py-3 px-4 text-right">{v.commentsCount}</td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* 8. ADSTERRA MANAGEMENT */}
                {activeTab === 'adsterra' && (
                  <div className="space-y-5">
                    <div className="rounded-xl border border-[#e5b94c]/30 bg-[#e5b94c]/5 p-4 text-xs text-neutral-300 leading-relaxed">
                      Paste your real publisher codes directly from the Adsterra dashboard. All third-party snippets render strictly inside isolated sandboxed frames so they cannot access admin sessions. Never use artificial impressions, forced clicks, or incentivized ad-unlock rewards.
                    </div>

                    {data.advertisements.map((ad) => (
                      <AdEditorCard key={ad.id} ad={ad} onSave={handleSaveAd} />
                    ))}
                  </div>
                )}

                {/* 9. HOMEPAGE SLIDER */}
                {activeTab === 'slider' && (
                  <div className="space-y-4">
                    <p className="text-xs text-neutral-400">
                      Toggle which published videos appear inside the homepage hero slider.
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {data.videos.map((v) => (
                        <div key={v.id} className="rounded-xl bg-[#0e0e11] border border-white/10 overflow-hidden">
                          <img
                            src={v.thumbnailUrl}
                            alt={v.title}
                            referrerPolicy="no-referrer"
                            className="w-full aspect-video object-cover"
                          />
                          <div className="p-3.5 flex items-center justify-between gap-2">
                            <span className="text-sm font-medium text-white truncate">{v.title}</span>
                            <button
                              type="button"
                              onClick={() => handlePatchVideo(v.id, { isFeatured: !v.isFeatured })}
                              className={`px-3 h-8 rounded-lg text-xs font-semibold shrink-0 cursor-pointer ${
                                v.isFeatured
                                  ? 'bg-[#ed003b] text-white'
                                  : 'bg-white/5 text-neutral-400 hover:bg-white/10'
                              }`}
                            >
                              {v.isFeatured ? 'Featured' : 'Add'}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 10. BANNER MANAGEMENT */}
                {activeTab === 'banners' && settingsDraft && (
                  <div className="max-w-2xl rounded-2xl bg-[#0e0e11] border border-white/10 p-6 space-y-4">
                    <label className="inline-flex items-center gap-2 text-sm text-white cursor-pointer">
                      <input
                        type="checkbox"
                        checked={settingsDraft.promoBanner.enabled}
                        onChange={(e) =>
                          setSettingsDraft({
                            ...settingsDraft,
                            promoBanner: { ...settingsDraft.promoBanner, enabled: e.target.checked },
                          })
                        }
                        className="accent-[#ed003b]"
                      />
                      Show Homepage Promotional Banner
                    </label>
                    <input
                      type="text"
                      value={settingsDraft.promoBanner.title}
                      onChange={(e) =>
                        setSettingsDraft({
                          ...settingsDraft,
                          promoBanner: { ...settingsDraft.promoBanner, title: e.target.value },
                        })
                      }
                      placeholder="Banner Headline"
                      className="w-full h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white"
                    />
                    <textarea
                      rows={3}
                      value={settingsDraft.promoBanner.subtitle}
                      onChange={(e) =>
                        setSettingsDraft({
                          ...settingsDraft,
                          promoBanner: { ...settingsDraft.promoBanner, subtitle: e.target.value },
                        })
                      }
                      className="w-full p-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="text"
                        value={settingsDraft.promoBanner.ctaLabel}
                        onChange={(e) =>
                          setSettingsDraft({
                            ...settingsDraft,
                            promoBanner: { ...settingsDraft.promoBanner, ctaLabel: e.target.value },
                          })
                        }
                        placeholder="CTA Button Label"
                        className="h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white"
                      />
                      <select
                        value={settingsDraft.promoBanner.ctaTarget}
                        onChange={(e) =>
                          setSettingsDraft({
                            ...settingsDraft,
                            promoBanner: {
                              ...settingsDraft.promoBanner,
                              ctaTarget: e.target.value as WebsiteSettings['promoBanner']['ctaTarget'],
                            },
                          })
                        }
                        className="h-11 px-3 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white"
                      >
                        <option value="premium">Link to Premium</option>
                        <option value="categories">Link to Categories</option>
                        <option value="latest">Link to New Videos</option>
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={handleSaveSettings}
                      className="px-6 h-11 rounded-xl bg-[#ed003b] text-white text-sm font-semibold cursor-pointer"
                    >
                      Save Banner Settings
                    </button>
                  </div>
                )}

                {/* 11. PREMIUM & ACCESS MANAGEMENT */}
                {activeTab === 'premium' && settingsDraft && (
                  <div className="space-y-5">
                    <div className="rounded-xl bg-[#0e0e11] border border-white/10 p-5 flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <h2 className="text-sm font-semibold text-white">Default Video Access Policy</h2>
                        <p className="text-xs text-neutral-400">
                          Controls the default access level applied to newly uploaded videos.
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <select
                          value={settingsDraft.defaultAccessMode}
                          onChange={(e) =>
                            setSettingsDraft({
                              ...settingsDraft,
                              defaultAccessMode: e.target.value as AccessRule,
                            })
                          }
                          className="h-10 px-3 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white"
                        >
                          <option value="free">Free</option>
                          <option value="premium">Premium Pass</option>
                          <option value="membership">Membership Only</option>
                        </select>
                        <button
                          type="button"
                          onClick={handleSaveSettings}
                          className="px-4 h-10 rounded-xl bg-[#ed003b] text-white text-xs font-semibold cursor-pointer"
                        >
                          Save
                        </button>
                      </div>
                    </div>

                    <div className="overflow-x-auto rounded-xl border border-white/10 bg-[#0e0e11]">
                      <table className="w-full text-sm text-left min-w-[580px]">
                        <thead className="text-xs text-neutral-400 border-b border-white/10 bg-[#121216]">
                          <tr>
                            <th className="py-3 px-4">Video</th>
                            <th className="py-3 px-3">Access Rule</th>
                            <th className="py-3 px-4">Optional Pre-Roll Ad</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.06]">
                          {data.videos.map((v) => (
                            <tr key={v.id}>
                              <td className="py-3 px-4 font-medium text-white">{v.title}</td>
                              <td className="py-3 px-3">
                                <select
                                  value={v.accessRule}
                                  onChange={(e) => {
                                    const nextRule = e.target.value as AccessRule;
                                    handlePatchVideo(v.id, {
                                      accessRule: nextRule,
                                      isPremium: nextRule !== 'free',
                                    });
                                  }}
                                  className="h-9 px-2.5 rounded-lg bg-[#15151a] border border-white/10 text-xs text-white"
                                >
                                  <option value="free">Free</option>
                                  <option value="premium">Premium Pass</option>
                                  <option value="membership">Membership Only</option>
                                </select>
                              </td>
                              <td className="py-3 px-4">
                                <label className="inline-flex items-center gap-2 text-xs text-neutral-300 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={v.preRollAdEnabled}
                                    onChange={(e) =>
                                      handlePatchVideo(v.id, { preRollAdEnabled: e.target.checked })
                                    }
                                    className="accent-[#ed003b]"
                                  />
                                  Enabled
                                </label>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* 12. REPORTS & MODERATION */}
                {activeTab === 'reports' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap gap-2">
                      {(['all', 'pending', 'reviewed', 'resolved', 'takedown'] as const).map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => setReportFilter(st)}
                          className={`px-3.5 h-9 rounded-lg text-xs font-medium capitalize cursor-pointer ${
                            reportFilter === st
                              ? 'bg-[#ed003b] text-white'
                              : 'bg-[#121216] text-neutral-400 hover:text-white'
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>

                    {filteredReports.length === 0 ? (
                      <p className="p-8 text-center text-sm text-neutral-500 rounded-xl border border-white/10 bg-[#0e0e11]">
                        No moderation reports in this queue.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {filteredReports.map((r) => (
                          <div key={r.id} className="rounded-xl bg-[#0e0e11] border border-white/10 p-4 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="text-xs text-neutral-400">
                                <span className="font-semibold text-white uppercase">{r.category}</span> ·{' '}
                                {r.videoTitle} · {formatRelativeDate(r.createdAt)}
                              </div>
                              <span className="text-xs font-semibold capitalize text-[#e5b94c]">
                                {r.status}
                              </span>
                            </div>
                            <p className="text-sm font-medium text-white">{r.reason}</p>
                            {r.commentId && r.commentSnippet && (
                              <p className="text-xs text-neutral-300 px-3 py-2 rounded-lg bg-[#15151a] border border-white/[0.06] italic">
                                Reported comment: &ldquo;{r.commentSnippet}&rdquo;
                              </p>
                            )}
                            {r.details && <p className="text-xs text-neutral-300">{r.details}</p>}
                            <div className="flex flex-wrap gap-2 pt-2">
                              {(['reviewed', 'resolved', 'takedown'] as const).map((status) => (
                                <button
                                  key={status}
                                  type="button"
                                  onClick={async () => {
                                    await apiRequest(`/api/admin/reports/${r.id}`, {
                                      method: 'PATCH',
                                      useAdminAuth: true,
                                      body: JSON.stringify({ status }),
                                    });
                                    onToast(
                                      status === 'takedown'
                                        ? 'Video unpublished via takedown.'
                                        : `Report marked ${status}.`,
                                    );
                                    await loadOverview();
                                    onDataChanged();
                                  }}
                                  className={`px-3 h-8 rounded-lg text-xs font-medium capitalize cursor-pointer ${
                                    status === 'takedown'
                                      ? 'bg-[#ed003b]/20 text-[#ff4d7d] hover:bg-[#ed003b]/30'
                                      : 'bg-white/5 text-neutral-200 hover:bg-white/10'
                                  }`}
                                >
                                  {status === 'takedown' ? 'Takedown Video' : `Mark ${status}`}
                                </button>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* 13. WEBSITE SETTINGS */}
                {activeTab === 'settings' && settingsDraft && (
                  <div className="max-w-3xl rounded-2xl bg-[#0e0e11] border border-white/10 p-6 space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs text-neutral-400 mb-1.5">Site Name</label>
                        <input
                          type="text"
                          value={settingsDraft.siteName}
                          onChange={(e) => setSettingsDraft({ ...settingsDraft, siteName: e.target.value })}
                          className="w-full h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-neutral-400 mb-1.5">Support Email</label>
                        <input
                          type="email"
                          value={settingsDraft.contactEmail}
                          onChange={(e) =>
                            setSettingsDraft({ ...settingsDraft, contactEmail: e.target.value })
                          }
                          className="w-full h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs text-neutral-400 mb-1.5">Copyright / Takedown Email</label>
                      <input
                        type="email"
                        value={settingsDraft.copyrightEmail}
                        onChange={(e) =>
                          setSettingsDraft({ ...settingsDraft, copyrightEmail: e.target.value })
                        }
                        className="w-full h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white"
                      />
                    </div>
                    <label className="inline-flex items-center gap-2 text-sm text-neutral-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={settingsDraft.ageGateEnabled}
                        onChange={(e) =>
                          setSettingsDraft({ ...settingsDraft, ageGateEnabled: e.target.checked })
                        }
                        className="accent-[#ed003b]"
                      />
                      Require 18+ Entry Confirmation Modal on First Visit
                    </label>
                    <div>
                      <label className="block text-xs text-neutral-400 mb-1.5">About Us</label>
                      <textarea
                        rows={3}
                        value={settingsDraft.aboutUs}
                        onChange={(e) => setSettingsDraft({ ...settingsDraft, aboutUs: e.target.value })}
                        className="w-full p-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-neutral-400 mb-1.5">Privacy Policy</label>
                      <textarea
                        rows={3}
                        value={settingsDraft.privacyPolicy}
                        onChange={(e) =>
                          setSettingsDraft({ ...settingsDraft, privacyPolicy: e.target.value })
                        }
                        className="w-full p-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-neutral-400 mb-1.5">Terms of Service</label>
                      <textarea
                        rows={3}
                        value={settingsDraft.termsOfService}
                        onChange={(e) =>
                          setSettingsDraft({ ...settingsDraft, termsOfService: e.target.value })
                        }
                        className="w-full p-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs text-neutral-400 mb-1.5">Logo Image URL (optional)</label>
                        <input
                          type="url"
                          value={settingsDraft.logoUrl || ''}
                          onChange={(e) => setSettingsDraft({ ...settingsDraft, logoUrl: e.target.value })}
                          placeholder="https://... or /uploads/..."
                          className="w-full h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white placeholder:text-neutral-600"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-neutral-400 mb-1.5">Telegram / Social Link</label>
                        <input
                          type="url"
                          value={settingsDraft.socialLinks?.telegram || ''}
                          onChange={(e) =>
                            setSettingsDraft({
                              ...settingsDraft,
                              socialLinks: { ...(settingsDraft.socialLinks || {}), telegram: e.target.value },
                            })
                          }
                          placeholder="https://t.me/..."
                          className="w-full h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white placeholder:text-neutral-600"
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleSaveSettings}
                      className="px-6 h-11 rounded-xl bg-[#ed003b] text-white text-sm font-semibold cursor-pointer"
                    >
                      Save Website Settings
                    </button>

                    {/* Notifications Manager */}
                    <div className="pt-6 border-t border-white/10 space-y-4">
                      <h3 className="text-sm font-semibold text-white">Send Platform Notification</h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          type="text"
                          value={notifTitle}
                          onChange={(e) => setNotifTitle(e.target.value)}
                          placeholder="Notification title"
                          className="h-10 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white"
                        />
                        <input
                          type="text"
                          value={notifMessage}
                          onChange={(e) => setNotifMessage(e.target.value)}
                          placeholder="Message for viewers"
                          className="h-10 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!notifTitle.trim() || !notifMessage.trim()) return;
                          await apiRequest('/api/admin/notifications', {
                            method: 'POST',
                            useAdminAuth: true,
                            body: JSON.stringify({ title: notifTitle.trim(), message: notifMessage.trim() }),
                          });
                          setNotifTitle('');
                          setNotifMessage('');
                          onToast('Notification published.');
                          await loadOverview();
                          onDataChanged();
                        }}
                        className="px-4 h-10 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white cursor-pointer"
                      >
                        Publish Notification
                      </button>
                      <div className="divide-y divide-white/[0.06]">
                        {(data.notifications || []).map((n) => (
                          <div key={n.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                            <div className="min-w-0">
                              <p className="font-semibold text-white truncate">{n.title}</p>
                              <p className="text-neutral-400 truncate">{n.message}</p>
                            </div>
                            <button
                              type="button"
                              onClick={async () => {
                                await apiRequest(`/api/admin/notifications/${n.id}`, {
                                  method: 'DELETE',
                                  useAdminAuth: true,
                                });
                                onToast('Notification deleted.');
                                await loadOverview();
                                onDataChanged();
                              }}
                              aria-label="Delete notification"
                              className="p-1.5 text-neutral-500 hover:text-[#ff4d7d] cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* 14. ADMIN SECURITY & ACTIVITY LOGS */}
                {activeTab === 'security' && (
                  <div className="space-y-6">
                    <div className="rounded-xl bg-[#0e0e11] border border-white/10 p-5 space-y-4">
                      <h2 className="text-sm font-semibold text-white">Authorized Administrators</h2>
                      <div className="divide-y divide-white/[0.06]">
                        {data.admins.map((a) => (
                          <div key={a.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div>
                              <span className="font-semibold text-white">{a.displayName}</span>
                              <span className="text-neutral-400 ml-2 font-mono">{a.phone}</span>
                              {a.isOwner && <span className="ml-2 text-[#e5b94c]">Owner</span>}
                            </div>
                            <span className="text-neutral-500">
                              Last login: {a.lastLoginAt ? formatRelativeDate(a.lastLoginAt) : 'Never'}
                            </span>
                          </div>
                        ))}
                      </div>

                      {authStatus.admin?.isOwner && (
                        <form onSubmit={handleCreateAdmin} className="pt-4 border-t border-white/10 grid grid-cols-1 sm:grid-cols-4 gap-3">
                          <input
                            type="text"
                            required
                            value={newAdminName}
                            onChange={(e) => setNewAdminName(e.target.value)}
                            placeholder="Admin Name"
                            className="h-10 px-3 rounded-lg bg-[#15151a] border border-white/10 text-xs text-white"
                          />
                          <input
                            type="tel"
                            required
                            value={newAdminPhone}
                            onChange={(e) => setNewAdminPhone(e.target.value)}
                            placeholder="Phone Number"
                            className="h-10 px-3 rounded-lg bg-[#15151a] border border-white/10 text-xs text-white"
                          />
                          <input
                            type="password"
                            required
                            minLength={8}
                            value={newAdminPass}
                            onChange={(e) => setNewAdminPass(e.target.value)}
                            placeholder="Password (min 8)"
                            className="h-10 px-3 rounded-lg bg-[#15151a] border border-white/10 text-xs text-white"
                          />
                          <button
                            type="submit"
                            className="h-10 px-4 rounded-lg bg-[#ed003b] text-white text-xs font-semibold cursor-pointer"
                          >
                            Add Admin
                          </button>
                        </form>
                      )}
                    </div>

                    <div className="rounded-xl bg-[#0e0e11] border border-white/10 p-5 space-y-3">
                      <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                        <Activity className="w-4 h-4 text-[#ed003b]" />
                        Admin Activity Logs
                      </h2>
                      <div className="divide-y divide-white/[0.06] max-h-96 overflow-y-auto">
                        {data.activityLogs.map((log) => (
                          <div key={log.id} className="py-2.5 text-xs flex flex-wrap justify-between gap-2">
                            <div>
                              <span className="font-mono text-[#ff4588] mr-2">{log.action}</span>
                              <span className="text-neutral-300">{log.details}</span>
                            </div>
                            <span className="text-neutral-500 whitespace-nowrap">
                              {log.actorLabel} · {formatRelativeDate(log.createdAt)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </>
            )
          )}
        </main>
      </div>
    </div>
  );
}

function AdEditorCard({
  ad,
  onSave,
}: {
  ad: Advertisement;
  onSave: (ad: Advertisement, patch: Partial<Advertisement>) => Promise<void>;
}) {
  const [format, setFormat] = useState<AdFormat>(ad.format);
  const [code, setCode] = useState(ad.code);
  const [smartlinkUrl, setSmartlinkUrl] = useState(ad.smartlinkUrl);
  const [enabled, setEnabled] = useState(ad.enabled);
  const [showDesktop, setShowDesktop] = useState(ad.showDesktop);
  const [showMobile, setShowMobile] = useState(ad.showMobile);
  const [position, setPosition] = useState(ad.position);
  const [showPreview, setShowPreview] = useState(false);

  const previewAd: Advertisement = {
    ...ad,
    format,
    code,
    smartlinkUrl,
    enabled,
    showDesktop,
    showMobile,
    position,
  };

  return (
    <div className="rounded-xl bg-[#0e0e11] border border-white/10 p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-white">{ad.label}</h3>
          <p className="text-xs text-neutral-500">Placement key: {ad.placement}</p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-neutral-300">
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="accent-[#ed003b]"
            />
            Enabled
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={showDesktop}
              onChange={(e) => setShowDesktop(e.target.checked)}
              className="accent-[#ed003b]"
            />
            Desktop
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={showMobile}
              onChange={(e) => setShowMobile(e.target.checked)}
              className="accent-[#ed003b]"
            />
            Mobile
          </label>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <select
          value={format}
          onChange={(e) => setFormat(e.target.value as AdFormat)}
          className="h-10 px-3 rounded-lg bg-[#15151a] border border-white/10 text-xs text-white"
        >
          <option value="banner">Banner</option>
          <option value="native_banner">Native Banner</option>
          <option value="social_bar">Social Bar</option>
          <option value="popunder">Popunder (Approved)</option>
          <option value="smartlink">Smartlink URL</option>
        </select>

        <input
          type="number"
          min={1}
          max={20}
          value={position}
          onChange={(e) => setPosition(Number(e.target.value) || 1)}
          placeholder="Order position"
          className="h-10 px-3 rounded-lg bg-[#15151a] border border-white/10 text-xs text-white font-mono"
        />

        <input
          type="url"
          value={smartlinkUrl}
          onChange={(e) => setSmartlinkUrl(e.target.value)}
          placeholder="https://... Smartlink URL"
          className="h-10 px-3 rounded-lg bg-[#15151a] border border-white/10 text-xs text-white placeholder:text-neutral-500"
        />
      </div>

      <textarea
        rows={3}
        value={code}
        onChange={(e) => setCode(e.target.value)}
        placeholder="Paste real Adsterra publisher snippet here (sandboxed automatically)"
        className="w-full p-3 rounded-lg bg-[#15151a] border border-white/10 text-xs font-mono text-neutral-200 placeholder:text-neutral-600"
      />

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() =>
            onSave(ad, { format, code, smartlinkUrl, enabled, showDesktop, showMobile, position })
          }
          className="px-4 h-9 rounded-lg bg-[#ed003b] hover:bg-[#ff1680] text-white text-xs font-semibold cursor-pointer"
        >
          Save Placement
        </button>
        <button
          type="button"
          onClick={() => setShowPreview((p) => !p)}
          className="px-4 h-9 rounded-lg bg-white/5 hover:bg-white/10 text-neutral-300 text-xs cursor-pointer"
        >
          {showPreview ? 'Hide Preview' : 'Preview Placement'}
        </button>
      </div>

      {showPreview && <AdSlot ad={previewAd} previewMode />}
    </div>
  );
}
