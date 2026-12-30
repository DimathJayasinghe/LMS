import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// The scoped client does not see raw SQL. Every statement must take an advisory lock only, or limit every table it
// reads to one organization. `scripts/` (operator tooling) and `tenancy/` (test support) work across organizations on purpose.
const SRC = path.resolve(__dirname, '..');
const RAW = /^\$(queryRaw|executeRaw)(Unsafe)?$/;

const templateText = (template: ts.TemplateLiteral): string =>
  ts.isNoSubstitutionTemplateLiteral(template) ? template.text : [template.head.text, ...template.templateSpans.map((s) => s.literal.text)].join('?');

/** The SQL of `Prisma.sql\`...\``, or null when the argument is anything else and so cannot be checked. */
const sqlOf = (node: ts.Expression): string | null =>
  ts.isTaggedTemplateExpression(node) && node.tag.getText() === 'Prisma.sql' ? templateText(node.template) : null;

const isSafe = (sql: string): boolean =>
  /^\s*SELECT\s+pg_(try_)?advisory/i.test(sql) || sql.split(/\bUNION\b(?:\s+ALL\b)?/i).every((arm) => /"organizationId"\s*=\s*\?/.test(arm));

const violations = (code: string, file: string): string[] => {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAccessExpression(node) && RAW.test(node.name.text)) {
      const use = node.parent;
      let sql: string | null = null;
      if (ts.isTaggedTemplateExpression(use) && use.tag === node) sql = templateText(use.template);
      else if (ts.isCallExpression(use) && use.expression === node && use.arguments.length === 1) sql = sqlOf(use.arguments[0]!);
      if (node.name.text.endsWith('Unsafe') || sql === null || !isSafe(sql)) {
        found.push(`${file}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
};

const sources = (readdirSync(SRC, { recursive: true }) as string[]).filter(
  (file) => file.endsWith('.ts') && !/\.(i?test)\.ts$/.test(file) && !file.startsWith('scripts') && !file.startsWith('tenancy'),
);

describe('raw SQL stays inside one organization', () => {
  it('has no unfiltered statement in the application', () => {
    expect(sources.flatMap((file) => violations(readFileSync(path.join(SRC, file), 'utf8'), file))).toEqual([]);
  });

  it.each([
    ['an unfiltered statement', 'db.$queryRaw`SELECT * FROM "User" WHERE "id" = ${id}`'],
    ['one filtered arm of a union', 'db.$queryRaw`SELECT 1 FROM "User" WHERE "organizationId" = ${o} UNION ALL SELECT 1 FROM "Course"`'],
    ['an unfiltered Prisma.sql call', 'db.$executeRaw(Prisma.sql`DELETE FROM "User"`)'],
    ['a statement built elsewhere', 'db.$queryRaw(query)'],
    ['an unsafe variant', 'db.$queryRawUnsafe(\'SELECT 1 FROM "User" WHERE "organizationId" = 1\')'],
    ['a filter written as a constant', 'db.$queryRaw`SELECT 1 FROM "User" WHERE "organizationId" = \'x\'`'],
  ])('reports %s', (_, code) => {
    expect(violations(code, 'planted.ts')).toEqual(['planted.ts:1']);
  });

  it.each([
    ['an advisory lock', 'tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))::text`'],
    ['a filtered statement', 'db.$queryRaw<Row[]>`SELECT 1 FROM "User" u WHERE u."organizationId" = ${o}`'],
  ])('accepts %s', (_, code) => {
    expect(violations(code, 'planted.ts')).toEqual([]);
  });
});
