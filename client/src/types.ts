export type Role = 'fan' | 'admin';

export interface User {
  id: number;
  email: string;
  name: string;
  role: Role;
}

export interface BatterStats {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  out: boolean;
  dismissal: string;
  onStrike?: boolean;
}

export interface BowlerStats {
  name: string;
  overs: string;
  legalBalls: number;
  runs: number;
  wickets: number;
  dots: number;
  wides: number;
  noBalls: number;
  economy: number;
}

export interface OverSummary {
  over: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  bowler: string;
  pills: string[];
  complete: boolean;
  bucket: '0-5' | '6-10' | '11+';
}

export interface FallOfWicket {
  wicketNumber: number;
  score: string;
  over: string;
  batter: string;
  bowler: string;
  wicketType: string;
  seq: number;
}

export interface InningsSummary {
  innings: number;
  battingTeam: string;
  scoreLine: string;
  highlights: string[];
  createdAt: string;
}

export interface Scoreboard {
  innings: number;
  battingTeam: string;
  battingShort: string;
  bowlingTeam: string;
  bowlingShort: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  oversLimit: number;
  completedOvers: number;
  activeOver: number;
  startedOver: number;
  nextPredictableOver: number | null;
  crr: number;
  target: number | null;
  runsNeeded: number | null;
  ballsRemaining: number | null;
  requiredRunRate: number | null;
  extras: number;
  wides: number;
  noBalls: number;
  fours: number;
  sixes: number;
  dots: number;
  currentOverPills: string[];
  striker: BatterStats;
  nonStriker: BatterStats;
  bowler: BowlerStats;
  partnership: { runs: number; balls: number };
  lastBallSeq: number;
}

export interface TeamInfo {
  name: string;
  short: string;
  color: string;
  score: number;
  wickets: number;
  overs: string;
  crr: number;
}

export interface InningsDetail {
  innings: number;
  battingTeam: string;
  battingShort: string;
  runs: number;
  wickets: number;
  overs: string;
  crr: number;
  extras: number;
  wides: number;
  noBalls: number;
  fours: number;
  sixes: number;
  dots: number;
  battingCard: BatterStats[];
  bowlingCard: BowlerStats[];
  overSummaries: OverSummary[];
  fallOfWickets: FallOfWicket[];
}

export interface MatchSnapshot {
  id: string;
  title: string;
  format: string;
  venue: string;
  tossText: string;
  resultText: string | null;
  status: 'live' | 'innings_break' | 'completed';
  matchEpoch: number;
  oversPerInnings: number;
  currentInnings: number;
  latestSeq: number;
  target: number | null;
  runsNeeded: number | null;
  ballsRemaining: number | null;
  requiredRunRate: number | null;
  teamA: TeamInfo;
  teamB: TeamInfo;
  scoreboard: Scoreboard;
  innings1: InningsDetail;
  innings2: InningsDetail;
  topScorer: BatterStats | null;
  leadingWicketTaker: BowlerStats | null;
  lastWicket: FallOfWicket | null;
  summaries: InningsSummary[];
  updatedAt: string;
}

export interface BallEvent {
  seq: number;
  matchId: string;
  matchEpoch: number;
  innings: number;
  over: number;
  ballInOver: number;
  runs: number;
  extras: number;
  extraType: 'wide' | 'noball' | null;
  totalRuns: number;
  isLegal: boolean;
  wicket: boolean;
  wicketType: string | null;
  dismissedBatter: string | null;
  batsman: string;
  nonStriker: string;
  bowler: string;
  commentary: string;
  timestamp: string;
  replayed?: boolean;
  scoreboard?: Scoreboard;
  matchStatus?: MatchSnapshot['status'];
  target?: number | null;
  resultText?: string | null;
  topScorer?: BatterStats | null;
  leadingWicketTaker?: BowlerStats | null;
}

export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface PredictionRecord {
  id: number;
  matchId: string;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  actualRuns: number | null;
  points: number | null;
  status: 'pending' | 'scored';
  createdAt: string;
}

export interface PredictionResultToast {
  predictionId: number;
  userId: number;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  actualRuns: number;
  actualBucket: PredictionBucket;
  points: number;
  outcome: 'exact' | 'adjacent' | 'miss';
}

export interface LeaderboardEntry {
  rank: number;
  userId: number;
  name: string;
  points: number;
  predictionsCount: number;
  exactHits: number;
  adjacentHits: number;
}

export interface ChatMessage {
  id: number;
  matchId: string;
  userId: number;
  userName: string;
  userRole: Role;
  text: string;
  createdAt: string;
}

export type ConnectionState = 'connecting' | 'live' | 'reconnecting' | 'offline';
export type NavTab = 'match' | 'predict' | 'chat' | 'leaderboard' | 'ask';

// Sportmonks Live Cricket API types
export interface RealTeam {
  id: number | null;
  name: string;
  code: string;
  imagePath: string | null;
}

export interface RealRunSummary {
  inning: number;
  teamId: number | null;
  teamCode: string;
  score: number;
  wickets: number;
  overs: number;
  pp1: string | null;
}

export interface RealFixtureSummary {
  id: number;
  league: { id: number | null; name: string; code: string; imagePath: string | null };
  round: string;
  type: string;
  status: string;
  isLive: boolean;
  startingAt: string | null;
  note: string;
  venue: { name: string; city: string } | null;
  localTeam: RealTeam;
  visitorTeam: RealTeam;
  runs: RealRunSummary[];
}

export interface RealFixturesResponse {
  provider: string;
  configured: boolean;
  live: RealFixtureSummary[];
  recent: RealFixtureSummary[];
  upcoming: RealFixtureSummary[];
  leagues: Array<{ id: number; name: string; code: string; imagePath: string | null }>;
  updatedAt: string;
}

export interface RealBatterRow {
  id: number;
  name: string;
  imagePath: string | null;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  active: boolean;
  out: boolean;
}

export interface RealBowlerRow {
  id: number;
  name: string;
  imagePath: string | null;
  overs: number;
  maidens: number;
  runs: number;
  wickets: number;
  wides: number;
  noBalls: number;
  economy: number;
  active: boolean;
}

export interface RealInningDetail {
  code: string;
  inning: number;
  teamName: string;
  teamCode: string;
  teamImage: string | null;
  score: number;
  wickets: number;
  overs: number;
  batters: RealBatterRow[];
  bowlers: RealBowlerRow[];
}

export interface RealFixtureScorecard extends RealFixtureSummary {
  tossWon: string | null;
  elected: string | null;
  innings: RealInningDetail[];
  updatedAt: string;
}
