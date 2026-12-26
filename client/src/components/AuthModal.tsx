import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, AlertCircle } from 'lucide-react';
import { api, ApiError, storeAuth } from '../api';
import type { User } from '../types';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (user: User) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ open, onClose, onAuthenticated }) => {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res =
        mode === 'login'
          ? await api.login(email, password)
          : await api.signup(email, password, name);
      storeAuth(res.token, res.user);
      onAuthenticated(res.user);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="auth-modal-title"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 12 }}
            className="glass-card rounded-2xl w-full max-w-md p-5 sm:p-6 relative border border-white/15"
          >
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>

            <h2 id="auth-modal-title" className="text-lg font-extrabold text-white mb-1">
              {mode === 'login' ? 'Sign in to Krikbuzz Live' : 'Create your Fan Account'}
            </h2>
            <p className="text-xs text-slate-400 mb-4">
              Lock predictions, climb the live leaderboard, and join fan chat.
            </p>

            {/* Mode tabs */}
            <div className="grid grid-cols-2 p-1 rounded-xl bg-obsidian/70 border border-white/10 mb-4">
              {(['login', 'signup'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setMode(m);
                    setError(null);
                  }}
                  className={`py-1.5 rounded-lg text-xs font-bold transition-all ${
                    mode === m ? 'bg-white/10 text-white shadow' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {m === 'login' ? 'Log In' : 'Sign Up'}
                </button>
              ))}
            </div>

            <form onSubmit={handleSubmit} className="space-y-3">
              {mode === 'signup' && (
                <div>
                  <label htmlFor="auth-name" className="block text-[11px] font-semibold text-slate-300 mb-1">
                    Name
                  </label>
                  <input
                    id="auth-name"
                    name="name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your name"
                    className="w-full rounded-xl bg-obsidian/80 border border-white/10 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-lime-electric/60 focus:outline-none"
                  />
                </div>
              )}
              <div>
                <label htmlFor="auth-email" className="block text-[11px] font-semibold text-slate-300 mb-1">
                  Email
                </label>
                <input
                  id="auth-email"
                  name="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-xl bg-obsidian/80 border border-white/10 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-lime-electric/60 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="auth-password" className="block text-[11px] font-semibold text-slate-300 mb-1">
                  Password
                </label>
                <input
                  id="auth-password"
                  name="password"
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Min 6 characters"
                  className="w-full rounded-xl bg-obsidian/80 border border-white/10 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-lime-electric/60 focus:outline-none"
                />
              </div>

              {error && (
                <div className="flex items-center gap-2 text-xs text-red-200 bg-crimson-wicket/15 border border-crimson-wicket/40 rounded-lg px-3 py-2">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 rounded-xl bg-lime-electric text-obsidian font-extrabold text-sm hover:bg-lime-300 transition-all active:scale-[0.98] disabled:opacity-50"
              >
                {loading
                  ? 'Please wait...'
                  : mode === 'login'
                    ? 'Sign In'
                    : 'Create Fan Account'}
              </button>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
