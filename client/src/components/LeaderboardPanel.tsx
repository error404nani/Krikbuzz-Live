import React from 'react';
import { motion } from 'framer-motion';
import { Award, Trophy } from 'lucide-react';
import type { LeaderboardEntry, User } from '../types';

interface LeaderboardPanelProps {
  entries: LeaderboardEntry[];
  currentUser: User | null;
  loading: boolean;
}

function rankBadge(rank: number) {
  if (rank === 1) return 'bg-gradient-to-br from-amber-300 to-amber-500 text-obsidian shadow-amber-400/30';
  if (rank === 2) return 'bg-gradient-to-br from-slate-200 to-slate-400 text-obsidian';
  if (rank === 3) return 'bg-gradient-to-br from-orange-300 to-orange-600 text-obsidian';
  return 'bg-white/10 text-slate-300';
}

export const LeaderboardPanel: React.FC<LeaderboardPanelProps> = ({
  entries,
  currentUser,
  loading,
}) => {
  return (
    <div className="glass-card rounded-2xl p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Trophy className="w-4 h-4 text-gold-boundary" />
          <h2 className="text-sm sm:text-base font-bold text-white">Live Leaderboard</h2>
        </div>
        <span className="text-[11px] text-slate-400 font-medium">Top Predictors</span>
      </div>

      {loading && entries.length === 0 ? (
        <div className="space-y-2">
          {[1, 2, 3].map((n) => (
            <div key={n} className="animate-pulse h-11 rounded-xl bg-white/[0.04]" />
          ))}
        </div>
      ) : entries.length === 0 ? (
        <div className="py-8 text-center text-xs text-slate-400">
          No predictions scored yet. Lock your pick to claim #1!
        </div>
      ) : (
        <div className="space-y-1.5 max-h-[340px] overflow-y-auto pr-1">
          {entries.map((entry) => {
            const isMe = currentUser?.id === entry.userId;
            return (
              <motion.div
                key={entry.userId}
                layout
                className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border transition-colors ${
                  isMe
                    ? 'bg-lime-electric/10 border-lime-electric/40'
                    : 'bg-white/[0.025] border-white/[0.06]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`h-6 w-6 rounded-full font-score text-[11px] font-extrabold flex items-center justify-center shrink-0 shadow ${rankBadge(
                      entry.rank
                    )}`}
                  >
                    {entry.rank <= 3 ? entry.rank : entry.rank}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white truncate flex items-center gap-1.5">
                      <span>{entry.name}</span>
                      {isMe && (
                        <span className="text-[9px] uppercase px-1 py-0.5 rounded bg-lime-electric/25 text-lime-electric font-bold">
                          You
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-slate-400 font-score">
                      {entry.exactHits} exact · {entry.adjacentHits} near · {entry.predictionsCount} picks
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {entry.rank === 1 && entry.points > 0 && (
                    <Award className="w-3.5 h-3.5 text-amber-300" />
                  )}
                  <span className="font-score text-sm font-extrabold text-lime-electric">
                    {entry.points}
                  </span>
                  <span className="text-[10px] text-slate-400">pts</span>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}
    </div>
  );
};
