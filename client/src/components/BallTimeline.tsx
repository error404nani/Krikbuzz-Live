import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronDown, ChevronUp, Sparkles, Radio } from 'lucide-react';
import type { BallEvent, InningsSummary } from '../types';

interface BallTimelineProps {
  balls: BallEvent[];
  summaries: InningsSummary[];
  loading: boolean;
}

function getBallBadge(ball: BallEvent) {
  if (ball.wicket) {
    return {
      label: 'W',
      className: 'bg-crimson-wicket text-white border-red-400/80 shadow-md shadow-crimson-wicket/40',
    };
  }
  if (ball.extraType === 'wide') {
    return {
      label: ball.totalRuns > 1 ? `Wd+${ball.totalRuns - 1}` : 'Wd',
      className: 'bg-purple-500/25 text-purple-200 border-purple-400/50',
    };
  }
  if (ball.extraType === 'noball') {
    return {
      label: ball.runs > 0 ? `Nb+${ball.runs}` : 'Nb',
      className: 'bg-purple-500/25 text-purple-200 border-purple-400/50',
    };
  }
  if (ball.runs === 6) {
    return {
      label: '6',
      className: 'bg-cyan-electric/25 text-cyan-200 border-cyan-electric/70 shadow-md shadow-cyan-electric/30',
    };
  }
  if (ball.runs === 4) {
    return {
      label: '4',
      className: 'bg-gold-boundary/25 text-amber-200 border-gold-boundary/70 shadow-md shadow-gold-boundary/30',
    };
  }
  if (ball.runs === 0) {
    return {
      label: '•',
      className: 'bg-white/5 text-slate-400 border-white/10',
    };
  }
  return {
    label: String(ball.runs),
    className: 'bg-emerald-live/15 text-emerald-200 border-emerald-live/40',
  };
}

export const BallTimeline: React.FC<BallTimelineProps> = ({ balls, summaries, loading }) => {
  const [expandedSummary, setExpandedSummary] = useState<number | null>(null);

  // Reverse chronological (latest ball first)
  const ordered = [...balls].reverse();

  return (
    <div className="glass-card rounded-2xl p-4 flex flex-col">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <Radio className="w-4 h-4 text-emerald-live animate-pulse" />
          <h2 className="text-sm sm:text-base font-bold text-white">Ball-by-Ball Commentary</h2>
        </div>
        <span className="font-score text-[11px] text-slate-400">
          {balls.length} deliveries
        </span>
      </div>

      {/* Collapsible AI Innings Summary Cards */}
      {summaries.length > 0 && (
        <div className="space-y-2 mb-3">
          {summaries.map((sum) => {
            const isOpen = expandedSummary === sum.innings || expandedSummary === null;
            return (
              <div
                key={sum.innings}
                className="rounded-xl border border-lime-electric/25 bg-gradient-to-r from-lime-electric/[0.08] via-cyan-electric/[0.05] to-transparent overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() =>
                    setExpandedSummary(isOpen && expandedSummary !== null ? -1 : sum.innings)
                  }
                  className="w-full flex items-center justify-between px-3 py-2 text-left"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Sparkles className="w-3.5 h-3.5 text-lime-electric shrink-0" />
                    <span className="text-xs font-bold text-lime-electric truncate">
                      AI Innings {sum.innings} Summary — {sum.battingTeam} {sum.scoreLine}
                    </span>
                  </div>
                  {isOpen ? (
                    <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                  )}
                </button>
                {isOpen && (
                  <ul className="px-3 pb-2.5 space-y-1 text-xs text-slate-200 list-disc list-inside">
                    {sum.highlights.map((h, i) => (
                      <li key={i} className="leading-relaxed">
                        {h}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Loading skeleton */}
      {loading && balls.length === 0 ? (
        <div className="space-y-2.5">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="animate-pulse flex items-start gap-3 p-3 rounded-xl bg-white/[0.03]">
              <div className="h-9 w-9 rounded-xl bg-white/10 shrink-0" />
              <div className="flex-1 space-y-2">
                <div className="h-3 w-1/3 bg-white/10 rounded" />
                <div className="h-3 w-5/6 bg-white/5 rounded" />
              </div>
            </div>
          ))}
        </div>
      ) : ordered.length === 0 ? (
        <div className="py-10 text-center text-slate-400 text-sm">
          Waiting for the first delivery to be bowled...
        </div>
      ) : (
        <div className="space-y-2 max-h-[560px] overflow-y-auto pr-1" role="log" aria-live="polite">
          <AnimatePresence initial={false}>
            {ordered.map((ball) => {
              const badge = getBallBadge(ball);
              const overDisplay = `${ball.over - 1}.${ball.ballInOver}`;
              const isOverEnd = ball.isLegal && ball.ballInOver === 6;
              return (
                <motion.article
                  key={`${ball.matchEpoch}-${ball.seq}`}
                  layout
                  initial={{ opacity: 0, y: -14, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{ type: 'spring', stiffness: 360, damping: 28 }}
                  className={`rounded-xl p-3 border transition-colors ${
                    ball.wicket
                      ? 'bg-crimson-wicket/[0.1] border-crimson-wicket/35'
                      : ball.runs === 6
                        ? 'bg-cyan-electric/[0.08] border-cyan-electric/30'
                        : ball.runs === 4
                          ? 'bg-gold-boundary/[0.08] border-gold-boundary/30'
                          : 'bg-white/[0.025] border-white/[0.06] hover:border-white/15'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={`h-9 min-w-[36px] px-1.5 rounded-xl border font-score font-bold text-xs flex items-center justify-center shrink-0 ${badge.className}`}
                    >
                      {badge.label}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-score font-bold text-lime-electric">
                            {overDisplay}
                          </span>
                          <span className="text-slate-300 font-semibold truncate">
                            {ball.bowler} to {ball.batsman}
                          </span>
                          {isOverEnd && (
                            <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-live/20 text-emerald-300 border border-emerald-live/30">
                              End of Over {ball.over}
                            </span>
                          )}
                        </div>
                      </div>
                      <p className="text-xs sm:text-[13px] text-slate-200 leading-relaxed">
                        {ball.commentary || (
                          <span className="inline-flex items-center gap-1.5 text-slate-400 italic">
                            <Sparkles className="w-3 h-3 animate-pulse text-cyan-electric" />
                            {ball.wicket
                              ? `Wicket! ${ball.dismissedBatter || ball.batsman} (${ball.wicketType}) off ${ball.bowler}.`
                              : `Generating AI commentary...`}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                </motion.article>
              );
            })}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
};
