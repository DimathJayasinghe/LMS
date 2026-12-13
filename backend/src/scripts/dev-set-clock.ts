import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { DEFAULT_ORGANIZATION_ID } from '../utils/constants';
import { assertClockScriptAllowed, parseClockArgs, writeClockOffset } from './dev-set-clock-lib';

/**
 * Sets the local test clock: `npm run dev:set-clock -- 2026-12-10T08:00:00+05:30`, or `-- --reset` for real time.
 * In the compose stack: `docker compose exec backend node dist/scripts/dev-set-clock.js <moment>`.
 */
const run = async (): Promise<void> => {
  assertClockScriptAllowed(process.env);
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required.');
  const command = parseClockArgs(process.argv.slice(2), new Date());
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const db = new PrismaClient({ adapter: new PrismaPg(pool) });
  try {
    await writeClockOffset(db, DEFAULT_ORGANIZATION_ID, command.kind === 'reset' ? null : command.offsetMs);
    const reads = new Date(Date.now() + (command.kind === 'reset' ? 0 : command.offsetMs));
    console.log(command.kind === 'reset' ? 'Clock reset to real time.' : 'Clock set.', `It now reads ${reads.toISOString()} (${reads.toLocaleString('en-GB', { timeZone: 'Asia/Colombo' })} in Colombo).`);
  } finally {
    await db.$disconnect();
    await pool.end();
  }
};

run().catch((error: Error) => { console.error(error.message); process.exitCode = 1; });
