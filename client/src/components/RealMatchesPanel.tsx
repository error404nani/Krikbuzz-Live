import React, { useCallback, useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeft,
  CalendarClock,
  Globe,
  MapPin,
  RefreshCw,
  Trophy,
  X,
  AlertCircle,
} from 'lucide-react';
import { api, ApiError } from '../api';
import type {
  RealFixtureScorecard,
  RealFixtureSummary,
  RealFixturesResponse,
  RealTeam,
} from '../types';

interface RealMatchesModalProps {
  open: boolean;
  onClose: () => void;
}

const RealLogo: React.FC<{ team: RealTeam; size?: 'sm' | 'md' }> = ({ team, size = 'md' }) => {
  const dims = size === 'sm' ? 'h-7 w-7 text-[9px]' : 'h-9 w-9 text-[10px]';
  if (team.imagePath && !team.imagePath.includes('placeholder')) {
    return (
      <img
        src={team.imagePath}
        alt={team.name}
        className={`${dims} rounded-lg object-contain bg-white/5 border border-white/10 p-0.5 shrink-0`}
        loading="lazy"
      />
    );
  }
  return (
    <div
      className={`${dims} rounded-lg bg-white/10 border border-white/15 font-extrabold text-slate-200 flex items-center justify-center shrink-0`}
    >
      {team.code.slice(0, 3)}
    </div>
  );
};

