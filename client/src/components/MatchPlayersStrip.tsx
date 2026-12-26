import React from 'react';
import { motion } from 'framer-motion';
import { Crosshair, Flame, Users } from 'lucide-react';
import type { MatchSnapshot } from '../types';

interface MatchPlayersStripProps {
  match: MatchSnapshot;
}

function pillStyle(pill: string) {
  if (pill === 'W') return 'bg-crimson-wicket text-white border-red-400/70 shadow-sm shadow-red-500/40';
  if (pill === '6') return 'bg-cyan-electric/25 text-cyan-200 border-cyan-electric/60';
  if (pill === '4') return 'bg-gold-boundary/25 text-amber-200 border-gold-boundary/60';
  if (pill.startsWith('Wd') || pill.startsWith('Nb'))
    return 'bg-purple-500/20 text-purple-200 border-purple-400/40';
  if (pill === '•') return 'bg-white/5 text-slate-400 border-white/10';
  return 'bg-emerald-live/15 text-emerald-200 border-emerald-live/35';
}

export const MatchPlayersStrip: React.FC<MatchPlayersStripProps> = ({ match }) => {
  const sb = match.scoreboard;
  const maxBalls = sb.oversLimit * 6;
  const progressPct = Math.min(100, Math.round((sb.legalBalls / Math.max(1, maxBalls)) * 100));

  return (
    <section aria-label="Current players and over progress" className="space-y-3">
      {/* Batters & Bowler Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-1 gap-3">
        {/* Current Batters Card */}
        <div className="glass-card glass-card-hover rounded-2xl p-3.5 md:col-span-2 lg:col-span-1">
          <div className="flex items-center justify-between mb-2.5">
            <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider font-bold text-slate-400">
              <Flame className="w-3.5 h-3.5 text-lime-electric" />
              <span>At the Crease</span>
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
              <Users className="w-3.5 h-3.5 text-cyan-electric" />
              <span>
                P&apos;ship:{' '}
                <strong className="font-score text-white">
                  {sb.partnership.runs} ({sb.partnership.balls})
                </strong>
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {[sb.striker, sb.nonStriker].map((batter, idx) => (
              <div
                key={batter.name}
                className={`rounded-xl px-3 py-2.5 border transition-colors ${
                  idx === 0
                    ? 'bg-lime-electric/[0.06] border-lime-electric/30'
                    : 'bg-white/[0.025] border-white/8'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-bold text-sm text-white truncate">
                      {batter.name}
                      {idx === 0 && <span className="text-lime-electric ml-0.5">*</span>}
                    </span>
                    {idx === 0 && (
                      <span className="text-[9px] uppercase font-bold px-1.5 py-0.5 rounded bg-lime-electric/20 text-lime-electric shrink-0">
                        Strike
                      </span>
                    )}
                  </div>
                  <div className="font-score text-base font-bold text-white shrink-0 whitespace-nowrap">
                    {batter.runs}
                    <span className="text-xs text-slate-400 font-medium ml-0.5">({batter.balls})</span>
                  </div>
                </div>
                <div className="mt-1.5 flex items-center gap-3 text-[11px] text-slate-400 font-score whitespace-nowrap">
                  <span>4s: <strong className="text-amber-300">{batter.fours}</strong></span>
                  <span>6s: <strong className="text-cyan-300">{batter.sixes}</strong></span>
                  <span className="ml-auto">SR: <strong className="text-slate-200">{(Number(batter.strikeRate) || 0).toFixed(1)}</strong></span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Current Bowler Card */}
        <div className="glass-card glass-card-hover rounded-2xl p-3.5">
          <div className="flex items-center justify-between mb-2.5">
            <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider font-bold text-slate-400">
              <Crosshair className="w-3.5 h-3.5 text-crimson-wicket" />
              <span>Bowling</span>
            </div>
            <span className="font-score text-[11px] text-slate-400">Over {sb.activeOver}</span>
          </div>
          <div className="rounded-xl px-3 py-2.5 bg-white/[0.025] border border-white/8">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-sm text-white truncate">{sb.bowler.name}</span>
              <span className="font-score text-base font-bold text-cyan-electric">
                {sb.bowler.wickets}-{sb.bowler.runs}
              </span>
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400 font-score">
              <span>Ov: <strong className="text-slate-200">{sb.bowler.overs}</strong></span>
              <span>Dot: <strong className="text-slate-200">{sb.bowler.dots}</strong></span>
              <span>Econ: <strong className="text-emerald-300">{(Number(sb.bowler?.economy) || 0).toFixed(2)}</strong></span>
            </div>
          </div>
        </div>
      </div>

      {/* Current Over Ball Pills + Innings Progress */}
      <div className="glass-card rounded-2xl px-3.5 sm:px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 overflow-x-auto pb-0.5 sm:pb-0">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 shrink-0 mr-1">
            This Over
          </span>
          {sb.currentOverPills.length === 0 ? (
            <span className="text-xs text-slate-500 italic">Waiting for first delivery...</span>
          ) : (
            sb.currentOverPills.map((pill, i) => (
              <motion.span
                key={`${sb.activeOver}-${i}-${pill}`}
                initial={{ scale: 0.5, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: 'spring', stiffness: 450, damping: 22 }}
                className={`h-7 min-w-[28px] px-1.5 rounded-full border text-[11px] font-score font-bold flex items-center justify-center shrink-0 ${pillStyle(
                  pill
                )}`}
              >
                {pill}
              </motion.span>
            ))
          )}
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <div className="text-[11px] text-slate-400 font-score">
            Extras <strong className="text-slate-200">{sb.extras}</strong>
          </div>
          <div className="h-3.5 w-px bg-white/10" />
          <div className="w-24 sm:w-28">
            <div className="flex justify-between text-[10px] text-slate-400 mb-0.5 font-score">
              <span>{sb.overs} ov</span>
              <span>{progressPct}%</span>
            </div>
            <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
              <motion.div
                className="h-full rounded-full bg-gradient-to-r from-emerald-live via-lime-electric to-cyan-electric"
                animate={{ width: `${progressPct}%` }}
                transition={{ duration: 0.4 }}
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
