import bcrypt from 'bcryptjs';
import path from 'path';
import { fileURLToPath } from 'url';
import { env } from '../config/env.js';
import { closePool, withTransaction } from './pool.js';
import { logger } from '../utils/logger.js';

const __filename = fileURLToPath(import.meta.url);

export async function runSeed() {
  await withTransaction(async (client) => {
    // 1. Seed exact 'demo' match (idempotent, preserves live state if already running)
    await client.query(
      `
      INSERT INTO matches (
        id, home_team, away_team, home_short, away_short, venue, format,
        overs_per_innings, status, batting_team, bowling_team,
        current_innings, current_over, total_runs, total_wickets, legal_balls, match_cycle
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'live', $2, $3, 1, '0.0', 0, 0, 0, 1)
      ON CONFLICT (id) DO NOTHING
      `,
      [
        env.demoMatchId,
        'Mumbai Mavericks',
        'Bengaluru Strikers',
        'MUM',
        'BLR',
        'Wankhede Stadium, Mumbai',
        'T20',
        env.demoOversPerInnings,
      ]
    );

    // 2. Seed secure admin account from environment variables
    const adminPasswordHash = await bcrypt.hash(env.adminPassword, 12);
    await client.query(
      `
      INSERT INTO users (name, email, password_hash, role)
      VALUES ($1, $2, $3, 'admin')
      ON CONFLICT (email) DO UPDATE
      SET role = 'admin',
          updated_at = NOW()
      `,
      [env.adminName, env.adminEmail.toLowerCase(), adminPasswordHash]
    );

    // 3. Optional demo fan account for quick evaluation
    if (env.seedDemoFan) {
      const fanPasswordHash = await bcrypt.hash(env.demoFanPassword, 10);
      await client.query(
        `
        INSERT INTO users (name, email, password_hash, role)
        VALUES ($1, $2, $3, 'fan')
        ON CONFLICT (email) DO NOTHING
        `,
        [env.demoFanName, env.demoFanEmail.toLowerCase(), fanPasswordHash]
      );
    }

    // 4. Seed a few rival fans so leaderboard looks alive only if empty
    const demoRivals = [
      { name: 'Rohan Sharma', email: 'rohan.rival@krikbuzz.live' },
      { name: 'Ananya Verma', email: 'ananya.rival@krikbuzz.live' },
      { name: 'Vikram Patel', email: 'vikram.rival@krikbuzz.live' },
    ];
    for (const rival of demoRivals) {
      const hash = await bcrypt.hash('RivalDemo123!', 10);
      await client.query(
        `
        INSERT INTO users (name, email, password_hash, role)
        VALUES ($1, $2, $3, 'fan')
        ON CONFLICT (email) DO NOTHING
        `,
        [rival.name, rival.email, hash]
      );
    }
  });

  logger.info(`Seed completed. Demo match ID: "${env.demoMatchId}", Admin: ${env.adminEmail}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  runSeed()
    .then(async () => {
      await closePool();
      process.exit(0);
    })
    .catch(async (err) => {
      logger.error('Seed failed:', err);
      await closePool();
      process.exit(1);
    });
}
