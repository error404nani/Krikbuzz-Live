import type {
  BallEvent,
  ChatMessage,
  LeaderboardEntry,
  MatchSnapshot,
  PredictionBucket,
  PredictionRecord,
  RealFixtureScorecard,
  RealFixturesResponse,
  User,
} from './types';

const TOKEN_KEY = 'krikbuzz_token';
const USER_KEY = 'krikbuzz_user';
const CACHE_MATCH_KEY = 'krikbuzz_offline_match_demo';
const CACHE_BALLS_KEY = 'krikbuzz_offline_balls_demo';

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function getStoredUser(): User | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
}

export function storeAuth(token: string, user: User) {
  try {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  } catch {}
}

export function clearAuth() {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  } catch {}
}

export function saveOfflineSnapshot(match: MatchSnapshot, balls: BallEvent[]) {
  try {
    localStorage.setItem(CACHE_MATCH_KEY, JSON.stringify(match));
    localStorage.setItem(CACHE_BALLS_KEY, JSON.stringify(balls.slice(-40)));
  } catch {}
}

export function loadOfflineSnapshot(): { match: MatchSnapshot | null; balls: BallEvent[] } {
  try {
    const m = localStorage.getItem(CACHE_MATCH_KEY);
    const b = localStorage.getItem(CACHE_BALLS_KEY);
    return {
      match: m ? (JSON.parse(m) as MatchSnapshot) : null,
      balls: b ? (JSON.parse(b) as BallEvent[]) : [],
    };
  } catch {
    return { match: null, balls: [] };
  }
}

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;
  constructor(status: number, message: string, data: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(res.status, data.error || `Request failed (${res.status})`, data);
  }
  return data as T;
}

export const api = {
  signup(email: string, password: string, name: string) {
    return request<{ token: string; user: User }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email, password, name }),
    });
  },
  login(email: string, password: string) {
    return request<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  },
  me() {
    return request<{ user: User }>('/api/auth/me');
  },
  getMatches() {
    return request<{ matches: MatchSnapshot[] }>('/api/matches');
  },
  getMatch(id = 'demo') {
    return request<{ match: MatchSnapshot }>(`/api/matches/${encodeURIComponent(id)}`);
  },
  getBalls(id = 'demo', since = 0) {
    return request<{ balls: BallEvent[] }>(`/api/matches/${encodeURIComponent(id)}/balls?since=${since}`);
  },
  getPredictions(id = 'demo') {
    return request<{ predictions: PredictionRecord[] }>(`/api/matches/${encodeURIComponent(id)}/predictions`);
  },
  submitPrediction(id: string, innings: number, over: number, bucket: PredictionBucket) {
    return request<{ prediction: PredictionRecord }>(`/api/matches/${encodeURIComponent(id)}/predictions`, {
      method: 'POST',
      body: JSON.stringify({ innings, over, bucket }),
    });
  },
  getLeaderboard(id = 'demo') {
    return request<{ leaderboard: LeaderboardEntry[] }>(`/api/matches/${encodeURIComponent(id)}/leaderboard`);
  },
  getChat(id = 'demo') {
    return request<{ messages: ChatMessage[] }>(`/api/matches/${encodeURIComponent(id)}/chat`);
  },
  sendChat(id: string, text: string) {
    return request<{ message: ChatMessage; remainingInWindow: number }>(
      `/api/matches/${encodeURIComponent(id)}/chat`,
      {
        method: 'POST',
        body: JSON.stringify({ text }),
      }
    );
  },
  askMatch(id: string, question: string) {
    return request<{ answer: string; grounded: boolean; refused?: boolean; asOfSeq: number }>(
      `/api/matches/${encodeURIComponent(id)}/ask`,
      {
        method: 'POST',
        body: JSON.stringify({ question }),
      }
    );
  },
  simulate(id: string, payload: { outcome?: string; paused?: boolean } = {}) {
    return request<{ ok: boolean; ball?: BallEvent; paused?: boolean }>(
      `/api/matches/${encodeURIComponent(id)}/simulate`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },
  getRealFixtures(refresh = false) {
    return request<RealFixturesResponse>(
      `/api/live-cricket/fixtures${refresh ? '?refresh=1' : ''}`
    );
  },
  getRealScorecard(fixtureId: number) {
    return request<{ fixture: RealFixtureScorecard }>(
      `/api/live-cricket/fixtures/${fixtureId}`
    );
  },
};
