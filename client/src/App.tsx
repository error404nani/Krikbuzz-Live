import React, { useCallback, useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Activity,
  Bot,
  MessageSquare,
  Target,
  Trophy,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import {
  api,
  clearAuth,
  getStoredToken,
  getStoredUser,
  loadOfflineSnapshot,
  saveOfflineSnapshot,
} from './api';
import { useMatchSocket } from './hooks/useMatchSocket';
import { useWicketNotifications } from './hooks/useNotifications';
import { BroadcastHeader } from './components/BroadcastHeader';
import { MatchPlayersStrip } from './components/MatchPlayersStrip';
import { BallTimeline } from './components/BallTimeline';
import { PredictionPanel } from './components/PredictionPanel';
import { LeaderboardPanel } from './components/LeaderboardPanel';
import { FanChatPanel } from './components/FanChatPanel';
import { AskMatchPanel } from './components/AskMatchPanel';
import { AuthModal } from './components/AuthModal';
import { AdminControlBar } from './components/AdminControlBar';
import { RealMatchesModal } from './components/RealMatchesPanel';
import type {
  BallEvent,
  ChatMessage,
  InningsSummary,
  LeaderboardEntry,
  MatchSnapshot,
  NavTab,
  PredictionRecord,
  PredictionResultToast,
  User,
} from './types';

const MATCH_ID = 'demo';

const NAV_ITEMS: { id: NavTab; label: string; icon: React.FC<{ className?: string }> }[] = [
  { id: 'match', label: 'Match', icon: Activity },
  { id: 'predict', label: 'Predict', icon: Target },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'leaderboard', label: 'Board', icon: Trophy },
  { id: 'ask', label: 'Ask AI', icon: Bot },
];

