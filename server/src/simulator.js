'use strict';

const config = require('./config');
const { rowToBall } = require('./db');
const {
  TEAMS,
  scorePrediction,
  computeInningsStats,
  buildMatchSnapshot,
  createNextBallData,
} = require('./cricketEngine');
const { generateBallCommentary, generateInningsSummary } = require('./aiService');

function ensureDemoMatch(db) {
  const existing = db.prepare('SELECT id FROM matches WHERE id = ?').get('demo');
  if (existing) return existing;

  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO matches (
      id, title, format, venue,
      team_a, team_a_short, team_a_color,
      team_b, team_b_short, team_b_color,
      overs_per_innings, status, current_innings, match_epoch,
      target, toss_text, result_text, next_seq, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'demo',
    'Mumbai Mavericks vs Bengaluru Titans',
    `T${config.demoOversPerInnings} Blitz`,
    'Wankhede Night Arena, Mumbai',
    TEAMS.teamA.name,
    TEAMS.teamA.short,
    TEAMS.teamA.color,
    TEAMS.teamB.name,
    TEAMS.teamB.short,
    TEAMS.teamB.color,
    config.demoOversPerInnings,
    'live',
    1,
    1,
    null,
    'Mumbai Mavericks won the toss and elected to bat',
    null,
    1,
    now
  );

  return db.prepare('SELECT id FROM matches WHERE id = ?').get('demo');
}

function getEpochBalls(db, matchId, matchEpoch) {
  return db
    .prepare(
      'SELECT * FROM balls WHERE match_id = ? AND match_epoch = ? ORDER BY seq ASC'
    )
    .all(matchId, matchEpoch)
    .map(rowToBall);
}

function getMatchSummaries(db, matchId, matchEpoch) {
  return db
    .prepare(
      'SELECT * FROM innings_summaries WHERE match_id = ? AND match_epoch = ? ORDER BY innings ASC'
    )
    .all(matchId, matchEpoch);
}

function getLeaderboard(db, matchId) {
  const rows = db
    .prepare(`
      SELECT
        u.id AS user_id,
        u.name AS name,
        COALESCE(SUM(p.points_awarded), 0) AS points,
        COUNT(p.id) AS predictions_count,
        COALESCE(SUM(CASE WHEN p.points_awarded = 10 THEN 1 ELSE 0 END), 0) AS exact_hits,
        COALESCE(SUM(CASE WHEN p.points_awarded = 3 THEN 1 ELSE 0 END), 0) AS adjacent_hits
      FROM users u
      LEFT JOIN predictions p ON p.user_id = u.id AND p.match_id = ?
      WHERE p.id IS NOT NULL OR u.role = 'fan'
      GROUP BY u.id, u.name
      ORDER BY points DESC, exact_hits DESC, adjacent_hits DESC, predictions_count DESC, u.name ASC
      LIMIT 50
    `)
    .all(matchId);

  return rows.map((r, idx) => ({
    rank: idx + 1,
    userId: r.user_id,
    name: r.name,
    points: Number(r.points) || 0,
    predictionsCount: Number(r.predictions_count) || 0,
    exactHits: Number(r.exact_hits) || 0,
    adjacentHits: Number(r.adjacent_hits) || 0,
  }));
}

function getMatchSnapshot(db, matchId) {
  const matchRow = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
  if (!matchRow) return null;
  const epochBalls = getEpochBalls(db, matchId, matchRow.match_epoch);
  const summaries = getMatchSummaries(db, matchId, matchRow.match_epoch);
  return buildMatchSnapshot(matchRow, epochBalls, summaries);
}

function scoreOverPredictions(db, matchId, matchEpoch, innings, overNum, actualRuns) {
  const pending = db
    .prepare(
      `SELECT id, user_id, bucket FROM predictions
       WHERE match_id = ? AND match_epoch = ? AND innings = ? AND over_num = ? AND status = 'pending'`
    )
    .all(matchId, matchEpoch, innings, overNum);

  if (pending.length === 0) return [];

  const updateStmt = db.prepare(
    `UPDATE predictions SET actual_runs = ?, points_awarded = ?, status = 'scored' WHERE id = ?`
  );

  const results = [];
  for (const pred of pending) {
    const { points, actualBucket, outcome } = scorePrediction(pred.bucket, actualRuns);
    updateStmt.run(actualRuns, points, pred.id);
    results.push({
      predictionId: pred.id,
      userId: pred.user_id,
      innings,
      over: overNum,
      bucket: pred.bucket,
      actualRuns,
      actualBucket,
      points,
      outcome,
    });
  }
  return results;
}

class MatchSimulator {
  constructor(db, wsHub) {
    this.db = db;
    this.wsHub = wsHub;
    this.intervalId = null;
    this.paused = false;
    this.pendingResetAt = null;
    this.pendingInningsBreakAt = null;
    this.delivering = false;
  }

  start() {
    ensureDemoMatch(this.db);
    if (this.intervalId) return;
    this.intervalId = setInterval(() => {
      if (this.paused) return;
      this.tick('demo');
    }, config.simIntervalMs);
    if (this.intervalId.unref) this.intervalId.unref();
  }

