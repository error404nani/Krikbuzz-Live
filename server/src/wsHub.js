'use strict';

const { WebSocketServer, WebSocket } = require('ws');
const { URL } = require('node:url');
const { rowToBall } = require('./db');

const REDIS_CHANNEL = 'krikbuzz:events';

/**
 * WebSocket Hub with strict replay-then-live guarantee and Redis Pub/Sub
 * multi-instance fan-out (G1):
 *
 * - On connect to `/ws?matchId=<id>&since=<seq>`:
 *   1. Register client in `replaying` state with an in-memory buffer queue
 *      synchronously BEFORE querying SQLite for missed balls.
 *   2. Query all persisted balls with `seq > since` ordered ASC by `seq`.
 *   3. Stream missed balls in order, recording `lastSentSeq`.
 *   4. Drain any concurrent live balls captured in the buffer queue whose
 *      `seq > lastSentSeq` (strict dedup by seq).
 *   5. Switch client to `live` mode for sub-10ms fan-out.
 *
 * - When `redisUrl` is configured, every `broadcast(matchId, payload)` delivers
 *   to local sockets AND publishes `{ origin, matchId, payload }` to Redis
 *   Pub/Sub channel `krikbuzz:events`. Sibling instances ignore their own
 *   `origin` and fan out to all sockets connected to them.
 */
