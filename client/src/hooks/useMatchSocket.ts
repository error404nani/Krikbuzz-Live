import { useEffect, useRef, useState } from 'react';
import type {
  BallEvent,
  ChatMessage,
  ConnectionState,
  InningsSummary,
  LeaderboardEntry,
  MatchSnapshot,
  PredictionResultToast,
} from '../types';

interface UseMatchSocketOptions {
  matchId: string;
  initialSeq: number;
  enabled: boolean;
  onBall: (ball: BallEvent) => void;
  onCommentary: (seq: number, commentary: string) => void;
  onChat: (message: ChatMessage) => void;
  onPredictionScored: (results: PredictionResultToast[], leaderboard: LeaderboardEntry[]) => void;
  onInningsSummary: (summary: InningsSummary) => void;
  onMatchState: (match: MatchSnapshot, isReset?: boolean) => void;
}

export function useMatchSocket(opts: UseMatchSocketOptions) {
  const [state, setState] = useState<ConnectionState>('connecting');
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [syncedMissed, setSyncedMissed] = useState<number>(0);

  const lastSeqRef = useRef<number>(opts.initialSeq);
  const callbacksRef = useRef(opts);
  callbacksRef.current = opts;

  useEffect(() => {
    if (opts.initialSeq > lastSeqRef.current) {
      lastSeqRef.current = opts.initialSeq;
    }
  }, [opts.initialSeq]);

  useEffect(() => {
    if (!opts.enabled) return;

    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;
    let attempt = 0;
    let disposed = false;

    const getWsUrl = () => {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${protocol}//${window.location.host}/ws?matchId=${encodeURIComponent(
        opts.matchId
      )}&since=${lastSeqRef.current}`;
    };

    const connect = () => {
      if (disposed) return;
      if (!navigator.onLine) {
        setState('offline');
        return;
      }

      setState(attempt === 0 ? 'connecting' : 'reconnecting');

      try {
        ws = new WebSocket(getWsUrl());
      } catch {
        setState('reconnecting');
        reconnectTimer = window.setTimeout(connect, 1800);
        return;
      }

      ws.onopen = () => {
        if (disposed) return;
        attempt = 0;
        setState('live');
        // Immediate ping to measure real round-trip latency
        ws?.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
        pingTimer = window.setInterval(() => {
          if (ws?.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
          }
        }, 6000);
      };

      ws.onmessage = (event) => {
        if (disposed) return;
        let data: Record<string, unknown>;
        try {
          data = JSON.parse(event.data);
        } catch {
          return;
        }

        switch (data.type) {
          case 'pong': {
            const sent = Number(data.ts);
            if (Number.isFinite(sent)) {
              setLatencyMs(Math.max(1, Date.now() - sent));
            }
            break;
          }
          case 'connected': {
            setState('live');
            const rc = Number(data.replayingCount || 0);
            if (rc > 0) {
              setSyncedMissed(rc);
            }
            break;
          }
          case 'sync_complete': {
            const sc = Number(data.syncedBalls || 0);
            setSyncedMissed(sc);
            window.setTimeout(() => setSyncedMissed(0), 5000);
            break;
          }
          case 'ball': {
            const ball = data as unknown as BallEvent;
            if (ball.seq > lastSeqRef.current) {
              lastSeqRef.current = ball.seq;
              callbacksRef.current.onBall(ball);
            }
            break;
          }
          case 'commentary': {
            callbacksRef.current.onCommentary(Number(data.seq), String(data.commentary || ''));
            break;
          }
          case 'chat': {
            if (data.message) {
              callbacksRef.current.onChat(data.message as ChatMessage);
            }
            break;
          }
          case 'prediction_scored': {
            callbacksRef.current.onPredictionScored(
              (data.results as PredictionResultToast[]) || [],
              (data.leaderboard as LeaderboardEntry[]) || []
            );
            break;
          }
          case 'innings_summary': {
            if (data.summary) {
              callbacksRef.current.onInningsSummary(data.summary as InningsSummary);
            }
            break;
          }
          case 'match_state': {
            if (data.match) {
              callbacksRef.current.onMatchState(data.match as MatchSnapshot, false);
            }
            break;
          }
          case 'match_reset': {
            if (data.match) {
              callbacksRef.current.onMatchState(data.match as MatchSnapshot, true);
            }
            break;
          }
          default:
            break;
        }
      };

      ws.onclose = () => {
        if (pingTimer) window.clearInterval(pingTimer);
        if (disposed) return;
        if (!navigator.onLine) {
          setState('offline');
          return;
        }
        attempt += 1;
        setState('reconnecting');
        const delay = Math.min(8000, 900 * Math.pow(1.4, Math.min(attempt, 6)));
        reconnectTimer = window.setTimeout(connect, delay);
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    const handleOnline = () => {
      if (disposed) return;
      attempt = 1;
      setState('reconnecting');
      connect();
    };

    const handleOffline = () => {
      if (disposed) return;
      if (pingTimer) window.clearInterval(pingTimer);
      setState('offline');
      ws?.close();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    connect();

    return () => {
      disposed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (pingTimer) window.clearInterval(pingTimer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      ws?.close();
    };
  }, [opts.matchId, opts.enabled]);

  return { state, latencyMs, syncedMissed };
}
