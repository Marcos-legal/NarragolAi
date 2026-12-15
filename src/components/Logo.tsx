import React from 'react';

interface LogoProps {
  compact?: boolean;
}

export const Logo: React.FC<LogoProps> = ({ compact = false }) => {
  return (
    <div className="flex items-center gap-3 select-none">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-emerald-700 shadow-lg shadow-emerald-500/20 ring-1 ring-emerald-400/40">
        <svg
          viewBox="0 0 24 24"
          className="h-5 w-5 text-zinc-950"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
          <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
          <line x1="12" x2="12" y1="19" y2="22" />
        </svg>
      </div>

      <div className="leading-tight">
        <span className="font-display text-xl font-extrabold tracking-tight text-white whitespace-nowrap">
          Narra<span className="text-emerald-400">Gol</span>{' '}
          <span className="text-amber-400">AI</span>
        </span>
        {!compact && (
          <p className="text-xs font-medium text-zinc-400">
            Sua partida. Sua torcida. Sua narração.
          </p>
        )}
      </div>
    </div>
  );
};
