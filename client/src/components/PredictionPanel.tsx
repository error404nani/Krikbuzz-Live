import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2, Lock, Target, Trophy, AlertCircle, Sparkles } from 'lucide-react';
import type { MatchSnapshot, PredictionBucket, PredictionRecord, User } from '../types';
import { api, ApiError } from '../api';

interface PredictionPanelProps {
  match: MatchSnapshot;
  user: User | null;
  predictions: PredictionRecord[];
  onPredictionSubmitted: (pred: PredictionRecord) => void;
  onRequireAuth: () => void;
}

const BUCKETS: { value: PredictionBucket; label: string; desc: string; color: string }[] = [
  { value: '0-5', label: '0–5', desc: 'Quiet over', color: 'from-slate-600/30 to-slate-800/30 border-slate-500/40 text-slate-100' },
  { value: '6-10', label: '6–10', desc: 'Balanced over', color: 'from-emerald-live/20 to-cyan-electric/15 border-emerald-live/50 text-emerald-200' },
  { value: '11+', label: '11+', desc: 'Big hitting', color: 'from-gold-boundary/25 to-crimson-wicket/20 border-gold-boundary/60 text-amber-200' },
];

export const PredictionPanel: React.FC<PredictionPanelProps> = ({
  match,
  user,
  predictions,
  onPredictionSubmitted,
  onRequireAuth,
}) => {
  const [selectedBucket, setSelectedBucket] = useState<PredictionBucket>('6-10');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const sb = match.scoreboard;
  const targetOver = sb.nextPredictableOver;
  const innings = match.currentInnings;
  const isMatchDone = match.status === 'completed';

  const existingForTarget =
    targetOver !== null
      ? predictions.find((p) => p.innings === innings && p.over === targetOver)
      : undefined;

  const isOverLocked =
    isMatchDone || targetOver === null || (targetOver <= sb.startedOver && sb.legalBalls > 0);

  const activeOverLocked = sb.legalBalls % 6 > 0 || sb.currentOverPills.length > 0;

  const handleSubmit = async () => {
    if (!user) {
      onRequireAuth();
      return;
    }
    if (targetOver === null) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const { prediction } = await api.submitPrediction(match.id, innings, targetOver, selectedBucket);
      onPredictionSubmitted(prediction);
      setFeedback({
        type: 'ok',
        text: `Locked in ${selectedBucket} runs for Innings ${innings}, Over ${targetOver}!`,
      });
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Could not submit prediction.';
      setFeedback({ type: 'err', text: msg });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="glass-card rounded-2xl p-4 space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Target className="w-4 h-4 text-lime-electric" />
          <h2 className="text-sm sm:text-base font-bold text-white">Predict &amp; Win</h2>
        </div>
        <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-slate-300">
          +10 exact · +3 near
        </span>
      </div>

      {/* Live lock status for current over */}
      {activeOverLocked && (
        <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs">
          <Lock className="w-3.5 h-3.5 shrink-0" />
          <span>
            Over {sb.activeOver} is <strong>locked</strong> (in progress). Predict the next over below!
          </span>
        </div>
      )}

      {/* Next Over Prediction Card */}
      <div className="rounded-xl p-3.5 bg-white/[0.03] border border-white/10 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-[11px] uppercase tracking-wider font-semibold text-slate-400">
              Innings {innings}
            </div>
            <div className="text-sm font-bold text-white">
              {targetOver !== null
                ? `Runs in Over ${targetOver}?`
                : 'No upcoming over in this innings'}
            </div>
          </div>
          {existingForTarget ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-live/20 border border-emerald-live/40 text-emerald-300 text-[11px] font-bold">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Picked {existingForTarget.bucket}
            </span>
          ) : isOverLocked ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10 text-slate-300 text-[11px] font-bold">
              <Lock className="w-3 h-3" />
              Locked
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-lime-electric/20 text-lime-electric text-[10px] font-bold uppercase">
              Open
            </span>
          )}
        </div>

        {/* Bucket Pills */}
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Expected runs bucket">
          {BUCKETS.map((b) => {
            const isSelected = selectedBucket === b.value;
            const disabled = isOverLocked || Boolean(existingForTarget);
            return (
              <button
                key={b.value}
                type="button"
                role="radio"
                aria-checked={isSelected}
                disabled={disabled}
                onClick={() => setSelectedBucket(b.value)}
                className={`rounded-xl p-2.5 border text-center transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed ${
                  isSelected
                    ? `bg-gradient-to-br ${b.color} ring-2 ring-lime-electric/70 shadow-lg`
                    : 'bg-white/[0.02] border-white/10 text-slate-300 hover:bg-white/[0.06]'
                }`}
              >
                <div className="font-score text-base font-extrabold">{b.label}</div>
                <div className="text-[10px] opacity-75 mt-0.5">{b.desc}</div>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={handleSubmit}
          disabled={submitting || isOverLocked || Boolean(existingForTarget)}
          className="w-full py-2.5 rounded-xl font-bold text-xs sm:text-sm transition-all active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed bg-lime-electric text-obsidian hover:bg-lime-300 shadow-lg shadow-lime-electric/15 flex items-center justify-center gap-2"
        >
          {submitting ? (
            <>
              <span className="h-3.5 w-3.5 border-2 border-obsidian/40 border-t-obsidian rounded-full animate-spin" />
              Locking in...
            </>
          ) : !user ? (
            'Sign in to Lock Prediction'
          ) : existingForTarget ? (
            `Prediction Locked (${existingForTarget.bucket} runs)`
          ) : targetOver === null ? (
            'Waiting for Next Innings'
          ) : (
            <>
              <Sparkles className="w-3.5 h-3.5" />
              Lock {selectedBucket} for Over {targetOver}
            </>
          )}
        </button>

        {feedback && (
          <motion.div
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            className={`flex items-start gap-2 px-3 py-2 rounded-lg text-xs border ${
              feedback.type === 'ok'
                ? 'bg-emerald-live/15 border-emerald-live/35 text-emerald-200'
                : 'bg-crimson-wicket/15 border-crimson-wicket/35 text-red-200'
            }`}
          >
            {feedback.type === 'ok' ? (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            )}
            <span>{feedback.text}</span>
          </motion.div>
        )}
      </div>

      {/* User's Prediction History */}
      {predictions.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] uppercase tracking-wider font-semibold text-slate-400">
            Your Picks
          </div>
          <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
            {predictions.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between px-3 py-2 rounded-lg bg-white/[0.025] border border-white/[0.06] text-xs"
              >
                <div className="flex items-center gap-2">
                  <span className="font-score text-slate-400">
                    I{p.innings}·Ov{p.over}
                  </span>
                  <span className="font-score font-bold text-white">{p.bucket}</span>
                </div>
                {p.status === 'scored' ? (
                  <span
                    className={`inline-flex items-center gap-1 font-score font-bold px-2 py-0.5 rounded-full text-[11px] ${
                      p.points === 10
                        ? 'bg-lime-electric/20 text-lime-electric'
                        : p.points === 3
                          ? 'bg-cyan-electric/20 text-cyan-300'
                          : 'bg-white/10 text-slate-400'
                    }`}
                  >
                    <Trophy className="w-3 h-3" />+{p.points} ({p.actualRuns}r)
                  </span>
                ) : (
                  <span className="text-[11px] text-amber-300 font-medium">Pending</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
