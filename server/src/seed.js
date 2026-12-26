'use strict';

const config = require('./config');
const { createDatabase } = require('./db');
const { hashPassword } = require('./auth');
const { ensureDemoMatch } = require('./simulator');

function seedDatabase(db) {
  ensureDemoMatch(db);
  const now = new Date().toISOString();

  const accounts = [
    {
      email: 'admin@krikbuzz.live',
      password: 'Password123!',
      name: 'Match Director',
      role: 'admin',
    },
    {
      email: 'fan@krikbuzz.live',
      password: 'Password123!',
      name: 'Aarav Sharma',
      role: 'fan',
    },
  ];

  const upsert = db.prepare(
    `INSERT OR IGNORE INTO users (email, password_hash, name, role, created_at)
     VALUES (?, ?, ?, ?, ?)`
  );

  for (const acc of accounts) {
    upsert.run(acc.email, hashPassword(acc.password), acc.name, acc.role, now);
  }
}

if (require.main === module) {
  const db = createDatabase(config.dbPath);
  seedDatabase(db);
  console.log('Seeded Krikbuzz Live database at:', config.dbPath);
  console.log('  Admin: admin@krikbuzz.live / Password123!');
  console.log('  Fan:   fan@krikbuzz.live   / Password123!');
  db.close();
}

module.exports = { seedDatabase };
