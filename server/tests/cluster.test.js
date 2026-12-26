'use strict';

const net = require('node:net');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { WebSocket } = require('ws');
const { createApp } = require('../src/index');

/**
 * Lightweight RESP2 Pub/Sub TCP broker for self-contained CI testing when no
 * external Redis server is running. Uses the REAL `redis` npm client over TCP
 * so WsHub's actual publish/subscribe/reconnect code paths are exercised.
 *
 * If `REDIS_URL` is set in the environment, the test connects to that real
 * Redis server instead.
 */
function parseRespCommands(state, chunk) {
  state.buf = Buffer.concat([state.buf, chunk]);
  const commands = [];

  while (state.buf.length > 0) {
    if (state.buf[0] === 42) { // '*' array
      const nl = state.buf.indexOf('\r\n');
      if (nl === -1) break;
      const count = Number.parseInt(state.buf.subarray(1, nl).toString('utf8'), 10);
      let pos = nl + 2;
      const args = [];
      let complete = true;

      for (let i = 0; i < count; i += 1) {
        if (pos >= state.buf.length || state.buf[pos] !== 36) { complete = false; break; }
        const lenEnd = state.buf.indexOf('\r\n', pos);
        if (lenEnd === -1) { complete = false; break; }
        const len = Number.parseInt(state.buf.subarray(pos + 1, lenEnd).toString('utf8'), 10);
        const valStart = lenEnd + 2;
        const valEnd = valStart + len;
        if (valEnd + 2 > state.buf.length) { complete = false; break; }
        args.push(state.buf.subarray(valStart, valEnd).toString('utf8'));
        pos = valEnd + 2;
      }

      if (!complete) break;
      state.buf = state.buf.subarray(pos);
      commands.push(args);
    } else {
      const nl = state.buf.indexOf('\r\n');
      if (nl === -1) break;
      const line = state.buf.subarray(0, nl).toString('utf8').trim();
      state.buf = state.buf.subarray(nl + 2);
      if (line) commands.push(line.split(/\s+/));
    }
  }
  return commands;
}

function encodeBulk(str) {
  const b = Buffer.from(String(str), 'utf8');
  return Buffer.concat([Buffer.from(`$${b.length}\r\n`), b, Buffer.from('\r\n')]);
}

function encodeArray(items, prefix = '*') {
  const parts = [Buffer.from(`${prefix}${items.length}\r\n`)];
  for (const item of items) {
    if (typeof item === 'number') parts.push(Buffer.from(`:${item}\r\n`));
    else parts.push(encodeBulk(item));
  }
  return Buffer.concat(parts);
}

function startEmbeddedRespPubSub() {
  const channels = new Map(); // channel -> Set<socket>
  const sockets = new Set();

  const server = net.createServer((socket) => {
    sockets.add(socket);
    const state = { buf: Buffer.alloc(0), subscribed: new Set() };

    socket.on('data', (chunk) => {
      const cmds = parseRespCommands(state, chunk);
      for (const args of cmds) {
        const cmd = String(args[0] || '').toUpperCase();
        if (cmd === 'PING') {
          socket.write(state.subscribed.size > 0 ? encodeArray(['pong', args[1] || '']) : '+PONG\r\n');
        } else if (cmd === 'HELLO') {
          const proto = args[1] === '3' ? 3 : 2;
          if (proto === 3) {
            // Minimal valid RESP3 HELLO response for node-redis v6
            socket.write(
              '%4\r\n' +
              '$6\r\nserver\r\n$5\r\nredis\r\n' +
              '$7\r\nversion\r\n$5\r\n7.2.0\r\n' +
              '$5\r\nproto\r\n:3\r\n' +
              '$2\r\nid\r\n:1\r\n'
            );
          } else {
            socket.write(encodeArray(['server', 'redis', 'version', '7.2.0', 'proto', 2, 'id', 1]));
          }
        } else if (cmd === 'CLIENT') {
          const sub = String(args[1] || '').toUpperCase();
          if (sub === 'MAINT_NOTIFICATIONS') {
            socket.write('+OK\r\n');
          } else {
            socket.write('+OK\r\n');
          }
        } else if (cmd === 'SELECT' || cmd === 'QUIT') {
          socket.write('+OK\r\n');
          if (cmd === 'QUIT') socket.end();
        } else if (cmd === 'SUBSCRIBE') {
          for (const ch of args.slice(1)) {
            if (!channels.has(ch)) channels.set(ch, new Set());
            channels.get(ch).add(socket);
            state.subscribed.add(ch);
            socket.write(encodeArray(['subscribe', ch, state.subscribed.size], '>'));
          }
        } else if (cmd === 'UNSUBSCRIBE') {
          const targets = args.slice(1);
          for (const ch of targets) {
            channels.get(ch)?.delete(socket);
            state.subscribed.delete(ch);
            socket.write(encodeArray(['unsubscribe', ch, state.subscribed.size], '>'));
          }
        } else if (cmd === 'PUBLISH') {
          const ch = args[1];
          const msg = args[2] ?? '';
          const subs = channels.get(ch);
          let count = 0;
          if (subs) {
            const frame = encodeArray(['message', ch, msg], '>');
            for (const sub of subs) {
              if (!sub.destroyed) {
                sub.write(frame);
                count += 1;
              }
            }
          }
          socket.write(`:${count}\r\n`);
        } else {
          socket.write('+OK\r\n');
        }
      }
    });

    const cleanup = () => {
      sockets.delete(socket);
      for (const ch of state.subscribed) {
        channels.get(ch)?.delete(socket);
      }
    };
    socket.on('close', cleanup);
    socket.on('error', cleanup);
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        url: `redis://127.0.0.1:${addr.port}`,
        close: () =>
          new Promise((res) => {
            for (const s of sockets) s.destroy();
            server.close(() => res());
          }),
      });
    });
  });
}

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages = [];
    ws.on('message', (raw) => {
      try { messages.push(JSON.parse(String(raw))); } catch {}
    });
    ws.once('open', () => resolve({ ws, messages }));
    ws.once('error', reject);
  });
}

