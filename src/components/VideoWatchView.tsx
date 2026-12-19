import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Crown,
  Eye,
  Flag,
  Heart,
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
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { Advertisement, CommentItem, UserProfile, VideoItem } from '../types';
import { apiRequest } from '../lib/api';
import { formatCount, formatRelativeDate, formatTime } from '../lib/format';
import { AdSlot } from './AdSlot';
import { VideoCard } from './VideoCard';

interface VideoWatchViewProps {
  videoId: string;
  currentUser: UserProfile | null;
  detailAd?: Advertisement;
  onBack: () => void;
  onSelectVideo: (video: VideoItem) => void;
  onOpenReport: (video: VideoItem) => void;
  onOpenAuth: () => void;
  onVideoUpdated: (video: VideoItem) => void;
  onToast: (message: string) => void;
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

    apiRequest<{ video: VideoItem; comments: CommentItem[]; related: VideoItem[] }>(
      `/api/videos/${videoId}`,
    )
      .then((res) => {
        if (!active) return;
        setVideo(res.video);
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

  // Access control check
  const isRestricted = Boolean(
    video &&
      video.accessRule !== 'free' &&
      currentUser?.membership !== 'vip',
  );

  // Interactive Cinema Preview timer when no external MP4 is attached yet
  const usingPreviewMode = !video?.videoUrl || streamError;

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

  // Sync genuine playback view threshold (>= 5 seconds)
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
      .catch(() => {
        // Non-blocking
      });
  }, [accumulatedPlaySec, video, viewReported, onVideoUpdated]);

