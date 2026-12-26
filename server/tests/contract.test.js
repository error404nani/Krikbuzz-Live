'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { WebSocket } = require('ws');
const { createApp } = require('../src/index');
const { computeInningsStats, scorePrediction } = require('../src/cricketEngine');

let baseUrl;
let wsBaseUrl;
let ctx;
let adminToken;
let fanToken;
let secondFanToken;

async function apiJson(path, options = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, headers: res.headers };
}

function connectWs(path) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${wsBaseUrl}${path}`);
    const messages = [];
    ws.on('message', (raw) => {
      try {
        messages.push(JSON.parse(String(raw)));
      } catch {}
    });
    ws.once('open', () => resolve({ ws, messages }));
    ws.once('error', reject);
  });
}

function waitFor(predicate, timeoutMs = 3000, intervalMs = 20) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const timer = setInterval(() => {
      if (predicate()) {
        clearInterval(timer);
        resolve();
      } else if (Date.now() - start > timeoutMs) {
        clearInterval(timer);
        reject(new Error(`Timed out after ${timeoutMs}ms`));
      }
    }, intervalMs);
  });
}

describe('Krikbuzz Live — Unit Tests (Cricket Math & Scoring)', () => {
  it('calculates legal balls, extras, overs, and CRR accurately', () => {
    const balls = [
      { seq: 1, innings: 1, over: 1, ballInOver: 1, runs: 4, extras: 0, extraType: null, totalRuns: 4, isLegal: true, wicket: false, batsman: 'A', nonStriker: 'B', bowler: 'X' },
      { seq: 2, innings: 1, over: 1, ballInOver: 1, runs: 0, extras: 1, extraType: 'wide', totalRuns: 1, isLegal: false, wicket: false, batsman: 'A', nonStriker: 'B', bowler: 'X' },
      { seq: 3, innings: 1, over: 1, ballInOver: 2, runs: 6, extras: 0, extraType: null, totalRuns: 6, isLegal: true, wicket: false, batsman: 'A', nonStriker: 'B', bowler: 'X' },
      { seq: 4, innings: 1, over: 1, ballInOver: 2, runs: 1, extras: 1, extraType: 'noball', totalRuns: 2, isLegal: false, wicket: false, batsman: 'A', nonStriker: 'B', bowler: 'X' },
      { seq: 5, innings: 1, over: 1, ballInOver: 3, runs: 0, extras: 0, extraType: null, totalRuns: 0, isLegal: true, wicket: true, wicketType: 'bowled', dismissedBatter: 'B', batsman: 'B', nonStriker: 'A', bowler: 'X' },
    ];
    const stats = computeInningsStats(balls, 1, 6);
    assert.equal(stats.runs, 13);
    assert.equal(stats.extras, 2);
    assert.equal(stats.wides, 1);
    assert.equal(stats.noBalls, 1);
    assert.equal(stats.legalBalls, 3);
    assert.equal(stats.overs, '0.3'); // wides & noballs did NOT advance legal ball count!
    assert.equal(stats.wickets, 1);
    assert.equal(stats.crr, 26); // 13 / (3/6) = 26.00
    assert.equal(typeof stats.striker.strikeRate, 'number');
    assert.equal(typeof stats.nonStriker.strikeRate, 'number');
  });

  it('scores predictions accurately (+10 exact, +3 adjacent, 0 miss)', () => {
    assert.equal(scorePrediction('0-5', 4).points, 10);
    assert.equal(scorePrediction('0-5', 7).points, 3);
    assert.equal(scorePrediction('0-5', 14).points, 0);
    assert.equal(scorePrediction('6-10', 8).points, 10);
    assert.equal(scorePrediction('6-10', 3).points, 3);
    assert.equal(scorePrediction('6-10', 12).points, 3);
    assert.equal(scorePrediction('11+', 15).points, 10);
    assert.equal(scorePrediction('11+', 9).points, 3);
    assert.equal(scorePrediction('11+', 2).points, 0);
  });
});

describe('Krikbuzz Live — Full API & WebSocket Contract Suite', () => {
  before(async () => {
    ctx = createApp({ dbPath: ':memory:', autoStartSimulator: false });
    await new Promise((resolve) => ctx.server.listen(0, '127.0.0.1', resolve));
    const addr = ctx.server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
    wsBaseUrl = `ws://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    ctx.simulator.stop();
    ctx.wsHub.close();
    await new Promise((resolve) => ctx.server.close(resolve));
    ctx.db.close();
  });

  it('GET /api/health returns { status: "ok" }', async () => {
    const res = await apiJson('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.data.status, 'ok');
  });

  it('Auth signup forces fan role & login returns valid JWT', async () => {
    const signup = await apiJson('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({
        email: 'tester@example.com',
        password: 'Password123!',
        name: 'Test Fan',
        role: 'admin', // Attempted privilege escalation — MUST be ignored
      }),
    });
    assert.equal(signup.status, 201);
    assert.ok(signup.data.token);
    assert.equal(signup.data.user.role, 'fan');
    fanToken = signup.data.token;

    const signup2 = await apiJson('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({
        email: 'tester2@example.com',
        password: 'Password123!',
        name: 'Second Fan',
      }),
    });
    assert.equal(signup2.status, 201);
    secondFanToken = signup2.data.token;

    // Login as seeded admin
    const adminLogin = await apiJson('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'admin@krikbuzz.live', password: 'Password123!' }),
    });
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.data.user.role, 'admin');
    adminToken = adminLogin.data.token;
  });

  it('GET /api/matches includes always-live demo match', async () => {
    const res = await apiJson('/api/matches');
    assert.equal(res.status, 200);
    const demo = res.data.matches.find((m) => m.id === 'demo');
    assert.ok(demo, 'demo match must exist');
  });

  it('POST /api/matches/demo/simulate enforces 401 unauthenticated, 403 fan, 200 admin', async () => {
    const noAuth = await apiJson('/api/matches/demo/simulate', { method: 'POST' });
    assert.equal(noAuth.status, 401);

    const asFan = await apiJson('/api/matches/demo/simulate', {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` },
    });
    assert.equal(asFan.status, 403);

    const asAdmin = await apiJson('/api/matches/demo/simulate', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ outcome: '4' }),
    });
    assert.equal(asAdmin.status, 200);
    assert.equal(asAdmin.data.ball.seq, 1);
    assert.equal(asAdmin.data.ball.runs, 4);
  });

  it('Predictions: rejects invalid bucket, rejects started over, prevents duplicates, auto-scores & updates leaderboard', async () => {
    // Over 1 already has ball seq 1 → MUST be locked (409)
    const locked = await apiJson('/api/matches/demo/predictions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10' }),
    });
    assert.equal(locked.status, 409);

    // Invalid bucket → 400
    const badBucket = await apiJson('/api/matches/demo/predictions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ innings: 1, over: 2, bucket: '99+' }),
    });
    assert.equal(badBucket.status, 400);

    // Valid prediction for Over 2 (not started yet)
    const pred1 = await apiJson('/api/matches/demo/predictions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ innings: 1, over: 2, bucket: '11+' }),
    });
    assert.equal(pred1.status, 201);

    // Duplicate prediction for same user/innings/over → 409
    const dup = await apiJson('/api/matches/demo/predictions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ innings: 1, over: 2, bucket: '0-5' }),
    });
    assert.equal(dup.status, 409);

    // Second fan picks adjacent bucket '6-10'
    const pred2 = await apiJson('/api/matches/demo/predictions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${secondFanToken}` },
      body: JSON.stringify({ innings: 1, over: 2, bucket: '6-10' }),
    });
    assert.equal(pred2.status, 201);

    // Complete over 1 (5 more legal balls of 1 run)
    for (let i = 0; i < 5; i += 1) {
      const r = await apiJson('/api/matches/demo/simulate', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ outcome: '1' }),
      });
      assert.equal(r.status, 200);
    }

    // Deliver over 2 with 6 x 2 runs = 12 runs ('11+' bucket)
    for (let i = 0; i < 6; i += 1) {
      const r = await apiJson('/api/matches/demo/simulate', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ outcome: '2' }),
      });
      assert.equal(r.status, 200);
    }

    // Leaderboard must award 10 pts to fan1 (exact 11+) and 3 pts to fan2 (adjacent 6-10)
    const lb = await apiJson('/api/matches/demo/leaderboard');
    assert.equal(lb.status, 200);
    const entry1 = lb.data.leaderboard.find((e) => e.name === 'Test Fan');
    const entry2 = lb.data.leaderboard.find((e) => e.name === 'Second Fan');
    assert.equal(entry1.points, 10);
    assert.equal(entry2.points, 3);
  });

  it('GET /api/matches/demo/balls?since=<seq> returns strictly newer balls ordered ASC', async () => {
    const res = await apiJson('/api/matches/demo/balls?since=8');
    assert.equal(res.status, 200);
    assert.equal(res.data.balls.length, 4); // seqs 9, 10, 11, 12
    assert.deepEqual(
      res.data.balls.map((b) => b.seq),
      [9, 10, 11, 12]
    );
  });

  it('WebSocket reconnect replay (/ws?matchId=demo&since=5) delivers zero-gap ordered balls + live fan-out', async () => {
    const client = await connectWs('/ws?matchId=demo&since=5');
    try {
      await waitFor(() =>
        client.messages.some((m) => m.type === 'ball' && m.seq === 12)
      );
      const replayedSeqs = client.messages
        .filter((m) => m.type === 'ball')
        .map((m) => m.seq);
      assert.deepEqual(replayedSeqs, [6, 7, 8, 9, 10, 11, 12]);

      // Now trigger a live ball (seq 13) and verify delivery + async commentary
      const t0 = Date.now();
      await apiJson('/api/matches/demo/simulate', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ outcome: '6' }),
      });

      await waitFor(() =>
        client.messages.some((m) => m.type === 'ball' && m.seq === 13)
      );
      const elapsed = Date.now() - t0;
      assert.ok(elapsed < 1000, `Expected <1s delivery, got ${elapsed}ms`);

      await waitFor(() =>
        client.messages.some((m) => m.type === 'commentary' && m.seq === 13)
      );
      const allBallSeqs = client.messages
        .filter((m) => m.type === 'ball')
        .map((m) => m.seq);
      assert.deepEqual(allBallSeqs, [6, 7, 8, 9, 10, 11, 12, 13]);
    } finally {
      client.ws.close();
    }
  });

  it('50 concurrent WebSocket clients receive every live ball in under 1 second', async () => {
    const clients = await Promise.all(
      Array.from({ length: 50 }, () => connectWs('/ws?matchId=demo&since=13'))
    );
    try {
      const t0 = Date.now();
      await apiJson('/api/matches/demo/simulate', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ outcome: 'wicket' }),
      });

      await waitFor(
        () =>
          clients.every((c) =>
            c.messages.some((m) => m.type === 'ball' && m.seq === 14)
          ),
        1000,
        10
      );
      const elapsed = Date.now() - t0;
      assert.ok(elapsed < 1000, `50-client fan-out took ${elapsed}ms`);
    } finally {
      for (const c of clients) c.ws.close();
    }
  });

  it('Fan chat: broadcasts approved messages, blocks abuse (HTTP 422), and rate limits 6th msg (HTTP 429)', async () => {
    const listener = await connectWs('/ws?matchId=demo&since=14');
    try {
      // Abusive message → HTTP 422
      const abusive = await apiJson('/api/matches/demo/chat', {
        method: 'POST',
        headers: { Authorization: `Bearer ${fanToken}` },
        body: JSON.stringify({ text: 'You are such an idiot shut up' }),
      });
      assert.equal(abusive.status, 422);

      // Clean messages (4 more allowed inside the 5/10s window since 422 also counted or not — let's use secondFanToken for exact 5/10s test!)
      for (let i = 1; i <= 5; i += 1) {
        const ok = await apiJson('/api/matches/demo/chat', {
          method: 'POST',
          headers: { Authorization: `Bearer ${secondFanToken}` },
          body: JSON.stringify({ text: `Go team! Cheer #${i}` }),
        });
        assert.equal(ok.status, 201, `Message #${i} should succeed`);
      }

      // 6th message within 10 seconds → HTTP 429
      const limited = await apiJson('/api/matches/demo/chat', {
        method: 'POST',
        headers: { Authorization: `Bearer ${secondFanToken}` },
        body: JSON.stringify({ text: 'One too many!' }),
      });
      assert.equal(limited.status, 429);

      // Verify WS received broadcast
      await waitFor(() =>
        listener.messages.some(
          (m) => m.type === 'chat' && m.message?.text === 'Go team! Cheer #1'
        )
      );
    } finally {
      listener.ws.close();
    }
  });

  it('Ask the Match: grounded answer matches stored stats and refuses out-of-scope questions', async () => {
    const scoreRes = await apiJson('/api/matches/demo/ask', {
      method: 'POST',
      body: JSON.stringify({ question: 'Who is the top scorer?' }),
    });
    assert.equal(scoreRes.status, 200);
    assert.equal(scoreRes.data.grounded, true);
    assert.match(scoreRes.data.answer, /runs/i);

    const refusal = await apiJson('/api/matches/demo/ask', {
      method: 'POST',
      body: JSON.stringify({ question: 'What is the weather in Mumbai right now?' }),
    });
    assert.equal(refusal.status, 200);
    assert.equal(refusal.data.refused, true);
    assert.match(refusal.data.answer, /only answer|isn't available|not available/i);
  });
});
