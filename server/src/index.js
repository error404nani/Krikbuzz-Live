'use strict';

const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const express = require('express');
const cors = require('cors');

const config = require('./config');
const { createDatabase } = require('./db');
const { WsHub } = require('./wsHub');
const { MatchSimulator, ensureDemoMatch } = require('./simulator');
const { createApiRouter } = require('./routes');
const { seedDatabase } = require('./seed');

function createApp(options = {}) {
  const dbPath = options.dbPath ?? config.dbPath;
  const autoStartSim = options.autoStartSimulator ?? config.autoStartSimulator;
  const db = createDatabase(dbPath);
  ensureDemoMatch(db);
  seedDatabase(db);

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  const server = http.createServer(app);
  const wsHub = new WsHub(server, db, {
    redisUrl: options.redisUrl ?? config.redisUrl,
    instanceId: options.instanceId || process.env.INSTANCE_ID || '',
  });
  const simulator = new MatchSimulator(db, wsHub);

  app.use('/api', createApiRouter(db, wsHub, simulator));

  // Serve built React client in production if client/dist exists
  const clientDist = path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get(/^(?!\/api|\/ws).*/, (_req, res) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  // Error handler
  app.use((err, _req, res, _next) => {
    console.error('[Server Error]', err);
    res.status(500).json({ error: 'Internal server error.' });
  });

  if (autoStartSim) {
    // Emit a few initial balls immediately on fresh DB so the dashboard is alive from second 0
    const ballCount = db
      .prepare('SELECT COUNT(*) AS cnt FROM balls WHERE match_id = ?')
      .get('demo').cnt;
    if (ballCount === 0) {
      for (let i = 0; i < 4; i += 1) {
        simulator.deliverNextBall('demo');
      }
    }
    simulator.start();
  }

  return { app, server, db, wsHub, simulator };
}

if (require.main === module) {
  const { server, simulator, wsHub, db } = createApp();
  server.listen(config.port, () => {
    console.log(`\n⚡ Krikbuzz Live server running at http://localhost:${config.port}`);
    console.log(`   REST API:   http://localhost:${config.port}/api/health`);
    console.log(`   WebSocket:  ws://localhost:${config.port}/ws?matchId=demo&since=0`);
    console.log(`   Simulator:  ${config.simIntervalMs}ms interval (demo match always live)\n`);
  });

  const shutdown = () => {
    simulator.stop();
    wsHub.close();
    server.close(() => {
      db.close();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

module.exports = { createApp };
