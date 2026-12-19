import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Clock,
  Crown,
  Download,
  Eye,
  Flag,
  Heart,
  Layers,
  Lock,
  Maximize,
  MessageSquare,
  Pause,
  Play,
  Reply,
  Send,
  Settings2,
  Share2,
  SkipForward,
  ThumbsUp,
  Trash2,
  Unlock,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { Advertisement, CommentItem, UserProfile, VideoItem, VideoPart } from '../types';
import { apiRequest, getGuestIdHeader, getUserToken } from '../lib/api';
import { formatCount, formatRelativeDate, formatTime } from '../lib/format';
import { AdSlot } from './AdSlot';
import { PartUnlockModal } from './PartUnlockModal';
import { VideoCard } from './VideoCard';

interface VideoWatchViewProps {
  videoId: string;
  currentUser: UserProfile | null;
  detailAd?: Advertisement;
  onBack: () => void;
  onSelectVideo: (video: VideoItem) => void;
  onOpenReport: (video: VideoItem, comment?: CommentItem) => void;
  onOpenAuth: () => void;
  onVideoUpdated: (video: VideoItem) => void;
  onToast: (message: string) => void;
}

function formatPartTimer(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return '';
  if (seconds <= 0) return 'Expired';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (hrs > 0) return `${hrs}h ${mins}m left`;
  return `${mins}m left`;
}