  stop() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  setPaused(paused) {
    this.paused = Boolean(paused);
    this.wsHub.broadcast('demo', { type: 'sim_state', paused: this.paused });
    return this.paused;
  }

  tick(matchId = 'demo') {
    const matchRow = this.db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
    if (!matchRow) return;

    const now = Date.now();
    if (matchRow.status === 'innings_break') {
      if (!this.pendingInningsBreakAt) {
        this.pendingInningsBreakAt = now + 4000;
        return;
      }
      if (now >= this.pendingInningsBreakAt) {
        this.pendingInningsBreakAt = null;
        this.db
          .prepare(`UPDATE matches SET status = 'live', current_innings = 2, updated_at = ? WHERE id = ?`)
          .run(new Date().toISOString(), matchId);
        const snapshot = getMatchSnapshot(this.db, matchId);
        this.wsHub.broadcast(matchId, { type: 'match_state', match: snapshot });
      }
      return;
    }

    if (matchRow.status === 'completed') {
      if (!this.pendingResetAt) {
        this.pendingResetAt = now + 6000;
        return;
      }
      if (now >= this.pendingResetAt) {
        this.pendingResetAt = null;
        this.resetMatchLoop(matchId);
      }
      return;
    }

    this.deliverNextBall(matchId);
  }

  resetMatchLoop(matchId) {
    const matchRow = this.db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
    if (!matchRow) return;
    const newEpoch = matchRow.match_epoch + 1;
    const now = new Date().toISOString();

    // Keep monotonically increasing `next_seq` so replay `since=<seq>` NEVER breaks across loops!
    this.db
      .prepare(`
        UPDATE matches
        SET status = 'live',
            current_innings = 1,
            match_epoch = ?,
            target = NULL,
            result_text = NULL,
            updated_at = ?
        WHERE id = ?
      `)
      .run(newEpoch, now, matchId);

    const snapshot = getMatchSnapshot(this.db, matchId);
    this.wsHub.broadcast(matchId, {
      type: 'match_reset',
      matchId,
      matchEpoch: newEpoch,
      match: snapshot,
    });
  }

