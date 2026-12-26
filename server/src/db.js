'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

function createDatabase(dbPath) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('fan', 'admin')) DEFAULT 'fan',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS matches (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      format TEXT NOT NULL DEFAULT 'T6 Blitz',
      venue TEXT NOT NULL,
      team_a TEXT NOT NULL,
      team_a_short TEXT NOT NULL,
      team_a_color TEXT NOT NULL,
      team_b TEXT NOT NULL,
      team_b_short TEXT NOT NULL,
      team_b_color TEXT NOT NULL,
      overs_per_innings INTEGER NOT NULL DEFAULT 6,
      status TEXT NOT NULL CHECK (status IN ('live', 'innings_break', 'completed')) DEFAULT 'live',
      current_innings INTEGER NOT NULL DEFAULT 1,
      match_epoch INTEGER NOT NULL DEFAULT 1,
      target INTEGER,
      toss_text TEXT NOT NULL,
      result_text TEXT,
      next_seq INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS balls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      match_epoch INTEGER NOT NULL DEFAULT 1,
      innings INTEGER NOT NULL,
      over_num INTEGER NOT NULL,
      ball_in_over INTEGER NOT NULL,
      runs INTEGER NOT NULL,
      extras INTEGER NOT NULL DEFAULT 0,
      extra_type TEXT,
      total_runs INTEGER NOT NULL,
      is_legal INTEGER NOT NULL DEFAULT 1,
      wicket INTEGER NOT NULL DEFAULT 0,
      wicket_type TEXT,
      dismissed_batter TEXT,
      batsman TEXT NOT NULL,
      non_striker TEXT NOT NULL,
      bowler TEXT NOT NULL,
      commentary TEXT NOT NULL DEFAULT '',
      timestamp TEXT NOT NULL,
      UNIQUE (match_id, seq),
      FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls (match_id, seq);
    CREATE INDEX IF NOT EXISTS idx_balls_match_epoch_innings ON balls (match_id, match_epoch, innings, seq);

    CREATE TABLE IF NOT EXISTS predictions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id TEXT NOT NULL,
      match_epoch INTEGER NOT NULL DEFAULT 1,
      user_id INTEGER NOT NULL,
      innings INTEGER NOT NULL,
      over_num INTEGER NOT NULL,
      bucket TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
      actual_runs INTEGER,
      points_awarded INTEGER,
      status TEXT NOT NULL CHECK (status IN ('pending', 'scored')) DEFAULT 'pending',
      created_at TEXT NOT NULL,
      UNIQUE (match_id, match_epoch, user_id, innings, over_num),
      FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_predictions_lookup ON predictions (match_id, match_epoch, innings, over_num);

    CREATE TABLE IF NOT EXISTS chat_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id TEXT NOT NULL,
      user_id INTEGER NOT NULL,
      user_name TEXT NOT NULL,
      user_role TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_chat_match_id ON chat_messages (match_id, id);

    CREATE TABLE IF NOT EXISTS innings_summaries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id TEXT NOT NULL,
      match_epoch INTEGER NOT NULL DEFAULT 1,
      innings INTEGER NOT NULL,
      batting_team TEXT NOT NULL,
      score_line TEXT NOT NULL,
      highlights_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (match_id, match_epoch, innings),
      FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE
    );
  `);

  return db;
}

function rowToBall(row) {
  if (!row) return null;
  return {
    seq: row.seq,
    matchId: row.match_id,
    matchEpoch: row.match_epoch,
    innings: row.innings,
    over: row.over_num,
    ballInOver: row.ball_in_over,
    runs: row.runs,
    extras: row.extras,
    extraType: row.extra_type || null,
    totalRuns: row.total_runs,
    isLegal: Boolean(row.is_legal),
    wicket: Boolean(row.wicket),
    wicketType: row.wicket_type || null,
    dismissedBatter: row.dismissed_batter || null,
    batsman: row.batsman,
    nonStriker: row.non_striker,
    bowler: row.bowler,
    commentary: row.commentary || '',
    timestamp: row.timestamp,
  };
}

module.exports = {
  createDatabase,
  rowToBall,
};
