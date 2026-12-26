import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { AlertTriangle, MessageSquare, Send, ShieldAlert, ShieldCheck, Timer } from 'lucide-react';
import type { ChatMessage, User } from '../types';
import { api, ApiError } from '../api';

interface FanChatPanelProps {
  matchId: string;
  messages: ChatMessage[];
  user: User | null;
  onRequireAuth: () => void;
  onMessageSent: (msg: ChatMessage) => void;
}

function formatTime(iso: string) {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export const FanChatPanel: React.FC<FanChatPanelProps> = ({
  matchId,
  messages,
  user,
  onRequireAuth,
  onMessageSent,
}) => {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [remaining, setRemaining] = useState<number>(5);
  const [warning, setWarning] = useState<{ kind: 'mod' | 'rate' | 'err'; text: string } | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages.length]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    const trimmed = text.trim();
    if (!trimmed) return;

    setSending(true);
    setWarning(null);
    try {
      const res = await api.sendChat(matchId, trimmed);
      setText('');
      setRemaining(res.remainingInWindow);
      onMessageSent(res.message);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 422) {
          setWarning({
            kind: 'mod',
            text: err.message || 'Blocked by AI moderation for abusive language.',
          });
        } else if (err.status === 429) {
          setRemaining(0);
          setWarning({
            kind: 'rate',
            text: err.message || 'Rate limit reached (5 messages / 10s). Slow down!',
          });
        } else {
          setWarning({ kind: 'err', text: err.message });
        }
      } else {
        setWarning({ kind: 'err', text: 'Failed to send message. Check connection.' });
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="glass-card rounded-2xl p-4 flex flex-col flex-1 min-h-0 lg:flex-none lg:h-[460px]">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-cyan-electric" />
          <h2 className="text-sm sm:text-base font-bold text-white">Fan Chat</h2>
        </div>
        <div className="flex items-center gap-1.5 text-[10px] font-semibold text-emerald-300 bg-emerald-live/10 border border-emerald-live/25 px-2 py-0.5 rounded-full">
          <ShieldCheck className="w-3 h-3" />
          <span>AI Moderated</span>
        </div>
      </div>

      {/* Messages feed */}
      <div
        ref={listRef}
        className="flex-1 min-h-0 overflow-y-auto space-y-2.5 pr-1 mb-3"
        role="log"
        aria-live="polite"
        aria-label="Live fan chat messages"
      >
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center text-slate-400 text-xs px-4">
            <MessageSquare className="w-7 h-7 mb-2 opacity-30" />
            <p>No messages yet. Start the stadium buzz!</p>
          </div>
        ) : (
          <AnimatePresence initial={false}>
            {messages.map((msg) => {
              const isMe = user?.id === msg.userId;
              return (
                <motion.div
                  key={msg.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2 }}
                  className={`flex gap-2.5 ${isMe ? 'flex-row-reverse' : ''}`}
                >
                  <div
                    className={`h-7 w-7 rounded-full shrink-0 flex items-center justify-center text-[11px] font-extrabold ${
                      msg.userRole === 'admin'
                        ? 'bg-gradient-to-br from-amber-300 to-amber-500 text-obsidian'
                        : 'bg-gradient-to-br from-cyan-500/80 to-emerald-500/80 text-obsidian'
                    }`}
                  >
                    {msg.userName.slice(0, 1).toUpperCase()}
                  </div>
                  <div
                    className={`max-w-[82%] rounded-2xl px-3 py-2 border text-xs ${
                      isMe
                        ? 'bg-lime-electric/15 border-lime-electric/35 text-white rounded-tr-sm'
                        : 'bg-white/[0.04] border-white/[0.08] text-slate-100 rounded-tl-sm'
                    }`}
                  >
                    <div className={`flex items-center gap-1.5 mb-0.5 ${isMe ? 'justify-end' : ''}`}>
                      <span className="font-bold text-[11px] text-white">{msg.userName}</span>
                      {msg.userRole === 'admin' && (
                        <span className="text-[9px] uppercase font-bold px-1 rounded bg-amber-500/25 text-amber-300">
                          Director
                        </span>
                      )}
                      <span className="font-score text-[10px] text-slate-500">
                        {formatTime(msg.createdAt)}
                      </span>
                    </div>
                    <p className="leading-relaxed break-words">{msg.text}</p>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        )}
      </div>

      {/* Moderation / Rate limit warning banner */}
      <AnimatePresence>
        {warning && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="mb-2 overflow-hidden"
          >
            <div
              role="alert"
              className={`flex items-start gap-2 px-3 py-2 rounded-xl text-xs border ${
                warning.kind === 'mod'
                  ? 'bg-crimson-wicket/15 border-crimson-wicket/45 text-red-200'
                  : warning.kind === 'rate'
                    ? 'bg-amber-500/15 border-amber-500/45 text-amber-200'
                    : 'bg-white/10 border-white/20 text-slate-200'
              }`}
            >
              {warning.kind === 'mod' ? (
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
              ) : warning.kind === 'rate' ? (
                <Timer className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{warning.text}</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Input */}
      <form onSubmit={handleSubmit} className="space-y-1.5">
        <div className="flex gap-2">
          <input
            id="fan-chat-input"
            name="fanChatMessage"
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={280}
            placeholder={user ? 'Share your match reaction...' : 'Sign in to join fan chat...'}
            aria-label="Chat message"
            className="flex-1 rounded-xl bg-obsidian/70 border border-white/10 px-3 py-2 text-xs sm:text-sm text-white placeholder-slate-500 focus:border-cyan-electric/60 focus:outline-none transition-colors"
          />
          <button
            type="submit"
            disabled={sending || (!text.trim() && Boolean(user))}
            aria-label="Send message"
            className="px-3.5 py-2 rounded-xl bg-cyan-electric text-obsidian font-bold text-xs flex items-center gap-1.5 hover:bg-cyan-300 transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {sending ? (
              <span className="h-3.5 w-3.5 border-2 border-obsidian/40 border-t-obsidian rounded-full animate-spin" />
            ) : (
              <Send className="w-3.5 h-3.5" />
            )}
            <span className="hidden sm:inline">{user ? 'Send' : 'Sign In'}</span>
          </button>
        </div>
        <div className="flex items-center justify-between text-[10px] text-slate-500 px-1">
          <span>Keep it respectful · 5 msgs / 10s</span>
          <span className="font-score">{remaining}/5 left</span>
        </div>
      </form>
    </div>
  );
};
