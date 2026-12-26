import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Bell,
  BellOff,
  Globe,
  LogOut,
  Radio,
  RefreshCw,
  Shield,
  User as UserIcon,
  WifiOff,
  Zap,
} from 'lucide-react';
import type { BallEvent, ConnectionState, MatchSnapshot, User } from '../types';
import { TeamBadge } from './TeamBadge';

interface BroadcastHeaderProps {
  match: MatchSnapshot;
  connectionState: ConnectionState;
  latencyMs: number | null;
  syncedMissed: number;
  lastEvent: BallEvent | null;
  user: User | null;
  wicketAlertsEnabled: boolean;
  wicketAlertsSupported: boolean;
  onToggleWicketAlerts: () => void;
  onOpenAuth: () => void;
  onOpenRealMatches: () => void;
  onLogout: () => void;
  isAdminPanelOpen: boolean;
  onToggleAdminPanel: () => void;
}

export const BroadcastHeader: React.FC<BroadcastHeaderProps> = ({
  match,
  connectionState,
  latencyMs,
  syncedMissed,
  lastEvent,
  user,
  wicketAlertsEnabled,
  wicketAlertsSupported,
  onToggleWicketAlerts,
  onOpenAuth,
  onOpenRealMatches,
  onLogout,
  isAdminPanelOpen,
  onToggleAdminPanel,
}) => {
  const sb = match.scoreboard;
  const isWicketFlash = Boolean(lastEvent?.wicket);
  const isBoundaryFlash = Boolean(lastEvent && (lastEvent.runs === 4 || lastEvent.runs === 6));
  const flashClass = isWicketFlash
    ? 'animate-wicket-flash'
    : isBoundaryFlash
      ? 'animate-boundary-glow'
      : '';

  const eventBanner =
    lastEvent && lastEvent.wicket
      ? { label: `WICKET! ${lastEvent.dismissedBatter || lastEvent.batsman} (${lastEvent.wicketType})`, tone: 'wicket' as const }
      : lastEvent && lastEvent.runs === 6
        ? { label: `MAXIMUM SIX! ${lastEvent.batsman}`, tone: 'six' as const }
        : lastEvent && lastEvent.runs === 4
          ? { label: `BOUNDARY FOUR! ${lastEvent.batsman}`, tone: 'four' as const }
          : null;

  const isBattingA = sb.battingShort === match.teamA.short;

  return (
    <header className="sticky top-0 z-40 backdrop-blur-xl bg-[#090D16]/88 border-b border-white/10">
      <div className="max-w-[1440px] mx-auto px-3 sm:px-5 py-2.5 sm:py-3">
        {/* Top utility bar */}
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-8 w-8 rounded-lg bg-gradient-to-br from-lime-electric via-emerald-live to-cyan-electric p-[1.5px] shrink-0">
              <div className="h-full w-full rounded-[6px] bg-obsidian flex items-center justify-center">
                <Zap className="w-4 h-4 text-lime-electric fill-lime-electric/30" />
              </div>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-extrabold tracking-tight text-sm sm:text-base text-white">
                  Krikbuzz <span className="text-lime-electric">Live</span>
                </span>
                <span className="hidden sm:inline-flex text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-slate-300">
                  {match.format}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 truncate hidden sm:block">
                {match.venue} • {match.tossText}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Live & Upcoming Fixtures (Sportmonks) button */}
            <button
              type="button"
              onClick={onOpenRealMatches}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-cyan-electric/15 border border-cyan-electric/40 text-cyan-200 hover:bg-cyan-electric/25 text-[11px] font-bold transition-all active:scale-95"
              title="Browse live scores, recent results & upcoming fixtures"
            >
              <Globe className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Fixtures</span>
            </button>

            {/* Connection status pill */}
            <div
              role="status"
              aria-live="polite"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                connectionState === 'live'
                  ? 'bg-emerald-live/15 border-emerald-live/40 text-emerald-300'
                  : connectionState === 'offline'
                    ? 'bg-crimson-wicket/15 border-crimson-wicket/40 text-red-300'
                    : 'bg-gold-boundary/15 border-gold-boundary/40 text-amber-300'
              }`}
            >
              {connectionState === 'live' && (
                <>
                  <span className="h-2 w-2 rounded-full bg-emerald-live animate-pulse-live" />
                  <span>LIVE</span>
                  {latencyMs !== null && (
                    <span className="font-score text-[10px] opacity-80 hidden sm:inline">
                      {latencyMs}ms
                    </span>
                  )}
                </>
              )}
              {(connectionState === 'connecting' || connectionState === 'reconnecting') && (
                <>
                  <RefreshCw className="w-3 h-3 animate-spin" />
                  <span>{connectionState === 'connecting' ? 'Connecting' : 'Reconnecting'}</span>
                </>
              )}
              {connectionState === 'offline' && (
                <>
                  <WifiOff className="w-3 h-3" />
                  <span>Offline</span>
                </>
              )}
            </div>

            {/* Wicket Alerts toggle */}
            {wicketAlertsSupported && (
              <button
                type="button"
                onClick={onToggleWicketAlerts}
                title={wicketAlertsEnabled ? 'Disable wicket alerts' : 'Enable wicket push alerts'}
                aria-label={wicketAlertsEnabled ? 'Disable wicket alerts' : 'Enable wicket push alerts'}
                className={`p-1.5 rounded-lg border transition-all active:scale-95 ${
                  wicketAlertsEnabled
                    ? 'bg-crimson-wicket/20 border-crimson-wicket/40 text-red-300'
                    : 'bg-white/5 border-white/10 text-slate-400 hover:text-white hover:bg-white/10'
                }`}
              >
                {wicketAlertsEnabled ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />}
              </button>
            )}

            {/* Admin panel toggle */}
            {user?.role === 'admin' && (
              <button
                type="button"
                onClick={onToggleAdminPanel}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-all active:scale-95 ${
                  isAdminPanelOpen
                    ? 'bg-gold-boundary/25 border-gold-boundary/60 text-amber-200'
                    : 'bg-gold-boundary/10 border-gold-boundary/30 text-amber-300 hover:bg-gold-boundary/20'
                }`}
              >
                <Shield className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Director</span>
              </button>
            )}

            {/* Auth control */}
            {user ? (
              <div className="flex items-center gap-1.5">
                <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/5 border border-white/10">
                  <span className="h-5 w-5 rounded-full bg-gradient-to-br from-cyan-electric to-emerald-live text-obsidian font-extrabold text-[10px] flex items-center justify-center">
                    {user.name.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="text-xs font-semibold text-white max-w-[100px] truncate">
                    {user.name}
                  </span>
                  <span
                    className={`text-[9px] uppercase font-bold px-1 py-0.5 rounded ${
                      user.role === 'admin'
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-cyan-500/20 text-cyan-300'
                    }`}
                  >
                    {user.role}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onLogout}
                  title="Log out"
                  aria-label="Log out"
                  className="p-1.5 rounded-lg bg-white/5 border border-white/10 text-slate-400 hover:text-white hover:bg-white/10 transition-colors active:scale-95"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={onOpenAuth}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-lime-electric text-obsidian font-bold text-xs hover:bg-lime-300 transition-all active:scale-95 shadow-md shadow-lime-electric/15"
              >
                <UserIcon className="w-3.5 h-3.5" />
                <span>Sign In</span>
              </button>
            )}
          </div>
        </div>

        {/* Synced / Offline banner */}
        <AnimatePresence>
          {syncedMissed > 0 && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="mb-2 overflow-hidden"
            >
              <div className="flex items-center justify-center gap-2 py-1 px-3 rounded-lg bg-cyan-electric/15 border border-cyan-electric/35 text-cyan-200 text-xs font-medium">
                <Radio className="w-3.5 h-3.5" />
                <span>Synced {syncedMissed} missed ball{syncedMissed === 1 ? '' : 's'} with zero gaps</span>
              </div>
            </motion.div>
          )}
          {connectionState === 'offline' && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="mb-2 overflow-hidden"
            >
              <div className="flex items-center justify-center gap-2 py-1 px-3 rounded-lg bg-crimson-wicket/15 border border-crimson-wicket/35 text-red-200 text-xs font-medium">
                <WifiOff className="w-3.5 h-3.5" />
                <span>Showing cached offline scorecard — will auto-sync missed balls when back online</span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Main Scoreboard Strip */}
        <div
          key={lastEvent?.seq ?? 'init'}
          className={`glass-card rounded-2xl px-3.5 sm:px-5 py-3 flex flex-col md:flex-row md:items-center md:justify-between gap-3 relative overflow-hidden ${flashClass}`}
        >
          {/* Left: Both Teams & Live Score */}
          <div className="flex items-center justify-between md:justify-start gap-4 sm:gap-6">
            {/* Batting team */}
            <div className="flex items-center gap-3">
              <TeamBadge
                short={isBattingA ? match.teamA.short : match.teamB.short}
                color={isBattingA ? match.teamA.color : match.teamB.color}
                size="lg"
              />
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-sm sm:text-base font-bold text-white leading-tight">
                    {sb.battingTeam}
                  </h1>
                  <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-live/20 text-emerald-300 border border-emerald-live/30">
                    {match.status === 'innings_break'
                      ? 'Break'
                      : match.status === 'completed'
                        ? 'Final'
                        : `Inn ${sb.innings}`}
                  </span>
                </div>
                <div className="flex items-baseline gap-2.5 mt-0.5" aria-live="polite" aria-atomic="true">
                  <motion.span
                    key={`${sb.runs}-${sb.wickets}`}
                    initial={{ scale: 1.18, color: '#BEF264' }}
                    animate={{ scale: 1, color: '#F8FAFC' }}
                    transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                    className="font-score text-2xl sm:text-3xl font-bold tracking-tight text-white"
                  >
                    {sb.runs}/{sb.wickets}
                  </motion.span>
                  <span className="font-score text-xs sm:text-sm text-slate-400">
                    ({sb.overs}/{sb.oversLimit} ov)
                  </span>
                </div>
              </div>
            </div>

            {/* Opponent summary */}
            <div className="hidden sm:flex items-center gap-2.5 pl-5 border-l border-white/10 opacity-85">
              <TeamBadge
                short={isBattingA ? match.teamB.short : match.teamA.short}
                color={isBattingA ? match.teamB.color : match.teamA.color}
                size="sm"
              />
              <div>
                <div className="text-xs font-semibold text-slate-300">{sb.bowlingTeam}</div>
                <div className="font-score text-xs text-slate-400">
                  {sb.innings === 2
                    ? `${match.teamA.score}/${match.teamA.wickets} (${match.teamA.overs})`
                    : 'Yet to bat'}
                </div>
              </div>
            </div>
          </div>

          {/* Right: CRR / Target / RRR & Dynamic Event Badge */}
          <div className="flex flex-wrap items-center justify-between md:justify-end gap-2 sm:gap-3">
            <AnimatePresence mode="wait">
              {eventBanner && (
                <motion.div
                  key={lastEvent?.seq}
                  initial={{ opacity: 0, scale: 0.85, y: -4 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  className={`px-3 py-1 rounded-full text-[11px] font-extrabold tracking-wide uppercase border shadow-lg ${
                    eventBanner.tone === 'wicket'
                      ? 'bg-crimson-wicket/25 border-crimson-wicket/60 text-red-200 shadow-crimson-wicket/30'
                      : eventBanner.tone === 'six'
                        ? 'bg-cyan-electric/25 border-cyan-electric/60 text-cyan-200 shadow-cyan-electric/30'
                        : 'bg-gold-boundary/25 border-gold-boundary/60 text-amber-200 shadow-gold-boundary/30'
                  }`}
                >
                  {eventBanner.label}
                </motion.div>
              )}
            </AnimatePresence>

            <div className="flex items-center gap-3 sm:gap-4 text-right">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                  CRR
                </div>
                <div className="font-score text-sm sm:text-base font-bold text-lime-electric">
                  {(Number(sb.crr) || 0).toFixed(2)}
                </div>
              </div>

              {match.currentInnings === 2 && match.target !== null && (
                <>
                  <div className="h-7 w-px bg-white/10" />
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                      Target
                    </div>
                    <div className="font-score text-sm sm:text-base font-bold text-white">
                      {match.target}
                    </div>
                  </div>
                  <div className="h-7 w-px bg-white/10" />
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                      RRR
                    </div>
                    <div className="font-score text-sm sm:text-base font-bold text-cyan-electric">
                      {(match.requiredRunRate ?? 0).toFixed(2)}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Status / Chase line */}
        {(match.resultText || (match.currentInnings === 2 && match.target !== null) || match.status === 'innings_break') && (
          <div className="mt-2 px-1 flex items-center justify-between text-xs font-medium">
            <span className="text-amber-300">
              {match.resultText
                ? `Result: ${match.resultText}`
                : match.status === 'innings_break'
                  ? `Innings Break — Target set at ${match.target}`
                  : `${sb.battingTeam} need ${match.runsNeeded} run${match.runsNeeded === 1 ? '' : 's'} from ${match.ballsRemaining} ball${match.ballsRemaining === 1 ? '' : 's'}`}
            </span>
            <span className="text-slate-500 hidden sm:inline">
              {match.resultText ? 'New demo match starting soon...' : ''}
            </span>
          </div>
        )}
      </div>
    </header>
  );
};