export function VideoWatchView({
  videoId,
  currentUser,
  detailAd,
  onBack,
  onSelectVideo,
  onOpenReport,
  onOpenAuth,
  onVideoUpdated,
  onToast,
}: VideoWatchViewProps) {
  const [video, setVideo] = useState<VideoItem | null>(null);
  const [parts, setParts] = useState<VideoPart[]>([]);
  const [activePartId, setActivePartId] = useState<string | null>(null);
  const [unlockModalPart, setUnlockModalPart] = useState<VideoPart | null>(null);
  const [downloadDrawerOpen, setDownloadDrawerOpen] = useState(false);
  const [downloadingPartId, setDownloadingPartId] = useState<string | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<number>(0);

  const [comments, setComments] = useState<CommentItem[]>([]);
  const [related, setRelated] = useState<VideoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Player state
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(0.8);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [quality, setQuality] = useState('1080p HD');
  const [showSettings, setShowSettings] = useState(false);
  const [streamError, setStreamError] = useState(false);
  const [viewReported, setViewReported] = useState(false);
  const [accumulatedPlaySec, setAccumulatedPlaySec] = useState(0);
  const [showPreRollNotice, setShowPreRollNotice] = useState(false);

  // Comment state
  const [commentText, setCommentText] = useState('');
  const [replyTo, setReplyTo] = useState<CommentItem | null>(null);
  const [postingComment, setPostingComment] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setPlaying(false);
    setCurrentTime(0);
    setAccumulatedPlaySec(0);
    setViewReported(false);
    setStreamError(false);
    setDownloadDrawerOpen(false);
    setUnlockModalPart(null);

    apiRequest<{ video: VideoItem; comments: CommentItem[]; related: VideoItem[] }>(
      `/api/videos/${videoId}`,
    )
      .then((res) => {
        if (!active) return;
        setVideo(res.video);
        const videoParts = res.video.parts || [];
        setParts(videoParts);
        const firstUnlocked = videoParts.find((p) => p.accessState?.unlocked) || videoParts[0] || null;
        setActivePartId(firstUnlocked?.id || null);
        setComments(res.comments);
        setRelated(res.related);
        setDuration(res.video.durationSeconds || 300);
        setQuality(res.video.qualityOptions?.[0] || '1080p HD');
        setShowPreRollNotice(Boolean(res.video.preRollAdEnabled && detailAd?.enabled));
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load video.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [videoId, detailAd?.enabled]);

  const activePart = parts.find((p) => p.id === activePartId) || parts[0] || null;
  const partIsUnlocked = activePart ? Boolean(activePart.accessState?.unlocked) : true;
  const effectiveVideoUrl = activePart ? (partIsUnlocked ? activePart.videoUrl : '') : video?.videoUrl || '';
  const effectiveThumbnail = activePart?.thumbnailUrl || video?.thumbnailUrl || '';

  // Access control check: honor active part access when multi-part is present
  const isRestricted = activePart
    ? !partIsUnlocked
    : Boolean(video && video.accessRule !== 'free' && currentUser?.membership !== 'vip');

  const usingPreviewMode = !effectiveVideoUrl || streamError;

  useEffect(() => {
    if (!playing || isRestricted || showPreRollNotice) return;
    if (!usingPreviewMode) return;

    const id = window.setInterval(() => {
      setCurrentTime((prev) => {
        const next = prev + 0.25 * speed;
        if (next >= duration) {
          setPlaying(false);
          return duration;
        }
        return next;
      });
      setAccumulatedPlaySec((prev) => prev + 0.25);
    }, 250);
    return () => window.clearInterval(id);
  }, [playing, isRestricted, showPreRollNotice, usingPreviewMode, speed, duration]);

  // Genuine playback view threshold (>= 5s)
  useEffect(() => {
    if (!video || viewReported || accumulatedPlaySec < 5) return;
    setViewReported(true);
    apiRequest<{ viewsCount: number; counted: boolean }>(`/api/videos/${video.id}/view`, {
      method: 'POST',
      body: JSON.stringify({ playedSeconds: Math.floor(accumulatedPlaySec) }),
    })
      .then((res) => {
        setVideo((prev) => {
          if (!prev) return prev;
          const next = { ...prev, viewsCount: res.viewsCount };
          onVideoUpdated(next);
          return next;
        });
      })
      .catch(() => {});
  }, [accumulatedPlaySec, video, viewReported, onVideoUpdated]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.volume = volume;
      videoRef.current.muted = muted;
      videoRef.current.playbackRate = speed;
    }
  }, [volume, muted, speed]);

  function handleSelectPart(part: VideoPart) {
    setActivePartId(part.id);
    setStreamError(false);
    setCurrentTime(0);
    setPlaying(false);
    if (!part.accessState?.unlocked) {
      setUnlockModalPart(part);
    }
  }

  function handlePartUpdated(updated: VideoPart) {
    setParts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    if (activePartId === updated.id && updated.accessState?.unlocked) {
      setStreamError(false);
    }
  }

  async function handleDownloadPart(part: VideoPart) {
    if (!video) return;
    if (!part.accessState?.unlocked) {
      setUnlockModalPart(part);
      return;
    }
    setDownloadingPartId(part.id);
    setDownloadProgress(15);
    try {
      const res = await apiRequest<{
        downloadUrl: string;
        filename: string;
        downloadsCount: number;
        partDownloadsCount: number;
      }>(`/api/videos/${video.id}/parts/${part.id}/download`, {
        method: 'POST',
      });

      setDownloadProgress(65);
      // Update real download counters from DB response
      setVideo((prev) => {
        if (!prev) return prev;
        const next = { ...prev, downloadsCount: res.downloadsCount };
        onVideoUpdated(next);
        return next;
      });
      setParts((prev) =>
        prev.map((p) => (p.id === part.id ? { ...p, downloadsCount: res.partDownloadsCount } : p)),
      );

      // Safe download trigger for local or authorized external HTTPS files
      const isLocal = res.downloadUrl.startsWith('/uploads/');
      if (isLocal) {
        const headers: Record<string, string> = {
          'X-Requested-With': 'POM-POM-GROUP',
        };
        const token = getUserToken();
        const guestId = getGuestIdHeader();
        if (token) headers.Authorization = `Bearer ${token}`;
        if (guestId) headers['x-guest-id'] = guestId;

        const fileRes = await fetch(`/api/videos/${video.id}/parts/${part.id}/file`, {
          credentials: 'include',
          headers,
        });
        if (!fileRes.ok) {
          throw new Error('Unable to authorize protected file download.');
        }

        let blob: Blob;
        const contentLength = Number(fileRes.headers.get('content-length')) || 0;
        if (fileRes.body && contentLength > 0) {
          const reader = fileRes.body.getReader();
          const chunks: Uint8Array[] = [];
          let received = 0;
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) {
              chunks.push(value);
              received += value.length;
              setDownloadProgress(Math.min(99, Math.round(50 + (received / contentLength) * 50)));
            }
          }
          blob = new Blob(chunks as BlobPart[], {
            type: fileRes.headers.get('content-type') || 'video/mp4',
          });
        } else {
          blob = await fileRes.blob();
        }

        const objectUrl = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = objectUrl;
        anchor.download = res.filename || 'video.mp4';
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);
      } else {
        const anchor = document.createElement('a');
        anchor.href = res.downloadUrl;
        anchor.download = res.filename || 'video.mp4';
        anchor.rel = 'noopener noreferrer';
        anchor.target = '_blank';
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
      }

      setDownloadProgress(100);
      onToast(`Download started for ${part.title}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Download unavailable for this part.');
    } finally {
      window.setTimeout(() => {
        setDownloadingPartId(null);
        setDownloadProgress(0);
      }, 600);
    }
  }

  function togglePlay() {
    if (isRestricted) {
      if (activePart) setUnlockModalPart(activePart);
      return;
    }
    if (showPreRollNotice) setShowPreRollNotice(false);
    if (!usingPreviewMode && videoRef.current) {
      if (playing) {
        videoRef.current.pause();
        setPlaying(false);
      } else {
        videoRef.current.play().then(() => setPlaying(true)).catch(() => setStreamError(true));
      }
    } else {
      setPlaying((prev) => !prev);
    }
  }

  function handleSeek(nextTime: number) {
    setCurrentTime(nextTime);
    if (!usingPreviewMode && videoRef.current) {
      videoRef.current.currentTime = nextTime;
    }
  }

  function handleFullscreen() {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      el.requestFullscreen().catch(() => {});
    }
  }

  async function handleLike() {
    if (!video) return;
    try {
      const res = await apiRequest<{ liked: boolean; likesCount: number }>(
        `/api/videos/${video.id}/like`,
        { method: 'POST' },
      );
      const next = { ...video, likedByMe: res.liked, likesCount: res.likesCount };
      setVideo(next);
      onVideoUpdated(next);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update like.');
    }
  }

  async function handleFavorite() {
    if (!video) return;
    try {
      const res = await apiRequest<{ favorited: boolean }>(
        `/api/videos/${video.id}/favorite`,
        { method: 'POST' },
      );
      const next = { ...video, favoritedByMe: res.favorited };
      setVideo(next);
      onVideoUpdated(next);
      onToast(res.favorited ? 'Saved for later.' : 'Removed from saved videos.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save video.');
    }
  }

  async function handleShare() {
    if (!video) return;
    const url = `${window.location.origin}/?v=${encodeURIComponent(video.id)}`;
    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(url);
        onToast('Video link copied to clipboard.');
      } else {
        onToast('Link ready to share.');
      }
    } catch {
      onToast('Could not copy link.');
    }
  }

  async function handlePostComment(e: FormEvent) {
    e.preventDefault();
    if (!video || !commentText.trim()) return;
    setPostingComment(true);
    try {
      const res = await apiRequest<{ comment: CommentItem; commentsCount: number }>(
        `/api/videos/${video.id}/comments`,
        {
          method: 'POST',
          body: JSON.stringify({
            text: commentText.trim(),
            parentId: replyTo?.id || null,
          }),
        },
      );
      setComments((prev) => [...prev, res.comment]);
      const next = { ...video, commentsCount: res.commentsCount };
      setVideo(next);
      onVideoUpdated(next);
      setCommentText('');
      setReplyTo(null);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to post comment.');
    } finally {
      setPostingComment(false);
    }
  }

  async function handleLikeComment(commentId: string) {
    try {
      const res = await apiRequest<{ liked: boolean; likesCount: number }>(
        `/api/comments/${commentId}/like`,
        { method: 'POST' },
      );
      setComments((prev) =>
        prev.map((c) =>
          c.id === commentId ? { ...c, likedByMe: res.liked, likesCount: res.likesCount } : c,
        ),
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to like comment.');
    }
  }

  async function handleDeleteComment(commentId: string) {
    if (!video) return;
    try {
      const res = await apiRequest<{ deletedCount: number }>(`/api/comments/${commentId}`, {
        method: 'DELETE',
      });
      setComments((prev) => prev.filter((c) => c.id !== commentId && c.parentId !== commentId));
      const next = {
        ...video,
        commentsCount: Math.max(0, video.commentsCount - res.deletedCount),
      };
      setVideo(next);
      onVideoUpdated(next);
      onToast('Comment removed.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to delete comment.');
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="aspect-video rounded-2xl bg-[#121216] animate-pulse" />
        <div className="h-7 w-2/3 rounded-lg bg-[#121216] animate-pulse" />
        <div className="h-24 w-full rounded-xl bg-[#121216] animate-pulse" />
      </div>
    );
  }

  if (error || !video) {
    return (
      <div className="rounded-2xl border border-white/10 bg-[#0e0e11] p-8 text-center">
        <p className="text-neutral-300 mb-4">{error || 'Video not found.'}</p>
        <button
          type="button"
          onClick={onBack}
          className="px-5 h-10 rounded-xl bg-[#ed003b] text-white text-sm font-medium cursor-pointer"
        >
          Back to Browse
        </button>
      </div>
    );
  }

  const nextVideo = related[0];
  const rootComments = comments.filter((c) => !c.parentId);
  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const unlockedCount = parts.filter((p) => p.accessState?.unlocked).length;

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 text-sm text-neutral-400 hover:text-white transition-colors cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to Catalog
      </button>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Main Column */}
        <div className="lg:col-span-8 space-y-5">
          {/* Player Viewport */}
          <div
            ref={containerRef}
            className="relative aspect-video w-full rounded-2xl overflow-hidden bg-black border border-white/10 select-none"
          >
            {isRestricted ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-5 text-center bg-black">
                <img
                  src={effectiveThumbnail}
                  alt={activePart?.title || video.title}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-cover opacity-25 blur-sm"
                />
                <div className="relative z-10 max-w-md space-y-3">
                  <div className="w-14 h-14 mx-auto rounded-2xl bg-[#ed003b]/15 border border-[#ed003b]/60 shadow-[0_0_24px_rgba(237,0,59,0.3)] flex items-center justify-center text-[#ff1680]">
                    <Lock className="w-6 h-6" />
                  </div>
                  <h2 className="text-lg sm:text-xl font-bold text-white">
                    {activePart
                      ? `Unlock Video Part ${activePart.partNumber} [${activePart.quality}]`
                      : 'Restricted Access'}
                  </h2>
                  <p className="text-xs sm:text-sm text-neutral-300">
                    {activePart?.accessState?.message ||
                      'Complete server-verified unlock steps to stream and download this part.'}
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                    {activePart && (
                      <button
                        type="button"
                        onClick={() => setUnlockModalPart(activePart)}
                        className="px-6 h-11 rounded-xl bg-gradient-to-r from-[#ed003b] to-[#ff1680] text-white text-sm font-bold shadow-[0_4px_20px_rgba(237,0,59,0.4)] cursor-pointer"
                      >
                        Open Unlock Panel ({activePart.accessState?.completedStepsCount || 0}/
                        {activePart.accessState?.totalSteps || 1})
                      </button>
                    )}
                    {currentUser?.role !== 'member' && (
                      <button
                        type="button"
                        onClick={onOpenAuth}
                        className="px-5 h-11 rounded-xl bg-white/10 hover:bg-white/15 text-white text-sm font-medium cursor-pointer"
                      >
                        Sign In
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <>
                {!usingPreviewMode ? (
                  <video
                    ref={videoRef}
                    src={effectiveVideoUrl}
                    poster={effectiveThumbnail}
                    playsInline
                    onClick={togglePlay}
                    onError={() => setStreamError(true)}
                    onLoadedMetadata={(e) => {
                      const d = e.currentTarget.duration;
                      if (Number.isFinite(d) && d > 0) setDuration(d);
                    }}
                    onTimeUpdate={(e) => {
                      setCurrentTime(e.currentTarget.currentTime);
                      if (playing) setAccumulatedPlaySec((prev) => prev + 0.25);
                    }}
                    onEnded={() => setPlaying(false)}
                    className="w-full h-full object-contain bg-black cursor-pointer"
                  />
                ) : (
                  <div
                    onClick={togglePlay}
                    className="relative w-full h-full cursor-pointer overflow-hidden bg-[#050505]"
                  >
                    <img
                      src={effectiveThumbnail}
                      alt={activePart?.title || video.title}
                      referrerPolicy="no-referrer"
                      className={`w-full h-full object-cover transition-transform duration-1000 ${
                        playing ? 'scale-110 brightness-90' : 'scale-100 brightness-75'
                      }`}
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-black/40" />
                    <div className="absolute top-3 left-3 text-[11px] font-medium px-2.5 py-1 rounded bg-black/70 text-neutral-200 border border-white/10">
                      {activePart ? `Part ${activePart.partNumber} [${activePart.quality}]` : 'HD'} · Studio Preview
                    </div>
                  </div>
                )}

                {showPreRollNotice && detailAd?.enabled && (
                  <div className="absolute inset-x-4 top-14 z-20 max-w-md mx-auto">
                    <div className="rounded-xl bg-black/90 border border-white/15 p-3">
                      <div className="flex items-center justify-between text-xs text-neutral-300 mb-2">
                        <span>Optional Sponsor Message</span>
                        <button
                          type="button"
                          onClick={() => setShowPreRollNotice(false)}
                          className="text-[#ff4588] hover:text-white font-medium cursor-pointer"
                        >
                          Dismiss & Play
                        </button>
                      </div>
                      <AdSlot ad={detailAd} />
                    </div>
                  </div>
                )}

                {!playing && !showPreRollNotice && (
                  <button
                    type="button"
                    onClick={togglePlay}
                    aria-label="Play video"
                    className="absolute inset-0 m-auto w-16 h-16 rounded-full bg-gradient-to-r from-[#ed003b] to-[#ff1680] text-white flex items-center justify-center shadow-2xl transition-transform hover:scale-105 cursor-pointer"
                  >
                    <Play className="w-7 h-7 ml-1 fill-white" />
                  </button>
                )}

                {/* Controls Bar */}
                <div className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/95 via-black/75 to-transparent px-3 sm:px-4 pt-8 pb-3">
                  <div className="relative flex items-center mb-2.5">
                    <input
                      type="range"
                      min={0}
                      max={duration || 100}
                      step={0.1}
                      value={currentTime}
                      aria-label="Video progress bar"
                      onChange={(e) => handleSeek(Number(e.target.value))}
                      className="w-full h-1.5 rounded-full appearance-none bg-white/20 accent-[#ed003b] cursor-pointer"
                      style={{
                        background: `linear-gradient(to right, #ed003b 0%, #ff1680 ${progressPct}%, rgba(255,255,255,0.22) ${progressPct}%)`,
                      }}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 text-white">
                    <div className="flex items-center gap-1.5 sm:gap-2.5">
                      <button
                        type="button"
                        onClick={togglePlay}
                        aria-label={playing ? 'Pause' : 'Play'}
                        className="p-2 rounded-lg hover:bg-white/10 cursor-pointer"
                      >
                        {playing ? <Pause className="w-4 h-4 sm:w-5 sm:h-5" /> : <Play className="w-4 h-4 sm:w-5 sm:h-5" />}
                      </button>

                      {nextVideo && (
                        <button
                          type="button"
                          onClick={() => onSelectVideo(nextVideo)}
                          aria-label="Next video"
                          className="p-2 rounded-lg hover:bg-white/10 cursor-pointer"
                        >
                          <SkipForward className="w-4 h-4 sm:w-5 sm:h-5" />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setMuted((m) => !m)}
                        aria-label={muted ? 'Unmute' : 'Mute'}
                        className="p-2 rounded-lg hover:bg-white/10 cursor-pointer"
                      >
                        {muted || volume === 0 ? (
                          <VolumeX className="w-4 h-4 sm:w-5 sm:h-5" />
                        ) : (
                          <Volume2 className="w-4 h-4 sm:w-5 sm:h-5" />
                        )}
                      </button>

                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={muted ? 0 : volume}
                        aria-label="Volume"
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setVolume(v);
                          if (v > 0 && muted) setMuted(false);
                        }}
                        className="hidden sm:block w-16 h-1 accent-[#ed003b] cursor-pointer"
                      />

                      <span className="text-[11px] sm:text-xs font-mono tabular-nums text-neutral-200 ml-1">
                        {formatTime(currentTime)} / {formatTime(duration)}
                      </span>
                    </div>

                    <div className="relative flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setShowSettings((s) => !s)}
                        aria-label="Playback settings"
                        className="inline-flex items-center gap-1.5 px-2.5 h-9 rounded-lg hover:bg-white/10 text-xs font-medium cursor-pointer"
                      >
                        <Settings2 className="w-4 h-4" />
                        <span className="hidden sm:inline">{speed}x · {quality.replace(' HD', '')}</span>
                      </button>

                      {showSettings && (
                        <div className="absolute right-0 bottom-11 w-48 rounded-xl bg-[#111116] border border-white/15 p-3 shadow-2xl space-y-3 z-30">
                          <div>
                            <p className="text-[11px] text-neutral-400 mb-1.5">Playback Speed</p>
                            <div className="grid grid-cols-5 gap-1">
                              {[0.75, 1, 1.25, 1.5, 2].map((sp) => (
                                <button
                                  key={sp}
                                  type="button"
                                  onClick={() => setSpeed(sp)}
                                  className={`py-1 rounded text-[11px] cursor-pointer ${
                                    speed === sp
                                      ? 'bg-[#ed003b] text-white'
                                      : 'bg-white/5 text-neutral-300 hover:bg-white/10'
                                  }`}
                                >
                                  {sp}x
                                </button>
                              ))}
                            </div>
                          </div>
                          <div>
                            <p className="text-[11px] text-neutral-400 mb-1.5">Quality</p>
                            <div className="space-y-1">
                              {(video.qualityOptions || ['1080p HD', '720p']).map((q) => (
                                <button
                                  key={q}
                                  type="button"
                                  onClick={() => {
                                    setQuality(q);
                                    setShowSettings(false);
                                  }}
                                  className={`w-full text-left px-2.5 py-1.5 rounded text-xs cursor-pointer ${
                                    quality === q
                                      ? 'bg-[#ed003b]/20 text-[#ff4588]'
                                      : 'text-neutral-300 hover:bg-white/5'
                                  }`}
                                >
                                  {q}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={handleFullscreen}
                        aria-label="Toggle fullscreen"
                        className="p-2 rounded-lg hover:bg-white/10 cursor-pointer"
                      >
                        <Maximize className="w-4 h-4 sm:w-5 sm:h-5" />
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Video Details Title & Real Stats Grid */}
          <div className="rounded-2xl bg-[#0e0e11] border border-white/[0.08] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-400">
              <span className="text-[#ff4588] font-semibold">{video.categoryName || 'Originals'}</span>
              <span aria-hidden="true">·</span>
              <span>{formatRelativeDate(video.uploadDate)}</span>
              {video.isPremium && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-[#e5b94c]">
                    <Crown className="w-3.5 h-3.5" />
                    Premium
                  </span>
                </>
              )}
            </div>

            <h1 className="text-xl sm:text-2xl font-bold text-white leading-snug">
              {video.title}
            </h1>

            {/* Real Database Stats Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-center">
              {[
                { label: 'Views', value: formatCount(video.viewsCount), icon: Eye },
                { label: 'Downloads', value: formatCount(video.downloadsCount || 0), icon: Download },
                { label: 'Likes', value: formatCount(video.likesCount), icon: Heart },
                { label: 'Comments', value: formatCount(video.commentsCount), icon: MessageSquare },
                { label: 'Parts', value: `${unlockedCount}/${parts.length}`, icon: Layers },
              ].map((st) => {
                const Icon = st.icon;
                return (
                  <div
                    key={st.label}
                    className="rounded-xl bg-[#14141b] border border-white/[0.06] py-2.5 px-2"
                  >
                    <div className="inline-flex items-center gap-1 text-[11px] text-neutral-400">
                      <Icon className="w-3.5 h-3.5 text-[#ff4588]" />
                      {st.label}
                    </div>
                    <p className="text-sm font-bold text-white font-mono tabular-nums mt-0.5">
                      {st.value}
                    </p>
                  </div>
                );
              })}
            </div>

            {/* Action Buttons: Like, Download, Save Later, Share, Report */}
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 pt-2 border-t border-white/[0.08]">
              <button
                type="button"
                onClick={handleLike}
                className={`inline-flex items-center justify-center gap-2 px-4 h-11 rounded-xl text-sm font-semibold border transition-colors cursor-pointer ${
                  video.likedByMe
                    ? 'bg-[#ed003b]/15 border-[#ed003b]/50 text-[#ff4588]'
                    : 'bg-[#15151a] border-white/10 text-neutral-200 hover:bg-white/10'
                }`}
              >
                <Heart className={`w-4 h-4 ${video.likedByMe ? 'fill-[#ed003b] text-[#ed003b]' : ''}`} />
                <span>{video.likedByMe ? 'Liked' : 'Like'}</span>
              </button>

              <button
                type="button"
                onClick={() => setDownloadDrawerOpen((o) => !o)}
                className="inline-flex items-center justify-center gap-2 px-4 h-11 rounded-xl text-sm font-semibold bg-gradient-to-r from-[#ed003b] to-[#ff1680] hover:brightness-110 text-white cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Download</span>
              </button>

              <button
                type="button"
                onClick={handleFavorite}
                className={`inline-flex items-center justify-center gap-2 px-4 h-11 rounded-xl text-sm font-medium border transition-colors cursor-pointer ${
                  video.favoritedByMe
                    ? 'bg-[#e5b94c]/15 border-[#e5b94c]/50 text-[#e5b94c]'
                    : 'bg-[#15151a] border-white/10 text-neutral-200 hover:bg-white/10'
                }`}
              >
                <Bookmark className={`w-4 h-4 ${video.favoritedByMe ? 'fill-[#e5b94c]' : ''}`} />
                <span>{video.favoritedByMe ? 'Saved' : 'Save Later'}</span>
              </button>

              <button
                type="button"
                onClick={handleShare}
                className="inline-flex items-center justify-center gap-2 px-4 h-11 rounded-xl text-sm font-medium bg-[#15151a] border border-white/10 text-neutral-200 hover:bg-white/10 cursor-pointer"
              >
                <Share2 className="w-4 h-4" />
                <span>Share</span>
              </button>

              <button
                type="button"
                onClick={() => onOpenReport(video)}
                className="col-span-2 sm:col-span-1 sm:ml-auto inline-flex items-center justify-center gap-2 px-4 h-11 rounded-xl text-sm font-medium bg-[#15151a] border border-white/10 text-neutral-300 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <Flag className="w-4 h-4" />
                <span>Report</span>
              </button>
            </div>

            <p className="text-sm text-neutral-300 leading-relaxed whitespace-pre-line pt-1">
              {video.description}
            </p>
          </div>

          {/* Expandable Protected Download Panel */}
          {downloadDrawerOpen && parts.length > 0 && (
            <div className="rounded-2xl bg-[#0f0f15] border border-[#ed003b]/50 p-4 sm:p-5 space-y-3 shadow-[0_0_32px_rgba(237,0,59,0.14)]">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <Download className="w-4 h-4 text-[#ff1680]" />
                  Available Part Downloads
                </h2>
                <button
                  type="button"
                  onClick={() => setDownloadDrawerOpen(false)}
                  aria-label="Close downloads"
                  className="p-1.5 text-neutral-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="space-y-2">
                {parts.map((part) => {
                  const unlocked = Boolean(part.accessState?.unlocked);
                  const isDl = downloadingPartId === part.id;
                  return (
                    <div
                      key={part.id}
                      className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#15151c] border border-white/[0.08]"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white truncate">
                          {part.title}{' '}
                          <span className="text-[11px] font-mono text-[#ff4588]">[{part.quality}]</span>
                        </p>
                        <p className="text-xs text-neutral-400 tabular-nums">
                          {formatCount(part.downloadsCount)} downloads · {unlocked ? 'Unlocked' : 'Locked'}
                        </p>
                        {isDl && (
                          <div className="mt-1.5 h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                            <div
                              className="h-full bg-gradient-to-r from-[#ed003b] to-[#ff1680] transition-all"
                              style={{ width: `${downloadProgress}%` }}
                            />
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={isDl}
                        onClick={() => (unlocked ? handleDownloadPart(part) : setUnlockModalPart(part))}
                        className={`px-4 h-9 rounded-xl text-xs font-semibold shrink-0 cursor-pointer ${
                          unlocked
                            ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/30'
                            : 'bg-[#ed003b] text-white hover:bg-[#ff1680]'
                        }`}
                      >
                        {isDl ? `${downloadProgress}%` : unlocked ? 'Download' : 'Unlock'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* MULTI-PART VIDEO SELECTOR */}
          {parts.length > 0 && (
            <section aria-label="Video Parts" className="rounded-2xl bg-[#0e0e11] border border-white/10 p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                  <Layers className="w-5 h-5 text-[#ed003b]" />
                  Available Video Parts
                  <span className="text-xs font-mono text-neutral-400 tabular-nums">
                    ({unlockedCount}/{parts.length} unlocked)
                  </span>
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {parts.map((part) => {
                  const unlocked = Boolean(part.accessState?.unlocked);
                  const selected = activePart?.id === part.id;
                  const completed = part.accessState?.completedStepsCount ?? 0;
                  const total = part.accessState?.totalSteps ?? 1;
                  const remainingLabel = formatPartTimer(part.accessState?.remainingSeconds);

                  return (
                    <div
                      key={part.id}
                      className={`rounded-2xl border overflow-hidden transition-all flex flex-col ${
                        selected
                          ? 'bg-[#171219] border-[#ed003b] shadow-[0_0_24px_rgba(237,0,59,0.2)]'
                          : 'bg-[#131318] border-white/10 hover:border-white/20'
                      }`}
                    >
                      <div className="relative aspect-[16/7] w-full bg-black overflow-hidden">
                        <img
                          src={part.thumbnailUrl || video.thumbnailUrl}
                          alt={part.title}
                          referrerPolicy="no-referrer"
                          className={`w-full h-full object-cover ${unlocked ? '' : 'brightness-50'}`}
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/30" />
                        <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-black/80 text-[10px] font-mono font-bold text-white border border-white/15">
                          {part.quality}
                        </span>
                        <span
                          className={`absolute top-2 right-2 inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold ${
                            unlocked
                              ? 'bg-emerald-500/90 text-black'
                              : 'bg-[#ed003b]/90 text-white'
                          }`}
                        >
                          {unlocked ? <Unlock className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                          {unlocked ? 'Unlocked' : `Locked ${completed}/${total}`}
                        </span>
                      </div>

                      <div className="p-3.5 space-y-2.5 flex-1 flex flex-col justify-between">
                        <div>
                          <h3 className="text-sm font-semibold text-white line-clamp-1">
                            {part.title}
                          </h3>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-neutral-400 mt-1 tabular-nums">
                            <span>{formatCount(part.downloadsCount)} downloads</span>
                            {remainingLabel && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 text-[#e5b94c]">
                                  <Clock className="w-3 h-3" />
                                  {remainingLabel}
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleSelectPart(part)}
                            className={`flex-1 h-10 rounded-xl text-xs font-bold cursor-pointer ${
                              unlocked
                                ? 'bg-white/10 hover:bg-white/15 text-white'
                                : 'bg-gradient-to-r from-[#ed003b] to-[#ff1680] text-white'
                            }`}
                          >
                            {unlocked ? 'Play Part' : `Unlock Part ${part.partNumber}`}
                          </button>
                          {unlocked && (
                            <button
                              type="button"
                              onClick={() => handleDownloadPart(part)}
                              aria-label={`Download ${part.title}`}
                              className="w-10 h-10 rounded-xl bg-white/5 hover:bg-white/15 border border-white/10 flex items-center justify-center text-neutral-200 cursor-pointer"
                            >
                              <Download className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Adsterra Detail Slot */}
          <AdSlot ad={detailAd} />

          {/* Comments Section (Write, Reply, Like, Delete Own, Report) */}
          <section aria-label="Comments" className="pt-2 space-y-4">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <MessageSquare className="w-5 h-5 text-[#ed003b]" />
              Comments
              <span className="text-sm font-normal text-neutral-400 tabular-nums">
                ({comments.length})
              </span>
            </h2>

            <form onSubmit={handlePostComment} className="space-y-2.5">
              {replyTo && (
                <div className="flex items-center justify-between text-xs text-neutral-400 px-3 py-1.5 rounded-lg bg-[#15151a]">
                  <span>Replying to {replyTo.username}</span>
                  <button
                    type="button"
                    onClick={() => setReplyTo(null)}
                    className="text-[#ff4588] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
              <div className="flex gap-2">
                <input
                  type="text"
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  maxLength={800}
                  placeholder={replyTo ? `Reply to ${replyTo.username}...` : 'Write a comment...'}
                  className="flex-1 h-11 px-4 rounded-xl bg-[#121216] border border-white/10 text-sm text-white placeholder:text-neutral-500"
                />
                <button
                  type="submit"
                  disabled={postingComment || !commentText.trim()}
                  className="inline-flex items-center gap-2 px-5 h-11 rounded-xl bg-[#ed003b] hover:bg-[#ff1680] disabled:opacity-50 text-white text-sm font-semibold cursor-pointer whitespace-nowrap"
                >
                  <Send className="w-4 h-4" />
                  Post
                </button>
              </div>
            </form>

            {rootComments.length === 0 ? (
              <p className="text-sm text-neutral-500 py-6 text-center border border-dashed border-white/10 rounded-xl">
                No comments yet. Start the conversation below.
              </p>
            ) : (
              <div className="space-y-3">
                {rootComments.map((cmt) => {
                  const replies = comments.filter((r) => r.parentId === cmt.id);
                  return (
                    <div key={cmt.id} className="rounded-xl bg-[#0e0e11] border border-white/[0.06] p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2 text-xs mb-1">
                            <span className="font-semibold text-white">{cmt.username}</span>
                            <span className="text-neutral-500">{formatRelativeDate(cmt.createdAt)}</span>
                          </div>
                          <p className="text-sm text-neutral-200 leading-relaxed">{cmt.text}</p>
                        </div>
                        {currentUser?.id === cmt.userId && (
                          <button
                            type="button"
                            onClick={() => handleDeleteComment(cmt.id)}
                            aria-label="Delete comment"
                            className="p-1.5 text-neutral-500 hover:text-[#ff4d7d] cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center gap-4 text-xs text-neutral-400">
                        <button
                          type="button"
                          onClick={() => handleLikeComment(cmt.id)}
                          className={`inline-flex items-center gap-1 cursor-pointer ${
                            cmt.likedByMe ? 'text-[#ff4588] font-medium' : 'hover:text-white'
                          }`}
                        >
                          <ThumbsUp className={`w-3.5 h-3.5 ${cmt.likedByMe ? 'fill-[#ff4588]' : ''}`} />
                          <span className="tabular-nums">{cmt.likesCount || 0}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setReplyTo(cmt)}
                          className="inline-flex items-center gap-1 hover:text-[#ff4588] cursor-pointer"
                        >
                          <Reply className="w-3.5 h-3.5" />
                          Reply
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenReport(video, cmt)}
                          className="inline-flex items-center gap-1 hover:text-[#ffdf8a] cursor-pointer"
                        >
                          <Flag className="w-3.5 h-3.5" />
                          Report
                        </button>
                      </div>

                      {replies.length > 0 && (
                        <div className="mt-3 pl-4 border-l border-white/10 space-y-2.5">
                          {replies.map((rep) => (
                            <div key={rep.id} className="space-y-1">
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <div className="flex items-center gap-2 text-xs mb-0.5">
                                    <span className="font-semibold text-neutral-200">{rep.username}</span>
                                    <span className="text-neutral-500">{formatRelativeDate(rep.createdAt)}</span>
                                  </div>
                                  <p className="text-sm text-neutral-300">{rep.text}</p>
                                </div>
                                {currentUser?.id === rep.userId && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteComment(rep.id)}
                                    aria-label="Delete reply"
                                    className="p-1 text-neutral-500 hover:text-[#ff4d7d] cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                              <div className="flex items-center gap-3 text-[11px] text-neutral-400">
                                <button
                                  type="button"
                                  onClick={() => handleLikeComment(rep.id)}
                                  className={`inline-flex items-center gap-1 cursor-pointer ${
                                    rep.likedByMe ? 'text-[#ff4588]' : 'hover:text-white'
                                  }`}
                                >
                                  <ThumbsUp className="w-3 h-3" />
                                  {rep.likesCount || 0}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onOpenReport(video, rep)}
                                  className="inline-flex items-center gap-1 hover:text-[#ffdf8a] cursor-pointer"
                                >
                                  <Flag className="w-3 h-3" />
                                  Report
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Related Sidebar */}
        <aside className="lg:col-span-4 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-white">Related Videos</h2>
            {nextVideo && (
              <button
                type="button"
                onClick={() => onSelectVideo(nextVideo)}
                className="text-xs text-[#ff4588] hover:text-white cursor-pointer"
              >
                Next up
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3.5">
            {related.map((item) => (
              <VideoCard key={item.id} video={item} onSelect={onSelectVideo} compact />
            ))}
          </div>
        </aside>
      </div>

      {/* Multi-Part Unlock Screen Modal */}
      {unlockModalPart && (
        <PartUnlockModal
          videoId={video.id}
          part={parts.find((p) => p.id === unlockModalPart.id) || unlockModalPart}
          onClose={() => setUnlockModalPart(null)}
          onPartUpdated={handlePartUpdated}
          onWatchPart={(p) => {
            setActivePartId(p.id);
            setPlaying(true);
          }}
          onDownloadPart={handleDownloadPart}
          onOpenAuth={onOpenAuth}
          onToast={onToast}
        />
      )}
    </div>
  );
}
