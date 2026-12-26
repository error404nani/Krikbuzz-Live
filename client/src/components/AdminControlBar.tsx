import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Pause, Play, Shield, Zap } from 'lucide-react';
import { api, ApiError } from '../api';

interface AdminControlBarProps {
  matchId: string;
}

const OUTCOMES = [
  { key: '', label: 'Random' },
  { key: 'dot', label: '•' },
  { key: '1', label: '1' },
  { key: '2', label: '2' },
  { key: '4', label: '4' },
  { key: '6', label: '6' },
  { key: 'wicket', label: 'W' },
  { key: 'wide', label: 'Wd' },
  { key: 'noball', label: 'Nb' },
];

export const AdminControlBar: React.FC<AdminControlBarProps> = ({ matchId }) => {
  const [busy, setBusy] = useState(false);
  const [paused, setPaused] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const triggerBall = async (outcome: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await api.simulate(matchId, outcome ? { outcome } : {});
      if (res.ball) {
        setMsg(`Dispatched seq #${res.ball.seq}`);
      }
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Simulation failed');
    } finally {
      setBusy(false);
    }
  };

  const togglePause = async () => {
    setBusy(true);
    try {
      const res = await api.simulate(matchId, { paused: !paused });
      setPaused(Boolean(res.paused));
      setMsg(res.paused ? 'Auto-simulator paused' : 'Auto-simulator resumed');
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Failed to toggle simulator');
    } finally {
      setBusy(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      className="max-w-[1440px] mx-auto px-3 sm:px-5 pt-3"
    >
      <div className="glass-card rounded-2xl p-3 border border-gold-boundary/35 bg-gradient-to-r from-amber-500/10 via-transparent to-cyan-electric/5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 text-xs font-bold text-amber-200">
          <Shield className="w-4 h-4 text-gold-boundary" />
          <span>Match Director Console</span>
          {msg && <span className="font-score text-[11px] text-lime-electric font-normal ml-1">{msg}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {OUTCOMES.map((o) => (
            <button
              key={o.label}
              type="button"
              disabled={busy}
              onClick={() => triggerBall(o.key)}
              className={`px-2.5 py-1 rounded-lg font-score text-[11px] font-bold border transition-all active:scale-95 disabled:opacity-50 ${
                o.key === 'wicket'
                  ? 'bg-crimson-wicket/25 border-crimson-wicket/50 text-red-200 hover:bg-crimson-wicket/40'
                  : o.key === '6'
                    ? 'bg-cyan-electric/20 border-cyan-electric/50 text-cyan-200 hover:bg-cyan-electric/35'
                    : o.key === '4'
                      ? 'bg-gold-boundary/20 border-gold-boundary/50 text-amber-200 hover:bg-gold-boundary/35'
                      : o.key === ''
                        ? 'bg-lime-electric text-obsidian border-lime-electric hover:bg-lime-300'
                        : 'bg-white/5 border-white/15 text-slate-200 hover:bg-white/15'
              }`}
            >
              {o.key === '' && <Zap className="w-3 h-3 inline mr-1" />}
              {o.label}
            </button>
          ))}
          <button
            type="button"
            disabled={busy}
            onClick={togglePause}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-white/10 border border-white/20 text-white hover:bg-white/20 transition-all active:scale-95"
          >
            {paused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
            {paused ? 'Resume' : 'Pause'}
          </button>
        </div>
      </div>
    </motion.div>
  );
};
