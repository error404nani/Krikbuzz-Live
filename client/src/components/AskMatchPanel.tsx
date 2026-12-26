import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Bot, Mic, MicOff, Send, ShieldCheck, Sparkles, AlertCircle } from 'lucide-react';
import { api, ApiError } from '../api';

interface AskMatchPanelProps {
  matchId: string;
}

interface QaItem {
  id: number;
  question: string;
  answer: string;
  refused?: boolean;
  asOfSeq?: number;
}

const QUICK_PROMPTS = [
  'Who is the top scorer?',
  'Current run rate?',
  'Last wicket?',
  'Most wickets?',
  'Current partnership?',
  'How many extras?',
];

export const AskMatchPanel: React.FC<AskMatchPanelProps> = ({ matchId }) => {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [history, setHistory] = useState<QaItem[]>([
    {
      id: 0,
      question: 'What can I ask?',
      answer:
        'Ask anything about the live match — top scorer, run rate, wickets, extras, boundaries, or current partnership. Answers come strictly from live match stats.',
    },
  ]);
  const nextId = useRef(1);
  const transcriptRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (transcriptRef.current) {
      transcriptRef.current.scrollTo({
        top: transcriptRef.current.scrollHeight,
        behavior: 'smooth',
      });
    }
  }, [history.length, loading]);

  const submitQuestion = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed || loading) return;
    setLoading(true);
    setQuestion('');
    setVoiceError(null);
    try {
      const res = await api.askMatch(matchId, trimmed);
      setHistory((prev) => [
        ...prev,
        {
          id: nextId.current++,
          question: trimmed,
          answer: res.answer,
          refused: res.refused,
          asOfSeq: res.asOfSeq,
        },
      ]);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Unable to reach AI analyst right now.';
      setHistory((prev) => [
        ...prev,
        { id: nextId.current++, question: trimmed, answer: msg, refused: true },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleVoiceInput = () => {
    setVoiceError(null);
    const w = window as unknown as Record<string, unknown>;
    const SpeechRec = (w.SpeechRecognition || w.webkitSpeechRecognition) as
      | (new () => {
          lang: string;
          interimResults: boolean;
          onstart: () => void;
          onend: () => void;
          onerror: () => void;
          onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
          start: () => void;
        })
      | undefined;

    if (!SpeechRec) {
      setVoiceError('Voice input is not supported in this browser. Try Chrome or Edge.');
      return;
    }

    try {
      const recognition = new SpeechRec();
      recognition.lang = 'en-US';
      recognition.interimResults = false;
      recognition.onstart = () => setListening(true);
      recognition.onend = () => setListening(false);
      recognition.onerror = () => {
        setListening(false);
        setVoiceError('Could not capture voice. Please try typing your question.');
      };
      recognition.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript;
        if (transcript) {
          setQuestion(transcript);
          submitQuestion(transcript);
        }
      };
      recognition.start();
    } catch {
      setListening(false);
      setVoiceError('Microphone permission denied or unavailable.');
    }
  };

  return (
    <div className="glass-card rounded-2xl p-4 flex flex-col flex-1 min-h-0 lg:flex-none lg:h-[460px]">
      <div className="flex items-center justify-between mb-2.5">
        <div className="flex items-center gap-2">
          <Bot className="w-4 h-4 text-lime-electric" />
          <h2 className="text-sm sm:text-base font-bold text-white">Ask the Match</h2>
        </div>
        <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-lime-electric/10 border border-lime-electric/30 text-lime-electric">
          <ShieldCheck className="w-3 h-3" />
          Grounded AI
        </span>
      </div>

      {/* Quick Prompt Chips */}
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1 mb-2 shrink-0">
        {QUICK_PROMPTS.map((chip) => (
          <button
            key={chip}
            type="button"
            onClick={() => submitQuestion(chip)}
            className="shrink-0 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-white/[0.04] border border-white/10 text-slate-200 hover:border-lime-electric/50 hover:text-lime-electric transition-colors active:scale-95"
          >
            {chip}
          </button>
        ))}
      </div>

      {/* Q&A Transcript */}
      <div
        ref={transcriptRef}
        className="flex-1 min-h-0 overflow-y-auto space-y-3 pr-1 mb-3"
        role="log"
        aria-live="polite"
      >
        <AnimatePresence initial={false}>
          {history.map((item) => (
            <motion.div
              key={item.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="space-y-1.5"
            >
              <div className="flex justify-end">
                <div className="max-w-[85%] px-3 py-1.5 rounded-2xl rounded-tr-sm bg-white/10 text-xs font-medium text-white">
                  {item.question}
                </div>
              </div>
              <div className="flex items-start gap-2">
                <div className="h-6 w-6 rounded-lg bg-lime-electric/20 border border-lime-electric/40 flex items-center justify-center shrink-0 mt-0.5">
                  <Sparkles className="w-3 h-3 text-lime-electric" />
                </div>
                <div
                  className={`max-w-[88%] px-3 py-2 rounded-2xl rounded-tl-sm border text-xs leading-relaxed ${
                    item.refused
                      ? 'bg-amber-500/10 border-amber-500/35 text-amber-100'
                      : 'bg-white/[0.03] border-white/10 text-slate-100'
                  }`}
                >
                  <p>{item.answer}</p>
                  <div className="mt-1 flex items-center gap-2 text-[10px] text-slate-500">
                    <span>{item.refused ? 'Not available in live feed' : 'From live match stats'}</span>
                  </div>
                </div>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>

        {loading && (
          <div className="flex items-center gap-2 text-xs text-slate-400 pl-8">
            <span className="h-2 w-2 rounded-full bg-lime-electric animate-bounce" />
            <span>Querying verified match data...</span>
          </div>
        )}
      </div>

      {voiceError && (
        <div className="mb-2 flex items-center gap-1.5 text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-2.5 py-1.5">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{voiceError}</span>
        </div>
      )}

      {/* Input + Voice Mic */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitQuestion(question);
        }}
        className="flex gap-2"
      >
        <button
          type="button"
          onClick={handleVoiceInput}
          title="Ask using voice"
          aria-label="Ask using voice"
          className={`p-2 rounded-xl border transition-all active:scale-95 shrink-0 ${
            listening
              ? 'bg-crimson-wicket/25 border-crimson-wicket/60 text-red-200 animate-pulse'
              : 'bg-white/5 border-white/10 text-slate-300 hover:text-lime-electric hover:border-lime-electric/40'
          }`}
        >
          {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
        </button>
        <input
          id="ask-match-input"
          name="askMatchQuestion"
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask anything about this match..."
          aria-label="Ask the Match question"
          className="flex-1 rounded-xl bg-obsidian/70 border border-white/10 px-3 py-2 text-xs sm:text-sm text-white placeholder-slate-500 focus:border-lime-electric/60 focus:outline-none"
        />
        <button
          type="submit"
          disabled={loading || !question.trim()}
          aria-label="Ask question"
          className="px-3.5 py-2 rounded-xl bg-lime-electric text-obsidian font-bold text-xs hover:bg-lime-300 transition-all active:scale-95 disabled:opacity-50"
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>
    </div>
  );
};
