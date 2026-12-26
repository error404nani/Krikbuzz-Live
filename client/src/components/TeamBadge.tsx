import React from 'react';

interface TeamBadgeProps {
  short: string;
  color: string;
  size?: 'sm' | 'md' | 'lg';
}

export const TeamBadge: React.FC<TeamBadgeProps> = ({ short, color, size = 'md' }) => {
  const dims =
    size === 'sm' ? 'h-8 w-8 text-[10px]' : size === 'lg' ? 'h-12 w-12 text-xs' : 'h-10 w-10 text-[11px]';

  const isMmv = short.toUpperCase() === 'MMV';

  return (
    <div
      className={`relative shrink-0 rounded-xl flex items-center justify-center font-extrabold tracking-wider select-none overflow-hidden shadow-lg ${dims}`}
      style={{
        background: `linear-gradient(135deg, ${color}26 0%, #0f172a 100%)`,
        border: `1.5px solid ${color}77`,
        boxShadow: `0 0 18px -6px ${color}99`,
      }}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 40 40"
        className="absolute inset-0 w-full h-full opacity-35"
        fill="none"
      >
        {isMmv ? (
          <>
            <path d="M4 32L20 6L36 32H4Z" stroke={color} strokeWidth="1.5" />
            <circle cx="20" cy="23" r="5" fill={color} fillOpacity="0.45" />
          </>
        ) : (
          <>
            <polygon points="20,4 35,14 30,34 10,34 5,14" stroke={color} strokeWidth="1.5" />
            <path d="M14 20H26M20 13V27" stroke="#FACC15" strokeWidth="1.5" />
          </>
        )}
      </svg>
      <span className="relative z-10 text-white drop-shadow">{short}</span>
    </div>
  );
};
