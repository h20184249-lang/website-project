interface BrandMarkProps {
  compact?: boolean;
  className?: string;
}

export function BrandMark({ compact = false, className = '' }: BrandMarkProps) {
  return (
    <span className={`inline-flex items-center gap-2 whitespace-nowrap shrink-0 select-none ${className}`}>
      <svg
        width={compact ? 22 : 26}
        height={compact ? 18 : 22}
        viewBox="0 0 32 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <path
          d="M3 19L1 6L9.5 12L16 3L22.5 12L31 6L29 19H3Z"
          fill="url(#crownGold)"
          stroke="#f5d47a"
          strokeWidth="1"
          strokeLinejoin="round"
        />
        <rect x="4" y="20.5" width="24" height="2.2" rx="1.1" fill="#e5b94c" />
        <circle cx="16" cy="2.5" r="1.6" fill="#ffdf8a" />
        <defs>
          <linearGradient id="crownGold" x1="1" y1="3" x2="31" y2="20" gradientUnits="userSpaceOnUse">
            <stop stopColor="#f9e08e" />
            <stop offset="0.5" stopColor="#e5b94c" />
            <stop offset="1" stopColor="#b88928" />
          </linearGradient>
        </defs>
      </svg>
      <span
        className={`font-bold tracking-[0.06em] text-white ${
          compact ? 'text-[13px]' : 'text-[15px] sm:text-base'
        }`}
        style={{ fontFamily: 'var(--font-display)' }}
      >
        POM POM{' '}
        <span className="text-[#ed003b]">GROUP</span>
      </span>
    </span>
  );
}
