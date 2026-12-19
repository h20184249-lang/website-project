import { useEffect, useState, type FormEvent } from 'react';
import {
  Bookmark,
  Crown,
  Download,
  Heart,
  HelpCircle,
  History,
  KeyRound,
  LogOut,
  Mail,
  MessageSquare,
  Phone,
  Settings,
  Shield,
  User,
} from 'lucide-react';
import type {
  AppSection,
  CommentItem,
  DownloadHistoryItem,
  UserProfile,
  VideoItem,
  WebsiteSettings,
} from '../types';
import { apiRequest } from '../lib/api';
import { formatRelativeDate } from '../lib/format';
import { VideoCard } from './VideoCard';

interface ProfileViewProps {
  user: UserProfile;
  settings?: WebsiteSettings | null;
  onUserUpdated: (user: UserProfile) => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
  onLogout: () => void;
  onSelectVideo: (video: VideoItem) => void;
  onNavigate?: (section: AppSection) => void;
  onToast: (message: string) => void;
}

type DashboardTab =
  | 'profile'
  | 'history'
  | 'liked'
  | 'saved'
  | 'downloads'
  | 'comments'
  | 'settings'
  | 'help';

export function ProfileView({
  user,
  settings,
  onUserUpdated,
  onOpenAuth,
  onLogout,
  onSelectVideo,
  onNavigate,
  onToast,
}: ProfileViewProps) {
  const [tab, setTab] = useState<DashboardTab>('profile');

  // Account Settings state
  const [fullName, setFullName] = useState(user.username);
  const [email, setEmail] = useState(user.email || (user.contact?.includes('@') ? user.contact : ''));
  const [phone, setPhone] = useState(user.phone || (user.contact && !user.contact.includes('@') ? user.contact : ''));
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl);
  const [saving, setSaving] = useState(false);
  const [settingsError, setSettingsError] = useState('');

  // Change Password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [pwError, setPwError] = useState('');
  const [pwSuccess, setPwSuccess] = useState('');

  const [activity, setActivity] = useState<{
    likedVideos: VideoItem[];
    savedVideos: VideoItem[];
    historyVideos: VideoItem[];
    comments: CommentItem[];
    downloads: DownloadHistoryItem[];
  }>({
    likedVideos: [],
    savedVideos: [],
    historyVideos: [],
    comments: [],
    downloads: [],
  });

  useEffect(() => {
    setFullName(user.username);
    setEmail(user.email || (user.contact?.includes('@') ? user.contact : ''));
    setPhone(user.phone || (user.contact && !user.contact.includes('@') ? user.contact : ''));
    setAvatarUrl(user.avatarUrl);
    apiRequest<typeof activity>('/api/profile/activity')
      .then((res) =>
        setActivity({
          likedVideos: res.likedVideos || [],
          savedVideos: res.savedVideos || [],
          historyVideos: res.historyVideos || [],
          comments: res.comments || [],
          downloads: res.downloads || [],
        }),
      )
      .catch(() => {});
  }, [user.id, user.username, user.email, user.phone, user.contact, user.avatarUrl]);

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    setSettingsError('');
    setSaving(true);
    try {
      const payload: Record<string, string> = {
        fullName: fullName.trim(),
        username: fullName.trim(),
        avatarUrl: avatarUrl.trim(),
      };
      if (user.role === 'member') {
        payload.email = email.trim().toLowerCase();
        payload.phone = phone.trim();
      }
      const res = await apiRequest<{ user: UserProfile }>('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      onUserUpdated(res.user);
      onToast('Profile updated successfully.');
    } catch (err) {
      setSettingsError(err instanceof Error ? err.message : 'প্রোফাইল আপডেট করতে সমস্যা হয়েছে।');
    } finally {
      setSaving(false);
    }
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    setPwError('');
    setPwSuccess('');
    if (newPassword.length < 6) {
      setPwError('নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError('নতুন পাসওয়ার্ড এবং কনফার্ম পাসওয়ার্ড মিলছে না।');
      return;
    }
    setPwSaving(true);
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>('/api/profile/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword,
          newPassword,
          confirmPassword,
        }),
      });
      setPwSuccess(res.message || 'পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে।');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onToast('Password updated.');
    } catch (err) {
      setPwError(err instanceof Error ? err.message : 'পাসওয়ার্ড পরিবর্তন করা যায়নি।');
    } finally {
      setPwSaving(false);
    }
  }

  const displayEmail = user.email || (user.contact?.includes('@') ? user.contact : '');
  const displayPhone = user.phone || (user.contact && !user.contact.includes('@') ? user.contact : '');

  const tabs: Array<{ key: DashboardTab; label: string; icon: typeof User; count?: number }> = [
    { key: 'profile', label: 'My Profile', icon: User },
    { key: 'history', label: 'Watch History', icon: History, count: activity.historyVideos.length },
    { key: 'liked', label: 'Liked Videos', icon: Heart, count: activity.likedVideos.length },
    { key: 'saved', label: 'Saved Videos', icon: Bookmark, count: activity.savedVideos.length },
    { key: 'downloads', label: 'Download History', icon: Download, count: activity.downloads.length },
    { key: 'comments', label: 'Comments', icon: MessageSquare, count: activity.comments.length },
    { key: 'settings', label: 'Account Settings', icon: Settings },
    { key: 'help', label: 'Help & Support', icon: HelpCircle },
  ];

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-2xl bg-[#0e0e11] border border-white/10 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          {user.avatarUrl ? (
            <img
              src={user.avatarUrl}
              alt={user.username}
              referrerPolicy="no-referrer"
              className="w-16 h-16 rounded-full object-cover border border-white/15"
            />
          ) : (
            <div className="w-16 h-16 rounded-full bg-gradient-to-br from-[#ed003b]/30 to-[#ff1680]/20 border border-white/15 flex items-center justify-center text-white">
              <User className="w-7 h-7" />
            </div>
          )}
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold text-white">{user.username}</h1>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide bg-white/10 text-neutral-200">
                {user.role === 'guest' ? 'Guest' : 'Member'}
              </span>
              {user.membership === 'vip' && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[#e5b94c]">
                  <Crown className="w-3.5 h-3.5" />
                  VIP Member
                </span>
              )}
            </div>
            <p className="text-xs text-neutral-400 mt-1">
              {user.role === 'guest'
                ? `Guest ID: ${user.id} · Upgrade to keep your account permanently`
                : [displayPhone, displayEmail].filter(Boolean).join(' · ') || user.contact}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {user.role === 'guest' ? (
            <>
              <button
                type="button"
                onClick={() => onOpenAuth('register')}
                className="px-4 h-10 rounded-xl bg-[#ed003b] hover:bg-[#ff1680] text-white text-sm font-semibold cursor-pointer"
              >
                Create Free Account
              </button>
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="px-4 h-10 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-neutral-200 text-sm cursor-pointer"
              >
                Sign In
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-2 px-4 h-10 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-neutral-200 text-sm cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              Log Out
            </button>
          )}
        </div>
      </div>

      {/* Dashboard Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-white/10 pb-3">
        {tabs.map((item) => {
          const Icon = item.icon;
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={`inline-flex items-center gap-2 px-3.5 h-10 rounded-xl text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                active ? 'bg-[#ed003b] text-white' : 'bg-[#121216] text-neutral-300 hover:bg-white/10'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
              {item.count !== undefined && (
                <span className="text-[11px] opacity-75 tabular-nums">{item.count}</span>
              )}
            </button>
          );
        })}
      </div>

      {/* 1. My Profile Overview */}
      {tab === 'profile' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {[
              { label: 'Watch History', value: activity.historyVideos.length, icon: History, target: 'history' as DashboardTab },
              { label: 'Liked Videos', value: activity.likedVideos.length, icon: Heart, target: 'liked' as DashboardTab },
              { label: 'Saved Videos', value: activity.savedVideos.length, icon: Bookmark, target: 'saved' as DashboardTab },
              { label: 'Downloads', value: activity.downloads.length, icon: Download, target: 'downloads' as DashboardTab },
              { label: 'Comments', value: activity.comments.length, icon: MessageSquare, target: 'comments' as DashboardTab },
            ].map((stat) => {
              const Icon = stat.icon;
              return (
                <button
                  key={stat.label}
                  type="button"
                  onClick={() => setTab(stat.target)}
                  className="text-left rounded-2xl bg-[#0e0e11] hover:bg-[#14141a] border border-white/10 p-4 transition-colors cursor-pointer"
                >
                  <Icon className="w-4 h-4 text-[#ff1680] mb-2" />
                  <div className="text-2xl font-bold text-white tabular-nums">{stat.value}</div>
                  <div className="text-xs text-neutral-400 mt-0.5">{stat.label}</div>
                </button>
              );
            })}
          </div>

          <div className="rounded-2xl bg-[#0e0e11] border border-white/10 p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-white">Account Information</h2>
              <button
                type="button"
                onClick={() => setTab('settings')}
                className="text-xs font-medium text-[#ff4588] hover:text-white cursor-pointer"
              >
                Edit Profile
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div className="rounded-xl bg-[#15151a] border border-white/[0.06] p-3.5">
                <p className="text-[11px] text-neutral-500">Full Name</p>
                <p className="text-white font-medium mt-0.5">{user.username}</p>
              </div>
              <div className="rounded-xl bg-[#15151a] border border-white/[0.06] p-3.5">
                <p className="text-[11px] text-neutral-500">Account ID</p>
                <p className="text-neutral-300 font-mono text-xs mt-1">{user.id}</p>
              </div>
              <div className="rounded-xl bg-[#15151a] border border-white/[0.06] p-3.5 flex items-center gap-2.5">
                <Mail className="w-4 h-4 text-neutral-500 shrink-0" />
                <div>
                  <p className="text-[11px] text-neutral-500">Email Address</p>
                  <p className="text-white mt-0.5">{displayEmail || 'Not added'}</p>
                </div>
              </div>
              <div className="rounded-xl bg-[#15151a] border border-white/[0.06] p-3.5 flex items-center gap-2.5">
                <Phone className="w-4 h-4 text-neutral-500 shrink-0" />
                <div>
                  <p className="text-[11px] text-neutral-500">Mobile Number</p>
                  <p className="text-white mt-0.5">{displayPhone || 'Not added'}</p>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs text-neutral-500 pt-1">
              <span>Joined: {new Date(user.createdAt).toLocaleDateString()}</span>
              <span>Last Active: {formatRelativeDate(user.lastActiveAt)}</span>
            </div>
          </div>
        </div>
      )}

      {/* 2, 3, 4. Watch History / Liked / Saved */}
      {(tab === 'history' || tab === 'liked' || tab === 'saved') &&
        (() => {
          const list =
            tab === 'saved'
              ? activity.savedVideos
              : tab === 'liked'
                ? activity.likedVideos
                : activity.historyVideos;
          return list.length === 0 ? (
            <p className="text-sm text-neutral-500 py-10 text-center rounded-2xl bg-[#0e0e11] border border-white/[0.06]">
              Nothing in this list yet. Start exploring videos to build your library.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {list.map((v) => (
                <VideoCard key={v.id} video={v} onSelect={onSelectVideo} />
              ))}
            </div>
          );
        })()}

      {/* 5. Download History */}
      {tab === 'downloads' &&
        (activity.downloads.length === 0 ? (
          <p className="text-sm text-neutral-500 py-10 text-center rounded-2xl bg-[#0e0e11] border border-white/[0.06]">
            No downloads recorded yet.
          </p>
        ) : (
          <div className="space-y-3">
            {activity.downloads.map((d) => (
              <div
                key={d.id}
                className="rounded-xl bg-[#0e0e11] border border-white/[0.08] p-3.5 flex items-center gap-3.5"
              >
                {d.thumbnailUrl ? (
                  <img
                    src={d.thumbnailUrl}
                    alt={d.videoTitle}
                    referrerPolicy="no-referrer"
                    className="w-24 h-14 rounded-lg object-cover shrink-0 bg-[#18181f]"
                  />
                ) : (
                  <div className="w-24 h-14 rounded-lg bg-[#18181f] flex items-center justify-center shrink-0">
                    <Download className="w-5 h-5 text-neutral-500" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-white truncate">{d.videoTitle}</p>
                  <p className="text-xs text-neutral-400 truncate mt-0.5">
                    {d.partTitle} · {d.quality} · {formatRelativeDate(d.createdAt)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        ))}

      {/* 6. Comments */}
      {tab === 'comments' &&
        (activity.comments.length === 0 ? (
          <p className="text-sm text-neutral-500 py-10 text-center rounded-2xl bg-[#0e0e11] border border-white/[0.06]">
            No comments posted yet.
          </p>
        ) : (
          <div className="space-y-3">
            {activity.comments.map((c) => (
              <div key={c.id} className="rounded-xl bg-[#0e0e11] border border-white/[0.06] p-4">
                <div className="text-xs text-neutral-400 mb-1">
                  On <span className="text-white font-medium">{c.videoTitle}</span> ·{' '}
                  {formatRelativeDate(c.createdAt)}
                </div>
                <p className="text-sm text-neutral-200">{c.text}</p>
              </div>
            ))}
          </div>
        ))}

      {/* 7. Account Settings */}
      {tab === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <form
            onSubmit={handleSaveProfile}
            className="rounded-2xl bg-[#0e0e11] border border-white/10 p-5 sm:p-6 space-y-4"
          >
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <User className="w-4 h-4 text-[#ff1680]" />
              Profile Details
            </h2>

            <div>
              <label className="block text-xs text-neutral-400 mb-1.5">Full Name</label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
                minLength={2}
                maxLength={60}
                className="w-full h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white"
              />
            </div>

            {user.role === 'member' && (
              <>
                <div>
                  <label className="block text-xs text-neutral-400 mb-1.5">Email Address</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white placeholder:text-neutral-500"
                  />
                </div>
                <div>
                  <label className="block text-xs text-neutral-400 mb-1.5">Mobile Number</label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="01XXXXXXXXX"
                    className="w-full h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white placeholder:text-neutral-500"
                  />
                </div>
              </>
            )}

            <div>
              <label className="block text-xs text-neutral-400 mb-1.5">Profile Picture URL (optional)</label>
              <input
                type="url"
                value={avatarUrl}
                onChange={(e) => setAvatarUrl(e.target.value)}
                placeholder="https://..."
                className="w-full h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white placeholder:text-neutral-500"
              />
            </div>

            {settingsError && (
              <p className="text-xs text-[#ff6b93] bg-[#ed003b]/10 border border-[#ed003b]/35 rounded-xl px-3 py-2">
                {settingsError}
              </p>
            )}

            <button
              type="submit"
              disabled={saving}
              className="w-full sm:w-auto h-11 px-6 rounded-xl bg-[#ed003b] hover:bg-[#ff1680] disabled:opacity-60 text-white font-semibold text-sm cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </form>

          {user.role === 'member' ? (
            <form
              onSubmit={handleChangePassword}
              className="rounded-2xl bg-[#0e0e11] border border-white/10 p-5 sm:p-6 space-y-4"
            >
              <h2 className="text-base font-semibold text-white flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#ff1680]" />
                Change Password
              </h2>

              <div>
                <label className="block text-xs text-neutral-400 mb-1.5">Current Password</label>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                  className="w-full h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-400 mb-1.5">New Password (min 6 chars)</label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  minLength={6}
                  className="w-full h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-400 mb-1.5">Confirm New Password</label>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  minLength={6}
                  className="w-full h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white"
                />
              </div>

              {pwError && (
                <p className="text-xs text-[#ff6b93] bg-[#ed003b]/10 border border-[#ed003b]/35 rounded-xl px-3 py-2">
                  {pwError}
                </p>
              )}
              {pwSuccess && (
                <p className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/35 rounded-xl px-3 py-2">
                  {pwSuccess}
                </p>
              )}

              <button
                type="submit"
                disabled={pwSaving}
                className="w-full sm:w-auto h-11 px-6 rounded-xl bg-white text-black hover:bg-neutral-200 disabled:opacity-60 font-semibold text-sm cursor-pointer"
              >
                {pwSaving ? 'Updating...' : 'Update Password'}
              </button>
            </form>
          ) : (
            <div className="rounded-2xl bg-[#0e0e11] border border-white/10 p-5 sm:p-6 flex flex-col justify-center gap-3">
              <Shield className="w-7 h-7 text-[#ff1680]" />
              <h2 className="text-base font-semibold text-white">Upgrade Your Guest Account</h2>
              <p className="text-sm text-neutral-400 leading-relaxed">
                Register for free using your Email Address or Mobile Number to keep your watch history, likes, saved videos, downloads, and comments across any browser or device.
              </p>
              <button
                type="button"
                onClick={() => onOpenAuth('register')}
                className="self-start px-5 h-10 rounded-xl bg-[#ed003b] hover:bg-[#ff1680] text-white text-sm font-semibold cursor-pointer"
              >
                Create Free Account
              </button>
            </div>
          )}
        </div>
      )}

      {/* 8. Help & Support */}
      {tab === 'help' && (
        <div className="rounded-2xl bg-[#0e0e11] border border-white/10 p-5 sm:p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-white mb-1">Help & Support</h2>
            <p className="text-sm text-neutral-400">
              Need assistance with your POM POM GROUP account, video playback, or privacy?
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
            <div className="rounded-xl bg-[#15151a] border border-white/[0.06] p-4 space-y-1.5">
              <p className="font-semibold text-white">Contact Email</p>
              <p className="text-neutral-300">{settings?.contactEmail || 'support@pompomgroup.example'}</p>
            </div>
            <div className="rounded-xl bg-[#15151a] border border-white/[0.06] p-4 space-y-1.5">
              <p className="font-semibold text-white">Copyright / Takedown</p>
              <p className="text-neutral-300">{settings?.copyrightEmail || 'copyright@pompomgroup.example'}</p>
            </div>
          </div>

          <div className="space-y-3 text-sm text-neutral-300">
            <div className="rounded-xl bg-[#15151a] border border-white/[0.06] p-4">
              <p className="font-medium text-white">How do I stay logged in permanently?</p>
              <p className="text-neutral-400 text-xs mt-1 leading-relaxed">
                Once signed in, your account uses a secure persistent server cookie. Refreshing the page or closing and reopening your browser keeps you logged in until you manually log out.
              </p>
            </div>
            <div className="rounded-xl bg-[#15151a] border border-white/[0.06] p-4">
              <p className="font-medium text-white">Can I login with either Email or Mobile Number?</p>
              <p className="text-neutral-400 text-xs mt-1 leading-relaxed">
                Yes. Both email + password and mobile number + password are supported for registration and sign-in with zero OTP or verification delays.
              </p>
            </div>
          </div>

          {onNavigate && (
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => onNavigate('contact')}
                className="px-4 h-9 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-white cursor-pointer"
              >
                Contact Us
              </button>
              <button
                type="button"
                onClick={() => onNavigate('privacy')}
                className="px-4 h-9 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-white cursor-pointer"
              >
                Privacy Policy
              </button>
              <button
                type="button"
                onClick={() => onNavigate('terms')}
                className="px-4 h-9 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-white cursor-pointer"
              >
                Terms of Service
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