  deliverNextBall(matchId = 'demo', forcedOutcome = null) {
    if (this.delivering) return null;
    this.delivering = true;

    try {
      let matchRow = this.db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
      if (!matchRow) return null;

      // If admin manually triggers simulate during break or after completion, advance cleanly
      if (matchRow.status === 'innings_break') {
        this.pendingInningsBreakAt = null;
        this.db
          .prepare(`UPDATE matches SET status = 'live', current_innings = 2, updated_at = ? WHERE id = ?`)
          .run(new Date().toISOString(), matchId);
        matchRow = this.db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
      } else if (matchRow.status === 'completed') {
        this.pendingResetAt = null;
        this.resetMatchLoop(matchId);
        matchRow = this.db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
      }

      const epochBallsBefore = getEpochBalls(dbRef(this.db), matchId, matchRow.match_epoch);
      const ballData = createNextBallData(matchRow, epochBallsBefore, forcedOutcome);
      const seq = matchRow.next_seq;
      const nowIso = new Date().toISOString();

      // Persist ball & increment seq atomically inside SQLite transaction
      this.db.exec('BEGIN IMMEDIATE');
      try {
        this.db
          .prepare(`
            INSERT INTO balls (
              match_id, seq, match_epoch, innings, over_num, ball_in_over,
              runs, extras, extra_type, total_runs, is_legal,
              wicket, wicket_type, dismissed_batter,
              batsman, non_striker, bowler, commentary, timestamp
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .run(
            matchId,
            seq,
            matchRow.match_epoch,
            ballData.innings,
            ballData.over,
            ballData.ballInOver,
            ballData.runs,
            ballData.extras,
            ballData.extraType,
            ballData.totalRuns,
            ballData.isLegal ? 1 : 0,
            ballData.wicket ? 1 : 0,
            ballData.wicketType,
            ballData.dismissedBatter,
            ballData.batsman,
            ballData.nonStriker,
            ballData.bowler,
            '',
            nowIso
          );

        this.db
          .prepare('UPDATE matches SET next_seq = ?, updated_at = ? WHERE id = ?')
          .run(seq + 1, nowIso, matchId);

        this.db.exec('COMMIT');
      } catch (err) {
        this.db.exec('ROLLBACK');
        throw err;
      }

      const persistedBall = rowToBall(
        this.db
          .prepare('SELECT * FROM balls WHERE match_id = ? AND seq = ?')
          .get(matchId, seq)
      );

      const epochBallsAfter = [...epochBallsBefore, persistedBall];
      const activeStats = computeInningsStats(
        epochBallsAfter,
        ballData.innings,
        matchRow.overs_per_innings
      );

      // Check over completion → score predictions for this over
      let scoredPredictions = [];
      const overJustCompleted = ballData.isLegal && ballData.ballInOver === 6;
      if (overJustCompleted) {
        const overSummary = activeStats.overSummaries.find((o) => o.over === ballData.over);
        const actualOverRuns = overSummary ? overSummary.runs : 0;
        scoredPredictions = scoreOverPredictions(
          this.db,
          matchId,
          matchRow.match_epoch,
          ballData.innings,
          ballData.over,
          actualOverRuns
        );
      }

      // Check innings/match completion
      let inningsConcluded = false;
      let concludedStats = null;
      if (ballData.innings === 1 && activeStats.isComplete) {
        inningsConcluded = true;
        concludedStats = activeStats;
        const target = activeStats.runs + 1;
        this.db
          .prepare(
            `UPDATE matches SET status = 'innings_break', target = ?, updated_at = ? WHERE id = ?`
          )
          .run(target, nowIso, matchId);
        this.pendingInningsBreakAt = Date.now() + 4500;
      } else if (ballData.innings === 2) {
        const target = matchRow.target || computeInningsStats(epochBallsAfter, 1, matchRow.overs_per_innings).runs + 1;
        const chasedDown = activeStats.runs >= target;
        if (chasedDown || activeStats.isComplete) {
          inningsConcluded = true;
          concludedStats = activeStats;
          let resultText;
          if (chasedDown) {
            const wicketsLeft = 10 - activeStats.wickets;
            resultText = `${activeStats.battingTeam} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'}`;
          } else if (activeStats.runs === target - 1) {
            resultText = 'Match Tied!';
          } else {
            const margin = target - 1 - activeStats.runs;
            resultText = `${activeStats.bowlingTeam} won by ${margin} run${margin === 1 ? '' : 's'}`;
          }
          this.db
            .prepare(
              `UPDATE matches SET status = 'completed', result_text = ?, updated_at = ? WHERE id = ?`
            )
            .run(resultText, nowIso, matchId);
          this.pendingResetAt = Date.now() + 6500;
        }
      }

      const snapshot = getMatchSnapshot(this.db, matchId);

      // 1. Broadcast ball IMMEDIATELY over WebSocket (non-blocking — never wait on LLM!)
      const broadcastPayload = {
        type: 'ball',
        ...persistedBall,
        scoreboard: snapshot.scoreboard,
        matchStatus: snapshot.status,
        target: snapshot.target,
        resultText: snapshot.resultText,
        topScorer: snapshot.topScorer,
        leadingWicketTaker: snapshot.leadingWicketTaker,
      };
      this.wsHub.broadcast(matchId, broadcastPayload);

      // Broadcast prediction scores & refreshed leaderboard if an over completed
      if (overJustCompleted && scoredPredictions.length > 0) {
        this.wsHub.broadcast(matchId, {
          type: 'prediction_scored',
          matchId,
          innings: ballData.innings,
          over: ballData.over,
          results: scoredPredictions,
          leaderboard: getLeaderboard(this.db, matchId),
        });
      }

      // 2. Async non-blocking 1-line AI commentary generation → persist & emit `"type": "commentary"`
      this.emitAsyncCommentary(matchId, persistedBall);

      // 3. Async AI Innings Summary (3 grounded highlights) when an innings concludes
      if (inningsConcluded && concludedStats) {
        this.emitAsyncInningsSummary(matchId, matchRow.match_epoch, concludedStats);
      }

      return { ball: persistedBall, snapshot };
    } finally {
      this.delivering = false;
    }
  }

  emitAsyncCommentary(matchId, ball) {
    generateBallCommentary(ball)
      .then((commentary) => {
        if (!commentary) return;
        this.db
          .prepare('UPDATE balls SET commentary = ? WHERE match_id = ? AND seq = ?')
          .run(commentary, matchId, ball.seq);
        this.wsHub.broadcast(matchId, {
          type: 'commentary',
          matchId,
          seq: ball.seq,
          commentary,
        });
      })
      .catch(() => {
        // Non-blocking: never crash live feed if commentary fails
      });
  }

  emitAsyncInningsSummary(matchId, matchEpoch, innStats) {
    generateInningsSummary(innStats)
      .then((highlights) => {
        const now = new Date().toISOString();
        const scoreLine = `${innStats.runs}/${innStats.wickets} (${innStats.overs} ov)`;
        this.db
          .prepare(`
            INSERT OR REPLACE INTO innings_summaries (
              match_id, match_epoch, innings, batting_team, score_line, highlights_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
          `)
          .run(
            matchId,
            matchEpoch,
            innStats.innings,
            innStats.battingTeam,
            scoreLine,
            JSON.stringify(highlights),
            now
          );
        this.wsHub.broadcast(matchId, {
          type: 'innings_summary',
          matchId,
          summary: {
            innings: innStats.innings,
            battingTeam: innStats.battingTeam,
            scoreLine,
            highlights,
            createdAt: now,
          },
        });
      })
      .catch(() => {});
  }
}

function dbRef(db) {
  return db;
}

module.exports = {
  MatchSimulator,
  ensureDemoMatch,
  getEpochBalls,
  getLeaderboard,
  getMatchSnapshot,
  scoreOverPredictions,
};
