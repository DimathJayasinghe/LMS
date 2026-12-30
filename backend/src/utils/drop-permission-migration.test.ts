import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';

/** D-IDENTITY-4: the per-user override table was never read by code. Dropping it must not discard anyone's rows. */
const sql = () => readFileSync(resolve(__dirname, '../../prisma/migrations/20261230300000_drop_permission/migration.sql'), 'utf8');

describe('dropping the Permission table', () => {
  it('refuses to run while the table holds any row, before anything is dropped', () => {
    const statements = sql().replace(/^--.*$/gm, '');
    const refusal = statements.search(/IF EXISTS \(SELECT 1 FROM "Permission"\) THEN\s+RAISE EXCEPTION/);
    const drop = statements.indexOf('DROP TABLE "Permission"');
    expect(refusal).toBeGreaterThanOrEqual(0);
    expect(drop).toBeGreaterThan(refusal);
  });

  it('leaves no model behind', () => {
    expect(Prisma.dmmf.datamodel.models.map((m) => m.name)).not.toContain('Permission');
  });
});
