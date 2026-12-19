import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Crown, Lock, Play } from 'lucide-react';
import type { VideoItem } from '../types';
import { formatCount, formatRelativeDate } from '../lib/format';

interface HeroSliderProps {
  videos: VideoItem[];
  onPlay: (video: VideoItem) => void;
}

export function HeroSlider({ videos, onPlay }: HeroSliderProps) {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (videos.length <= 1) return;
    const timer = window.setInterval(() => {
      setIndex((prev) => (prev + 1) % videos.length);
    }, 6500);
    return () => window.clearInterval(timer);
  }, [videos.length]);

  useEffect(() => {
    if (index >= videos.length) setIndex(0);
  }, [index, videos.length]);

  if (!videos.length) return null;
  const current = videos[index] || videos[0];

  const handlePrev = () => setIndex((prev) => (prev - 1 + videos.length) % videos.length);
  const handleNext = () => setIndex((prev) => (prev + 1) % videos.length);

  return (
    <section
      aria-label="Featured videos"
      className="relative w-full overflow-hidden rounded-2xl border border-white/10 bg-[#0b0b0e] aspect-[16/10] sm:aspect-[16/8] lg:aspect-[21/9]"
    >
      {/* Background image */}
      <img
        key={current.id}
        src={current.thumbnailUrl}
        alt={current.title}
        referrerPolicy="no-referrer"
        className="absolute inset-0 w-full h-full object-cover transition-opacity duration-500"
      />

      {/* Measured contrast scrim */}
      <div className="absolute inset-0 bg-gradient-to-r from-[#050505]/95 via-[#050505]/65 to-transparent" />
      <div className="absolute inset-0 bg-gradient-to-t from-[#050505] via-transparent to-[#050505]/30" />

      {/* Content overlay */}
      <div className="relative z-10 h-full flex flex-col justify-end p-5 sm:p-8 lg:p-10 max-w-2xl">
        <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-300 mb-2">
          <span className="font-semibold text-[#ff1680]">Featured</span>
          <span aria-hidden="true">·</span>
          <span>{current.categoryName || 'Originals'}</span>
          {current.isHD && (
            <>
              <span aria-hidden="true">·</span>
              <span>HD</span>
            </>
          )}
          {current.isPremium && (
            <>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 text-[#e5b94c]">
                <Crown className="w-3 h-3" />
                Premium
              </span>
            </>
          )}
        </div>

        <h1
          className="text-2xl sm:text-3xl lg:text-4xl font-bold text-white leading-tight mb-2.5"
          style={{ textWrap: 'balance' }}
        >
          {current.title}
        </h1>

        <p className="hidden sm:block text-sm text-neutral-300 line-clamp-2 max-w-xl mb-5">
          {current.description}
        </p>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => onPlay(current)}
            className="inline-flex items-center gap-2 h-11 px-5 rounded-xl bg-[#ed003b] hover:bg-[#ff1680] text-white font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
          >
            {current.accessRule !== 'free' ? (
              <Lock className="w-4 h-4" />
            ) : (
              <Play className="w-4 h-4 fill-white" />
            )}
            {current.accessRule !== 'free' ? 'View Access Options' : 'Watch Now'}
          </button>

          <span className="text-xs text-neutral-400 tabular-nums">
            {current.duration} · {formatCount(current.viewsCount)} views · {formatRelativeDate(current.uploadDate)}
          </span>
        </div>
      </div>

      {/* Controls */}
      {videos.length > 1 && (
        <>
          <div className="hidden sm:flex items-center gap-2 absolute bottom-6 right-6 z-10">
            <button
              type="button"
              onClick={handlePrev}
              aria-label="Previous featured video"
              className="w-10 h-10 rounded-full bg-black/60 hover:bg-black/90 border border-white/15 flex items-center justify-center text-white transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={handleNext}
              aria-label="Next featured video"
              className="w-10 h-10 rounded-full bg-black/60 hover:bg-black/90 border border-white/15 flex items-center justify-center text-white transition-colors cursor-pointer"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>

          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1.5">
            {videos.map((v, i) => (
              <button
                key={v.id}
                type="button"
                aria-label={`Show slide ${i + 1}: ${v.title}`}
                onClick={() => setIndex(i)}
                className={`h-1.5 rounded-full transition-all cursor-pointer ${
                  i === index ? 'w-6 bg-[#ed003b]' : 'w-2 bg-white/35 hover:bg-white/60'
                }`}
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
