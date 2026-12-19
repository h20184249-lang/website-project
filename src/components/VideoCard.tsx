import { useState } from 'react';
import { Crown, Eye, Heart, Lock, MessageSquare, Play } from 'lucide-react';
import type { VideoItem } from '../types';
import { formatCount, formatRelativeDate } from '../lib/format';

interface VideoCardProps {
  video: VideoItem;
  onSelect: (video: VideoItem) => void;
  compact?: boolean;
}

export function VideoCard({ video, onSelect, compact = false }: VideoCardProps) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <button
      type="button"
      onClick={() => onSelect(video)}
      className="group text-left w-full rounded-xl bg-[#0e0e11] hover:bg-[#141419] border border-white/[0.06] hover:border-white/15 overflow-hidden transition-all duration-200 cursor-pointer flex flex-col"
    >
      {/* Thumbnail */}
      <div className="relative aspect-video w-full overflow-hidden bg-[#121216]">
        {!imgFailed && video.thumbnailUrl ? (
          <img
            src={video.thumbnailUrl}
            alt={video.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-105"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#1f0a12] via-[#0e0e11] to-[#121218] text-neutral-500 p-4 text-center">
            <Play className="w-7 h-7 mb-1.5 text-[#ed003b]/80" />
            <span className="text-xs line-clamp-1">{video.title}</span>
          </div>
        )}

        {/* Measured scrim for crisp corner contrast */}
        <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/25 pointer-events-none" />

        {/* Play indicator on hover */}
        <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-200 pointer-events-none">
          <span className="flex items-center justify-center w-12 h-12 rounded-full bg-[#ed003b]/95 text-white shadow-lg">
            {video.accessRule !== 'free' ? (
              <Lock className="w-5 h-5" />
            ) : (
              <Play className="w-5 h-5 ml-0.5 fill-white" />
            )}
          </span>
        </div>

        {/* Minimal corner markers */}
        <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 text-[10px] font-semibold tracking-wide">
          {video.isHD && (
            <span className="px-1.5 py-0.5 rounded bg-black/75 text-white border border-white/15">
              HD
            </span>
          )}
          {video.isPremium && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#e5b94c]/90 text-black">
              <Crown className="w-2.5 h-2.5 fill-black" />
              VIP
            </span>
          )}
        </div>

        <span className="absolute bottom-2 right-2.5 px-1.5 py-0.5 rounded bg-black/80 text-[11px] font-mono tabular-nums text-white">
          {video.duration}
        </span>
      </div>

      {/* Card Body */}
      <div className={compact ? 'p-3' : 'p-3.5'}>
        <h3 className="text-sm font-semibold text-white line-clamp-2 leading-snug mb-1.5 group-hover:text-[#ff4588] transition-colors">
          {video.title}
        </h3>

        {/* Clean unboxed metadata with typographic separators */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-neutral-400 tabular-nums">
          <span>{video.categoryName || 'Originals'}</span>
          <span aria-hidden="true">·</span>
          <span>{formatRelativeDate(video.uploadDate)}</span>
          {(video.partsCount || 0) > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[#ff4588] font-medium">{video.partsCount} parts</span>
            </>
          )}
        </div>

        <div className="flex items-center gap-3 mt-2 pt-2 border-t border-white/[0.06] text-[11px] text-neutral-400 tabular-nums">
          <span className="inline-flex items-center gap-1">
            <Eye className="w-3.5 h-3.5" />
            {formatCount(video.viewsCount)}
          </span>
          <span className="inline-flex items-center gap-1">
            <Heart className={`w-3.5 h-3.5 ${video.likedByMe ? 'text-[#ed003b] fill-[#ed003b]' : ''}`} />
            {formatCount(video.likesCount)}
          </span>
          <span className="inline-flex items-center gap-1">
            <MessageSquare className="w-3.5 h-3.5" />
            {formatCount(video.commentsCount)}
          </span>
        </div>
      </div>
    </button>
  );
}