  // Sync native video volume / speed
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.volume = volume;
      videoRef.current.muted = muted;
      videoRef.current.playbackRate = speed;
    }
  }, [volume, muted, speed]);

  function togglePlay() {
    if (isRestricted) return;
    if (showPreRollNotice) {
      setShowPreRollNotice(false);
    }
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
      onToast(res.favorited ? 'Saved to favorites.' : 'Removed from favorites.');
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
        <div className="h-4 w-1/3 rounded-lg bg-[#121216] animate-pulse" />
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
              <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-black">
                <img
                  src={video.thumbnailUrl}
                  alt={video.title}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-cover opacity-25 blur-sm"
                />
                <div className="relative z-10 max-w-md space-y-3">
                  <div className="w-14 h-14 mx-auto rounded-full bg-[#e5b94c]/15 border border-[#e5b94c]/40 flex items-center justify-center text-[#e5b94c]">
                    <Lock className="w-6 h-6" />
                  </div>
                  <h2 className="text-xl font-bold text-white">
                    {video.accessRule === 'membership' ? 'Members-Only Release' : 'Premium VIP Access Required'}
                  </h2>
                  <p className="text-sm text-neutral-300">
                    This title is restricted to {video.accessRule === 'membership' ? 'VIP members' : 'Premium pass holders'}. Sign in or request VIP access from an administrator to unlock playback.
                  </p>
                  <div className="flex items-center justify-center gap-3 pt-2">
                    {currentUser?.role !== 'member' && (
                      <button
                        type="button"
                        onClick={onOpenAuth}
                        className="px-5 h-11 rounded-xl bg-[#ed003b] hover:bg-[#ff1680] text-white text-sm font-semibold cursor-pointer"
                      >
                        Sign In / Register
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onBack}
                      className="px-5 h-11 rounded-xl bg-white/10 hover:bg-white/15 text-white text-sm font-medium cursor-pointer"
                    >
                      Browse Free Videos
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <>
                {!usingPreviewMode ? (
                  <video
                    ref={videoRef}
                    src={video.videoUrl}
                    poster={video.thumbnailUrl}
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
                      src={video.thumbnailUrl}
                      alt={video.title}
                      referrerPolicy="no-referrer"
                      className={`w-full h-full object-cover transition-transform duration-1000 ${
                        playing ? 'scale-110 brightness-90' : 'scale-100 brightness-75'
                      }`}
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-black/40" />
                    <div className="absolute top-4 left-4 text-[11px] font-medium px-2.5 py-1 rounded bg-black/65 text-neutral-300 border border-white/10">
                      Studio Preview Mode · Attach an authorized MP4/WebM URL in Admin for live stream
                    </div>
                  </div>
                )}

                {/* Optional non-incentivized pre-roll sponsored notice */}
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

                {/* Center Play button when paused */}
                {!playing && !showPreRollNotice && (
                  <button
                    type="button"
                    onClick={togglePlay}
                    aria-label="Play video"
                    className="absolute inset-0 m-auto w-16 h-16 rounded-full bg-[#ed003b]/95 hover:bg-[#ff1680] text-white flex items-center justify-center shadow-2xl transition-colors cursor-pointer"
                  >
                    <Play className="w-7 h-7 ml-1 fill-white" />
                  </button>
                )}

                {/* Controls Bar */}
                <div className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/95 via-black/75 to-transparent px-3 sm:px-4 pt-8 pb-3">
                  {/* Seek Bar */}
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
                          title={`Next: ${nextVideo.title}`}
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
                            <div className="grid grid-cols-4 gap-1">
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

          {/* Video Meta & Actions */}
          <div className="space-y-4">
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-400">
                <span className="text-[#ff4588] font-medium">{video.categoryName || 'Originals'}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums inline-flex items-center gap-1">
                  <Eye className="w-3.5 h-3.5" />
                  {formatCount(video.viewsCount)} views
                </span>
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

              {/* Action Bar */}
              <div className="flex flex-wrap items-center gap-2 pb-4 border-b border-white/10">
                <button
                  type="button"
                  onClick={handleLike}
                  className={`inline-flex items-center gap-2 px-4 h-10 rounded-xl text-sm font-medium border transition-colors cursor-pointer ${
                    video.likedByMe
                      ? 'bg-[#ed003b]/15 border-[#ed003b]/50 text-[#ff4588]'
                      : 'bg-[#121216] border-white/10 text-neutral-200 hover:bg-white/10'
                  }`}
                >
                  <Heart className={`w-4 h-4 ${video.likedByMe ? 'fill-[#ed003b] text-[#ed003b]' : ''}`} />
                  <span className="tabular-nums">{formatCount(video.likesCount)}</span>
                </button>

                <button
                  type="button"
                  onClick={handleFavorite}
                  className={`inline-flex items-center gap-2 px-4 h-10 rounded-xl text-sm font-medium border transition-colors cursor-pointer ${
                    video.favoritedByMe
                      ? 'bg-[#e5b94c]/15 border-[#e5b94c]/50 text-[#e5b94c]'
                      : 'bg-[#121216] border-white/10 text-neutral-200 hover:bg-white/10'
                  }`}
                >
                  <Bookmark className={`w-4 h-4 ${video.favoritedByMe ? 'fill-[#e5b94c]' : ''}`} />
                  <span>{video.favoritedByMe ? 'Saved' : 'Save'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleShare}
                  className="inline-flex items-center gap-2 px-4 h-10 rounded-xl text-sm font-medium bg-[#121216] border border-white/10 text-neutral-200 hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <Share2 className="w-4 h-4" />
                  <span>Share</span>
                </button>

                <button
                  type="button"
                  onClick={() => onOpenReport(video)}
                  className="inline-flex items-center gap-2 px-4 h-10 rounded-xl text-sm font-medium bg-[#121216] border border-white/10 text-neutral-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer ml-auto"
                >
                  <Flag className="w-4 h-4" />
                  <span>Report</span>
                </button>
              </div>
            </div>

            <div className="rounded-xl bg-[#0e0e11] border border-white/[0.06] p-4">
              <p className="text-sm text-neutral-300 leading-relaxed whitespace-pre-line">
                {video.description}
              </p>
              <p className="text-xs text-neutral-500 mt-3">
                Published by {video.uploadedBy} · Verified authorized content
              </p>
            </div>
          </div>

          {/* Adsterra Detail Slot */}
          <AdSlot ad={detailAd} />

          {/* Comments Section */}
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

                      <button
                        type="button"
                        onClick={() => setReplyTo(cmt)}
                        className="mt-2 inline-flex items-center gap-1 text-xs text-neutral-400 hover:text-[#ff4588] cursor-pointer"
                      >
                        <Reply className="w-3.5 h-3.5" />
                        Reply
                      </button>

                      {replies.length > 0 && (
                        <div className="mt-3 pl-4 border-l border-white/10 space-y-2.5">
                          {replies.map((rep) => (
                            <div key={rep.id} className="flex items-start justify-between gap-2">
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
    </div>
  );
}
