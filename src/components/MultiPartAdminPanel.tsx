import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Ban,
  CheckCircle2,
  Layers,
  Plus,
  Trash2,
} from 'lucide-react';
import type {
  MultiPartStats,
  PartAccessMethod,
  UserProfile,
  VideoItem,
  VideoPart,
} from '../types';
import { apiRequest } from '../lib/api';
import { formatCount, formatRelativeDate } from '../lib/format';

interface MultiPartAdminPanelProps {
  videos: VideoItem[];
  users: UserProfile[];
  onChanged: () => Promise<void>;
  onToast: (message: string) => void;
}

export function MultiPartAdminPanel({
  videos,
  users,
  onChanged,
  onToast,
}: MultiPartAdminPanelProps) {
  const [selectedVideoId, setSelectedVideoId] = useState<string>(videos[0]?.id || '');
  const [stats, setStats] = useState<MultiPartStats | null>(null);
  const [newPart, setNewPart] = useState({
    title: '',
    thumbnailUrl: '',
    videoUrl: '',
    downloadUrl: '',
    quality: 'HD' as 'HD' | 'SD',
    accessMethod: 'free' as PartAccessMethod,
    accessDurationHours: 24,
    stepCount: 4,
  });
  const [grantForm, setGrantForm] = useState({
    userId: '',
    partId: '',
    durationHours: 24,
  });
  const [editingPartId, setEditingPartId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<Partial<VideoPart>>({});

  async function loadStats() {
    try {
      const res = await apiRequest<MultiPartStats>('/api/admin/multipart/stats', {
        useAdminAuth: true,
      });
      setStats(res);
    } catch {
      // Non-blocking
    }
  }

  useEffect(() => {
    loadStats();
  }, [videos.length]);

  useEffect(() => {
    if (!selectedVideoId && videos[0]) {
      setSelectedVideoId(videos[0].id);
    }
  }, [videos, selectedVideoId]);

  const selectedVideo = videos.find((v) => v.id === selectedVideoId) || videos[0];
  const parts = [...(selectedVideo?.parts || [])].sort((a, b) => a.partNumber - b.partNumber);

  async function handleAddPart(e: FormEvent) {
    e.preventDefault();
    if (!selectedVideo || !newPart.title.trim()) return;
    try {
      await apiRequest(`/api/admin/videos/${selectedVideo.id}/parts`, {
        method: 'POST',
        useAdminAuth: true,
        body: JSON.stringify(newPart),
      });
      setNewPart({
        title: '',
        thumbnailUrl: '',
        videoUrl: '',
        downloadUrl: '',
        quality: 'HD',
        accessMethod: 'free',
        accessDurationHours: 24,
        stepCount: 4,
      });
      onToast('Video part added.');
      await onChanged();
      await loadStats();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to add part.');
    }
  }

  async function handleUpdatePart(partId: string, patch: Partial<VideoPart>) {
    if (!selectedVideo) return;
    try {
      await apiRequest(`/api/admin/videos/${selectedVideo.id}/parts/${partId}`, {
        method: 'PATCH',
        useAdminAuth: true,
        body: JSON.stringify(patch),
      });
      onToast('Part updated.');
      setEditingPartId(null);
      await onChanged();
      await loadStats();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update part.');
    }
  }

  async function handleDeletePart(partId: string) {
    if (!selectedVideo) return;
    try {
      await apiRequest(`/api/admin/videos/${selectedVideo.id}/parts/${partId}`, {
        method: 'DELETE',
        useAdminAuth: true,
      });
      onToast('Part removed.');
      await onChanged();
      await loadStats();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to delete part.');
    }
  }

  async function handleMovePart(idx: number, direction: -1 | 1) {
    if (!selectedVideo) return;
    const nextIdx = idx + direction;
    if (nextIdx < 0 || nextIdx >= parts.length) return;
    const next = [...parts];
    const [moved] = next.splice(idx, 1);
    next.splice(nextIdx, 0, moved);
    try {
      await apiRequest(`/api/admin/videos/${selectedVideo.id}/parts/reorder`, {
        method: 'POST',
        useAdminAuth: true,
        body: JSON.stringify({ orderedIds: next.map((p) => p.id) }),
      });
      await onChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to reorder parts.');
    }
  }

  async function handleGrantAccess(videoId: string, partId: string, userId: string, durationHours: number) {
    try {
      await apiRequest('/api/admin/access/grant', {
        method: 'POST',
        useAdminAuth: true,
        body: JSON.stringify({ videoId, partId, userId, durationHours }),
      });
      onToast('Access granted.');
      await loadStats();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to grant access.');
    }
  }

  async function handleRevokeAccess(recordId: string) {
    try {
      await apiRequest('/api/admin/access/revoke', {
        method: 'POST',
        useAdminAuth: true,
        body: JSON.stringify({ recordId }),
      });
      onToast('Access revoked.');
      await loadStats();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to revoke access.');
    }
  }

  return (
    <div className="space-y-6">
      {/* Real-time Multi-Part KPIs */}
      {stats && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            { label: 'Total Views', value: formatCount(stats.totalViews) },
            { label: 'Total Downloads', value: formatCount(stats.totalDownloads) },
            { label: 'Total Likes', value: formatCount(stats.totalLikes) },
            { label: 'Total Comments', value: formatCount(stats.totalComments) },
            { label: 'Unlocked Parts', value: formatCount(stats.totalUnlockedParts) },
            { label: 'Unlock Success', value: `${stats.unlockSuccessRate}%` },
          ].map((kpi) => (
            <div key={kpi.label} className="rounded-xl bg-[#0e0e11] border border-white/10 p-4">
              <p className="text-[11px] text-neutral-400 mb-1">{kpi.label}</p>
              <p className="text-xl font-bold text-white font-mono tabular-nums">{kpi.value}</p>
            </div>
          ))}
        </div>
      )}

      {/* Select Video to Manage */}
      <div className="rounded-2xl bg-[#0e0e11] border border-white/10 p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <Layers className="w-5 h-5 text-[#ed003b]" />
              Configure Video Parts (1–20 per video)
            </h2>
            <p className="text-xs text-neutral-400 mt-0.5">
              Ordinary Adsterra impressions, clicks, popunders, and Smartlink visits are never counted as unlock rewards.
            </p>
          </div>

          <select
            value={selectedVideo?.id || ''}
            onChange={(e) => setSelectedVideoId(e.target.value)}
            className="h-10 px-3 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white max-w-xs"
          >
            {videos.map((v) => (
              <option key={v.id} value={v.id}>
                {v.title} ({v.parts?.length || 0} parts)
              </option>
            ))}
          </select>
        </div>

        {/* Parts List */}
        <div className="space-y-3">
          {parts.length === 0 ? (
            <p className="text-xs text-neutral-500 py-6 text-center border border-dashed border-white/10 rounded-xl">
              No parts configured for this video yet. Add your first part below.
            </p>
          ) : (
            parts.map((part, idx) => {
              const isEditing = editingPartId === part.id;
              return (
                <div
                  key={part.id}
                  className="rounded-xl bg-[#14141b] border border-white/10 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={part.thumbnailUrl || selectedVideo?.thumbnailUrl}
                        alt={part.title}
                        referrerPolicy="no-referrer"
                        className="w-16 aspect-video rounded object-cover bg-black shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white truncate">
                          Part {part.partNumber}: {part.title}
                          <span className="ml-2 text-[11px] font-mono text-[#ff4588]">[{part.quality}]</span>
                        </p>
                        <p className="text-xs text-neutral-400 tabular-nums">
                          {part.accessMethod} ·{' '}
                          {part.accessDurationHours > 0 ? `${part.accessDurationHours}h expiry` : 'Permanent'} ·{' '}
                          {part.requiredSteps.length} step{part.requiredSteps.length === 1 ? '' : 's'} ·{' '}
                          {part.unlocksCount} unlocks · {part.downloadsCount} downloads
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleMovePart(idx, -1)}
                        disabled={idx === 0}
                        aria-label="Move part up"
                        className="p-2 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMovePart(idx, 1)}
                        disabled={idx === parts.length - 1}
                        aria-label="Move part down"
                        className="p-2 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleUpdatePart(part.id, { enabled: !part.enabled })}
                        className={`px-2.5 h-8 rounded-lg text-[11px] font-medium cursor-pointer ${
                          part.enabled ? 'bg-emerald-500/15 text-emerald-300' : 'bg-white/5 text-neutral-400'
                        }`}
                      >
                        {part.enabled ? 'Enabled' : 'Disabled'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingPartId(isEditing ? null : part.id);
                          setEditDraft({
                            title: part.title,
                            thumbnailUrl: part.thumbnailUrl,
                            videoUrl: part.videoUrl,
                            downloadUrl: part.downloadUrl,
                            quality: part.quality,
                            accessMethod: part.accessMethod,
                            accessDurationHours: part.accessDurationHours,
                          });
                        }}
                        className="px-2.5 h-8 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-neutral-200 cursor-pointer"
                      >
                        {isEditing ? 'Close' : 'Edit'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeletePart(part.id)}
                        aria-label="Remove part"
                        className="p-2 text-neutral-500 hover:text-[#ff4d7d] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {isEditing && (
                    <div className="pt-3 border-t border-white/10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      <input
                        type="text"
                        value={editDraft.title || ''}
                        onChange={(e) => setEditDraft({ ...editDraft, title: e.target.value })}
                        placeholder="Part title"
                        className="h-10 px-3 rounded-lg bg-[#0e0e12] border border-white/10 text-xs text-white"
                      />
                      <select
                        value={editDraft.quality || 'HD'}
                        onChange={(e) => setEditDraft({ ...editDraft, quality: e.target.value as 'HD' | 'SD' })}
                        className="h-10 px-3 rounded-lg bg-[#0e0e12] border border-white/10 text-xs text-white"
                      >
                        <option value="HD">HD</option>
                        <option value="SD">SD</option>
                      </select>
                      <select
                        value={editDraft.accessMethod || 'free'}
                        onChange={(e) =>
                          setEditDraft({ ...editDraft, accessMethod: e.target.value as PartAccessMethod })
                        }
                        className="h-10 px-3 rounded-lg bg-[#0e0e12] border border-white/10 text-xs text-white"
                      >
                        <option value="free">Free Access</option>
                        <option value="premium">Premium Membership</option>
                        <option value="admin_approved">Admin Approved</option>
                        <option value="verified_reward">Verified Reward Callback</option>
                      </select>
                      <input
                        type="text"
                        value={editDraft.videoUrl || ''}
                        onChange={(e) => setEditDraft({ ...editDraft, videoUrl: e.target.value })}
                        placeholder="Protected Video URL (MP4/WebM)"
                        className="h-10 px-3 rounded-lg bg-[#0e0e12] border border-white/10 text-xs text-white"
                      />
                      <input
                        type="text"
                        value={editDraft.downloadUrl || ''}
                        onChange={(e) => setEditDraft({ ...editDraft, downloadUrl: e.target.value })}
                        placeholder="Protected Download URL"
                        className="h-10 px-3 rounded-lg bg-[#0e0e12] border border-white/10 text-xs text-white"
                      />
                      <input
                        type="number"
                        min={0}
                        max={8760}
                        value={editDraft.accessDurationHours ?? 0}
                        onChange={(e) =>
                          setEditDraft({ ...editDraft, accessDurationHours: Number(e.target.value) || 0 })
                        }
                        placeholder="Expiration hours (0 = permanent)"
                        className="h-10 px-3 rounded-lg bg-[#0e0e12] border border-white/10 text-xs text-white font-mono"
                      />
                      <input
                        type="text"
                        value={editDraft.thumbnailUrl || ''}
                        onChange={(e) => setEditDraft({ ...editDraft, thumbnailUrl: e.target.value })}
                        placeholder="Part Thumbnail URL"
                        className="sm:col-span-2 h-10 px-3 rounded-lg bg-[#0e0e12] border border-white/10 text-xs text-white"
                      />
                      <button
                        type="button"
                        onClick={() => handleUpdatePart(part.id, editDraft)}
                        className="h-10 px-4 rounded-lg bg-[#ed003b] text-white text-xs font-semibold cursor-pointer"
                      >
                        Save Part
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Add Part Form */}
        <form onSubmit={handleAddPart} className="pt-4 border-t border-white/10 space-y-3">
          <h3 className="text-sm font-semibold text-white flex items-center gap-1.5">
            <Plus className="w-4 h-4 text-[#ed003b]" />
            Add New Part ({parts.length}/20)
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <input
              type="text"
              required
              value={newPart.title}
              onChange={(e) => setNewPart({ ...newPart, title: e.target.value })}
              placeholder={`Part ${parts.length + 1} — Bonus Cut`}
              className="h-10 px-3 rounded-xl bg-[#15151a] border border-white/10 text-xs text-white"
            />
            <select
              value={newPart.quality}
              onChange={(e) => setNewPart({ ...newPart, quality: e.target.value as 'HD' | 'SD' })}
              className="h-10 px-3 rounded-xl bg-[#15151a] border border-white/10 text-xs text-white"
            >
              <option value="HD">HD Quality</option>
              <option value="SD">SD Quality</option>
            </select>
            <select
              value={newPart.accessMethod}
              onChange={(e) =>
                setNewPart({ ...newPart, accessMethod: e.target.value as PartAccessMethod })
              }
              className="h-10 px-3 rounded-xl bg-[#15151a] border border-white/10 text-xs text-white"
            >
              <option value="free">Free Access</option>
              <option value="premium">Premium Membership</option>
              <option value="admin_approved">Admin Approved</option>
              <option value="verified_reward">Verified Reward Callback</option>
            </select>
            <input
              type="number"
              min={0}
              max={8760}
              value={newPart.accessDurationHours}
              onChange={(e) =>
                setNewPart({ ...newPart, accessDurationHours: Number(e.target.value) || 0 })
              }
              placeholder="Hours (0 = permanent)"
              className="h-10 px-3 rounded-xl bg-[#15151a] border border-white/10 text-xs text-white font-mono"
            />
            <input
              type="text"
              value={newPart.videoUrl}
              onChange={(e) => setNewPart({ ...newPart, videoUrl: e.target.value })}
              placeholder="Part Video URL (https:// or /uploads/)"
              className="h-10 px-3 rounded-xl bg-[#15151a] border border-white/10 text-xs text-white"
            />
            <input
              type="text"
              value={newPart.downloadUrl}
              onChange={(e) => setNewPart({ ...newPart, downloadUrl: e.target.value })}
              placeholder="Part Download URL"
              className="h-10 px-3 rounded-xl bg-[#15151a] border border-white/10 text-xs text-white"
            />
            <input
              type="text"
              value={newPart.thumbnailUrl}
              onChange={(e) => setNewPart({ ...newPart, thumbnailUrl: e.target.value })}
              placeholder="Part Thumbnail URL (optional)"
              className="h-10 px-3 rounded-xl bg-[#15151a] border border-white/10 text-xs text-white"
            />
            <button
              type="submit"
              disabled={parts.length >= 20}
              className="h-10 px-4 rounded-xl bg-[#ed003b] hover:bg-[#ff1680] disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
            >
              Add Part
            </button>
          </div>
        </form>
      </div>

      {/* Manual Grant Access */}
      {selectedVideo && parts.length > 0 && users.length > 0 && (
        <div className="rounded-2xl bg-[#0e0e11] border border-white/10 p-5 space-y-3">
          <h3 className="text-sm font-bold text-white">Manually Grant Part Access</h3>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <select
              value={grantForm.userId}
              onChange={(e) => setGrantForm({ ...grantForm, userId: e.target.value })}
              className="h-10 px-3 rounded-xl bg-[#15151a] border border-white/10 text-xs text-white"
            >
              <option value="">Select user...</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.username} ({u.role})
                </option>
              ))}
            </select>
            <select
              value={grantForm.partId}
              onChange={(e) => setGrantForm({ ...grantForm, partId: e.target.value })}
              className="h-10 px-3 rounded-xl bg-[#15151a] border border-white/10 text-xs text-white"
            >
              <option value="">Select part...</option>
              {parts.map((p) => (
                <option key={p.id} value={p.id}>
                  Part {p.partNumber}: {p.title}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={0}
              max={8760}
              value={grantForm.durationHours}
              onChange={(e) =>
                setGrantForm({ ...grantForm, durationHours: Number(e.target.value) || 0 })
              }
              placeholder="Hours (0 = permanent)"
              className="h-10 px-3 rounded-xl bg-[#15151a] border border-white/10 text-xs text-white font-mono"
            />
            <button
              type="button"
              disabled={!grantForm.userId || !grantForm.partId}
              onClick={() =>
                handleGrantAccess(
                  selectedVideo.id,
                  grantForm.partId,
                  grantForm.userId,
                  grantForm.durationHours,
                )
              }
              className="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
            >
              Grant Access
            </button>
          </div>
        </div>
      )}

      {/* User Access Records & Pending Approvals */}
      {stats && (
        <div className="rounded-2xl bg-[#0e0e11] border border-white/10 p-5 space-y-3">
          <h3 className="text-sm font-bold text-white">User Access Records</h3>
          {stats.accessRecords.length === 0 ? (
            <p className="text-xs text-neutral-500 py-6 text-center">
              No unlock requests or granted records yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left min-w-[680px]">
                <thead className="text-neutral-400 border-b border-white/10">
                  <tr>
                    <th className="py-2 px-2">User</th>
                    <th className="py-2 px-2">Video / Part</th>
                    <th className="py-2 px-2">Status</th>
                    <th className="py-2 px-2">Expires</th>
                    <th className="py-2 px-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {stats.accessRecords.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2.5 px-2 text-white font-medium">{r.username}</td>
                      <td className="py-2.5 px-2 text-neutral-300">
                        {r.videoTitle} — {r.partTitle}
                      </td>
                      <td className="py-2.5 px-2 capitalize">
                        <span
                          className={
                            r.status === 'unlocked'
                              ? 'text-emerald-400'
                              : r.status === 'pending_approval'
                                ? 'text-[#e5b94c]'
                                : 'text-[#ff4d7d]'
                          }
                        >
                          {r.status.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="py-2.5 px-2 text-neutral-400">
                        {r.expiresAt ? formatRelativeDate(r.expiresAt) : 'Permanent'}
                      </td>
                      <td className="py-2.5 px-2 text-right whitespace-nowrap space-x-2">
                        {r.status !== 'unlocked' && (
                          <button
                            type="button"
                            onClick={() => handleGrantAccess(r.videoId, r.partId, r.userId, 24)}
                            className="inline-flex items-center gap-1 px-2.5 h-7 rounded bg-emerald-500/20 text-emerald-300 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            Approve
                          </button>
                        )}
                        {r.status !== 'revoked' && (
                          <button
                            type="button"
                            onClick={() => handleRevokeAccess(r.id)}
                            className="inline-flex items-center gap-1 px-2.5 h-7 rounded bg-[#ed003b]/20 text-[#ff4d7d] cursor-pointer"
                          >
                            <Ban className="w-3 h-3" />
                            Revoke
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Most Downloaded Videos & Popular Parts */}
      {stats && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="rounded-2xl bg-[#0e0e11] border border-white/10 p-5 space-y-3">
            <h3 className="text-sm font-bold text-white">Most Downloaded Videos</h3>
            <div className="divide-y divide-white/[0.06] text-xs">
              {stats.mostDownloadedVideos.map((v) => (
                <div key={v.id} className="py-2.5 flex items-center justify-between gap-2">
                  <span className="text-neutral-200 truncate">{v.title}</span>
                  <span className="font-mono tabular-nums text-neutral-400 shrink-0">
                    {v.downloadsCount} downloads · {v.partsCount} parts
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-2xl bg-[#0e0e11] border border-white/10 p-5 space-y-3">
            <h3 className="text-sm font-bold text-white">Most Popular Parts</h3>
            <div className="divide-y divide-white/[0.06] text-xs">
              {stats.mostPopularParts.map((p) => (
                <div key={p.partId} className="py-2.5 flex items-center justify-between gap-2">
                  <span className="text-neutral-200 truncate">
                    {p.partTitle} [{p.quality}]
                  </span>
                  <span className="font-mono tabular-nums text-neutral-400 shrink-0">
                    {p.unlocksCount} unlocks · {p.downloadsCount} dl
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