function waitFor(predicate, timeoutMs = 3000, intervalMs = 15) {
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

describe('G1 — Multi-Instance WebSocket Fan-Out over Redis Pub/Sub', () => {
  let broker = null;
  let redisUrl = process.env.REDIS_URL || '';
  let node1;
  let node2;
  let url1;
  let url2;
  let wsUrl1;
  let wsUrl2;

  before(async () => {
    if (!redisUrl) {
      broker = await startEmbeddedRespPubSub();
      redisUrl = broker.url;
    }

    node1 = createApp({
      dbPath: ':memory:',
      autoStartSimulator: false,
      redisUrl,
      instanceId: 'node-1',
    });
    node2 = createApp({
      dbPath: ':memory:',
      autoStartSimulator: false,
      redisUrl,
      instanceId: 'node-2',
    });

    const [r1, r2] = await Promise.all([node1.wsHub.ready(), node2.wsHub.ready()]);
    assert.equal(r1, true, 'node-1 must connect to Redis Pub/Sub');
    assert.equal(r2, true, 'node-2 must connect to Redis Pub/Sub');

    await new Promise((res) => node1.server.listen(0, '127.0.0.1', res));
    await new Promise((res) => node2.server.listen(0, '127.0.0.1', res));

    url1 = `http://127.0.0.1:${node1.server.address().port}`;
    url2 = `http://127.0.0.1:${node2.server.address().port}`;
    wsUrl1 = `ws://127.0.0.1:${node1.server.address().port}`;
    wsUrl2 = `ws://127.0.0.1:${node2.server.address().port}`;
  });

  after(async () => {
    await Promise.all([node1.wsHub.close(), node2.wsHub.close()]);
    await Promise.all([
      new Promise((res) => node1.server.close(res)),
      new Promise((res) => node2.server.close(res)),
    ]);
    node1.db.close();
    node2.db.close();
    if (broker) await broker.close();
  });

  it('reports redisEnabled=true and distinct instanceId on both instances', async () => {
    const [h1, h2] = await Promise.all([
      fetch(`${url1}/api/health`).then((r) => r.json()),
      fetch(`${url2}/api/health`).then((r) => r.json()),
    ]);
    assert.equal(h1.ws.redisEnabled, true);
    assert.equal(h2.ws.redisEnabled, true);
    assert.equal(h1.ws.instanceId, 'node-1');
    assert.equal(h2.ws.instanceId, 'node-2');
  });

  it('broadcasts a ball emitted on node-1 to WS clients on node-2 via Redis Pub/Sub with zero duplicates', async () => {
    const c1 = await connectWs(`${wsUrl1}/ws?matchId=demo`);
    const c2 = await connectWs(`${wsUrl2}/ws?matchId=demo`);
    try {
      const login = await fetch(`${url1}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'admin@krikbuzz.live', password: 'Password123!' }),
      }).then((r) => r.json());

      const t0 = Date.now();
      const sim = await fetch(`${url1}/api/matches/demo/simulate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${login.token}`,
        },
        body: JSON.stringify({ outcome: '6' }),
      });
      assert.equal(sim.status, 200);

      await Promise.all([
        waitFor(() => c1.messages.some((m) => m.type === 'ball' && m.seq === 1), 1000, 10),
        waitFor(() => c2.messages.some((m) => m.type === 'ball' && m.seq === 1), 1000, 10),
      ]);
      const elapsed = Date.now() - t0;
      assert.ok(elapsed < 1000, `Cross-instance fan-out took ${elapsed}ms`);

      // Wait briefly to confirm node-1 ignored its own Redis echo (zero duplicate balls)
      await new Promise((res) => setTimeout(res, 120));
      const c1Seq1 = c1.messages.filter((m) => m.type === 'ball' && m.seq === 1);
      const c2Seq1 = c2.messages.filter((m) => m.type === 'ball' && m.seq === 1);
      assert.equal(c1Seq1.length, 1, 'node-1 client must receive seq 1 exactly once');
      assert.equal(c2Seq1.length, 1, 'node-2 client must receive seq 1 exactly once');
    } finally {
      c1.ws.close();
      c2.ws.close();
    }
  });

  it('fans out a fan chat message from node-1 to WS clients connected to node-2', async () => {
    const c2 = await connectWs(`${wsUrl2}/ws?matchId=demo`);
    try {
      const login = await fetch(`${url1}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'fan@krikbuzz.live', password: 'Password123!' }),
      }).then((r) => r.json());

      const chat = await fetch(`${url1}/api/matches/demo/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${login.token}`,
        },
        body: JSON.stringify({ text: 'Cross-instance cheer from node-1!' }),
      });
      assert.equal(chat.status, 201);

      await waitFor(
        () =>
          c2.messages.some(
            (m) => m.type === 'chat' && m.message?.text === 'Cross-instance cheer from node-1!'
          ),
        1000,
        10
      );
    } finally {
      c2.ws.close();
    }
  });
});