export default function App() {
  const [match, setMatch] = useState<MatchSnapshot | null>(null);
  const [balls, setBalls] = useState<BallEvent[]>([]);
  const [summaries, setSummaries] = useState<InningsSummary[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [predictions, setPredictions] = useState<PredictionRecord[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [user, setUser] = useState<User | null>(() => getStoredUser());

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('match');
  const [desktopRightTab, setDesktopRightTab] = useState<'chat' | 'ask'>('chat');
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [realMatchesOpen, setRealMatchesOpen] = useState(false);
  const [adminPanelOpen, setAdminPanelOpen] = useState(true);
  const [lastEvent, setLastEvent] = useState<BallEvent | null>(null);
  const [toast, setToast] = useState<{ title: string; subtitle: string; tone: 'win' | 'near' | 'info' } | null>(null);
  const [initialSeq, setInitialSeq] = useState(0);

  const wicketAlerts = useWicketNotifications();

  const showToast = useCallback((title: string, subtitle: string, tone: 'win' | 'near' | 'info' = 'info') => {
    setToast({ title, subtitle, tone });
    window.setTimeout(() => setToast(null), 4800);
  }, []);

  const loadPredictions = useCallback(async () => {
    if (!getStoredToken()) {
      setPredictions([]);
      return;
    }
    try {
      const { predictions: list } = await api.getPredictions(MATCH_ID);
      setPredictions(list);
    } catch {
      // ignore if token expired
    }
  }, []);

  const hydrate = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [matchRes, lbRes, chatRes] = await Promise.all([
        api.getMatch(MATCH_ID),
        api.getLeaderboard(MATCH_ID),
        api.getChat(MATCH_ID),
      ]);
      const fetchedMatch = matchRes.match;
      const ballsRes = await api.getBalls(MATCH_ID, 0);
      const epochBalls = ballsRes.balls.filter((b) => b.matchEpoch === fetchedMatch.matchEpoch);

      setMatch(fetchedMatch);
      setBalls(epochBalls);
      setSummaries(fetchedMatch.summaries || []);
      setLeaderboard(lbRes.leaderboard);
      setChatMessages(chatRes.messages);
      setInitialSeq(fetchedMatch.latestSeq);
      saveOfflineSnapshot(fetchedMatch, epochBalls);

      if (getStoredToken()) {
        try {
          const meRes = await api.me();
          setUser(meRes.user);
          await loadPredictions();
        } catch {
          clearAuth();
          setUser(null);
        }
      }
    } catch (err) {
      // Fall back to cached offline scorecard if available
      const offline = loadOfflineSnapshot();
      if (offline.match) {
        setMatch(offline.match);
        setBalls(offline.balls);
        setSummaries(offline.match.summaries || []);
        setInitialSeq(offline.match.latestSeq);
        showToast('Offline Scorecard Loaded', 'Showing last synced match data.', 'info');
      } else {
        setError(err instanceof Error ? err.message : 'Unable to load live match data.');
      }
    } finally {
      setLoading(false);
    }
  }, [loadPredictions, showToast]);

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  // Persist offline snapshot whenever match or balls update
  useEffect(() => {
    if (match) {
      saveOfflineSnapshot(match, balls);
    }
  }, [match, balls]);

  // WebSocket live callbacks
  const handleBall = useCallback(
    (ball: BallEvent) => {
      setLastEvent(ball);
      if (ball.wicket) {
        wicketAlerts.notifyWicket(ball);
      }

      setBalls((prev) => {
        if (prev.some((b) => b.seq === ball.seq)) return prev;
        // If ball belongs to a newer match epoch, reset visible ball list cleanly
        const filtered =
          prev.length > 0 && ball.matchEpoch > prev[0].matchEpoch ? [] : prev;
        return [...filtered, ball];
      });

      setMatch((prev) => {
        if (!prev) return prev;
        const updatedSb = ball.scoreboard || prev.scoreboard;
        return {
          ...prev,
          matchEpoch: Math.max(prev.matchEpoch, ball.matchEpoch),
          latestSeq: Math.max(prev.latestSeq, ball.seq),
          status: ball.matchStatus || prev.status,
          currentInnings: updatedSb.innings,
          target: ball.target !== undefined ? ball.target : prev.target,
          runsNeeded: updatedSb.runsNeeded,
          ballsRemaining: updatedSb.ballsRemaining,
          requiredRunRate: updatedSb.requiredRunRate,
          resultText: ball.resultText !== undefined ? ball.resultText : prev.resultText,
          scoreboard: updatedSb,
          topScorer: ball.topScorer !== undefined ? ball.topScorer : prev.topScorer,
          leadingWicketTaker:
            ball.leadingWicketTaker !== undefined ? ball.leadingWicketTaker : prev.leadingWicketTaker,
          teamA:
            updatedSb.innings === 1
              ? {
                  ...prev.teamA,
                  score: updatedSb.runs,
                  wickets: updatedSb.wickets,
                  overs: updatedSb.overs,
                  crr: updatedSb.crr,
                }
              : prev.teamA,
          teamB:
            updatedSb.innings === 2
              ? {
                  ...prev.teamB,
                  score: updatedSb.runs,
                  wickets: updatedSb.wickets,
                  overs: updatedSb.overs,
                  crr: updatedSb.crr,
                }
              : prev.teamB,
        };
      });
    },
    [wicketAlerts]
  );

  const handleCommentary = useCallback((seq: number, commentary: string) => {
    setBalls((prev) =>
      prev.map((b) => (b.seq === seq ? { ...b, commentary } : b))
    );
  }, []);

  const handleChat = useCallback((msg: ChatMessage) => {
    setChatMessages((prev) => {
      if (prev.some((m) => m.id === msg.id)) return prev;
      return [...prev.slice(-79), msg];
    });
  }, []);

  const handlePredictionScored = useCallback(
    (results: PredictionResultToast[], lb: LeaderboardEntry[]) => {
      if (lb.length > 0) setLeaderboard(lb);
      if (user) {
        const mine = results.filter((r) => r.userId === user.id);
        for (const r of mine) {
          if (r.outcome === 'exact') {
            showToast(
              `Exact Hit! +10 pts`,
              `Over ${r.over} finished with ${r.actualRuns} runs (${r.actualBucket}).`,
              'win'
            );
          } else if (r.outcome === 'adjacent') {
            showToast(
              `Close Call! +3 pts`,
              `Over ${r.over} finished with ${r.actualRuns} runs (${r.actualBucket}).`,
              'near'
            );
          } else {
            showToast(
              `Over ${r.over} Scored`,
              `Actual ${r.actualRuns} runs (${r.actualBucket}) vs your ${r.bucket}.`,
              'info'
            );
          }
        }
        loadPredictions();
      }
    },
    [user, showToast, loadPredictions]
  );

  const handleInningsSummary = useCallback((summary: InningsSummary) => {
    setSummaries((prev) => {
      if (prev.some((s) => s.innings === summary.innings)) return prev;
      return [...prev, summary];
    });
    showToast(`AI Innings ${summary.innings} Summary Ready`, summary.scoreLine, 'info');
  }, [showToast]);

  const handleMatchState = useCallback(
    (newMatch: MatchSnapshot, isReset?: boolean) => {
      setMatch(newMatch);
      setSummaries(newMatch.summaries || []);
      if (isReset) {
        setBalls([]);
        setPredictions([]);
        setLastEvent(null);
        showToast('New Match Starting!', 'Mumbai Mavericks vs Bengaluru Titans live again.', 'info');
      }
    },
    [showToast]
  );

  const socket = useMatchSocket({
    matchId: MATCH_ID,
    initialSeq,
    enabled: Boolean(match),
    onBall: handleBall,
    onCommentary: handleCommentary,
    onChat: handleChat,
    onPredictionScored: handlePredictionScored,
    onInningsSummary: handleInningsSummary,
    onMatchState: handleMatchState,
  });

  const handleAuthenticated = (authedUser: User) => {
    setUser(authedUser);
    loadPredictions();
    api.getLeaderboard(MATCH_ID).then((r) => setLeaderboard(r.leaderboard)).catch(() => {});
  };

  const handleLogout = () => {
    clearAuth();
    setUser(null);
    setPredictions([]);
  };

  if (loading && !match) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6 text-center">
        <div className="h-14 w-14 rounded-2xl bg-gradient-to-br from-lime-electric to-cyan-electric animate-pulse mb-4 shadow-lg shadow-lime-electric/20" />
        <h1 className="text-lg font-extrabold text-white">Connecting to Krikbuzz Live...</h1>
        <p className="text-xs text-slate-400 mt-1">Hydrating live scoreboard and ball-by-ball feed</p>
      </div>
    );
  }

  if (error && !match) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6 text-center">
        <div className="glass-card rounded-2xl p-6 max-w-sm space-y-3">
          <AlertTriangle className="w-8 h-8 text-crimson-wicket mx-auto" />
          <h1 className="text-lg font-bold text-white">Match Feed Unavailable</h1>
          <p className="text-xs text-slate-400">{error}</p>
          <button
            type="button"
            onClick={hydrate}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-lime-electric text-obsidian font-bold text-xs hover:bg-lime-300 transition-all"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  if (!match) return null;

  return (
    <div
      className={`flex flex-col pb-[66px] lg:pb-8 ${
        activeTab === 'ask' || activeTab === 'chat'
          ? 'h-[100dvh] overflow-hidden lg:h-auto lg:min-h-screen lg:overflow-visible'
          : 'min-h-[100dvh]'
      }`}
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-3 focus:py-2 focus:rounded-lg focus:bg-lime-electric focus:text-obsidian focus:font-bold"
      >
        Skip to live match centre
      </a>

      <BroadcastHeader
        match={match}
        connectionState={socket.state}
        latencyMs={socket.latencyMs}
        syncedMissed={socket.syncedMissed}
        lastEvent={lastEvent}
        user={user}
        wicketAlertsEnabled={wicketAlerts.enabled}
        wicketAlertsSupported={wicketAlerts.supported}
        onToggleWicketAlerts={wicketAlerts.toggle}
        onOpenAuth={() => setAuthModalOpen(true)}
        onOpenRealMatches={() => setRealMatchesOpen(true)}
        onLogout={handleLogout}
        isAdminPanelOpen={adminPanelOpen}
        onToggleAdminPanel={() => setAdminPanelOpen((o) => !o)}
      />

      {/* Admin Simulation Toolbar */}
      {user?.role === 'admin' && adminPanelOpen && <AdminControlBar matchId={MATCH_ID} />}

      {/* Floating prediction / match toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -20, x: '-50%' }}
            animate={{ opacity: 1, y: 0, x: '-50%' }}
            exit={{ opacity: 0, y: -20, x: '-50%' }}
            role="status"
            aria-live="polite"
            className={`fixed top-24 left-1/2 z-50 px-4 py-2.5 rounded-2xl border shadow-2xl backdrop-blur-xl text-xs min-w-[260px] text-center ${
              toast.tone === 'win'
                ? 'bg-lime-electric/20 border-lime-electric/60 text-lime-100'
                : toast.tone === 'near'
                  ? 'bg-cyan-electric/20 border-cyan-electric/60 text-cyan-100'
                  : 'bg-surface/95 border-white/15 text-slate-100'
            }`}
          >
            <div className="font-extrabold text-sm">{toast.title}</div>
            <div className="opacity-85 mt-0.5">{toast.subtitle}</div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <main id="main-content" className="flex-1 min-h-0 flex flex-col max-w-[1440px] w-full mx-auto px-3 sm:px-5 pt-3 sm:pt-4 pb-2 lg:pb-0 space-y-4">
        {/* Desktop Multi-Column Command Center (lg+) */}
        <div className="hidden lg:grid lg:grid-cols-12 gap-4 items-start">
          {/* Primary Column: Batters/Bowler + Timeline */}
          <div className="lg:col-span-5 space-y-4">
            <MatchPlayersStrip match={match} />
            <BallTimeline balls={balls} summaries={summaries} loading={loading} />
          </div>

          {/* Center Column: Predictions + Leaderboard */}
          <div className="lg:col-span-3 space-y-4">
            <PredictionPanel
              match={match}
              user={user}
              predictions={predictions}
              onPredictionSubmitted={(p) => setPredictions((prev) => [p, ...prev])}
              onRequireAuth={() => setAuthModalOpen(true)}
            />
            <LeaderboardPanel entries={leaderboard} currentUser={user} loading={loading} />
          </div>

          {/* Right Column: Fan Chat + Ask the Match switcher (plus stacked peek) */}
          <div className="lg:col-span-4 space-y-4">
            <div className="glass-card rounded-2xl p-1 grid grid-cols-2 gap-1" role="tablist" aria-label="Interactive panel">
              {(
                [
                  { id: 'chat', label: 'Fan Chat', icon: MessageSquare },
                  { id: 'ask', label: 'Ask the Match AI', icon: Bot },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = desktopRightTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setDesktopRightTab(tab.id)}
                    className={`relative py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                      active ? 'text-obsidian' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="desktop-right-tab-bg"
                        className="absolute inset-0 rounded-xl bg-lime-electric"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      />
                    )}
                    <Icon className="w-3.5 h-3.5 relative z-10" />
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <AnimatePresence mode="wait">
              {desktopRightTab === 'chat' ? (
                <motion.div
                  key="d-chat"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.16 }}
                >
                  <FanChatPanel
                    matchId={MATCH_ID}
                    messages={chatMessages}
                    user={user}
                    onRequireAuth={() => setAuthModalOpen(true)}
                    onMessageSent={handleChat}
                  />
                </motion.div>
              ) : (
                <motion.div
                  key="d-ask"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.16 }}
                >
                  <AskMatchPanel matchId={MATCH_ID} />
                </motion.div>
              )}
            </AnimatePresence>

            {/* Quick grounded AI peek card when on Chat */}
            {desktopRightTab === 'chat' && (
              <div className="glass-card rounded-2xl p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Bot className="w-3.5 h-3.5 text-lime-electric" />
                    Quick Match Facts
                  </div>
                  <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                    {match.topScorer
                      ? `Top scorer: ${match.topScorer.name} (${match.topScorer.runs})`
                      : 'Waiting for first runs'}
                    {match.leadingWicketTaker && match.leadingWicketTaker.wickets > 0
                      ? ` · Top bowler: ${match.leadingWicketTaker.name} (${match.leadingWicketTaker.wickets}w)`
                      : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDesktopRightTab('ask')}
                  className="shrink-0 px-3 py-1.5 rounded-lg bg-lime-electric/15 border border-lime-electric/40 text-lime-electric text-[11px] font-bold hover:bg-lime-electric/25 transition-colors"
                >
                  Ask AI
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Mobile / Tablet Tabbed Experience (< lg) */}
        <div className="lg:hidden flex-1 min-h-0 flex flex-col space-y-4">
          <AnimatePresence mode="wait">
            {activeTab === 'match' && (
              <motion.div
                key="m-match"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                className="space-y-4"
              >
                <MatchPlayersStrip match={match} />
                <BallTimeline balls={balls} summaries={summaries} loading={loading} />
              </motion.div>
            )}
            {activeTab === 'predict' && (
              <motion.div
                key="m-predict"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
              >
                <PredictionPanel
                  match={match}
                  user={user}
                  predictions={predictions}
                  onPredictionSubmitted={(p) => setPredictions((prev) => [p, ...prev])}
                  onRequireAuth={() => setAuthModalOpen(true)}
                />
              </motion.div>
            )}
            {activeTab === 'chat' && (
              <motion.div
                key="m-chat"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                className="flex-1 min-h-0 flex flex-col"
              >
                <FanChatPanel
                  matchId={MATCH_ID}
                  messages={chatMessages}
                  user={user}
                  onRequireAuth={() => setAuthModalOpen(true)}
                  onMessageSent={handleChat}
                />
              </motion.div>
            )}
            {activeTab === 'leaderboard' && (
              <motion.div
                key="m-lb"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
              >
                <LeaderboardPanel entries={leaderboard} currentUser={user} loading={loading} />
              </motion.div>
            )}
            {activeTab === 'ask' && (
              <motion.div
                key="m-ask"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                className="flex-1 min-h-0 flex flex-col"
              >
                <AskMatchPanel matchId={MATCH_ID} />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </main>

      {/* Sticky Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Primary navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-[#090D16]/94 backdrop-blur-xl border-t border-white/10 px-2 pt-1.5 pb-safe"
      >
        <div className="max-w-lg mx-auto grid grid-cols-5 gap-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative flex flex-col items-center justify-center py-1.5 rounded-xl text-[10px] font-bold transition-colors ${
                  active ? 'text-lime-electric' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="mobile-nav-indicator"
                    className="absolute inset-0 rounded-xl bg-lime-electric/12 border border-lime-electric/25"
                    transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                  />
                )}
                <Icon className="w-4 h-4 relative z-10 mb-0.5" />
                <span className="relative z-10">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAuthenticated}
      />

      <RealMatchesModal
        open={realMatchesOpen}
        onClose={() => setRealMatchesOpen(false)}
      />
    </div>
  );
}
