'use strict';

const express = require('express');
const { rowToBall } = require('./db');
const {
  hashPassword,
  verifyPassword,
  signToken,
  createAuthMiddleware,
  sanitizeUser,
} = require('./auth');
const { VALID_BUCKETS } = require('./cricketEngine');
const { moderateChatMessage, askTheMatch } = require('./aiService');
const { getMatchSnapshot, getLeaderboard } = require('./simulator');
const sportmonks = require('./sportmonksService');

function createChatRateLimiter({ max = 5, windowMs = 10_000 } = {}) {
  const hits = new Map(); // userId -> number[] timestamps
  return function checkRateLimit(userId) {
    const now = Date.now();
    const list = (hits.get(userId) || []).filter((ts) => now - ts < windowMs);
    if (list.length >= max) {
      const oldest = list[0];
      const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
      hits.set(userId, list);
      return { allowed: false, remaining: 0, retryAfterSec };
    }
    list.push(now);
    hits.set(userId, list);
    return { allowed: true, remaining: max - list.length, retryAfterSec: 0 };
  };
}

function createApiRouter(db, wsHub, simulator) {
  const router = express.Router();
  const { requireAuth, optionalAuth, requireRole } = createAuthMiddleware(db);
  const checkChatRateLimit = createChatRateLimiter({ max: 5, windowMs: 10_000 });

  // 1. Health Check
  router.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      ws: wsHub.getStats(),
    });
  });

  // 1b. Real Cricket API (Sportmonks v2.0 — cached server-side, key never exposed)
  router.get('/live-cricket/fixtures', async (req, res) => {
    if (!sportmonks.isConfigured()) {
      return res.status(503).json({
        configured: false,
        error: 'CRICKET_API_KEY is not configured on the server.',
      });
    }
    try {
      const force = req.query.refresh === '1' || req.query.refresh === 'true';
      const data = await sportmonks.getFixtures({ force });
      return res.json(data);
    } catch (err) {
      return res.status(502).json({
        configured: true,
        error: err.message || 'Unable to fetch live cricket fixtures.',
      });
    }
  });

  router.get('/live-cricket/fixtures/:fixtureId', async (req, res) => {
    if (!sportmonks.isConfigured()) {
      return res.status(503).json({
        configured: false,
        error: 'CRICKET_API_KEY is not configured on the server.',
      });
    }
    try {
      const fixture = await sportmonks.getFixtureScorecard(req.params.fixtureId);
      return res.json({ fixture });
    } catch (err) {
      return res.status(502).json({
        configured: true,
        error: err.message || 'Unable to fetch fixture scorecard.',
      });
    }
  });

  // 2. Authentication
  router.post('/auth/signup', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const name = String(req.body?.name || '').trim();

    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: 'A valid email address is required.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }
    if (name.length < 2) {
      return res.status(400).json({ error: 'Name must be at least 2 characters.' });
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    // Security: Always assign 'fan' role server-side on signup (never trust req.body.role)
    const passwordHash = hashPassword(password);
    const now = new Date().toISOString();
    const result = db
      .prepare('INSERT INTO users (email, password_hash, name, role, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(email, passwordHash, name, 'fan', now);

    const userRow = db
      .prepare('SELECT id, email, name, role FROM users WHERE id = ?')
      .get(result.lastInsertRowid);
    const user = sanitizeUser(userRow);
    const token = signToken(user);

    return res.status(201).json({ token, user });
  });

  router.post('/auth/login', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const userRow = db
      .prepare('SELECT id, email, password_hash, name, role FROM users WHERE email = ?')
      .get(email);

    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const user = sanitizeUser(userRow);
    const token = signToken(user);
    return res.json({ token, user });
  });

  router.get('/auth/me', requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  // 3. Matches & Sequenced Balls
  router.get('/matches', (_req, res) => {
    const rows = db.prepare('SELECT id FROM matches ORDER BY id = ? DESC, updated_at DESC').all('demo');
    const matches = rows.map((r) => getMatchSnapshot(db, r.id)).filter(Boolean);
    res.json({ matches });
  });

  router.get('/matches/:id', (req, res) => {
    const snapshot = getMatchSnapshot(db, req.params.id);
    if (!snapshot) return res.status(404).json({ error: 'Match not found.' });
    res.json({ match: snapshot });
  });

  router.get('/matches/:id/balls', (req, res) => {
    const matchId = req.params.id;
    const matchRow = db.prepare('SELECT id FROM matches WHERE id = ?').get(matchId);
    if (!matchRow) return res.status(404).json({ error: 'Match not found.' });

    const sinceRaw = req.query.since;
    const since = sinceRaw !== undefined && sinceRaw !== '' ? Number.parseInt(String(sinceRaw), 10) : 0;
    const safeSince = Number.isFinite(since) ? since : 0;

    const rows = db
      .prepare('SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC')
      .all(matchId, safeSince);

    res.json({ balls: rows.map(rowToBall) });
  });

  router.get('/matches/:id/summary', (req, res) => {
    const snapshot = getMatchSnapshot(db, req.params.id);
    if (!snapshot) return res.status(404).json({ error: 'Match not found.' });
    res.json({ summaries: snapshot.summaries });
  });

  // 4. Predictions & Leaderboard
  router.get('/matches/:id/predictions', requireAuth, (req, res) => {
    const matchRow = db.prepare('SELECT id, match_epoch FROM matches WHERE id = ?').get(req.params.id);
    if (!matchRow) return res.status(404).json({ error: 'Match not found.' });

    const rows = db
      .prepare(
        `SELECT id, match_id, innings, over_num, bucket, actual_runs, points_awarded, status, created_at
         FROM predictions
         WHERE match_id = ? AND match_epoch = ? AND user_id = ?
         ORDER BY innings DESC, over_num DESC`
      )
      .all(matchRow.id, matchRow.match_epoch, req.user.id);

    res.json({
      predictions: rows.map((r) => ({
        id: r.id,
        matchId: r.match_id,
        innings: r.innings,
        over: r.over_num,
        bucket: r.bucket,
        actualRuns: r.actual_runs,
        points: r.points_awarded,
        status: r.status,
        createdAt: r.created_at,
      })),
    });
  });

  router.post('/matches/:id/predictions', requireAuth, (req, res) => {
    const matchId = req.params.id;
    const matchRow = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
    if (!matchRow) return res.status(404).json({ error: 'Match not found.' });

    const innings = Number.parseInt(req.body?.innings, 10);
    const over = Number.parseInt(req.body?.over, 10);
    const bucket = String(req.body?.bucket || '').trim();

    if (!VALID_BUCKETS.includes(bucket)) {
      return res.status(400).json({ error: 'Invalid bucket. Must be "0-5", "6-10", or "11+".' });
    }
    if (!Number.isInteger(innings) || innings < 1 || innings > 2) {
      return res.status(400).json({ error: 'Invalid innings. Must be 1 or 2.' });
    }
    if (!Number.isInteger(over) || over < 1 || over > matchRow.overs_per_innings) {
      return res.status(400).json({
        error: `Invalid over. Must be between 1 and ${matchRow.overs_per_innings}.`,
      });
    }

    // Lock check: reject if match is completed, innings already passed, or ANY ball exists in target (innings, over)
    if (matchRow.status === 'completed') {
      return res.status(409).json({ error: 'Match is completed; predictions are locked.' });
    }
    if (innings < matchRow.current_innings) {
      return res.status(409).json({ error: `Innings ${innings} is already complete; predictions are locked.` });
    }
    const existingBall = db
      .prepare(
        'SELECT seq FROM balls WHERE match_id = ? AND match_epoch = ? AND innings = ? AND over_num = ? LIMIT 1'
      )
      .get(matchId, matchRow.match_epoch, innings, over);

    if (existingBall) {
      return res.status(409).json({
        error: `Over ${over} (innings ${innings}) has already started and is locked for predictions.`,
      });
    }

    // Check duplicate prediction per user per (match, epoch, innings, over)
    const duplicate = db
      .prepare(
        `SELECT id FROM predictions
         WHERE match_id = ? AND match_epoch = ? AND user_id = ? AND innings = ? AND over_num = ?`
      )
      .get(matchId, matchRow.match_epoch, req.user.id, innings, over);

    if (duplicate) {
      return res.status(409).json({
        error: `You have already submitted a prediction for Innings ${innings}, Over ${over}.`,
      });
    }

    const now = new Date().toISOString();
    try {
      const info = db
        .prepare(
          `INSERT INTO predictions (
            match_id, match_epoch, user_id, innings, over_num, bucket, status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`
        )
        .run(matchId, matchRow.match_epoch, req.user.id, innings, over, bucket, now);

      return res.status(201).json({
        prediction: {
          id: info.lastInsertRowid,
          matchId,
          innings,
          over,
          bucket,
          status: 'pending',
          points: null,
          createdAt: now,
        },
      });
    } catch {
      return res.status(409).json({
        error: `Duplicate prediction for Innings ${innings}, Over ${over}.`,
      });
    }
  });

  router.get('/matches/:id/leaderboard', (req, res) => {
    const matchId = req.params.id;
    const matchRow = db.prepare('SELECT id FROM matches WHERE id = ?').get(matchId);
    if (!matchRow) return res.status(404).json({ error: 'Match not found.' });

    const leaderboard = getLeaderboard(db, matchId);
    res.json({ leaderboard });
  });

  // 5. Fan Chat (Rate Limited: 5 msgs / 10s + AI Moderation HTTP 422)
  router.get('/matches/:id/chat', (req, res) => {
    const matchId = req.params.id;
    const rows = db
      .prepare(
        `SELECT id, match_id, user_id, user_name, user_role, text, created_at
         FROM chat_messages
         WHERE match_id = ?
         ORDER BY id DESC
         LIMIT 60`
      )
      .all(matchId);

    res.json({
      messages: rows.reverse().map((r) => ({
        id: r.id,
        matchId: r.match_id,
        userId: r.user_id,
        userName: r.user_name,
        userRole: r.user_role,
        text: r.text,
        createdAt: r.created_at,
      })),
    });
  });

  router.post('/matches/:id/chat', requireAuth, async (req, res) => {
    const matchId = req.params.id;
    const matchRow = db.prepare('SELECT id FROM matches WHERE id = ?').get(matchId);
    if (!matchRow) return res.status(404).json({ error: 'Match not found.' });

    // 1. Check rate limit (max 5 messages per 10 seconds per user)
    const rate = checkChatRateLimit(req.user.id);
    if (!rate.allowed) {
      res.set('Retry-After', String(rate.retryAfterSec));
      return res.status(429).json({
        error: `Rate limit exceeded (max 5 messages per 10 seconds). Please wait ${rate.retryAfterSec}s.`,
        retryAfterSec: rate.retryAfterSec,
      });
    }

    const text = String(req.body?.text || '').trim();
    if (!text) {
      return res.status(400).json({ error: 'Message text is required.' });
    }

    // 2. AI + deterministic abuse/toxicity moderation before saving or broadcasting
    const mod = await moderateChatMessage(text);
    if (!mod.allowed) {
      return res.status(422).json({
        error: mod.reason || 'Message blocked by moderation.',
        reason: mod.reason,
        moderated: true,
      });
    }

    const now = new Date().toISOString();
    const info = db
      .prepare(
        `INSERT INTO chat_messages (match_id, user_id, user_name, user_role, text, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(matchId, req.user.id, req.user.name, req.user.role, text, now);

    const message = {
      id: info.lastInsertRowid,
      matchId,
      userId: req.user.id,
      userName: req.user.name,
      userRole: req.user.role,
      text,
      createdAt: now,
    };

    wsHub.broadcast(matchId, { type: 'chat', message });
    return res.status(201).json({ message, remainingInWindow: rate.remaining });
  });

  // 6. Grounded AI "Ask the Match"
  router.post('/matches/:id/ask', optionalAuth, async (req, res) => {
    const matchId = req.params.id;
    const snapshot = getMatchSnapshot(db, matchId);
    if (!snapshot) return res.status(404).json({ error: 'Match not found.' });

    const question = String(req.body?.question || '').trim();
    if (!question) {
      return res.status(400).json({ error: 'Please provide a question.' });
    }

    const result = await askTheMatch(question, snapshot);
    return res.json({
      answer: result.answer,
      grounded: true,
      refused: Boolean(result.refused),
      asOfSeq: snapshot.latestSeq,
    });
  });

  // 7. Admin Simulation Control (strictly admin role only)
  router.post('/matches/:id/simulate', requireRole('admin'), (req, res) => {
    const matchId = req.params.id;
    const matchRow = db.prepare('SELECT id FROM matches WHERE id = ?').get(matchId);
    if (!matchRow) return res.status(404).json({ error: 'Match not found.' });

    if (typeof req.body?.paused === 'boolean') {
      const paused = simulator.setPaused(req.body.paused);
      return res.json({ ok: true, paused });
    }

    const outcome = req.body?.outcome ? String(req.body.outcome) : null;
    const result = simulator.deliverNextBall(matchId, outcome);
    if (!result) {
      return res.status(409).json({ error: 'Simulator is busy delivering a ball. Try again.' });
    }

    return res.json({
      ok: true,
      ball: result.ball,
      scoreboard: result.snapshot.scoreboard,
    });
  });

  return router;
}

module.exports = { createApiRouter };