function formatDateTime(iso: string | null) {
  if (!iso) return 'Schedule TBC';
  try {
    return new Date(iso).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export const RealMatchesModal: React.FC<RealMatchesModalProps> = ({ open, onClose }) => {
  const [data, setData] = useState<RealFixturesResponse | null>(null);
  const [tab, setTab] = useState<'live' | 'recent' | 'upcoming'>('recent');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [scorecard, setScorecard] = useState<RealFixtureScorecard | null>(null);
  const [scorecardLoading, setScorecardLoading] = useState(false);
  const [activeInningIdx, setActiveInningIdx] = useState(0);

  const loadFixtures = useCallback(async (force = false) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getRealFixtures(force);
      setData(res);
      if (res.live.length > 0 && !force) {
        setTab('live');
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to reach live cricket API.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open && !data && !loading) {
      loadFixtures(false);
    }
  }, [open, data, loading, loadFixtures]);

  const openScorecard = async (fixtureId: number) => {
    setSelectedId(fixtureId);
    setScorecard(null);
    setActiveInningIdx(0);
    setScorecardLoading(true);
    try {
      const res = await api.getRealScorecard(fixtureId);
      setScorecard(res.fixture);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load scorecard.');
    } finally {
      setScorecardLoading(false);
    }
  };

  const list: RealFixtureSummary[] =
    tab === 'live' ? data?.live || [] : tab === 'recent' ? data?.recent || [] : data?.upcoming || [];

  const currentInning = scorecard?.innings?.[activeInningIdx] || scorecard?.innings?.[0] || null;

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/75 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Real Cricket Matches from Sportmonks API"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            className="glass-card rounded-2xl border border-white/15 w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden"
          >
            {/* Header */}
            <div className="px-4 sm:px-5 py-3.5 border-b border-white/10 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                {selectedId !== null && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedId(null);
                      setScorecard(null);
                    }}
                    className="p-1.5 rounded-lg bg-white/5 border border-white/10 text-slate-300 hover:text-white transition-colors"
                    aria-label="Back to fixtures"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                )}
                <Globe className="w-4 h-4 text-cyan-electric shrink-0" />
                <div className="min-w-0">
                  <h2 className="text-sm sm:text-base font-extrabold text-white truncate">
                    {scorecard
                      ? `${scorecard.localTeam.name} vs ${scorecard.visitorTeam.name}`
                      : 'Live & Upcoming Fixtures'}
                  </h2>
                  <p className="text-[11px] text-slate-400 truncate">
                    {data?.leagues?.map((l) => l.code).join(' · ') || 'T20I · BBL · T20C'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    selectedId !== null ? openScorecard(selectedId) : loadFixtures(true)
                  }
                  disabled={loading || scorecardLoading}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/10 text-xs font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${(loading || scorecardLoading) ? 'animate-spin' : ''}`} />
                  <span className="hidden sm:inline">Refresh</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close modal"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {error && (
                <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-crimson-wicket/15 border border-crimson-wicket/40 text-red-200 text-xs">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {/* SCORECARD VIEW */}
              {selectedId !== null ? (
                scorecardLoading && !scorecard ? (
                  <div className="space-y-3 py-8 text-center text-xs text-slate-400">
                    <RefreshCw className="w-6 h-6 animate-spin mx-auto text-cyan-electric" />
                    <p>Fetching official match scorecard...</p>
                  </div>
                ) : scorecard ? (
                  <div className="space-y-4">
                    {/* Match banner */}
                    <div className="rounded-xl p-4 bg-white/[0.03] border border-white/10 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-cyan-electric/15 text-cyan-300 border border-cyan-electric/30">
                          {scorecard.league.name} • {scorecard.status}
                        </span>
                        <span className="text-slate-400 flex items-center gap-1">
                          <MapPin className="w-3 h-3" />
                          {scorecard.venue ? `${scorecard.venue.name}, ${scorecard.venue.city}` : 'Venue TBC'}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        {[scorecard.localTeam, scorecard.visitorTeam].map((team) => {
                          const run = scorecard.runs.find((r) => r.teamId === team.id);
                          return (
                            <div key={team.name} className="flex items-center justify-between gap-2 bg-obsidian/50 rounded-xl px-3 py-2 border border-white/8">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <RealLogo team={team} />
                                <span className="font-bold text-sm text-white truncate">{team.name}</span>
                              </div>
                              <div className="font-score text-sm font-bold text-lime-electric shrink-0">
                                {run ? `${run.score}/${run.wickets} (${run.overs})` : '—'}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      {(scorecard.note || scorecard.tossWon) && (
                        <div className="text-xs text-amber-300 pt-1">
                          {scorecard.note || `Toss: ${scorecard.tossWon} elected to ${scorecard.elected || 'play'}`}
                        </div>
                      )}
                    </div>

                    {/* Innings switcher */}
                    {scorecard.innings.length > 0 ? (
                      <>
                        <div className="flex gap-2">
                          {scorecard.innings.map((inn, idx) => (
                            <button
                              key={inn.code}
                              type="button"
                              onClick={() => setActiveInningIdx(idx)}
                              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                                activeInningIdx === idx
                                  ? 'bg-lime-electric text-obsidian border-lime-electric'
                                  : 'bg-white/5 text-slate-300 border-white/10 hover:bg-white/10'
                              }`}
                            >
                              {inn.teamCode} {inn.score}/{inn.wickets} ({inn.overs})
                            </button>
                          ))}
                        </div>

                        {currentInning && (
                          <div className="space-y-4">
                            {/* Batting Table */}
                            <div className="rounded-xl border border-white/10 overflow-hidden">
                              <div className="bg-white/[0.04] px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-slate-300">
                                {currentInning.teamName} — Batting
                              </div>
                              <div className="overflow-x-auto">
                                <table className="w-full text-xs">
                                  <thead className="text-[10px] uppercase text-slate-400 border-b border-white/10 bg-obsidian/50">
                                    <tr>
                                      <th className="text-left px-3 py-2">Batter</th>
                                      <th className="text-right px-2 py-2">R</th>
                                      <th className="text-right px-2 py-2">B</th>
                                      <th className="text-right px-2 py-2">4s</th>
                                      <th className="text-right px-2 py-2">6s</th>
                                      <th className="text-right px-3 py-2">SR</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-white/[0.06]">
                                    {currentInning.batters.map((b) => (
                                      <tr key={b.id} className="hover:bg-white/[0.02]">
                                        <td className="px-3 py-2 font-semibold text-white">
                                          {b.name}
                                          {!b.out && <span className="text-lime-electric ml-1">*</span>}
                                        </td>
                                        <td className="text-right px-2 py-2 font-score font-bold text-white">{b.runs}</td>
                                        <td className="text-right px-2 py-2 font-score text-slate-400">{b.balls}</td>
                                        <td className="text-right px-2 py-2 font-score text-amber-300">{b.fours}</td>
                                        <td className="text-right px-2 py-2 font-score text-cyan-300">{b.sixes}</td>
                                        <td className="text-right px-3 py-2 font-score text-slate-300">{(Number(b.strikeRate) || 0).toFixed(1)}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>

                            {/* Bowling Table */}
                            {currentInning.bowlers.length > 0 && (
                              <div className="rounded-xl border border-white/10 overflow-hidden">
                                <div className="bg-white/[0.04] px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-slate-300">
                                  Bowling
                                </div>
                                <div className="overflow-x-auto">
                                  <table className="w-full text-xs">
                                    <thead className="text-[10px] uppercase text-slate-400 border-b border-white/10 bg-obsidian/50">
                                      <tr>
                                        <th className="text-left px-3 py-2">Bowler</th>
                                        <th className="text-right px-2 py-2">O</th>
                                        <th className="text-right px-2 py-2">M</th>
                                        <th className="text-right px-2 py-2">R</th>
                                        <th className="text-right px-2 py-2">W</th>
                                        <th className="text-right px-3 py-2">Econ</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-white/[0.06]">
                                      {currentInning.bowlers.map((bw) => (
                                        <tr key={bw.id} className="hover:bg-white/[0.02]">
                                          <td className="px-3 py-2 font-semibold text-white">{bw.name}</td>
                                          <td className="text-right px-2 py-2 font-score text-slate-300">{bw.overs}</td>
                                          <td className="text-right px-2 py-2 font-score text-slate-400">{bw.maidens}</td>
                                          <td className="text-right px-2 py-2 font-score text-slate-200">{bw.runs}</td>
                                          <td className="text-right px-2 py-2 font-score font-bold text-cyan-electric">{bw.wickets}</td>
                                          <td className="text-right px-3 py-2 font-score text-emerald-300">{(Number(bw.economy) || 0).toFixed(2)}</td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="py-10 text-center text-xs text-slate-400">
                        Match has not started yet — scorecard will populate once play begins.
                      </div>
                    )}
                  </div>
                ) : null
              ) : (
                /* FIXTURES LIST VIEW */
                <>
                  <div className="flex items-center gap-2">
                    {(
                      [
                        { id: 'live', label: `Live (${data?.live.length ?? 0})` },
                        { id: 'recent', label: `Recent (${data?.recent.length ?? 0})` },
                        { id: 'upcoming', label: `Upcoming (${data?.upcoming.length ?? 0})` },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setTab(t.id)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                          tab === t.id
                            ? 'bg-lime-electric text-obsidian border-lime-electric'
                            : 'bg-white/5 text-slate-300 border-white/10 hover:bg-white/10'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  {loading && !data ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {[1, 2, 3, 4].map((n) => (
                        <div key={n} className="animate-pulse h-28 rounded-xl bg-white/[0.04]" />
                      ))}
                    </div>
                  ) : list.length === 0 ? (
                    <div className="py-12 text-center text-slate-400 text-xs space-y-2">
                      <CalendarClock className="w-7 h-7 mx-auto opacity-40" />
                      <p>
                        {tab === 'live'
                          ? 'No international/BBL matches are live at this exact moment. Check Recent or Upcoming!'
                          : 'No fixtures available in this category.'}
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {list.map((fx) => {
                        const r1 = fx.runs.find((r) => r.teamId === fx.localTeam.id);
                        const r2 = fx.runs.find((r) => r.teamId === fx.visitorTeam.id);
                        return (
                          <button
                            key={fx.id}
                            type="button"
                            onClick={() => openScorecard(fx.id)}
                            className="text-left rounded-xl p-3.5 bg-white/[0.03] border border-white/10 hover:border-lime-electric/50 hover:bg-white/[0.05] transition-all space-y-2.5 group"
                          >
                            <div className="flex items-center justify-between gap-2 text-[10px]">
                              <span className="font-bold uppercase tracking-wider text-cyan-300 truncate">
                                {fx.league.name}
                              </span>
                              <span
                                className={`font-bold px-1.5 py-0.5 rounded shrink-0 ${
                                  fx.isLive
                                    ? 'bg-emerald-live/20 text-emerald-300 border border-emerald-live/40'
                                    : 'bg-white/10 text-slate-300'
                                }`}
                              >
                                {fx.isLive ? 'LIVE' : fx.status}
                              </span>
                            </div>

                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <RealLogo team={fx.localTeam} size="sm" />
                                  <span className="text-xs font-bold text-white truncate">
                                    {fx.localTeam.name}
                                  </span>
                                </div>
                                <span className="font-score text-xs font-bold text-lime-electric shrink-0">
                                  {r1 ? `${r1.score}/${r1.wickets} (${r1.overs})` : ''}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <RealLogo team={fx.visitorTeam} size="sm" />
                                  <span className="text-xs font-bold text-white truncate">
                                    {fx.visitorTeam.name}
                                  </span>
                                </div>
                                <span className="font-score text-xs font-bold text-lime-electric shrink-0">
                                  {r2 ? `${r2.score}/${r2.wickets} (${r2.overs})` : ''}
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.06] text-[10px]">
                              <span className="text-amber-300 truncate flex items-center gap-1">
                                {fx.note ? (
                                  <>
                                    <Trophy className="w-3 h-3 shrink-0" />
                                    {fx.note}
                                  </>
                                ) : (
                                  formatDateTime(fx.startingAt)
                                )}
                              </span>
                              <span className="text-slate-400 group-hover:text-lime-electric font-semibold shrink-0">
                                Scorecard →
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
