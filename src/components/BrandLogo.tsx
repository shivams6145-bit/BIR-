import React from 'react';

interface BrandIconProps {
  size?: number;
  className?: string;
}

export function BrandMarkIcon({ size = 40, className = '' }: BrandIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="BIR App Icon"
    >
      <defs>
        <linearGradient id="birNavyElectric" x1="4" y1="4" x2="60" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0B132B" />
          <stop offset="52%" stopColor="#172554" />
          <stop offset="100%" stopColor="#2563EB" />
        </linearGradient>
        <linearGradient id="birArcAccent" x1="20" y1="16" x2="50" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#93C5FD" />
        </linearGradient>
      </defs>

      {/* Dark Navy to Electric Blue Precision Tile */}
      <rect x="2" y="2" width="60" height="60" rx="16" fill="url(#birNavyElectric)" />
      <rect x="3.5" y="3.5" width="57" height="57" rx="14.5" stroke="rgba(255,255,255,0.18)" strokeWidth="1" />

      {/* Geometric B-Prism Monogram */}
      <path
        d="M19 16H34.5C40.299 16 44.5 19.6 44.5 24.4C44.5 27.6 42.5 30.1 39.4 31.3C43.3 32.5 45.8 35.6 45.8 39.6C45.8 44.9 41.2 48 34.8 48H19V16Z"
        fill="rgba(255,255,255,0.08)"
        stroke="url(#birArcAccent)"
        strokeWidth="3.2"
        strokeLinejoin="round"
      />
      {/* Precision Vertical Spine & Nexus Bar */}
      <path
        d="M25.5 22.5H33.5C36.3 22.5 38.2 23.9 38.2 26.2C38.2 28.4 36.3 29.8 33.5 29.8H25.5V22.5Z"
        fill="#FFFFFF"
      />
      <path
        d="M25.5 34.6H34.4C37.4 34.6 39.5 36.1 39.5 38.6C39.5 41.1 37.4 42.6 34.4 42.6H25.5V34.6Z"
        fill="#FFFFFF"
      />
      {/* Electric Blue Core Node */}
      <circle cx="47.5" cy="17.5" r="4" fill="#3B82F6" stroke="#FFFFFF" strokeWidth="1.6" />
    </svg>
  );
}

export function HorizontalLogo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="inline-flex items-center gap-2.5 shrink-0 select-none">
      <BrandMarkIcon size={compact ? 32 : 38} />
      <div className="flex flex-col leading-none">
        <span className="font-display font-extrabold tracking-tight text-[#0B132B] dark:text-white text-base sm:text-lg whitespace-nowrap">
          BIR
        </span>
        {!compact && (
          <span className="text-[10px] font-semibold tracking-wide text-blue-600 dark:text-blue-400 whitespace-nowrap mt-0.5">
            One App. Everything You Need.
          </span>
        )}
      </div>
    </div>
  );
}
