import { randomUUID } from 'node:crypto';
import { Prisma, PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { scopeClient } from '@/config/scoped-client';
import { runAsOrganization } from '@/utils/tenant-context';

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error('TEST_DATABASE_URL is not set');

const base = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }), log: [{ emit: 'event', level: 'query' }] });
const statements: Array<{ query: string; params: string }> = [];
base.$on('query', (e) => statements.push({ query: e.query, params: e.params }));
const db = scopeClient(base);

const A = randomUUID();
const B = randomUUID();
const tag = A.slice(0, 8);
const asA = <T>(fn: () => T | PromiseLike<T>) => runAsOrganization(A, fn);
const theirs = { subject: '', institute: '', user: '' };

const seed = async (organizationId: string, label: string) => {
  await base.organization.create({ data: { id: organizationId, name: label, slug: `${label}-${tag}`, code: `${label}${tag}` } });
  const subject = await base.subject.create({ data: { name: `${label} subject ${tag}`, organizationId } });
  const institute = await base.institute.create({ data: { name: `${label} hall ${tag}`, code: `${label}H${tag}`, organizationId } });
  const user = await base.user.create({ data: { email: `${label}-${tag}@example.test`, name: label, password: 'x', role: 'STUDENT', barcode: `${label}-${tag}`, organizationId } });
  return { subject: subject.id, institute: institute.id, user: user.id };
};

beforeAll(async () => {
  await seed(A, 'a');
  Object.assign(theirs, await seed(B, 'b'));
});
afterAll(() => base.$disconnect());

type Delegate = Record<string, (args?: unknown) => Promise<unknown>>;
const models = Prisma.dmmf.datamodel.models.map((m) => m.name).filter((name) => name !== 'Organization');
const delegate = (client: unknown, model: string) => (client as Record<string, Delegate>)[model[0]!.toLowerCase() + model.slice(1)]!;

describe('every tenant model is read for one organization only', () => {
  it.each(models)('%s', async (model) => {
    statements.length = 0;
    await asA(() => delegate(db, model).count!());
    const sent = statements.at(-1)!;
    expect(sent.query).toContain('"organizationId" =');
    expect(sent.params).toContain(A);
  });
});

describe.each([
  ['subject', 'name'],
  ['institute', 'name'],
  ['user', 'name'],
] as const)("organization A cannot reach organization B's %s", (model, field) => {
  const id = () => theirs[model];
  const their = () => delegate(base, model[0]!.toUpperCase() + model.slice(1)).findUnique!({ where: { id: id() } });

  it('by reading', async () => {
    await expect(asA(() => delegate(db, model).findUnique!({ where: { id: id() } }))).resolves.toBeNull();
    await expect(asA(() => delegate(db, model).findFirst!({ where: { id: id() } }))).resolves.toBeNull();
    await expect(asA(() => delegate(db, model).findUniqueOrThrow!({ where: { id: id() } }))).rejects.toMatchObject({ code: 'P2025' });
    await expect(asA(() => delegate(db, model).findMany!({ where: { id: id() } }))).resolves.toEqual([]);
    await expect(asA(() => delegate(db, model).count!({ where: { id: id() } }))).resolves.toBe(0);
    await expect(asA(() => delegate(db, model).aggregate!({ where: { id: id() }, _count: true }))).resolves.toEqual({ _count: 0 });
    await expect(asA(() => delegate(db, model).groupBy!({ by: ['id'], where: { id: id() } }))).resolves.toEqual([]);
  });

  it('by changing or deleting', async () => {
    const before = await their();
    await expect(asA(() => delegate(db, model).update!({ where: { id: id() }, data: { [field]: 'taken' } }))).rejects.toMatchObject({ code: 'P2025' });
    await expect(asA(() => delegate(db, model).delete!({ where: { id: id() } }))).rejects.toMatchObject({ code: 'P2025' });
    await expect(asA(() => delegate(db, model).updateMany!({ where: { id: id() }, data: { [field]: 'taken' } }))).resolves.toEqual({ count: 0 });
    await expect(asA(() => delegate(db, model).deleteMany!({ where: { id: id() } }))).resolves.toEqual({ count: 0 });
    await expect(their()).resolves.toEqual(before);
  });
});

describe('the cases a filter alone gets wrong', () => {
  const upsert = () => db.subject.upsert({ where: { id: theirs.subject }, create: { id: theirs.subject, name: 'taken' }, update: { name: 'taken' } });

  it('an upsert aimed at another organization is an error, not a silent null', async () => {
    await expect(asA(upsert)).rejects.toMatchObject({ code: 'TENANT_MISMATCH' });
    await expect(base.subject.findUnique({ where: { id: theirs.subject } })).resolves.toMatchObject({ name: `b subject ${tag}`, organizationId: B });
  });

  it('new rows belong to the running organization', async () => {
    const made = await asA(() => db.subject.create({ data: { name: `made ${tag}` } }));
    expect(made.organizationId).toBe(A);
    await asA(() => db.subject.createMany({ data: [{ name: `many ${tag}` }] }));
    await expect(base.subject.findFirst({ where: { name: `many ${tag}` } })).resolves.toMatchObject({ organizationId: A });
  });

  it('is filtered inside interactive and batch transactions', async () => {
    await expect(asA(() => db.$transaction(async (tx) => tx.subject.findUnique({ where: { id: theirs.subject } })))).resolves.toBeNull();
    await expect(asA(() => db.$transaction([db.subject.count({ where: { id: theirs.subject } })]))).resolves.toEqual([0]);
  });

  it('refuses to run with no organization', async () => {
    await expect(db.subject.findMany()).rejects.toMatchObject({ code: 'TENANT_CONTEXT_MISSING' });
    await expect(db.$transaction(async (tx) => tx.subject.create({ data: { name: `none ${tag}` } }))).rejects.toMatchObject({ code: 'TENANT_CONTEXT_MISSING' });
  });
});
