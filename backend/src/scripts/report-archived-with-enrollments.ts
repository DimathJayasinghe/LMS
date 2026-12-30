export {};

/**
 * Lists archived classes that still have active enrollments. Those students lose access once the archive rule
 * (D-STRUCTURE-5) is released, so run this against the real database before that release. Reads only.
 *   DATABASE_URL=... npx tsx src/scripts/report-archived-with-enrollments.ts
 */

import 'dotenv/config';
import { Pool } from 'pg';

const QUERY = `
  SELECT c."id", c."name", c."year", count(*)::int AS students
  FROM "Course" c
  JOIN "Enrollment" e ON e."courseId" = c."id" AND e."isActive"
  JOIN "User" u ON u."id" = e."userId" AND u."deletedAt" IS NULL
  WHERE NOT c."isActive"
  GROUP BY c."id", c."name", c."year"
  ORDER BY students DESC, c."name"`;

const main = async (): Promise<void> => {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is required.');

  const pool = new Pool({ connectionString });
  try {
    const { rows } = await pool.query<{ id: string; name: string; year: number; students: number }>(QUERY);
    if (rows.length === 0) {
      console.log('No archived class has active enrollments.');
      return;
    }
    console.log(`${rows.length} archived class(es) with active enrollments:`);
    for (const row of rows) console.log(`  ${row.id}  ${row.name} ${row.year}: ${row.students}`);
  } finally {
    await pool.end();
  }
};

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