class WsHub {
  constructor(server, db, { redisUrl = '', instanceId = '' } = {}) {
    this.db = db;
    this.redisUrl = redisUrl;
    this.rooms = new Map(); // matchId -> Set<ClientState>
    this.wss = new WebSocketServer({ server, path: '/ws' });
    this.instanceId = instanceId || `${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
    this.redisPub = null;
    this.redisSub = null;
    this.redisChannel = REDIS_CHANNEL;
    this.redisReady = Promise.resolve(false);

    this.wss.on('connection', (ws, req) => this.handleConnection(ws, req));

    // Periodic heartbeat to prune dead TCP sockets
    this.heartbeat = setInterval(() => {
      for (const clients of this.rooms.values()) {
        for (const client of clients) {
          if (!client.isAlive) {
            client.ws.terminate();
            clients.delete(client);
            continue;
          }
          client.isAlive = false;
          try {
            client.ws.ping();
          } catch {
            clients.delete(client);
          }
        }
      }
    }, 25000);
    if (this.heartbeat.unref) this.heartbeat.unref();

    if (this.redisUrl) {
      this.redisReady = this.initRedisPubSub().catch(() => false);
    }
  }

  async initRedisPubSub() {
    try {
      const redis = require('redis');
      const socketOpts = { reconnectStrategy: (retries) => (retries > 3 ? false : 300) };
      const pub = redis.createClient({ url: this.redisUrl, socket: socketOpts });
      const sub = pub.duplicate();

      // Prevent unhandled 'error' events from crashing the process when Redis is down
      pub.on('error', () => {});
      sub.on('error', () => {});

      await Promise.all([pub.connect(), sub.connect()]);
      await sub.subscribe(this.redisChannel, (raw) => {
        try {
          const envelope = JSON.parse(raw);
          if (!envelope || envelope.origin === this.instanceId) return;
          this.localBroadcast(envelope.matchId, envelope.payload);
        } catch {
          // ignore malformed pub/sub frame
        }
      });

      this.redisPub = pub;
      this.redisSub = sub;
      console.log(`[WsHub:${this.instanceId}] Redis Pub/Sub connected (${this.redisChannel})`);
      return true;
    } catch (err) {
      console.warn(
        `[WsHub:${this.instanceId}] Could not connect to Redis at ${this.redisUrl} (${err?.message || 'error'}); running single-node hub.`
      );
      return false;
    }
  }

  ready() {
    return this.redisReady;
  }

  getRoom(matchId) {
    if (!this.rooms.has(matchId)) {
      this.rooms.set(matchId, new Set());
    }
    return this.rooms.get(matchId);
  }

  handleConnection(ws, req) {
    let parsedUrl;
    try {
      parsedUrl = new URL(req.url, 'http://localhost');
    } catch {
      ws.close(1008, 'Invalid URL');
      return;
    }

    const matchId = parsedUrl.searchParams.get('matchId') || 'demo';
    const sinceParam = parsedUrl.searchParams.get('since');
    const hasSince = sinceParam !== null && sinceParam !== '';
    const sinceSeq = hasSince ? Math.max(0, Number.parseInt(sinceParam, 10) || 0) : null;

    const client = {
      ws,
      matchId,
      isAlive: true,
      replaying: hasSince,
      buffer: [],
      lastSentSeq: sinceSeq !== null ? sinceSeq : 0,
    };

    // Synchronously join room BEFORE reading missed balls so no concurrent broadcast escapes
    const room = this.getRoom(matchId);
    room.add(client);

    ws.on('pong', () => {
      client.isAlive = true;
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw));
        if (msg.type === 'ping') {
          this.safeSend(ws, { type: 'pong', ts: msg.ts, serverTs: Date.now() });
        }
      } catch {
        // ignore invalid client frames
      }
    });

    ws.on('close', () => {
      room.delete(client);
      if (room.size === 0) this.rooms.delete(matchId);
    });

    ws.on('error', () => {
      room.delete(client);
    });

    const matchRow = this.db
      .prepare('SELECT id, next_seq, match_epoch, status, current_innings FROM matches WHERE id = ?')
      .get(matchId);
    const latestSeq = matchRow ? Math.max(0, matchRow.next_seq - 1) : 0;

    if (hasSince) {
      const missedRows = this.db
        .prepare('SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC')
        .all(matchId, sinceSeq);

      const missedCount = missedRows.length;
      this.safeSend(ws, {
        type: 'connected',
        matchId,
        instanceId: this.instanceId,
        latestSeq,
        replayingCount: missedCount,
        serverTs: Date.now(),
      });

      for (const row of missedRows) {
        const ball = rowToBall(row);
        if (ball.seq > client.lastSentSeq) {
          this.safeSend(ws, { type: 'ball', ...ball, replayed: true });
          client.lastSentSeq = ball.seq;
        }
      }

      // Drain any concurrent live events queued during replay, deduping balls by seq
      let safety = 0;
      while (client.buffer.length > 0 && safety < 500) {
        safety += 1;
        const queued = client.buffer.shift();
        if (queued.type === 'ball') {
          if (queued.seq > client.lastSentSeq) {
            this.safeSend(ws, queued);
            client.lastSentSeq = queued.seq;
          }
        } else {
          this.safeSend(ws, queued);
        }
      }

      client.replaying = false;
      if (missedCount > 0) {
        this.safeSend(ws, {
          type: 'sync_complete',
          matchId,
          syncedBalls: missedCount,
          lastSeq: client.lastSentSeq,
        });
      }
    } else {
      this.safeSend(ws, {
        type: 'connected',
        matchId,
        instanceId: this.instanceId,
        latestSeq,
        replayingCount: 0,
        serverTs: Date.now(),
      });
    }
  }

  safeSend(ws, payload) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  broadcast(matchId, payload) {
    this.localBroadcast(matchId, payload);
    if (this.redisPub && this.redisPub.isOpen) {
      this.redisPub
        .publish(
          this.redisChannel,
          JSON.stringify({ origin: this.instanceId, matchId, payload })
        )
        .catch(() => {});
    }
  }

  localBroadcast(matchId, payload) {
    const room = this.rooms.get(matchId);
    if (!room || room.size === 0) return;

    const encoded = JSON.stringify(payload);
    for (const client of room) {
      if (client.ws.readyState !== WebSocket.OPEN) {
        room.delete(client);
        continue;
      }
      if (client.replaying) {
        client.buffer.push(payload);
        continue;
      }
      if (payload.type === 'ball') {
        if (payload.seq <= client.lastSentSeq) continue;
        client.lastSentSeq = payload.seq;
      }
      client.ws.send(encoded);
    }
  }

  getStats() {
    let totalClients = 0;
    const byMatch = {};
    for (const [matchId, clients] of this.rooms.entries()) {
      byMatch[matchId] = clients.size;
      totalClients += clients.size;
    }
    return {
      instanceId: this.instanceId,
      totalClients,
      byMatch,
      redisEnabled: Boolean(this.redisPub?.isOpen && this.redisSub?.isOpen),
    };
  }

  async close() {
    clearInterval(this.heartbeat);
    const closers = [];
    if (this.redisSub?.isOpen) closers.push(this.redisSub.quit().catch(() => {}));
    if (this.redisPub?.isOpen) closers.push(this.redisPub.quit().catch(() => {}));
    await Promise.all(closers);
    this.wss.close();
  }
}

module.exports = { WsHub, REDIS_CHANNEL };
