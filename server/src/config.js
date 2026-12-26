'use strict';

const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

const config = {
  port: Number(process.env.PORT) || 4000,
  jwtSecret: process.env.JWT_SECRET || 'krikbuzz-dev-secret-change-in-production-9f8e7d6c',
  dbPath: process.env.DB_PATH
    ? path.resolve(process.cwd(), process.env.DB_PATH)
    : path.resolve(__dirname, '../data/krikbuzz.db'),
  simIntervalMs: Math.max(500, Number(process.env.SIM_INTERVAL_MS) || 2800),
  demoOversPerInnings: Math.max(2, Number(process.env.DEMO_OVERS_PER_INNINGS) || 6),
  autoStartSimulator: process.env.DISABLE_SIMULATOR !== 'true',
  groqApiKey: process.env.GROQ_API_KEY || '',
  groqModel: process.env.GROQ_MODEL || 'openai/gpt-oss-20b',
  redisUrl: process.env.REDIS_URL || '',
  cricketApiKey: process.env.CRICKET_API_KEY || '',
  cricketApiBaseUrl: (process.env.CRICKET_API_BASE_URL || 'https://cricket.sportmonks.com/api/v2.0').replace(/\/+$/, ''),
  tokenTtlSeconds: 60 * 60 * 24 * 7, // 7 days
};

module.exports = config;
