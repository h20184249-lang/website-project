import { useEffect, useState, type FormEvent } from 'react';
import { Bookmark, Crown, Heart, History, LogOut, MessageSquare, User } from 'lucide-react';
import type { CommentItem, UserProfile, VideoItem } from '../types';
import { apiRequest } from '../lib/api';
import { formatRelativeDate } from '../lib/format';
import { VideoCard } from './VideoCard';

interface ProfileViewProps {
  user: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
  onLogout: () => void;
  onSelectVideo: (video: VideoItem) => void;
  onToast: (message: string) => void;
}

export function ProfileView({
  user,
  onUserUpdated,
  onOpenAuth,
  onLogout,
  onSelectVideo,
  onToast,
}: ProfileViewProps) {
  const [tab, setTab] = useState<'saved' | 'liked' | 'history' | 'comments'>('saved');
  const [username, setUsername] = useState(user.username);
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl);
  const [saving, setSaving] = useState(false);

  const [activity, setActivity] = useState<{
    likedVideos: VideoItem[];
    savedVideos: VideoItem[];
    historyVideos: VideoItem[];
    comments: CommentItem[];
  }>({
    likedVideos: [],
    savedVideos: [],
    historyVideos: [],
    comments: [],
  });

  useEffect(() => {
    setUsername(user.username);
    setAvatarUrl(user.avatarUrl);
    apiRequest<typeof activity>('/api/profile/activity')
      .then((res) => setActivity(res))
      .catch(() => {});
  }, [user.id, user.username, user.avatarUrl]);

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiRequest<{ user: UserProfile }>('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({ username: username.trim(), avatarUrl: avatarUrl.trim() }),
      });
      onUserUpdated(res.user);
      onToast('Profile updated.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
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
            <div className="w-16 h-16 rounded-full bg-[#1a1a22] border border-white/10 flex items-center justify-center text-neutral-300">
              <User className="w-7 h-7" />
            </div>
          )}
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold text-white">{user.username}</h1>
              {user.membership === 'vip' && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[#e5b94c]">
                  <Crown className="w-3.5 h-3.5" />
                  VIP Member
                </span>
              )}
            </div>
            <p className="text-xs text-neutral-400 mt-0.5">
              {user.role === 'guest' ? 'Guest session · No registration required' : user.contact}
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
                Register Account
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

      {/* Edit Profile */}
      <form
        onSubmit={handleSaveProfile}
        className="rounded-2xl bg-[#0e0e11] border border-white/10 p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-3 gap-4 items-end"
      >
        <div>
          <label className="block text-xs text-neutral-400 mb-1.5">Display Name</label>
          <input
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            maxLength={40}
            className="w-full h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white"
          />
        </div>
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
        <button
          type="submit"
          disabled={saving}
          className="h-11 px-5 rounded-xl bg-white text-black hover:bg-neutral-200 font-semibold text-sm cursor-pointer"
        >
          {saving ? 'Saving...' : 'Save Profile'}
        </button>
      </form>

      {/* Activity Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-white/10 pb-3">
        {[
          { key: 'saved' as const, label: 'Saved Videos', icon: Bookmark, count: activity.savedVideos.length },
          { key: 'liked' as const, label: 'Liked Videos', icon: Heart, count: activity.likedVideos.length },
          { key: 'history' as const, label: 'Watch History', icon: History, count: activity.historyVideos.length },
          { key: 'comments' as const, label: 'Comment History', icon: MessageSquare, count: activity.comments.length },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={`inline-flex items-center gap-2 px-4 h-10 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                active ? 'bg-[#ed003b] text-white' : 'bg-[#121216] text-neutral-300 hover:bg-white/10'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
              <span className="text-xs opacity-75 tabular-nums">{item.count}</span>
            </button>
          );
        })}
      </div>

      {tab === 'comments' ? (
        activity.comments.length === 0 ? (
          <p className="text-sm text-neutral-500 py-8 text-center">No comments posted yet.</p>
        ) : (
          <div className="space-y-3">
            {activity.comments.map((c) => (
              <div key={c.id} className="rounded-xl bg-[#0e0e11] border border-white/[0.06] p-4">
                <div className="text-xs text-neutral-400 mb-1">
                  On <span className="text-white font-medium">{c.videoTitle}</span> · {formatRelativeDate(c.createdAt)}
                </div>
                <p className="text-sm text-neutral-200">{c.text}</p>
              </div>
            ))}
          </div>
        )
      ) : (
        (() => {
          const list =
            tab === 'saved'
              ? activity.savedVideos
              : tab === 'liked'
                ? activity.likedVideos
                : activity.historyVideos;
          return list.length === 0 ? (
            <p className="text-sm text-neutral-500 py-8 text-center">
              Nothing in this list yet. Start exploring videos to build your library.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {list.map((v) => (
                <VideoCard key={v.id} video={v} onSelect={onSelectVideo} />
              ))}
            </div>
          );
        })()
      )}
    </div>
  );
}
